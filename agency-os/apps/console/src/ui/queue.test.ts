import { describe, expect, it } from 'vitest';
import {
  APPROVED,
  APPROVED_LAST,
  isTeamDecision,
  nextAfter,
  queueOf,
  TEAM_DECIDED,
  TEAM_DECIDED_LAST,
} from './queue';

const waiting = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
const href = (id: string) => `/p/${id}`;

describe('queueOf', () => {
  it('places a piece among those waiting, with the pieces either side', () => {
    expect(queueOf(waiting, 'b', href)).toEqual({
      position: 2,
      total: 3,
      previous: '/p/a',
      next: '/p/c',
    });
  });

  it('has nothing before the first or after the last', () => {
    expect(queueOf(waiting, 'a', href)).toEqual({ position: 1, total: 3, next: '/p/b' });
    expect(queueOf(waiting, 'c', href)).toEqual({ position: 3, total: 3, previous: '/p/b' });
  });

  it('is nothing once the piece no longer waits', () => {
    expect(queueOf(waiting, 'z', href)).toBeUndefined();
    expect(queueOf([], 'a', href)).toBeUndefined();
  });
});

describe('nextAfter', () => {
  const waiting = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  it('goes on to the piece after, or back to the first from the last', () => {
    expect(nextAfter(waiting, 'a')).toBe('b');
    expect(nextAfter(waiting, 'b')).toBe('c');
    expect(nextAfter(waiting, 'c')).toBe('a');
    expect(nextAfter(waiting, 'gone')).toBe('a');
    expect(nextAfter([{ id: 'a' }], 'a')).toBeUndefined();
  });
});

describe('what the team and the client are told after deciding', () => {
  it('knows the three team decisions and nothing else, even words that sit on Object', () => {
    for (const decision of ['pass_to_client', 'approve', 'request_changes']) {
      expect(isTeamDecision(decision)).toBe(true);
    }
    for (const other of ['', 'reject', 'toString', 'constructor', '__proto__', undefined, 7]) {
      expect(isTeamDecision(other)).toBe(false);
    }
  });

  it('has words for each decision, with the next piece and with none left', () => {
    for (const decision of Object.keys(TEAM_DECIDED) as (keyof typeof TEAM_DECIDED)[]) {
      expect(TEAM_DECIDED[decision]).toContain('ชิ้นถัดไป');
      expect(TEAM_DECIDED_LAST[decision]).toContain('ไม่มีชิ้นอื่น');
    }
    expect(APPROVED).toContain('ชิ้นถัดไป');
    expect(APPROVED_LAST).toContain('ไม่มีชิ้นอื่น');
  });
});
