import { describe, expect, it } from 'vitest';
import {
  canMoveLink,
  extractLinks,
  INSPIRATION_STATUSES,
  MAX_LEARNED_SUMMARY_CHARS,
  MAX_NOTE_CHARS,
  mayOpen,
  normalizeLink,
  platformOf,
  validateLearning,
  validateNote,
  withInstagramAccount,
} from './inspiration.js';

const ok = (raw: string) => {
  const result = normalizeLink(raw);
  if (!result.ok) throw result.error;
  return result.value;
};

describe('normalizeLink', () => {
  it('keeps one https address and says where it points', () => {
    expect(ok('https://www.instagram.com/reel/Cabc123/?igsh=xyz#top')).toEqual({
      url: 'https://www.instagram.com/reel/Cabc123/?igsh=xyz',
      urlKey: 'instagram.com/reel/cabc123',
      host: 'www.instagram.com',
      platform: 'instagram',
    });
  });

  it('treats the same post shared twice as one key', () => {
    const keys = [
      'https://instagram.com/p/AbC/',
      'https://www.instagram.com/p/AbC?utm_source=ig_web_copy_link',
      'https://m.instagram.com/p/AbC/?igsh=1&foo=2',
    ].map((raw) => ok(raw).urlKey);
    expect(new Set(keys).size).toBe(1);
  });

  it('keeps the parameters that name the page, in a fixed order, and drops tracking ones', () => {
    expect(ok('https://youtube.com/watch?v=Q1&si=track&t=10').urlKey).toBe(
      'youtube.com/watch?t=10&v=q1',
    );
    expect(ok('https://example.com/a/?utm_medium=x&b=2&a=1').urlKey).toBe('example.com/a?a=1&b=2');
  });

  it.each([
    ['http://instagram.com/p/1', 'not https'],
    ['https://user:pw@instagram.com/p/1', 'has credentials'],
    ['https://localhost/admin', 'no dot in the host'],
    ['https://192.168.0.1/x', 'an address, not a name'],
    ['https://[::1]/x', 'an IPv6 address'],
    ['instagram.com/p/1', 'no scheme'],
    ['https://a.com/x y', 'whitespace'],
    ['', 'empty'],
  ])('refuses %s (%s)', (raw) => {
    expect(normalizeLink(raw)).toMatchObject({ ok: false, error: { details: { field: 'url' } } });
  });
});

describe('platformOf', () => {
  it.each([
    ['www.instagram.com', 'instagram'],
    ['vm.tiktok.com', 'tiktok'],
    ['fb.watch', 'facebook'],
    ['youtu.be', 'youtube'],
    ['pin.it', 'pinterest'],
    ['www.lemon8-app.com', 'lemon8'],
    ['notinstagram.com', 'web'],
    ['instagram.com.evil.example', 'web'],
  ])('%s is %s', (host, platform) => {
    expect(platformOf(host)).toBe(platform);
  });
});

describe('extractLinks', () => {
  const words = (text: string) => extractLinks(text).map((link) => [link.url, link.words]);

  it('finds each address once, in order, without the punctuation around it', () => {
    const text = `สรุปให้ค่ะ
1. https://www.instagram.com/p/AAA/ (เล็บชมพู)
2) https://vm.tiktok.com/ZS1/, อันนี้สวย
https://www.instagram.com/p/AAA/ ซ้ำ
http://not-https.example/x`;
    expect(words(text)).toEqual([
      ['https://www.instagram.com/p/AAA/', 'เล็บชมพู'],
      ['https://vm.tiktok.com/ZS1/', 'อันนี้สวย'],
    ]);
  });

  it('keeps a paragraph with the one address it is about, wherever the address stands', () => {
    const text = `นี่คือโพสต์ที่แกมเซฟไว้ 2 โพสต์

**1. เล็บนู้ดขอบทอง** จาก @some.shop
โทนนู้ดอมชมพู ทรงอัลมอนด์
ลิงก์: https://www.instagram.com/p/BBB/?igsh=1

- [Chrome red](https://www.instagram.com/reel/CCC/) — แดงโครม ถ่ายใกล้ แสงแข็ง`;
    expect(words(text)).toEqual([
      ['https://www.instagram.com/some.shop/p/BBB/', 'เล็บนู้ดขอบทอง จาก โทนนู้ดอมชมพู ทรงอัลมอนด์'],
      ['https://www.instagram.com/reel/CCC/', 'Chrome red — แดงโครม ถ่ายใกล้ แสงแข็ง'],
    ]);
  });

  it('gives an address in a list its own line and the lines under it', () => {
    const text = `รายการ
https://a.example/1
สีแดง
ทรงสั้น
https://a.example/2 https://a.example/3 ลายจุด`;
    expect(words(text)).toEqual([
      ['https://a.example/1', 'สีแดง ทรงสั้น'],
      ['https://a.example/2', 'ลายจุด'],
      ['https://a.example/3', 'ลายจุด'],
    ]);
  });

  it('says nothing when there are no words, and cuts very long ones', () => {
    expect(words('https://a.example/1\nhttps://a.example/2')).toEqual([
      ['https://a.example/1', undefined],
      ['https://a.example/2', undefined],
    ]);
    const [long] = extractLinks(`https://a.example/1 ${'ก'.repeat(900)}`);
    expect(Array.from(long?.words ?? '')).toHaveLength(MAX_NOTE_CHARS);
  });

  it('finds nothing in text without addresses', () => {
    expect(extractLinks('ไม่มีลิงก์ https:// หรือ www.example.com')).toEqual([]);
  });
});

describe('an Instagram post with its account', () => {
  const POST = 'https://www.instagram.com/p/DhjFkxNDylL/';

  it('puts the account in front of the post, as Instagram writes it', () => {
    const whole = 'https://www.instagram.com/some.one_1/p/DhjFkxNDylL/';
    for (const name of ['some.one_1', ' @Some.One_1 ']) {
      expect(withInstagramAccount(`${POST}?igsh=x`, name)).toBe(whole);
    }
    expect(withInstagramAccount('https://instagram.com/other/reel/AbC_-1', 'shop')).toBe(
      'https://www.instagram.com/shop/reel/AbC_-1/',
    );
  });

  it('leaves every other address, and a name that is none, alone', () => {
    for (const [url, name] of [
      [POST, undefined],
      [POST, 'ร้านเล็บ'],
      [POST, 'a/../b'],
      ['https://www.instagram.com/shop/', 'shop'],
      ['https://www.tiktok.com/p/AAA/', 'shop'],
      ['https://instagram.com.evil.test/p/AAA/', 'shop'],
      ['not an address', 'shop'],
    ] as const) {
      expect(withInstagramAccount(url, name)).toBe(url);
    }
  });

  it('is the same link with and without the account', () => {
    expect(ok('https://www.instagram.com/shop/p/DhjFkxNDylL/').urlKey).toBe(ok(POST).urlKey);
    expect(ok('https://www.instagram.com/shop/').urlKey).toBe('instagram.com/shop');
  });

  it('takes the one account a paste names with the link', () => {
    const [link] = extractLinks(`${POST} ของ @shop.nails ชอบสี`);
    expect(link?.url).toBe('https://www.instagram.com/shop.nails/p/DhjFkxNDylL/');
    expect(link?.words).not.toContain('shop');
    expect(extractLinks(`${POST} @one @two`)[0]?.url).toBe(POST);
    expect(extractLinks(`${POST} mail me@shop.com`)[0]?.url).toBe(POST);
  });
});

describe('mayOpen', () => {
  it('keeps Claude off the platforms that forbid automated reading', () => {
    expect(mayOpen('instagram')).toBe(false);
    expect(mayOpen('facebook')).toBe(false);
    expect(mayOpen('tiktok')).toBe(true);
    expect(mayOpen('web')).toBe(true);
  });
});

describe('validateNote', () => {
  it('is one line, or null when empty', () => {
    expect(validateNote('  ชอบสีนู้ด\n  ทรงอัลมอนด์  ')).toEqual({
      ok: true,
      value: 'ชอบสีนู้ด ทรงอัลมอนด์',
    });
    expect(validateNote(undefined)).toEqual({ ok: true, value: null });
    expect(validateNote(' \n ')).toEqual({ ok: true, value: null });
  });

  it('refuses a note over the limit, counting characters not bytes', () => {
    expect(validateNote('ก'.repeat(MAX_NOTE_CHARS)).ok).toBe(true);
    expect(validateNote('ก'.repeat(MAX_NOTE_CHARS + 1))).toMatchObject({
      ok: false,
      error: { details: { field: 'note' } },
    });
  });
});

describe('validateLearning', () => {
  it('needs a summary and a takeaway, each bounded', () => {
    expect(validateLearning({ summary: ' รีลเล็บมินิมอล ', takeaway: 'ใช้โทนนู้ด' })).toEqual({
      ok: true,
      value: { summary: 'รีลเล็บมินิมอล', takeaway: 'ใช้โทนนู้ด' },
    });
    expect(validateLearning({ summary: '', takeaway: 'x' })).toMatchObject({
      ok: false,
      error: { details: { field: 'summary' } },
    });
    expect(
      validateLearning({ summary: 'x'.repeat(MAX_LEARNED_SUMMARY_CHARS + 1), takeaway: 'x' }).ok,
    ).toBe(false);
    expect(validateLearning({ summary: 'x', takeaway: ' ' })).toMatchObject({
      ok: false,
      error: { details: { field: 'takeaway' } },
    });
  });
});

describe('canMoveLink', () => {
  it('lets a link be learned, learned again, dismissed, restored or retried', () => {
    expect(canMoveLink('new', 'learned')).toBe(true);
    expect(canMoveLink('new', 'unreadable')).toBe(true);
    expect(canMoveLink('unreadable', 'new')).toBe(true);
    expect(canMoveLink('dismissed', 'new')).toBe(true);
    expect(canMoveLink('learned', 'dismissed')).toBe(true);
    expect(canMoveLink('learned', 'learned')).toBe(true);
  });

  it('refuses the moves that would lose what was learned or skip a step', () => {
    expect(canMoveLink('learned', 'new')).toBe(false);
    expect(canMoveLink('dismissed', 'learned')).toBe(false);
    for (const status of INSPIRATION_STATUSES) {
      expect(canMoveLink(status, status)).toBe(status === 'learned');
    }
  });
});
