// Temporal workflow code: runs in a deterministic sandbox. Import only from
// '@temporalio/workflow', '@temporalio/common' and types.
import { proxyActivities } from '@temporalio/workflow';
import type { ChannelResultsActivities } from '../activities/channel-results-activities.js';
import { forEachTenant, type GrowthRunOutcome } from './growth.js';

const { listChannelTenants } = proxyActivities<ChannelResultsActivities>({
  startToCloseTimeout: '30 seconds',
  retry: { initialInterval: '1 second', maximumInterval: '30 seconds', maximumAttempts: 5 },
});

const { collectTenantChannels } = proxyActivities<ChannelResultsActivities>({
  // Per account, up to 100 posts at one call or two each, and 12 weeks the first time. What was
  // read stays saved, so a retry goes on from there.
  startToCloseTimeout: '20 minutes',
  retry: { initialInterval: '1 minute', maximumInterval: '10 minutes', maximumAttempts: 3 },
});

export interface ChannelResultsRunOutcome extends GrowthRunOutcome {
  readonly accounts: number;
  readonly stopped: number;
  readonly weeks: number;
  readonly posts: number;
}

/**
 * Started every 6 hours by its schedule (ADR 0080): reads the weekly totals and the posts of every
 * connected account. One tenant that keeps failing never stops the others.
 */
export async function channelResultsDue(): Promise<ChannelResultsRunOutcome> {
  const total = { accounts: 0, stopped: 0, weeks: 0, posts: 0 };
  const outcome = await forEachTenant(listChannelTenants, async (tenantId) => {
    const done = await collectTenantChannels({ tenantId });
    total.accounts += done.accounts;
    total.stopped += done.stopped;
    total.weeks += done.weeks;
    total.posts += done.posts;
  });
  return { ...outcome, ...total };
}
