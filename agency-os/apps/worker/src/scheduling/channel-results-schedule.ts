import {
  ScheduleAlreadyRunning,
  ScheduleOverlapPolicy,
  type ScheduleClient,
} from '@temporalio/client';

export const CHANNEL_RESULTS_SCHEDULE_ID = 'channel-results-every-6-hours';

/**
 * Creates the schedule that reads whole accounts if it does not exist yet (ADR 0081): every 6
 * hours, so a new account fills in within a day and each number is read about once a day. Safe to call on every worker start; an
 * existing schedule, possibly paused by an operator, is left as it is.
 */
export async function ensureChannelResultsSchedule(
  schedules: Pick<ScheduleClient, 'create'>,
  taskQueue: string,
): Promise<'created' | 'exists'> {
  try {
    await schedules.create({
      scheduleId: CHANNEL_RESULTS_SCHEDULE_ID,
      spec: { intervals: [{ every: '6 hours' }] },
      action: {
        type: 'startWorkflow',
        workflowType: 'channelResultsDue',
        workflowId: 'channel-results-due',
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
