import { Secret } from '@agency-os/config';
import { ManualClock } from '@agency-os/testing';
import { describe, expect, it } from 'vitest';
import { createMetaInstagramPostFinder, MAX_PAGES } from './meta-instagram-post.js';

interface Reply {
  readonly status?: number;
  readonly body?: unknown;
}

/** A Graph API that answers from a list, in order, and remembers what it was asked. */
function meta(...replies: Reply[]) {
  const calls: { url: URL; headers: Record<string, string> }[] = [];
  const fake: typeof fetch = (input, init = {}) => {
    const address = input instanceof Request ? input.url : input.toString();
    calls.push({ url: new URL(address), headers: init.headers as Record<string, string> });
    const reply = replies.shift();
    if (reply === undefined) throw new Error(`Unexpected call to ${address}`);
    return Promise.resolve(
      new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 }),
    );
  };
  const clock = new ManualClock('2027-01-02T00:00:00.000Z');
  return { calls, finder: createMetaInstagramPostFinder({ fetch: fake, clock }) };
}

const CODE = 'DhjFkxNDylL';
const TOKEN = 'page-token';
const target = { channel: 'instagram', externalId: '100', token: new Secret(TOKEN) } as const;
const wanted = { shortcode: CODE, account: 'someone' };
const link = (code: string) => `https://www.instagram.com/p/${code}/`;
const item = (over: object = {}) => ({
  media_type: 'IMAGE',
  media_url: 'https://scontent.cdninstagram.com/1.jpg',
  permalink: link('OTHER'),
  timestamp: '2026-12-30T10:00:00+0000',
  ...over,
});
const page = (data: object[], after?: string): Reply => ({
  body: {
    business_discovery: {
      media: { data, ...(after !== undefined && { paging: { cursors: { after } } }) },
      id: '1',
    },
  },
});
const fieldsOf = (url: URL | undefined) => url?.searchParams.get('fields') ?? '';

describe('finding a post through Business Discovery', () => {
  it('matches it by its code and gives every slide, with the token out of the address', async () => {
    const { calls, finder } = meta(
      page([
        item(),
        item({
          permalink: link(CODE),
          media_type: 'CAROUSEL_ALBUM',
          caption: ' เทรนด์\u0000เล็บ ',
          like_count: 11195,
          comments_count: 41,
          timestamp: '2026-12-29T21:54:00+0000',
          children: {
            data: [
              { media_type: 'IMAGE', media_url: 'https://a.cdninstagram.com/1.jpg' },
              {
                media_type: 'VIDEO',
                media_url: 'https://a.cdninstagram.com/2.mp4',
                thumbnail_url: 'https://a.cdninstagram.com/2.jpg',
              },
              { media_type: 'IMAGE' },
              { media_type: 'IMAGE', media_url: 'http://a.cdninstagram.com/3.jpg' },
            ],
          },
        }),
      ]),
    );
    expect(await finder.find(target, wanted)).toEqual({
      ok: true,
      value: {
        permalink: link(CODE),
        kind: 'carousel',
        caption: 'เทรนด์เล็บ',
        likes: 11195,
        comments: 41,
        postedAt: new Date('2026-12-29T21:54:00Z'),
        pictures: [
          { url: 'https://a.cdninstagram.com/1.jpg', of: 'image' },
          { url: 'https://a.cdninstagram.com/2.jpg', of: 'video' },
        ],
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url.pathname).toMatch(/\/100$/);
    expect(fieldsOf(calls[0]?.url)).toContain('business_discovery.username(someone)');
    expect(calls[0]?.url.href).not.toContain(TOKEN);
    expect(calls[0]?.headers).toEqual({ authorization: `Bearer ${TOKEN}` });
  });

  it.each([
    [
      {
        media_type: 'VIDEO',
        media_product_type: 'REELS',
        thumbnail_url: 'https://a.fbcdn.net/c.jpg',
      },
      'reel',
      1,
    ],
    [{ media_type: 'VIDEO' }, 'video', 0],
    [{ media_type: 'IMAGE', like_count: -1 }, 'image', 1],
  ])('knows what it is, and leaves unknown numbers empty: %o', async (over, kind, pictures) => {
    const { finder } = meta(page([item({ permalink: link(CODE), ...over })]));
    const found = await finder.find(target, wanted);
    expect(found).toMatchObject({ value: { kind, caption: null, likes: null, comments: null } });
    expect(found.ok && found.value?.pictures).toHaveLength(pictures);
  });

  it('goes on to the next page, and stops at posts older than the code', async () => {
    const { calls, finder } = meta(
      page([item()], 'NEXT=='),
      page([item({ timestamp: '2026-12-01T00:00:00+0000' })], 'MORE'),
    );
    expect(await finder.find(target, wanted)).toEqual({ ok: true, value: undefined });
    expect(calls).toHaveLength(2);
    expect(fieldsOf(calls[1]?.url)).toContain('.after(NEXT==)');
  });

  it('ends at the last page, an empty account, a strange cursor and the page limit', async () => {
    for (const reply of [
      page([item()]),
      page([], 'NEXT'),
      page([item()], 'x){id}'),
      { body: { business_discovery: { id: '1' } } },
    ]) {
      const { calls, finder } = meta(reply);
      expect(await finder.find(target, wanted)).toEqual({ ok: true, value: undefined });
      expect(calls).toHaveLength(1);
    }
    const endless = meta(...Array.from({ length: MAX_PAGES + 1 }, () => page([item()], 'NEXT')));
    expect(await endless.finder.find(target, wanted)).toEqual({ ok: true, value: undefined });
    expect(endless.calls).toHaveLength(MAX_PAGES);
  });

  it('skips a post whose time cannot be read', async () => {
    const { finder } = meta(page([item({ permalink: link(CODE), timestamp: 'soon' })]));
    expect(await finder.find(target, wanted)).toEqual({ ok: true, value: undefined });
  });

  it('says why Meta gave nothing', async () => {
    for (const [reply, error] of [
      [{ status: 400, body: { error: { code: 190 } } }, 'token_refused'],
      [{ status: 400, body: { error: { code: 110 } } }, 'rejected'],
      [{ body: { business_discovery: 'x' } }, 'unreachable'],
    ] as const) {
      expect(await meta(reply).finder.find(target, wanted)).toMatchObject({
        ok: false,
        error: { error },
      });
    }
  });
});
