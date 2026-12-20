import { describe, expect, it } from 'vitest';
import { isUsername } from './username';

describe('isUsername', () => {
  it.each(['somchai', 'abc', 'a.b_c-d', '9lives', 'faculty-admin', 'x'.repeat(32)])(
    'accepts %j',
    (value) => {
      expect(isUsername(value)).toBe(true);
    },
  );

  it.each([
    '',
    'ab',
    'x'.repeat(33),
    'Somchai',
    'som chai',
    'somchai@je-solar.co.th',
    '-somchai',
    '.somchai',
    'somchai_',
    'สมชาย',
    'som/chai',
    "som'chai",
    'som\tchai',
  ])('refuses %j', (value) => {
    expect(isUsername(value)).toBe(false);
  });

  it('answers a very long input at once', () => {
    const started = Date.now();
    expect(isUsername('a'.repeat(1_000_000))).toBe(false);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
