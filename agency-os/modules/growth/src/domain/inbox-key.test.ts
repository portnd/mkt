import { describe, expect, it } from 'vitest';
import {
  checkKeyLabel,
  encodeInspirationKey,
  hashInspirationKey,
  INSPIRATION_KEY_BYTES,
  MAX_KEY_LABEL_CHARS,
  parseInspirationKey,
} from './inbox-key.js';

const bytes = (fill: number) => new Uint8Array(INSPIRATION_KEY_BYTES).fill(fill);

describe('inspiration keys', () => {
  it('encodes 32 bytes as ik_ and 43 url-safe characters, and parses it back', () => {
    const key = encodeInspirationKey(bytes(251));
    expect(key).toMatch(/^ik_[A-Za-z0-9_-]{43}$/);
    expect(parseInspirationKey(key)).toEqual({ ok: true, value: key });
    expect(encodeInspirationKey(bytes(1))).not.toBe(encodeInspirationKey(bytes(2)));
  });

  it('refuses any other number of bytes', () => {
    expect(() => encodeInspirationKey(new Uint8Array(16))).toThrow(RangeError);
  });

  it.each([
    ['', 'empty'],
    ['ik_short', 'too short'],
    [`ik_${'a'.repeat(44)}`, 'too long'],
    [`ak_${'a'.repeat(43)}`, 'another prefix'],
    [`ik_${'a'.repeat(42)}!`, 'a character outside base64url'],
    [`ik_${'a'.repeat(43)}\n`, 'a trailing newline'],
  ])('answers %j (%s) as an unknown key', (raw) => {
    expect(parseInspirationKey(raw)).toMatchObject({
      ok: false,
      error: { code: 'UNAUTHENTICATED', message: 'Unknown inspiration key' },
    });
  });

  it('hashes to lower-case hex of 64 characters, the same each time', () => {
    const key = encodeInspirationKey(bytes(7));
    expect(hashInspirationKey(key)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInspirationKey(key)).toBe(hashInspirationKey(key));
    expect(hashInspirationKey(key)).not.toBe(hashInspirationKey(encodeInspirationKey(bytes(8))));
  });
});

describe('checkKeyLabel', () => {
  it('keeps one tidy line', () => {
    expect(checkKeyLabel('  Grok   Bot ของแกม ')).toEqual({ ok: true, value: 'Grok Bot ของแกม' });
  });

  it.each([
    ['', 'empty'],
    ['   ', 'blank'],
    ['ก'.repeat(MAX_KEY_LABEL_CHARS + 1), 'too long'],
    ['a\u0007b', 'a control character'],
  ])('refuses %j (%s)', (raw) => {
    expect(checkKeyLabel(raw)).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED', details: { field: 'label' } },
    });
  });

  it('counts characters, not bytes', () => {
    expect(checkKeyLabel('ก'.repeat(MAX_KEY_LABEL_CHARS)).ok).toBe(true);
  });
});
