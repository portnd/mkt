import { err, ok, type AppError, type Result } from '@agency-os/kernel';
import type { ActorRef, BrandId, LocationId, PerformancePeriodId } from './ids.js';
import { bangkokDate, invalid, isCalendarDate, oneOf, pastDate } from './validation.js';

/**
 * A listing's Google Business Profile performance over a period (ADR 0074): how many people saw
 * the profile and what they did, from the monthly Insights file or typed by hand while there is no
 * GBP API access. Aggregates only; the numbers are never personal data.
 */

export const PERFORMANCE_SOURCES = ['csv', 'manual', 'gbp_api'] as const;
export type PerformanceSource = (typeof PERFORMANCE_SOURCES)[number];
/** Sources a person or the chat may record; `gbp_api` is the connector's once it has access. */
export const RECORDABLE_PERFORMANCE_SOURCES = ['csv', 'manual'] as const;

/** A period spans at most 100 days (Google's report covers a month up to a quarter). */
export const MAX_PERIOD_DAYS = 100;
/** Insights history Google keeps is about 18 months; a little more is allowed for late files. */
export const MAX_PERFORMANCE_AGE_DAYS = 800;
export const MAX_PERFORMANCE_COUNT = 1_000_000_000;
/** What a listing with no period yet reports as its threshold: a month's file and its lag. */
export const DEFAULT_STALE_AFTER_DAYS = 40;
/** Never warn sooner than this: Google's data lags two to three days and a person imports it. */
export const MIN_STALE_AFTER_DAYS = 17;
/** Days of grace after a period's length (Google's lag, then the person or the schedule). */
const STALE_GRACE_DAYS = 10;

export const COUNT_KEYS = [
  'searchMobile',
  'searchDesktop',
  'mapsMobile',
  'mapsDesktop',
  'calls',
  'messages',
  'bookings',
  'directions',
  'websiteClicks',
] as const;
export type CountKey = (typeof COUNT_KEYS)[number];

/** The nine figures of one period: the four "viewed the profile" surfaces and five actions. */
export type PerformanceCounts = Readonly<Record<CountKey, number>>;

export interface PerformancePeriod {
  readonly id: PerformancePeriodId;
  readonly brandId: BrandId;
  readonly locationId: LocationId;
  /** First and last day of the period, both included (`YYYY-MM-DD`). */
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly counts: PerformanceCounts;
  readonly source: PerformanceSource;
  /** SHA-256 of the Insights file the numbers came from; null for typed numbers. */
  readonly fileSha256: string | null;
  readonly recordedBy: ActorRef;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface PerformanceInput {
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly counts: Readonly<Record<CountKey, number>>;
  readonly source?: string | undefined;
}

export type PerformanceFields = Pick<
  PerformancePeriod,
  'periodStart' | 'periodEnd' | 'counts' | 'source'
>;

const ENTITY = 'performance period';
const DAY_MS = 86_400_000;

/** Whole days from `from` to `to` (both `YYYY-MM-DD`), 0 for the same day. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** A whole number of 0..1,000,000,000: what Google can report for one figure. */
export function isCount(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= 0 &&
    (value as number) <= MAX_PERFORMANCE_COUNT
  );
}

/** Checks the dates of a period: real days, end not before start, at most 100 days, not in the future. */
export function validatePeriod(
  periodStart: string,
  periodEnd: string,
  now: Date,
): Result<{ readonly periodStart: string; readonly periodEnd: string }, AppError> {
  if (!isCalendarDate(periodStart)) {
    return err(invalid(ENTITY, 'periodStart', 'periodStart must be YYYY-MM-DD'));
  }
  const end = pastDate(ENTITY, 'periodEnd', periodEnd, now, MAX_PERFORMANCE_AGE_DAYS);
  if (!end.ok) return end;
  if (periodStart > periodEnd) {
    return err(invalid(ENTITY, 'periodStart', 'periodStart cannot be after periodEnd'));
  }
  if (daysBetween(periodStart, periodEnd) >= MAX_PERIOD_DAYS) {
    return err(
      invalid(ENTITY, 'periodEnd', `a period is at most ${String(MAX_PERIOD_DAYS)} days long`),
    );
  }
  return ok({ periodStart, periodEnd });
}

/** Checks a typed or imported period: its dates, nine whole-number figures and its source. */
export function validatePerformance(
  input: PerformanceInput,
  now: Date,
): Result<PerformanceFields, AppError> {
  const period = validatePeriod(input.periodStart, input.periodEnd, now);
  if (!period.ok) return period;
  for (const key of COUNT_KEYS) {
    if (!isCount(input.counts[key])) {
      return err(
        invalid(
          ENTITY,
          key,
          `${key} must be a whole number from 0 to ${String(MAX_PERFORMANCE_COUNT)}`,
        ),
      );
    }
  }
  const source = input.source ?? 'manual';
  if (!oneOf(RECORDABLE_PERFORMANCE_SOURCES, source)) {
    return err(invalid(ENTITY, 'source', 'source must be manual or csv'));
  }
  return ok({
    ...period.value,
    counts: Object.fromEntries(COUNT_KEYS.map((key) => [key, input.counts[key]])) as Record<
      CountKey,
      number
    >,
    source,
  });
}

/** People who viewed the profile, on Search and Maps, phone and computer. */
export function profileViews(counts: PerformanceCounts): number {
  return counts.searchMobile + counts.searchDesktop + counts.mapsMobile + counts.mapsDesktop;
}

/** The figures the Console shows, by name. */
export const HEADLINE_FIGURES = [
  'profileViews',
  'calls',
  'directions',
  'websiteClicks',
  'bookings',
] as const;
export type HeadlineFigure = (typeof HEADLINE_FIGURES)[number];

export function headline(counts: PerformanceCounts): Readonly<Record<HeadlineFigure, number>> {
  return {
    profileViews: profileViews(counts),
    calls: counts.calls,
    directions: counts.directions,
    websiteClicks: counts.websiteClicks,
    bookings: counts.bookings,
  };
}

export interface FigureChange {
  readonly current: number;
  readonly previous: number;
  /** current − previous. */
  readonly change: number;
  /** The change as a whole percent of the previous figure, or null when it was 0. */
  readonly changePercent: number | null;
}

/**
 * Two periods are compared only when their lengths are close: the longer is at most 15% longer than
 * the shorter. A month (28–31 days) against a month, a week against a week; a week against a
 * quarter is not a trend, it is a different number of days.
 */
export const COMPARABLE_LENGTH_RATIO = 1.15;

function lengthDays(period: Pick<PerformancePeriod, 'periodStart' | 'periodEnd'>): number {
  return daysBetween(period.periodStart, period.periodEnd) + 1;
}

export function comparableLengths(
  a: Pick<PerformancePeriod, 'periodStart' | 'periodEnd'>,
  b: Pick<PerformancePeriod, 'periodStart' | 'periodEnd'>,
): boolean {
  const [short, long] = [lengthDays(a), lengthDays(b)].sort((x, y) => x - y);
  return long !== undefined && short !== undefined && long <= short * COMPARABLE_LENGTH_RATIO;
}

export interface PerformanceComparison {
  readonly locationId: LocationId;
  readonly current: PerformancePeriod;
  /** The listing's period before `current`, or null for the first one. */
  readonly previous: PerformancePeriod | null;
  /** Null without a previous period, and when the previous one is of a different length. */
  readonly figures: Readonly<Record<HeadlineFigure, FigureChange>> | null;
}

function figureChange(current: number, previous: number): FigureChange {
  return {
    current,
    previous,
    change: current - previous,
    changePercent: previous === 0 ? null : Math.round(((current - previous) / previous) * 100),
  };
}

/**
 * For each listing in `periods` (newest first by period end), its latest period against the one
 * before it. The previous one is simply the next older period of the same listing and the Console
 * shows both date ranges; the figures are compared only when the two periods are of a similar
 * length (a week against a quarter would show a collapse that is not there).
 */
export function comparePerformance(
  periods: readonly PerformancePeriod[],
): readonly PerformanceComparison[] {
  const byLocation = new Map<LocationId, PerformancePeriod[]>();
  for (const period of periods) {
    const list = byLocation.get(period.locationId);
    if (list === undefined) byLocation.set(period.locationId, [period]);
    else list.push(period);
  }
  const out: PerformanceComparison[] = [];
  for (const [locationId, list] of byLocation) {
    const [current, previous] = list;
    /* v8 ignore next -- a listing in the map has at least one period. */
    if (current === undefined) continue;
    const figures =
      previous === undefined || !comparableLengths(current, previous)
        ? null
        : (() => {
            const now = headline(current.counts);
            const before = headline(previous.counts);
            return Object.fromEntries(
              HEADLINE_FIGURES.map((key) => [key, figureChange(now[key], before[key])]),
            ) as Record<HeadlineFigure, FigureChange>;
          })();
    out.push({ locationId, current, previous: previous ?? null, figures });
  }
  return out;
}

/**
 * How many days after the newest period ends the next one is overdue: a whole period of the same
 * length plus ten days of grace, never under 17. A month gives 40, a week 17, a quarter 100.
 */
export function staleAfterDays(period: {
  readonly periodStart: string;
  readonly periodEnd: string;
}): number {
  const length = daysBetween(period.periodStart, period.periodEnd) + 1;
  return Math.max(MIN_STALE_AFTER_DAYS, length + STALE_GRACE_DAYS);
}

/** Whether the newest period ended long enough ago that the next file has not come in. */
export function isStale(
  newest: { readonly periodStart: string; readonly periodEnd: string },
  now: Date,
): boolean {
  return daysBetween(newest.periodEnd, bangkokDate(now)) > staleAfterDays(newest);
}
