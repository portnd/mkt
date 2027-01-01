import { AppError, err, ok, type Result } from '@agency-os/kernel';
import { MAX_METRIC_VALUE } from './metrics.js';

/**
 * What a platform reports for one post it published (ADR 0075). Whole numbers, read by the worker.
 * `engagements` counts likes, comments, saves and shares, as the hand-recorded number does.
 * Link clicks and bookings are not here: Meta reports neither for a post, so they stay as people
 * recorded them.
 */
export interface PlatformMetrics {
  readonly reach: number;
  readonly engagements: number;
  readonly saves: number;
  readonly shares: number;
}

/** The same numbers as read from the platform: null for one it refused to give, never 0 (ADR 0081). */
export type PostNumbers = { readonly [Name in keyof PlatformMetrics]: number | null };

export const PLATFORM_METRIC_NAMES = ['reach', 'engagements', 'saves', 'shares'] as const;

/** Where the numbers of an item came from. */
export const METRIC_SOURCES = ['manual', 'platform'] as const;
export type MetricSource = (typeof METRIC_SOURCES)[number];

const HOUR_MS = 3_600_000;
/** A post is read for this long after it went out; later changes are too small to steer by. */
export const INSIGHT_WINDOW_MS = 14 * 24 * HOUR_MS;
/** One read a day: a run that comes a little early does not read again. */
export const INSIGHT_EVERY_MS = 20 * HOUR_MS;
/** The first read waits for the post to collect something. */
export const INSIGHT_FIRST_AFTER_MS = HOUR_MS;

/** Whether a post that went out at `sentAt` should be read now. */
export function insightsDue(sentAt: Date, collectedAt: Date | null, now: Date): boolean {
  const age = now.getTime() - sentAt.getTime();
  if (age < INSIGHT_FIRST_AFTER_MS || age > INSIGHT_WINDOW_MS) return false;
  return collectedAt === null || now.getTime() - collectedAt.getTime() >= INSIGHT_EVERY_MS;
}

/** The numbers when the platform gave all of them; undefined when one is not known. */
export function completeNumbers(numbers: PostNumbers): PlatformMetrics | undefined {
  const { reach, engagements, saves, shares } = numbers;
  return reach === null || engagements === null || saves === null || shares === null
    ? undefined
    : { reach, engagements, saves, shares };
}

/** Validates what a platform answered: whole numbers, 0 up to {@link MAX_METRIC_VALUE}, or null. */
export function validatePlatformMetrics<Numbers extends PostNumbers>(
  input: Numbers,
): Result<Pick<Numbers, keyof PostNumbers>, AppError> {
  for (const name of PLATFORM_METRIC_NAMES) {
    const value = input[name];
    if (value === null) continue;
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_METRIC_VALUE) {
      return err(
        new AppError('VALIDATION_FAILED', 'Invalid platform metrics: whole numbers 0 or more', {
          details: { field: name },
        }),
      );
    }
  }
  return ok({
    reach: input.reach,
    engagements: input.engagements,
    saves: input.saves,
    shares: input.shares,
  });
}

/** Saves per 100 people reached, to one decimal; null when nobody was reached. */
export function saveRate(metrics: Pick<PlatformMetrics, 'reach' | 'saves'>): number | null {
  if (metrics.reach <= 0) return null;
  return Math.round((metrics.saves / metrics.reach) * 1000) / 10;
}
