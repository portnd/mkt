import type {
  WeeklyIdeasOutcome,
  WeeklyIdeasRunner,
  WeeklyIdeasTenantDirectory,
} from '@agency-os/content';
import { parseId, type TenantId } from '@agency-os/kernel';
import { ApplicationFailure } from '@temporalio/common';

export interface WeeklyIdeasTenantPage {
  readonly tenantIds: readonly string[];
  readonly next?: string;
}

export interface WeeklyIdeasActivities {
  listWeeklyIdeasTenants(input: { readonly after?: string }): Promise<WeeklyIdeasTenantPage>;
  orderTenantWeeklyIdeas(input: { readonly tenantId: string }): Promise<WeeklyIdeasOutcome>;
}

/** Tenants listed per page. */
export const WEEKLY_IDEAS_TENANT_PAGE = 200;

function idOf(value: string): TenantId {
  const parsed = parseId('TenantId', value);
  if (!parsed.ok) {
    throw ApplicationFailure.nonRetryable('Invalid weekly ideas input', 'VALIDATION_FAILED');
  }
  return parsed.value;
}

/** The weekly order for ideas (ADR 0082): which tenants have a brand switched on, and one tenant's run. */
export function createWeeklyIdeasActivities(deps: {
  readonly runner: WeeklyIdeasRunner;
  readonly tenants: WeeklyIdeasTenantDirectory;
}): WeeklyIdeasActivities {
  const { runner, tenants } = deps;
  return {
    async listWeeklyIdeasTenants({ after }) {
      const tenantIds: TenantId[] = await tenants.withWeeklyIdeas({
        ...(after !== undefined && { after: idOf(after) }),
        limit: WEEKLY_IDEAS_TENANT_PAGE,
      });
      const last = tenantIds.at(-1);
      return tenantIds.length >= WEEKLY_IDEAS_TENANT_PAGE && last !== undefined
        ? { tenantIds, next: last }
        : { tenantIds };
    },

    async orderTenantWeeklyIdeas({ tenantId }) {
      const outcome = await runner.order(idOf(tenantId));
      // The next scheduled run is a week away, so the brands that failed are retried now.
      if (outcome.failed > 0) {
        throw ApplicationFailure.retryable(
          `${String(outcome.failed)} brands have no order for ideas yet`,
          'WEEKLY_IDEAS_INCOMPLETE',
        );
      }
      return outcome;
    },
  };
}
