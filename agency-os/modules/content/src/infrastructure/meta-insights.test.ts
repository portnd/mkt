import { Secret } from '@agency-os/config';
import { describe, expect, it } from 'vitest';
import type { PostTarget } from '../application/publishing-ports.js';
import { createMetaInsightsReader } from './meta-insights.js';

type Reply = { readonly status?: number; readonly body?: unknown } | Error;

/** A Graph API that answers from a list, in order, and remembers what it was asked. */
function meta(...replies: Reply[]) {
  const calls: { url: URL; headers: Record<string, string> }[] = [];
  const fake: typeof fetch = (input, init = {}) => {
    const address = input instanceof Request ? input.url : input.toString();
    calls.push({ url: new URL(address), headers: init.headers as Record<string, string> });
    const reply = replies.shift();
    if (reply === undefined) throw new Error(`Unexpected call to ${address}`);
    if (reply instanceof Error) return Promise.reject(reply);
    return Promise.resolve(
      new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 }),
    );
  };
  return { calls, reader: createMetaInsightsReader({ fetch: fake }) };
}

const TOKEN = 'page-token';
const target = (channel: PostTarget['channel']): PostTarget => ({
  channel,
  externalId: '100',
  token: new Secret(TOKEN),
});
const row = (name: string, value: number) => ({ name, period: 'lifetime', values: [{ value }] });

describe('Instagram', () => {
  it('reads reach, saves, shares and interactions of the media', async () => {
    const { calls, reader } = meta({
      body: {
        data: [
          row('reach', 840),
          row('saved', 31),
          row('shares', 7),
          { name: 'total_interactions', total_value: { value: 120 } },
        ],
      },
    });
    const answer = await reader.read(target('instagram'), { kind: 'photos', externalId: '17900' });
    expect(answer).toEqual({
      ok: true,
      value: { reach: 840, engagements: 120, saves: 31, shares: 7 },
    });
    const [call] = calls;
    expect(call?.url.pathname).toMatch(/\/17900\/insights$/);
    expect(call?.url.searchParams.get('metric')).toBe('reach,saved,shares,total_interactions');
    // The token travels in a header, never in the address.
    expect(call?.url.href).not.toContain(TOKEN);
    expect(call?.headers).toEqual({ authorization: `Bearer ${TOKEN}` });
  });

  it('counts a metric Meta left out as 0, and waits when there is no reach yet', async () => {
    const some = meta({ body: { data: [row('reach', 5)] } });
    expect(await some.reader.read(target('instagram'), { kind: 'reel', externalId: '1' })).toEqual({
      ok: true,
      value: { reach: 5, engagements: 0, saves: 0, shares: 0 },
    });
    const none = meta({ body: { data: [row('saved', 2)] } });
    expect(await none.reader.read(target('instagram'), { kind: 'reel', externalId: '1' })).toEqual({
      ok: false,
      error: { outcome: 'retry', error: 'unreachable' },
    });
  });

  it('rounds and floors what it is given', async () => {
    const { reader } = meta({
      body: { data: [row('reach', 10.6), row('saved', -4), row('shares', 2)] },
    });
    expect(await reader.read(target('instagram'), { kind: 'photos', externalId: '1' })).toEqual({
      ok: true,
      value: { reach: 11, engagements: 0, saves: 0, shares: 2 },
    });
  });
});

describe('Facebook', () => {
  it('adds reactions, comments and shares, and reads reach from the media views', async () => {
    const { calls, reader } = meta(
      {
        body: {
          reactions: { summary: { total_count: 20 } },
          comments: { summary: { total_count: 4 } },
          shares: { count: 3 },
        },
      },
      { body: { data: [row('post_total_media_view_unique', 650)] } },
    );
    const answer = await reader.read(target('facebook'), { kind: 'photos', externalId: '100_9' });
    expect(answer).toEqual({
      ok: true,
      value: { reach: 650, engagements: 27, saves: 0, shares: 3 },
    });
    expect(calls.map((call) => call.url.pathname.split('/').slice(2).join('/'))).toEqual([
      '100_9',
      '100_9/insights',
    ]);
    expect(calls[1]?.url.searchParams.get('metric')).toBe('post_total_media_view_unique');
  });

  it('counts a post nobody reacted to as 0', async () => {
    const { reader } = meta(
      { body: {} },
      { body: { data: [row('post_total_media_view_unique', 7)] } },
    );
    expect(await reader.read(target('facebook'), { kind: 'text', externalId: '100_9' })).toEqual({
      ok: true,
      value: { reach: 7, engagements: 0, saves: 0, shares: 0 },
    });
  });

  it("does not take Meta's reach of 0 for a number", async () => {
    const { reader } = meta(
      { body: { shares: { count: 3 } } },
      { body: { data: [row('post_total_media_view_unique', 0)] } },
    );
    expect(
      await reader.read(target('facebook'), { kind: 'text', externalId: '100_9' }),
    ).toMatchObject({ error: { outcome: 'retry', error: 'unreachable' } });
  });

  const refused = (code: number) => ({ status: 400, body: { error: { code } } });
  const views = { body: { data: [row('post_total_media_view_unique', 650)] } };
  const facebookPost = { kind: 'photos', externalId: '100_9' } as const;

  it('asks for each count alone when one is refused, and leaves only that one unknown', async () => {
    const { calls, reader } = meta(
      refused(10),
      { body: { reactions: { summary: { total_count: 20 } } } },
      refused(10),
      { body: { shares: { count: 3 } } },
      views,
    );
    expect(await reader.read(target('facebook'), facebookPost)).toEqual({
      ok: true,
      value: { reach: 650, engagements: null, saves: 0, shares: 3 },
    });
    expect(calls.map((call) => call.url.searchParams.get('fields'))).toEqual([
      'reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares',
      'reactions.summary(total_count).limit(0)',
      'comments.summary(total_count).limit(0)',
      'shares',
      null,
    ]);
  });

  it('keeps the counts when only the reach is refused, and the reach when only the counts are', async () => {
    const counts = {
      body: {
        reactions: { summary: { total_count: 20 } },
        comments: { summary: { total_count: 4 } },
      },
    };
    const noReach = meta(counts, refused(200));
    expect(await noReach.reader.read(target('facebook'), facebookPost)).toEqual({
      ok: true,
      value: { reach: null, engagements: 24, saves: 0, shares: 0 },
    });
    const noCounts = meta(refused(10), refused(10), refused(10), refused(10), views);
    expect(await noCounts.reader.read(target('facebook'), facebookPost)).toEqual({
      ok: true,
      value: { reach: 650, engagements: null, saves: 0, shares: null },
    });
  });

  it('is refused when every number is', async () => {
    const { reader } = meta(...Array.from({ length: 5 }, () => refused(10)));
    expect(await reader.read(target('facebook'), facebookPost)).toMatchObject({
      ok: false,
      error: { error: 'permission_missing' },
    });
  });

  it.each([
    ['at once', [refused(190)], 1],
    ['between the counts', [refused(10), refused(190)], 2],
    ['at the reach', [{ body: {} }, refused(190)], 2],
  ] as const)('stops at a refused token %s', async (_when, replies, asked) => {
    const { calls, reader } = meta(...replies);
    expect(await reader.read(target('facebook'), facebookPost)).toMatchObject({
      ok: false,
      error: { error: 'token_refused' },
    });
    expect(calls).toHaveLength(asked);
  });

  it('does not read a Reel, whose id is a video', async () => {
    const { calls, reader } = meta();
    expect(await reader.read(target('facebook'), { kind: 'reel', externalId: '5' })).toEqual({
      ok: false,
      error: { outcome: 'stop', error: 'not_configured' },
    });
    expect(calls).toEqual([]);
  });

  it('waits when the media views are not there yet', async () => {
    const { reader } = meta({ body: {} }, { body: { data: [] } });
    expect(await reader.read(target('facebook'), { kind: 'text', externalId: '1' })).toEqual({
      ok: false,
      error: { outcome: 'retry', error: 'unreachable' },
    });
  });
});

describe('when Meta does not answer', () => {
  it.each([
    [{ status: 400, body: { error: { code: 190 } } }, 'token_refused'],
    [{ status: 400, body: { error: { code: 200 } } }, 'permission_missing'],
    [{ status: 400, body: { error: { code: 4 } } }, 'rate_limited'],
    [{ status: 500, body: {} }, 'unreachable'],
    [new Error('network'), 'unreachable'],
    [{ body: { unexpected: true } }, 'unreachable'],
  ] as const)('reports %j as %s', async (reply, error) => {
    const { reader } = meta(reply);
    const answer = await reader.read(target('instagram'), { kind: 'photos', externalId: '1' });
    expect(answer).toMatchObject({ ok: false, error: { error } });
  });
});
