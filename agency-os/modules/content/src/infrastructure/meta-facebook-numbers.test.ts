import { Secret } from '@agency-os/config';
import { describe, expect, it } from 'vitest';
import type { PostTarget } from '../application/publishing-ports.js';
import { createMetaChannelReader } from './meta-channel.js';
import type { MetaRefusal } from './meta-graph.js';

interface Reply {
  readonly status?: number;
  readonly body: unknown;
  readonly headers?: Record<string, string>;
}

const SINCE = new Date('2026-10-01T00:00:00.000Z');
const TOKEN = 'page-token';
const target = (channel: PostTarget['channel'] = 'facebook'): PostTarget => ({
  channel,
  externalId: '100',
  token: new Secret(TOKEN),
});

function meta(...replies: Reply[]) {
  const calls: URL[] = [];
  const refusals: MetaRefusal[] = [];
  const fake: typeof fetch = (input) => {
    const address = input instanceof Request ? input.url : input.toString();
    calls.push(new URL(address));
    const reply = replies.shift();
    if (reply === undefined) throw new Error(`Unexpected call to ${address}`);
    return Promise.resolve(
      new Response(JSON.stringify(reply.body), {
        status: reply.status ?? 200,
        headers: reply.headers ?? {},
      }),
    );
  };
  const reader = createMetaChannelReader({
    fetch: fake,
    onRefusal: (refusal) => refusals.push(refusal),
  });
  return {
    calls,
    refusals,
    reader,
    fields: () => calls.map((url) => url.searchParams.get('fields')),
  };
}

const count = (total_count: number) => ({ summary: { total_count } });
const reach = (value: number) => ({
  insights: { data: [{ name: 'post_total_media_view_unique', values: [{ value }] }] },
});
const refused = (code: number): Reply => ({ status: 400, body: { error: { code } } });
const list = (data: unknown[], after?: string): Reply => ({
  body: {
    data,
    paging: {
      cursors: { after: after ?? 'END' },
      ...(after !== undefined && { next: 'https://graph.facebook.com/next' }),
    },
  },
});

describe("a Page's posts read together", () => {
  it('reads every number of a page of posts in one call', async () => {
    const { calls, reader, fields } = meta(
      list([
        { id: 'a', reactions: count(5), comments: count(2), shares: { count: 3 }, ...reach(90) },
        // Nobody shared it, and Meta has no reach for it yet.
        { id: 'b', reactions: count(1), comments: count(0) },
        // Somebody shared it, so Meta's 0 cannot be true.
        { id: 'c', reactions: count(1), comments: count(0), shares: { count: 1 }, ...reach(0) },
        { id: 'other', reactions: count(9), comments: count(9) },
      ]),
    );
    const read = await reader.manyNumbers(target(), ['a', 'b', 'c', 'gone'], SINCE);
    expect(read?.stopped).toBeNull();
    expect(Object.fromEntries(read?.found ?? [])).toEqual({
      a: { reach: 90, engagements: 10, saves: 0, shares: 3 },
      b: { reach: null, engagements: 1, saves: 0, shares: 0 },
      c: { reach: null, engagements: 2, saves: 0, shares: 1 },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.pathname).toMatch(/\/100\/published_posts$/);
    expect(calls[0]?.searchParams.get('since')).toBe(String(SINCE.getTime() / 1000));
    expect(calls[0]?.href).not.toContain(TOKEN);
    expect(fields()[0]).toBe(
      'id,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares,insights.metric(post_total_media_view_unique)',
    );
  });

  it('asks each number alone once when one is refused, then leaves it out', async () => {
    const { calls, reader, fields } = meta(
      refused(10),
      list([{ id: 'a', reactions: count(5) }], 'CUR'),
      refused(10),
      list([{ id: 'a', shares: { count: 3 } }], 'CUR'),
      list([{ id: 'a', ...reach(90) }], 'CUR'),
      list([{ id: 'b', reactions: count(1), ...reach(40) }], 'CUR2'),
    );
    const read = await reader.manyNumbers(target(), ['a', 'b'], SINCE);
    expect(read?.stopped).toBeNull();
    expect(Object.fromEntries(read?.found ?? [])).toEqual({
      a: { reach: 90, engagements: null, saves: 0, shares: 3 },
      b: { reach: 40, engagements: null, saves: 0, shares: 0 },
    });
    // It stops once every post asked for is found, though Meta has more.
    expect(calls).toHaveLength(6);
    expect(calls[5]?.searchParams.get('after')).toBe('CUR');
    expect(fields()[5]).not.toContain('comments');
  });

  it('says so when every number is refused', async () => {
    const { reader } = meta(refused(10), refused(10), refused(10), refused(10), refused(10));
    expect(await reader.manyNumbers(target(), ['a'], SINCE)).toEqual({
      found: new Map(),
      stopped: { outcome: 'retry', error: 'permission_missing' },
    });
  });

  it('keeps the pages read before a limit', async () => {
    const { reader } = meta(
      list([{ id: 'a', reactions: count(1), comments: count(1), ...reach(9) }], 'CUR'),
      refused(4),
    );
    const read = await reader.manyNumbers(target(), ['a', 'b'], SINCE);
    expect([...(read?.found.keys() ?? [])]).toEqual(['a']);
    expect(read?.stopped).toMatchObject({ error: 'rate_limited' });
  });

  it('stops at a limit while asking one by one', async () => {
    const { calls, reader } = meta(refused(10), refused(80_001));
    expect(await reader.manyNumbers(target(), ['a'], SINCE)).toMatchObject({
      stopped: { error: 'rate_limited' },
    });
    expect(calls).toHaveLength(2);
  });

  it('leaves Instagram to be read post by post', async () => {
    const { calls, reader } = meta();
    expect(await reader.manyNumbers(target('instagram'), ['a'], SINCE)).toBeUndefined();
    expect(calls).toHaveLength(0);
  });
});

describe('what is told of a refused call', () => {
  it("gives Meta's own code and usage, never the token", async () => {
    const { refusals, reader } = meta(
      {
        status: 400,
        body: { error: { code: 613, error_subcode: 1996, message: 'secret words' } },
        headers: { 'x-app-usage': '{"call_count":100}' },
      },
      { status: 502, body: 'not an error body' },
    );
    await reader.followers(target());
    await reader.followers(target());
    expect(refusals).toEqual([
      {
        status: 400,
        code: 613,
        subcode: 1996,
        appUsage: '{"call_count":100}',
        accountUsage: null,
      },
      { status: 502, code: undefined, subcode: undefined, appUsage: null, accountUsage: null },
    ]);
  });
});
