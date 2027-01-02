import { describe, expect, it } from 'vitest';
import { instagramCode, notPostedBefore, postToFind } from './instagram-post.js';

const CODE = 'DhjFkxNDylL';
const POST = `https://www.instagram.com/p/${CODE}/`;

describe('instagramCode', () => {
  it('finds the code, and the account when the address names it', () => {
    const only = { shortcode: CODE, account: undefined };
    const named = { shortcode: CODE, account: 'some.one' };
    for (const [url, found] of [
      [POST, only],
      [`${POST}?igsh=abc`, only],
      [`https://instagram.com/reel/${CODE}`, only],
      [`https://m.instagram.com/tv/${CODE}/`, only],
      [`https://www.instagram.com/Some.One/reel/${CODE}/`, named],
    ] as const) {
      expect(instagramCode(url)).toEqual(found);
    }
  });

  it('finds none in anything else', () => {
    for (const url of [
      'nonsense',
      `http://www.instagram.com/p/${CODE}/`,
      `https://instagram.com.evil.test/p/${CODE}/`,
      `https://evil.test/p/${CODE}/`,
      'https://www.instagram.com/facultynails/',
      'https://www.instagram.com/stories/a/123456/',
      `https://www.instagram.com/p/${CODE}/extra`,
    ]) {
      expect(instagramCode(url)).toBeUndefined();
    }
  });
});

describe('postToFind', () => {
  it('takes the account given before the one in the address', () => {
    expect(postToFind(POST, ' @Some.One ')).toEqual({
      ok: true,
      value: { shortcode: CODE, account: 'some.one' },
    });
    const named = `https://www.instagram.com/first/p/${CODE}/`;
    expect(postToFind(named, undefined)).toMatchObject({ value: { account: 'first' } });
    expect(postToFind(named, 'second')).toMatchObject({ value: { account: 'second' } });
  });

  it('refuses what could not be looked for, or could change the question to Meta', () => {
    expect(postToFind('https://example.com/p/AAAAA/', 'a')).toMatchObject({
      ok: false,
      error: { details: { field: 'url' } },
    });
    for (const account of [undefined, '', 'ร้านเล็บ', 'a){id}', 'a b', 'a'.repeat(31)]) {
      expect(postToFind(POST, account)).toMatchObject({
        ok: false,
        error: { code: 'VALIDATION_FAILED', details: { field: 'account' } },
      });
    }
  });
});

describe('notPostedBefore', () => {
  const now = new Date('2027-01-02T00:00:00Z');

  it('is a little before the real time the post went out', () => {
    const posted = new Date('2026-12-29T21:54:00Z').getTime();
    const before = notPostedBefore(CODE, now)?.getTime() ?? 0;
    expect(before).toBeLessThan(posted);
    expect(posted - before).toBeLessThan(2 * 86_400_000);
    // A private post's longer code starts with the same letters.
    expect(notPostedBefore(`${CODE}abcdefghijk`, now)?.getTime()).toBe(before);
  });

  it('says nothing for a code without a sensible moment', () => {
    expect(notPostedBefore('zzzzzzzzzzz', now)).toBeUndefined();
    expect(notPostedBefore('a b!c', now)).toBeUndefined();
    expect(notPostedBefore(CODE, new Date('2020-01-01T00:00:00Z'))).toBeUndefined();
  });
});
