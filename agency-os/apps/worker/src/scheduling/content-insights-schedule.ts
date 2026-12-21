import {
  ScheduleAlreadyRunning,
  ScheduleOverlapPolicy,
  type ScheduleClient,
} from '@temporalio/client';

export const CONTENT_INSIGHTS_SCHEDULE_ID = 'content-insights-every-6-hours';

/**
 * Creates the schedule that reads published posts' numbers if it does not exist yet (ADR 0075):
 * every 6 hours, so a post is read about once a day. Safe to call on every worker start; an
 * existing schedule, possibly paused by an operator, is left as it is.
 */
export async function ensureContentInsightsSchedule(
  schedules: Pick<ScheduleClient, 'create'>,
  taskQueue: string,
): Promise<'created' | 'exists'> {
  try {
    await schedules.create({
      scheduleId: CONTENT_INSIGHTS_SCHEDULE_ID,
      spec: { intervals: [{ every: '6 hours' }] },
      action: {
        type: 'startWorkflow',
        workflowType: 'contentInsightsDue',
        workflowId: 'content-insights-due',
        taskQueue,
        args: [],
      },
      policies: { overlap: ScheduleOverlapPolicy.SKIP, catchupWindow: '1 hour' },
    });
    return 'created';
  } catch (error) {
    if (error instanceof ScheduleAlreadyRunning) return 'exists';
    throw error;
  }
}
