import { AppError, err, ok, type Result } from '@agency-os/kernel';
import { parseCalendarDate } from './calendar.js';
import type { ContentChannel, ContentFormat } from './content-item.js';

/**
 * Results recorded for a published item (ADR 0037): what a person reads off the platform's own
 * insights, or the chat reads for them, as whole numbers. Later connectors replace the typing.
 */
export interface ContentMetrics {
  readonly reach: number;
  readonly engagements: number;
  readonly linkClicks: number;
  /** Bookings the team attributes to this item (e.g. a code or a question in the booking chat). */
  readonly bookings: number;
}

export const METRIC_NAMES = ['reach', 'engagements', 'linkClicks', 'bookings'] as const;

/** Far above any one post's numbers, and inside PostgreSQL `integer`. */
export const MAX_METRIC_VALUE = 1_000_000_000;
/** Longest summary window, in days. */
export const MAX_SUMMARY_DAYS = 366;

/** Validates recorded numbers: whole, not negative, at most {@link MAX_METRIC_VALUE}. */
export function validateMetrics(input: ContentMetrics): Result<ContentMetrics, AppError> {
  for (const name of METRIC_NAMES) {
    const value = input[name];
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_METRIC_VALUE) {
      return err(
        new AppError('VALIDATION_FAILED', 'Invalid content metrics: whole numbers 0 or more', {
          details: { field: name },
        }),
      );
    }
  }
  return ok({
    reach: input.reach,
    engagements: input.engagements,
    linkClicks: input.linkClicks,
    bookings: input.bookings,
  });
}

/** Totals for one format on one channel, over the items published in the window. */
export interface MetricsSummaryRow extends ContentMetrics {
  readonly format: ContentFormat;
  readonly channel: ContentChannel;
  /** Items published in the window. */
  readonly published: number;
  /** Of those, items with recorded results (the totals cover these). */
  readonly measured: number;
  /** Saves and shares the platform reported (ADR 0075); 0 for posts it was never read for. */
  readonly saves: number;
  readonly shares: number;
}

export interface SummaryWindow {
  readonly start: Date;
  readonly end: Date;
}

/**
 * Bangkok days `from` to `to`, both included, as instants [start, end). At most
 * {@link MAX_SUMMARY_DAYS} days; `to` may not be before `from`.
 */
export function summaryWindow(from: string, to: string): Result<SummaryWindow, AppError> {
  const first = parseCalendarDate(from);
  const last = parseCalendarDate(to);
  if (!first.ok) return err(withField(first.error, 'from'));
  if (!last.ok) return err(withField(last.error, 'to'));
  const bangkokMidnight = (d: { year: number; monthIndex: number; day: number }) =>
    Date.UTC(d.year, d.monthIndex, d.day) - 7 * 60 * 60 * 1000;
  const start = bangkokMidnight(first.value);
  const end = bangkokMidnight(last.value) + 24 * 60 * 60 * 1000;
  const days = (end - start) / (24 * 60 * 60 * 1000);
  if (days < 1 || days > MAX_SUMMARY_DAYS) {
    return err(
      new AppError(
        'VALIDATION_FAILED',
        `Invalid summary window: 1–${String(MAX_SUMMARY_DAYS)} days`,
        { details: { field: 'to' } },
      ),
    );
  }
  return ok({ start: new Date(start), end: new Date(end) });
}

function withField(error: AppError, field: string): AppError {
  return new AppError(error.code, error.message, { details: { field } });
}
