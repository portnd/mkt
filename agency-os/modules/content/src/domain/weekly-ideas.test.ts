import { describe, expect, it } from 'vitest';
import { WEEKLY_IDEAS_OFF, weeklyIdeasDue, type WeeklyIdeas } from './weekly-ideas.js';

const on = (lastOrderedAt: string | null): WeeklyIdeas => ({
  enabled: true,
  changedBy: 'u1',
  changedAt: new Date('2026-12-01T00:00:00Z'),
  lastOrderedAt: lastOrderedAt === null ? null : new Date(lastOrderedAt),
});

/** Monday 4 January 2027, 08:00 in Bangkok. */
const MONDAY = new Date('2027-01-04T01:00:00Z');

describe('weeklyIdeasDue', () => {
  it('is never due while off, whatever was ordered', () => {
    expect(weeklyIdeasDue(WEEKLY_IDEAS_OFF, MONDAY)).toBe(false);
    expect(weeklyIdeasDue({ ...on(null), enabled: false }, MONDAY)).toBe(false);
  });

  it('is due when on and never ordered', () => {
    expect(weeklyIdeasDue(on(null), MONDAY)).toBe(true);
  });

  it('is due once the last order is from an earlier week', () => {
    expect(weeklyIdeasDue(on('2026-12-28T01:00:00Z'), MONDAY)).toBe(true);
  });

  it('is not due again within the same Bangkok week', () => {
    expect(weeklyIdeasDue(on('2027-01-04T01:00:00Z'), new Date('2027-01-04T05:00:00Z'))).toBe(
      false,
    );
    expect(weeklyIdeasDue(on('2027-01-04T01:00:00Z'), new Date('2027-01-10T16:59:00Z'))).toBe(
      false,
    );
  });

  it('starts the week at Monday 00:00 in Bangkok, which is Sunday 17:00 UTC', () => {
    // Sunday 23:59 in Bangkok still belongs to the week before.
    expect(weeklyIdeasDue(on('2027-01-03T16:59:00Z'), MONDAY)).toBe(true);
    expect(weeklyIdeasDue(on('2027-01-03T17:00:00Z'), MONDAY)).toBe(false);
    // The new week is due from its first minute.
    expect(weeklyIdeasDue(on('2027-01-03T16:59:00Z'), new Date('2027-01-10T17:00:00Z'))).toBe(true);
  });

  it('follows the ISO week across a year end', () => {
    // Thursday 31 December 2026 and Monday 4 January 2027 are different weeks.
    expect(weeklyIdeasDue(on('2026-12-31T01:00:00Z'), MONDAY)).toBe(true);
    expect(weeklyIdeasDue(on('2026-12-29T01:00:00Z'), new Date('2027-01-02T01:00:00Z'))).toBe(
      false,
    );
  });
});
