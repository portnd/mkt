import { Secret } from '@agency-os/config';
import { describe, expect, it } from 'vitest';
import type { PostTarget } from '../application/publishing-ports.js';
import { channelWeekOf } from '../domain/channel-results.js';
import { createMetaChannelReader } from './meta-channel.js';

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
  return { calls, reader: createMetaChannelReader({ fetch: fake }) };
}

const TOKEN = 'page-token';
const target = (channel: PostTarget['channel']): PostTarget => ({
  channel,
  externalId: '100',
  token: new Secret(TOKEN),
});
const found = channelWeekOf('2026-12-21');
if (!found.ok) throw found.error;
const WEEK = found.value;
const refused = (code: number): Reply => ({ status: 400, body: { error: { code } } });
const total = (name: string, value: number) => ({ name, total_value: { value } });

describe('followers', () => {
  it('reads the count, or null when it is not given; the token stays out of the address', async () => {
    const { calls, reader } = meta({ body: { followers_count: 785 } }, { body: { id: '100' } });
    expect(await reader.followers(target('instagram'))).toEqual({ ok: true, value: 785 });
    expect(await reader.followers(target('facebook'))).toEqual({ ok: true, value: null });
    expect(calls[0]?.url.pathname).toMatch(/\/100$/);
    expect(calls[0]?.url.href).not.toContain(TOKEN);
    expect(calls[0]?.headers).toEqual({ authorization: `Bearer ${TOKEN}` });
  });

  it('says why it could not', async () => {
    const { reader } = meta(refused(190), { body: { followers_count: 'many' } });
    expect(await reader.followers(target('instagram'))).toMatchObject({
      error: { error: 'token_refused' },
    });
    expect(await reader.followers(target('instagram'))).toMatchObject({
      error: { error: 'unreachable' },
    });
  });
});

describe('Instagram totals', () => {
  it('asks for one total over the Bangkok week; what is missing is null', async () => {
    const { calls, reader } = meta({
      body: {
        data: [total('reach', 1200), total('total_interactions', 90), total('website_clicks', 0)],
      },
    });
    expect(await reader.totals(target('instagram'), WEEK)).toEqual({
      ok: true,
      value: { reach: 1200, views: null, engagements: 90, profileViews: null, linkClicks: 0 },
    });
    expect(calls[0]?.url.pathname).toMatch(/\/100\/insights$/);
    expect(Object.fromEntries(calls[0]?.url.searchParams ?? [])).toEqual({
      metric: 'reach,views,total_interactions,profile_views,website_clicks',
      period: 'day',
      metric_type: 'total_value',
      since: String(Date.parse('2026-12-20T17:00:00Z') / 1000),
      until: String(Date.parse('2026-12-27T16:59:59Z') / 1000),
    });
  });

  it('asks for each alone when Meta refuses one of the names', async () => {
    const { calls, reader } = meta(
      refused(100),
      { body: { data: [total('reach', 7)] } },
      refused(100),
      { body: { data: [total('total_interactions', 3)] } },
      { body: { data: [] } },
      { body: { data: [total('website_clicks', 1)] } },
    );
    expect(await reader.totals(target('instagram'), WEEK)).toEqual({
      ok: true,
      value: { reach: 7, views: null, engagements: 3, profileViews: null, linkClicks: 1 },
    });
    expect(calls).toHaveLength(6);
  });

  it('gives up when the account is refused, at once or on the way', async () => {
    const atOnce = meta(refused(10));
    expect(await atOnce.reader.totals(target('instagram'), WEEK)).toMatchObject({
      error: { error: 'permission_missing' },
    });
    const later = meta(refused(100), refused(4));
    expect(await later.reader.totals(target('instagram'), WEEK)).toMatchObject({
      error: { error: 'rate_limited' },
    });
  });
});

describe('Facebook totals', () => {
  it("takes the week that ends when the Page's Sunday does", async () => {
    const values = (name: string, monday: number) => ({
      name,
      values: [
        { value: 1, end_time: '2026-12-27T08:00:00+0000' },
        { value: monday, end_time: '2026-12-28T08:00:00+0000' },
        { value: 3, end_time: '2026-12-29T08:00:00+0000' },
      ],
    });
    const { calls, reader } = meta({
      body: {
        data: [
          values('page_total_media_view_unique', 500),
          values('page_media_view', 900),
          values('page_post_engagements', 40),
          {
            name: 'page_views_total',
            values: [{ value: 9, end_time: '2026-12-27T08:00:00+0000' }],
          },
        ],
      },
    });
    expect(await reader.totals(target('facebook'), WEEK)).toEqual({
      ok: true,
      value: { reach: 500, views: 900, engagements: 40, profileViews: null, linkClicks: null },
    });
    expect(Object.fromEntries(calls[0]?.url.searchParams ?? [])).toMatchObject({
      period: 'week',
      since: '2026-12-27',
      until: '2026-12-29',
    });
  });

  it('has no numbers for a Page too small for Meta to report', async () => {
    const { reader } = meta({ body: { data: [] } });
    expect(await reader.totals(target('facebook'), WEEK)).toMatchObject({
      ok: true,
      value: { reach: null, views: null },
    });
  });
});

describe('posts', () => {
  const SINCE = new Date('2026-01-01T00:00:00Z');

  it('lists Instagram media over pages by cursor, whoever posted them', async () => {
    const media = (id: string, timestamp: string, more: object = {}) => ({
      id,
      timestamp,
      ...more,
    });
    const { calls, reader } = meta(
      {
        body: {
          data: [
            media('1', '2026-12-20T03:00:00+0000', {
              caption: 'สี\nใหม่',
              media_type: 'VIDEO',
              media_product_type: 'REELS',
              permalink: 'https://www.instagram.com/reel/A/',
            }),
            media('2', '2026-12-19T03:00:00+0000', {
              media_type: 'CAROUSEL_ALBUM',
              permalink: 'http://plain.test/',
            }),
            media('3', '2026-12-18T03:00:00+0000', { media_type: 'IMAGE' }),
            media('4', 'not a time', { media_type: 'IMAGE' }),
          ],
          paging: { cursors: { after: 'CUR' }, next: 'https://graph.facebook.com/?access_token=x' },
        },
      },
      {
        body: {
          data: [
            media('5', '2026-12-17T03:00:00+0000', { media_type: 'VIDEO' }),
            media('6', '2026-12-16T03:00:00+0000'),
          ],
          // A last page still names a cursor.
          paging: { cursors: { after: 'END' } },
        },
      },
    );
    const listed = await reader.posts(target('instagram'), SINCE, 500);
    if (!listed.ok) throw new Error('expected posts');
    expect(listed.value.map((post) => [post.externalId, post.kind])).toEqual([
      ['1', 'reel'],
      ['2', 'carousel'],
      ['3', 'image'],
      ['5', 'video'],
      ['6', 'post'],
    ]);
    expect(listed.value[0]).toEqual({
      externalId: '1',
      kind: 'reel',
      excerpt: 'สี ใหม่',
      permalink: 'https://www.instagram.com/reel/A/',
      postedAt: new Date('2026-12-20T03:00:00Z'),
    });
    expect(listed.value[1]).toMatchObject({ excerpt: null, permalink: null });
    expect(calls.map((call) => call.url.searchParams.get('after'))).toEqual([null, 'CUR']);
    expect(calls[1]?.url.href).not.toContain('access_token');
  });

  it("lists a Page's posts, with a time in either form", async () => {
    const { calls, reader } = meta({
      body: {
        data: [
          {
            id: '100_1',
            message: 'โปร',
            status_type: 'added_photos',
            permalink_url: 'https://www.facebook.com/100/posts/1',
            created_time: '2026-12-20T03:00:00+0000',
          },
          { id: '100_2', status_type: 'added_video', created_time: 1_797_649_200 },
          { id: '100_3', created_time: 'x' },
          { id: '100_4', created_time: '2026-12-18T03:00:00+0000' },
        ],
      },
    });
    const listed = await reader.posts(target('facebook'), SINCE, 500);
    expect(listed).toMatchObject({
      ok: true,
      value: [
        { externalId: '100_1', kind: 'image', excerpt: 'โปร' },
        { externalId: '100_2', kind: 'video', postedAt: new Date(1_797_649_200_000) },
        { externalId: '100_4', kind: 'post' },
      ],
    });
    expect(calls[0]?.url.pathname).toMatch(/\/100\/published_posts$/);
  });

  it('stops at the oldest day asked for, at the limit, and at a refusal', async () => {
    const next = { cursors: { after: 'CUR' }, next: 'https://graph.facebook.com/next' };
    const at = (id: string, timestamp: string) => ({ id, timestamp });
    const old = meta({
      body: {
        data: [at('1', '2026-02-01T00:00:00+0000'), at('2', '2025-12-01T00:00:00+0000')],
        paging: next,
      },
    });
    expect(await old.reader.posts(target('instagram'), SINCE, 500)).toMatchObject({
      value: [{ externalId: '1' }],
    });
    const full = meta({ body: { data: [at('1', '2026-02-01T00:00:00+0000')], paging: next } });
    expect(await full.reader.posts(target('instagram'), SINCE, 100)).toMatchObject({
      value: [{ externalId: '1' }],
    });
    for (const channel of ['instagram', 'facebook'] as const) {
      expect(await meta(refused(200)).reader.posts(target(channel), SINCE, 500)).toMatchObject({
        error: { error: 'permission_missing' },
      });
    }
  });
});
