// Temporal workflow code: runs in a deterministic sandbox. Import only from
// '@temporalio/workflow', '@temporalio/common' and types.
import { proxyActivities } from '@temporalio/workflow';
import type { WeeklyIdeasActivities } from '../activities/weekly-ideas-activities.js';
import { forEachTenant, type GrowthRunOutcome } from './growth.js';

const { listWeeklyIdeasTenants } = proxyActivities<WeeklyIdeasActivities>({
  startToCloseTimeout: '30 seconds',
  retry: { initialInterval: '1 second', maximumInterval: '30 seconds', maximumAttempts: 5 },
});

const { orderTenantWeeklyIdeas } = proxyActivities<WeeklyIdeasActivities>({
  // A few database writes per brand. A retry goes on from there: a brand that has its order for
  // the week is skipped, so only the ones that failed are tried again.
  startToCloseTimeout: '2 minutes',
  retry: { initialInterval: '10 seconds', maximumInterval: '2 minutes', maximumAttempts: 3 },
});

export interface WeeklyIdeasRunOutcome extends GrowthRunOutcome {
  readonly enabled: number;
  readonly ordered: number;
  readonly skipped: number;
}

/**
 * Started every Monday 08:00 in Bangkok by its schedule (ADR 0082): orders a round of ideas for
 * every brand a person switched on. One tenant that keeps failing never stops the others.
 */
export async function weeklyIdeasDue(): Promise<WeeklyIdeasRunOutcome> {
  const total = { enabled: 0, ordered: 0, skipped: 0 };
  const outcome = await forEachTenant(listWeeklyIdeasTenants, async (tenantId) => {
    const done = await orderTenantWeeklyIdeas({ tenantId });
    total.enabled += done.enabled;
    total.ordered += done.ordered;
    total.skipped += done.skipped;
  });
  return { ...outcome, ...total };
}
