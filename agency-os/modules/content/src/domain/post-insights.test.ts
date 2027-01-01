import { describe, expect, it } from 'vitest';
import {
  completeNumbers,
  INSIGHT_EVERY_MS,
  INSIGHT_FIRST_AFTER_MS,
  INSIGHT_WINDOW_MS,
  insightsDue,
  saveRate,
  validatePlatformMetrics,
} from './post-insights.js';

const sentAt = new Date('2026-12-01T03:00:00.000Z');
const after = (ms: number) => new Date(sentAt.getTime() + ms);

describe('insightsDue', () => {
  it('waits an hour for the first read', () => {
    expect(insightsDue(sentAt, null, after(INSIGHT_FIRST_AFTER_MS - 1))).toBe(false);
    expect(insightsDue(sentAt, null, after(INSIGHT_FIRST_AFTER_MS))).toBe(true);
  });

  it('reads once a day after that', () => {
    const first = after(INSIGHT_FIRST_AFTER_MS);
    expect(insightsDue(sentAt, first, new Date(first.getTime() + INSIGHT_EVERY_MS - 1))).toBe(
      false,
    );
    expect(insightsDue(sentAt, first, new Date(first.getTime() + INSIGHT_EVERY_MS))).toBe(true);
  });

  it('stops reading after the window, even for a post never read', () => {
    expect(insightsDue(sentAt, null, after(INSIGHT_WINDOW_MS))).toBe(true);
    expect(insightsDue(sentAt, null, after(INSIGHT_WINDOW_MS + 1))).toBe(false);
  });
});

describe('validatePlatformMetrics', () => {
  const valid = { reach: 120, engagements: 30, saves: 9, shares: 2 };

  it('accepts whole numbers from 0 to the limit', () => {
    expect(validatePlatformMetrics(valid)).toEqual({ ok: true, value: valid });
    expect(validatePlatformMetrics({ ...valid, reach: 1_000_000_000 }).ok).toBe(true);
  });

  it.each([
    ['saves', -1],
    ['shares', 1.5],
    ['reach', 1_000_000_001],
    ['engagements', Number.NaN],
  ] as const)('refuses %s = %s', (field, value) => {
    const answer = validatePlatformMetrics({ ...valid, [field]: value });
    expect(answer).toMatchObject({ ok: false, error: { details: { field } } });
  });
});

describe('completeNumbers', () => {
  const all = { reach: 120, engagements: 0, saves: 9, shares: 2 };

  it('is the numbers when all are known, 0 included', () => {
    expect(completeNumbers(all)).toEqual(all);
  });

  it.each(['reach', 'engagements', 'saves', 'shares'] as const)(
    'is undefined without %s',
    (name) => {
      expect(completeNumbers({ ...all, [name]: null })).toBeUndefined();
      // A number that is not known is still a valid answer.
      expect(validatePlatformMetrics({ ...all, [name]: null })).toEqual({
        ok: true,
        value: { ...all, [name]: null },
      });
    },
  );
});

describe('saveRate', () => {
  it('is saves per 100 reached, to one decimal', () => {
    expect(saveRate({ reach: 200, saves: 9 })).toBe(4.5);
    expect(saveRate({ reach: 3, saves: 1 })).toBe(33.3);
  });

  it('is null when nobody was reached', () => {
    expect(saveRate({ reach: 0, saves: 4 })).toBeNull();
  });
});
