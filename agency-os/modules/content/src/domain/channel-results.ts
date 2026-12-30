import { ok, type AppError, type Result } from '@agency-os/kernel';
import { bangkokDate, calendarWindow } from './calendar.js';
import { INSIGHT_EVERY_MS } from './post-insights.js';

/**
 * What a platform reports for an account over one week (ADR 0080). A number the platform did not
 * give is null, never 0: 0 would read as "nobody".
 */
export interface ChannelTotals {
  /** People who saw anything of the account, as the platform estimates them. */
  readonly reach: number | null;
  readonly views: number | null;
  readonly engagements: number | null;
  readonly profileViews: number | null;
  /** Presses on the account's link (Instagram) or its contact buttons and link (Facebook). */
  readonly linkClicks: number | null;
}

export const CHANNEL_TOTAL_NAMES = [
  'reach',
  'views',
  'engagements',
  'profileViews',
  'linkClicks',
] as const satisfies readonly (keyof ChannelTotals)[];

export const NO_TOTALS: ChannelTotals = {
  reach: null,
  views: null,
  engagements: null,
  profileViews: null,
  linkClicks: null,
};

/** `video` is a video in the feed; `post` is anything the platform does not name more closely. */
export const CHANNEL_POST_KINDS = ['image', 'carousel', 'video', 'reel', 'post'] as const;
export type ChannelPostKind = (typeof CHANNEL_POST_KINDS)[number];

/** A post as the account's own list shows it, whoever posted it. */
export interface ListedPost {
  readonly externalId: string;
  readonly kind: ChannelPostKind;
  readonly excerpt: string | null;
  readonly permalink: string | null;
  readonly postedAt: Date;
}

export const MAX_EXCERPT_CHARS = 300;
export const MAX_CHANNEL_COUNT = 100_000_000_000;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Weeks read back when an account is first connected; Meta keeps an account's days for 90. */
export const BACKFILL_WEEKS = 12;
/** Posts older than this are not listed. */
export const POST_HISTORY_MS = 365 * DAY_MS;
/** A platform's numbers for a day can arrive up to two days late, so a week settles after three. */
export const WEEK_SETTLES_MS = 3 * DAY_MS;
/** The report ranks the posts of this many days. */
export const TOP_POSTS_DAYS = 90;

/** A week from Monday 00:00 to the next Monday 00:00, Bangkok time. */
export interface ChannelWeek {
  /** The Monday, YYYY-MM-DD. */
  readonly startDate: string;
  /** The Sunday, YYYY-MM-DD. */
  readonly endDate: string;
  readonly start: Date;
  /** The first instant after the week. */
  readonly end: Date;
}

const weekFrom = (start: Date): ChannelWeek => {
  const end = new Date(start.getTime() + 7 * DAY_MS);
  return {
    startDate: bangkokDate(start),
    endDate: bangkokDate(new Date(end.getTime() - 1)),
    start,
    end,
  };
};

/** The week that contains `date` (YYYY-MM-DD). */
export function channelWeekOf(date: string): Result<ChannelWeek, AppError> {
  const window = calendarWindow('week', date);
  return window.ok ? ok(weekFrom(window.value.start)) : window;
}

export const weekBefore = (week: ChannelWeek, weeks = 1): ChannelWeek =>
  weekFrom(new Date(week.start.getTime() - weeks * 7 * DAY_MS));

/** Whether an ended week's totals should be read (again): once a day until they settle. */
export function totalsDue(week: ChannelWeek, collectedAt: Date | undefined, now: Date): boolean {
  if (now < week.end) return false;
  if (collectedAt === undefined || collectedAt < week.end) return true;
  if (collectedAt.getTime() >= week.end.getTime() + WEEK_SETTLES_MS) return false;
  return now.getTime() - collectedAt.getTime() >= INSIGHT_EVERY_MS;
}

/** The first words of a post on one line, cut on a whole character; null when it has none. */
export function excerptOf(text: string | undefined): string | null {
  const line = (text ?? '').replace(/\s+/gu, ' ').trim();
  if (line === '') return null;
  const characters = Array.from(line);
  return characters.length <= MAX_EXCERPT_CHARS
    ? line
    : `${characters
        .slice(0, MAX_EXCERPT_CHARS - 1)
        .join('')
        .trimEnd()}…`;
}

/** A platform's number as it is stored: whole, 0 or more; null when it gave none or nonsense. */
export function countOf(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return null;
  const whole = Math.round(value);
  return whole > MAX_CHANNEL_COUNT ? null : whole;
}
