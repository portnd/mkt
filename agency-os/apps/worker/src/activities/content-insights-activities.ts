import type { InsightsOutcome, InsightsRunner, InsightsTenantDirectory } from '@agency-os/content';
import { parseId, type TenantId } from '@agency-os/kernel';
import { ApplicationFailure } from '@temporalio/common';

export interface InsightsTenantPage {
  readonly tenantIds: readonly string[];
  readonly next?: string;
}

export interface ContentInsightsActivities {
  listInsightsTenants(input: { readonly after?: string }): Promise<InsightsTenantPage>;
  collectTenantInsights(input: { readonly tenantId: string }): Promise<InsightsOutcome>;
}

/** Tenants listed per page. */
export const INSIGHTS_TENANT_PAGE = 200;

const NOTHING: InsightsOutcome = { read: 0, unread: 0, refused: 0 };

function idOf(value: string): TenantId {
  const parsed = parseId('TenantId', value);
  if (!parsed.ok) {
    throw ApplicationFailure.nonRetryable('Invalid content insights input', 'VALIDATION_FAILED');
  }
  return parsed.value;
}

/**
 * Reading the numbers of published posts (ADR 0075). `runner` is undefined where the worker has no
 * vault key: then no tenant is listed, so nothing fails and nothing is read.
 */
export function createContentInsightsActivities(deps: {
  readonly runner: InsightsRunner | undefined;
  readonly tenants: InsightsTenantDirectory;
}): ContentInsightsActivities {
  const { runner, tenants } = deps;
  return {
    async listInsightsTenants({ after }) {
      if (runner === undefined) return { tenantIds: [] };
      const tenantIds: TenantId[] = await tenants.withRecentPosts({
        ...(after !== undefined && { after: idOf(after) }),
        limit: INSIGHTS_TENANT_PAGE,
      });
      const last = tenantIds.at(-1);
      return tenantIds.length >= INSIGHTS_TENANT_PAGE && last !== undefined
        ? { tenantIds, next: last }
        : { tenantIds };
    },

    async collectTenantInsights({ tenantId }) {
      const tenant = idOf(tenantId);
      return runner === undefined ? NOTHING : runner.collect(tenant);
    },
  };
}
