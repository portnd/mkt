import { describe, expect, it } from 'vitest';
import {
  channelWeekOf,
  countOf,
  excerptOf,
  MAX_CHANNEL_COUNT,
  MAX_EXCERPT_CHARS,
  totalsDue,
  weekBefore,
  type ChannelWeek,
} from './channel-results.js';

const week = (date: string): ChannelWeek => {
  const found = channelWeekOf(date);
  if (!found.ok) throw found.error;
  return found.value;
};

describe('channel weeks', () => {
  it('run from Monday 00:00 to the next, Bangkok time', () => {
    const expected = {
      startDate: '2026-12-21',
      endDate: '2026-12-27',
      start: new Date('2026-12-20T17:00:00Z'),
      end: new Date('2026-12-27T17:00:00Z'),
    };
    for (const date of ['2026-12-21', '2026-12-24', '2026-12-27']) {
      expect(week(date)).toEqual(expected);
    }
    expect(channelWeekOf('2026-13-01')).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
  });

  it('step back, also over a new year', () => {
    expect(weekBefore(week('2027-01-04')).startDate).toBe('2026-12-28');
    expect(weekBefore(week('2027-01-04'), 3)).toEqual(week('2026-12-14'));
  });
});

describe('totalsDue', () => {
  const shown = week('2026-12-21');
  const end = shown.end.getTime();
  const HOUR = 3_600_000;
  const at = (hours: number) => new Date(end + hours * HOUR);

  it('waits for the week to end, then reads it', () => {
    expect(totalsDue(shown, undefined, at(-1))).toBe(false);
    expect(totalsDue(shown, undefined, at(0))).toBe(true);
    // Read while it ran (its followers): the totals are still to come.
    expect(totalsDue(shown, at(-1), at(0))).toBe(true);
  });

  it('reads it again once a day until it settles after three days', () => {
    expect(totalsDue(shown, at(1), at(20))).toBe(false);
    expect(totalsDue(shown, at(1), at(21))).toBe(true);
    expect(totalsDue(shown, at(71), at(91))).toBe(true);
    expect(totalsDue(shown, at(72), at(500))).toBe(false);
  });
});

describe('excerptOf', () => {
  it('puts the words on one line, and is null when there are none', () => {
    expect(excerptOf('  สีใหม่\n\nมาแล้ว  ')).toBe('สีใหม่ มาแล้ว');
    expect(excerptOf(' \n ')).toBeNull();
    expect(excerptOf(undefined)).toBeNull();
  });

  it('cuts long words on a whole character', () => {
    expect(excerptOf('ก'.repeat(MAX_EXCERPT_CHARS))).toBe('ก'.repeat(MAX_EXCERPT_CHARS));
    const cut = excerptOf('💅'.repeat(MAX_EXCERPT_CHARS + 1)) ?? '';
    expect(cut).toBe(`${'💅'.repeat(MAX_EXCERPT_CHARS - 1)}…`);
    expect(excerptOf(`${'a'.repeat(MAX_EXCERPT_CHARS - 2)} bcd`)).toBe(
      `${'a'.repeat(MAX_EXCERPT_CHARS - 2)}…`,
    );
  });
});

describe('countOf', () => {
  it('keeps whole numbers and never makes up a 0', () => {
    expect([0, 10.6, MAX_CHANNEL_COUNT].map(countOf)).toEqual([0, 11, MAX_CHANNEL_COUNT]);
    for (const value of [null, undefined, Number.NaN, Infinity, -1, MAX_CHANNEL_COUNT + 1]) {
      expect(countOf(value)).toBeNull();
    }
  });
});
