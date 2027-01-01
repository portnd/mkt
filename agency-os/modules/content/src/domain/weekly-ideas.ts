import { bangkokDate } from './calendar.js';
import { channelWeekOf } from './channel-results.js';
import { expectOk } from '@agency-os/kernel';

/** A brand's weekly order for ideas (ADR 0082). A brand that has none is off. */
export interface WeeklyIdeas {
  readonly enabled: boolean;
  /** Who last switched it, and when; null for a brand that never was. */
  readonly changedBy: string | null;
  readonly changedAt: Date | null;
  /** When the worker last ordered; null when it never has. */
  readonly lastOrderedAt: Date | null;
}

/** What a brand that was never switched has. */
export const WEEKLY_IDEAS_OFF: WeeklyIdeas = {
  enabled: false,
  changedBy: null,
  changedAt: null,
  lastOrderedAt: null,
};

/**
 * Whether the brand's order for this week is still to place: it is on, and the last order was
 * before this week's Monday 00:00 in Bangkok (ISO weeks), or never. A week is one order, so a run
 * that repeats within the week, or a catch-up after a late start, places nothing twice.
 */
export function weeklyIdeasDue(setting: WeeklyIdeas, now: Date): boolean {
  if (!setting.enabled) return false;
  if (setting.lastOrderedAt === null) return true;
  const thisWeek = expectOk(channelWeekOf(bangkokDate(now)));
  return setting.lastOrderedAt < thisWeek.start;
}
