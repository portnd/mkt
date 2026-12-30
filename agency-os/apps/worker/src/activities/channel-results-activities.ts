import type {
  ChannelResultsOutcome,
  ChannelResultsRunner,
  ChannelTenantDirectory,
} from '@agency-os/content';
import { parseId, type TenantId } from '@agency-os/kernel';
import { ApplicationFailure } from '@temporalio/common';

export interface ChannelTenantPage {
  readonly tenantIds: readonly string[];
  readonly next?: string;
}

export interface ChannelResultsActivities {
  listChannelTenants(input: { readonly after?: string }): Promise<ChannelTenantPage>;
  collectTenantChannels(input: { readonly tenantId: string }): Promise<ChannelResultsOutcome>;
}

/** Tenants listed per page. */
export const CHANNEL_TENANT_PAGE = 200;

const NOTHING: ChannelResultsOutcome = { accounts: 0, stopped: 0, weeks: 0, posts: 0 };

function idOf(value: string): TenantId {
  const parsed = parseId('TenantId', value);
  if (!parsed.ok) {
    throw ApplicationFailure.nonRetryable('Invalid channel results input', 'VALIDATION_FAILED');
  }
  return parsed.value;
}

/**
 * Reading what whole accounts did (ADR 0080). `runner` is undefined where the worker has no vault
 * key: then no tenant is listed, so nothing fails and nothing is read.
 */
export function createChannelResultsActivities(deps: {
  readonly runner: ChannelResultsRunner | undefined;
  readonly tenants: ChannelTenantDirectory;
}): ChannelResultsActivities {
  const { runner, tenants } = deps;
  return {
    async listChannelTenants({ after }) {
      if (runner === undefined) return { tenantIds: [] };
      const tenantIds: TenantId[] = await tenants.withAccounts({
        ...(after !== undefined && { after: idOf(after) }),
        limit: CHANNEL_TENANT_PAGE,
      });
      const last = tenantIds.at(-1);
      return tenantIds.length >= CHANNEL_TENANT_PAGE && last !== undefined
        ? { tenantIds, next: last }
        : { tenantIds };
    },

    async collectTenantChannels({ tenantId }) {
      const tenant = idOf(tenantId);
      return runner === undefined ? NOTHING : runner.collect(tenant);
    },
  };
}
