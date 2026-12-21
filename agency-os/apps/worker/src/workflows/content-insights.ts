// Temporal workflow code: runs in a deterministic sandbox. Import only from
// '@temporalio/workflow', '@temporalio/common' and types.
import { proxyActivities } from '@temporalio/workflow';
import type { ContentInsightsActivities } from '../activities/content-insights-activities.js';
import { forEachTenant, type GrowthRunOutcome } from './growth.js';

const { listInsightsTenants } = proxyActivities<ContentInsightsActivities>({
  startToCloseTimeout: '30 seconds',
  retry: { initialInterval: '1 second', maximumInterval: '30 seconds', maximumAttempts: 5 },
});

const { collectTenantInsights } = proxyActivities<ContentInsightsActivities>({
  // Up to 200 posts of a tenant, one call or two each.
  startToCloseTimeout: '10 minutes',
  retry: { initialInterval: '30 seconds', maximumInterval: '5 minutes', maximumAttempts: 3 },
});

export interface InsightsRunOutcome extends GrowthRunOutcome {
  readonly read: number;
  readonly unread: number;
  readonly refused: number;
}

/**
 * Started every 6 hours by its schedule (ADR 0075): reads the numbers of every published post that
 * is due (once a day, for two weeks). One tenant that keeps failing never stops the others.
 */
export async function contentInsightsDue(): Promise<InsightsRunOutcome> {
  let read = 0;
  let unread = 0;
  let refused = 0;
  const outcome = await forEachTenant(listInsightsTenants, async (tenantId) => {
    const done = await collectTenantInsights({ tenantId });
    read += done.read;
    unread += done.unread;
    refused += done.refused;
  });
  return { ...outcome, read, unread, refused };
}
