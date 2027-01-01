import {
  ScheduleAlreadyRunning,
  ScheduleOverlapPolicy,
  type ScheduleClient,
} from '@temporalio/client';

export const WEEKLY_IDEAS_SCHEDULE_ID = 'weekly-ideas-monday-0800-bangkok';

/**
 * Creates the schedule that places the weekly orders for ideas if it does not exist yet (ADR
 * 0082): Monday 08:00 in Bangkok. A worker that was down at that time still places them when it is
 * back within six hours. Safe to call on every worker start; an existing schedule, possibly paused
 * by an operator, is left as it is.
 */
export async function ensureWeeklyIdeasSchedule(
  schedules: Pick<ScheduleClient, 'create'>,
  taskQueue: string,
): Promise<'created' | 'exists'> {
  try {
    await schedules.create({
      scheduleId: WEEKLY_IDEAS_SCHEDULE_ID,
      spec: {
        calendars: [{ dayOfWeek: 'MONDAY', hour: 8, minute: 0 }],
        timezone: 'Asia/Bangkok',
      },
      action: {
        type: 'startWorkflow',
        workflowType: 'weeklyIdeasDue',
        workflowId: 'weekly-ideas-due',
        taskQueue,
        args: [],
      },
      policies: { overlap: ScheduleOverlapPolicy.SKIP, catchupWindow: '6 hours' },
    });
    return 'created';
  } catch (error) {
    if (error instanceof ScheduleAlreadyRunning) return 'exists';
    throw error;
  }
}
