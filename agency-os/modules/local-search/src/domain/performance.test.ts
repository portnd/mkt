import type { AppError, Result } from '@agency-os/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ActorRef, BrandId, LocationId, PerformancePeriodId } from './ids.js';
import {
  COUNT_KEYS,
  COMPARABLE_LENGTH_RATIO,
  comparableLengths,
  comparePerformance,
  daysBetween,
  headline,
  isCount,
  isStale,
  MAX_PERFORMANCE_AGE_DAYS,
  MAX_PERFORMANCE_COUNT,
  PERFORMANCE_SOURCES,
  profileViews,
  RECORDABLE_PERFORMANCE_SOURCES,
  DEFAULT_STALE_AFTER_DAYS,
  MIN_STALE_AFTER_DAYS,
  staleAfterDays,
  validatePerformance,
  validatePeriod,
  type PerformanceCounts,
  type PerformancePeriod,
} from './performance.js';

const NOW = new Date('2026-12-04T03:00:00.000Z');
const messageOf = (result: Result<unknown, AppError>) =>
  result.ok ? undefined : result.error.message;

const counts = (overrides: Partial<PerformanceCounts> = {}): PerformanceCounts => ({
  searchMobile: 10,
  searchDesktop: 5,
  mapsMobile: 8,
  mapsDesktop: 2,
  calls: 4,
  messages: 1,
  bookings: 0,
  directions: 6,
  websiteClicks: 3,
  ...overrides,
});

const ACTOR: ActorRef = { type: 'user', id: 'u' };
const period = (
  locationId: string,
  start: string,
  end: string,
  overrides: Partial<PerformanceCounts> = {},
): PerformancePeriod => ({
  id: `${locationId}-${end}` as PerformancePeriodId,
  brandId: 'b' as BrandId,
  locationId: locationId as LocationId,
  periodStart: start,
  periodEnd: end,
  counts: counts(overrides),
  source: 'csv',
  fileSha256: null,
  recordedBy: ACTOR,
  createdAt: NOW,
  updatedAt: NOW,
});

describe('periods', () => {
  it('counts days between dates', () => {
    expect(daysBetween('2026-09-20', '2026-12-18')).toBe(89);
    expect(daysBetween('2026-12-01', '2026-12-01')).toBe(0);
  });

  it('accepts a quarter-long period up to today and refuses the rest', () => {
    expect(validatePeriod('2026-09-20', '2026-12-04', NOW)).toEqual({
      ok: true,
      value: { periodStart: '2026-09-20', periodEnd: '2026-12-04' },
    });
    expect(validatePeriod('2026-12-04', '2026-12-04', NOW).ok).toBe(true);
    expect(messageOf(validatePeriod('2026-9-20', '2026-12-04', NOW))).toContain('periodStart');
    expect(messageOf(validatePeriod('2026-12-01', '2026-02-30', NOW))).toContain('periodEnd');
    expect(messageOf(validatePeriod('2026-12-01', '2026-12-05', NOW))).toContain('future');
    expect(messageOf(validatePeriod('2026-12-03', '2026-12-01', NOW))).toContain('after');
    expect(messageOf(validatePeriod('2026-08-01', '2026-12-04', NOW))).toContain('100 days');
    expect(validatePeriod('2026-08-27', '2026-12-04', NOW).ok).toBe(true);
    expect(messageOf(validatePeriod('2020-01-01', '2020-01-31', NOW))).toContain(
      String(MAX_PERFORMANCE_AGE_DAYS),
    );
  });
});

describe('validatePerformance', () => {
  it('lists the sources, of which people record manual and csv', () => {
    expect(PERFORMANCE_SOURCES).toEqual(['csv', 'manual', 'gbp_api']);
    expect(RECORDABLE_PERFORMANCE_SOURCES).toEqual(['csv', 'manual']);
  });

  it('accepts nine whole numbers for a period, manual by default', () => {
    const input = { periodStart: '2026-11-01', periodEnd: '2026-11-30', counts: counts() };
    expect(validatePerformance(input, NOW)).toEqual({
      ok: true,
      value: {
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
        counts: counts(),
        source: 'manual',
      },
    });
    expect(validatePerformance({ ...input, source: 'csv' }, NOW).ok).toBe(true);
  });

  it.each([
    ['a negative figure', { calls: -1 }],
    ['a decimal', { calls: 1.5 }],
    ['a figure past a billion', { directions: MAX_PERFORMANCE_COUNT + 1 }],
    ['not a number', { messages: Number.NaN }],
  ])('refuses %s', (_, overrides) => {
    expect(
      validatePerformance(
        { periodStart: '2026-11-01', periodEnd: '2026-11-30', counts: counts(overrides) },
        NOW,
      ).ok,
    ).toBe(false);
  });

  it('refuses the API connector as a source for a person', () => {
    expect(
      messageOf(
        validatePerformance(
          {
            periodStart: '2026-11-01',
            periodEnd: '2026-11-30',
            counts: counts(),
            source: 'gbp_api',
          },
          NOW,
        ),
      ),
    ).toContain('manual or csv');
  });

  it('refuses a figure that is missing', () => {
    const { calls: _calls, ...rest } = counts();
    expect(
      validatePerformance(
        {
          periodStart: '2026-11-01',
          periodEnd: '2026-11-30',
          counts: rest as unknown as PerformanceCounts,
        },
        NOW,
      ).ok,
    ).toBe(false);
  });

  it('accepts exactly the whole numbers in range', () => {
    fc.assert(
      fc.property(fc.integer({ min: -5, max: MAX_PERFORMANCE_COUNT + 5 }), (n) => {
        expect(isCount(n)).toBe(n >= 0 && n <= MAX_PERFORMANCE_COUNT);
      }),
    );
  });
});

describe('figures and comparison', () => {
  it('sums the four view columns into profile views', () => {
    expect(profileViews(counts())).toBe(25);
    expect(headline(counts())).toEqual({
      profileViews: 25,
      calls: 4,
      directions: 6,
      websiteClicks: 3,
      bookings: 0,
    });
    expect(COUNT_KEYS).toHaveLength(9);
  });

  it('compares each listing’s latest period with the one before it', () => {
    const periods = [
      period('a', '2026-11-01', '2026-11-30', { calls: 8 }),
      period('b', '2026-11-01', '2026-11-30'),
      period('a', '2026-10-01', '2026-10-31', { calls: 4, bookings: 0, searchMobile: 0 }),
      period('a', '2026-09-01', '2026-09-30', { calls: 100 }),
    ];
    const [a, b] = comparePerformance(periods);
    expect(a?.locationId).toBe('a');
    expect(a?.previous?.periodEnd).toBe('2026-10-31');
    expect(a?.figures?.calls).toEqual({ current: 8, previous: 4, change: 4, changePercent: 100 });
    expect(a?.figures?.profileViews).toEqual({
      current: 25,
      previous: 15,
      change: 10,
      changePercent: 67,
    });
    // A figure that was 0 has no percentage.
    expect(a?.figures?.bookings).toEqual({
      current: 0,
      previous: 0,
      change: 0,
      changePercent: null,
    });
    expect(b).toMatchObject({ locationId: 'b', previous: null, figures: null });
    expect(comparePerformance([])).toEqual([]);
  });

  it('does not compare periods of very different lengths: a week against a quarter', () => {
    const [comparison] = comparePerformance([
      period('a', '2026-12-21', '2026-12-27', { calls: 15 }),
      period('a', '2026-09-20', '2026-12-18', { calls: 179 }),
    ]);
    // The previous period is still named, so the Console can say why there is no comparison.
    expect(comparison?.previous?.periodEnd).toBe('2026-12-18');
    expect(comparison?.figures).toBeNull();
  });

  it('compares a week with a week and a month with a month', () => {
    const [weeks] = comparePerformance([
      period('a', '2026-12-21', '2026-12-27', { calls: 15 }),
      period('a', '2026-12-14', '2026-12-20', { calls: 12 }),
    ]);
    expect(weeks?.figures?.calls.change).toBe(3);
    const [months] = comparePerformance([
      period('a', '2026-12-01', '2026-12-31', { calls: 40 }),
      period('a', '2026-11-01', '2026-11-30', { calls: 36 }),
    ]);
    expect(months?.figures?.calls.change).toBe(4);
  });

  it('allows the longer period to be up to 15% longer than the shorter', () => {
    expect(COMPARABLE_LENGTH_RATIO).toBe(1.15);
    const days = (n: number) => ({
      periodStart: '2026-01-01',
      periodEnd: `2026-01-${String(n).padStart(2, '0')}`,
    });
    expect(comparableLengths(days(20), days(23))).toBe(true); // 23 <= 23
    expect(comparableLengths(days(23), days(20))).toBe(true);
    expect(comparableLengths(days(20), days(24))).toBe(false); // 24 > 23
    expect(comparableLengths(days(7), days(7))).toBe(true);
  });

  it('is overdue one period plus ten days after the newest one ends, never under 17', () => {
    expect(DEFAULT_STALE_AFTER_DAYS).toBe(40);
    expect(MIN_STALE_AFTER_DAYS).toBe(17);
    const week = { periodStart: '2026-11-23', periodEnd: '2026-11-29' };
    const month = { periodStart: '2026-11-01', periodEnd: '2026-11-30' };
    const quarter = { periodStart: '2026-09-20', periodEnd: '2026-12-18' };
    const day = { periodStart: '2026-11-29', periodEnd: '2026-11-29' };
    expect(staleAfterDays(week)).toBe(17);
    expect(staleAfterDays(month)).toBe(40);
    expect(staleAfterDays(quarter)).toBe(100);
    expect(staleAfterDays(day)).toBe(17);
  });

  it('goes stale on the first day the next period is overdue', () => {
    const at = (day: string) => new Date(`${day}T03:00:00.000Z`);
    const month = { periodStart: '2026-11-01', periodEnd: '2026-11-30' };
    const week = { periodStart: '2026-11-23', periodEnd: '2026-11-29' };
    expect(isStale(month, at('2027-01-09'))).toBe(false); // 40 days after it ended
    expect(isStale(month, at('2027-01-10'))).toBe(true); // 41
    expect(isStale(week, at('2026-12-16'))).toBe(false); // 17
    expect(isStale(week, at('2026-12-17'))).toBe(true); // 18
    expect(isStale(week, at('2026-11-29'))).toBe(false); // the day it ended
  });
});
