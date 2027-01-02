import { Secret } from '@agency-os/config';
import type {
  ChannelResultsService,
  InstagramPostService,
  PublishingService,
} from '@agency-os/content';
import { AppError, err, ok } from '@agency-os/kernel';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContentPublishingAdapter } from '../src/adapters/content-publishing.js';
import { ROLES, roleGrants, type Permission } from '../src/auth/permissions.js';
import { channelResultsDto, LINK_BYTES, LINK_TOKEN } from './content-publishing-fakes.js';
import {
  ALICE,
  BRAND_ID,
  createTestApi,
  ITEM_1,
  TENANT_A,
  TENANT_B,
  type TestApi,
} from './fakes.js';

const BASE = `/v1/tenants/${TENANT_A}/brands/${BRAND_ID}/content`;
const SCOPE = { tenantId: TENANT_A, userId: ALICE };
const TOKEN = 'EAAB-system-user-token-0123456789';

interface RouteCase {
  readonly name: string;
  readonly method: 'GET' | 'POST' | 'PATCH';
  readonly url: string;
  readonly permission: Permission;
  readonly payload?: Record<string, unknown>;
  readonly ok?: number;
}
const ROUTES: readonly RouteCase[] = [
  { name: 'channels', method: 'GET', url: `${BASE}/channels`, permission: 'content.read' },
  {
    name: 'results',
    method: 'GET',
    url: `/v1/tenants/${TENANT_A}/brands/${BRAND_ID}/reports/channels`,
    permission: 'analytics.read',
  },
  {
    name: 'connect',
    method: 'POST',
    url: `${BASE}/channels`,
    permission: 'content.publish.manage',
    payload: { token: TOKEN, pageId: '100' },
  },
  {
    name: 'switch',
    method: 'PATCH',
    url: `${BASE}/channels/facebook`,
    permission: 'content.publish.manage',
    payload: { autoPost: true },
  },
  {
    name: 'item',
    method: 'GET',
    url: `${BASE}/items/${ITEM_1}/publishing`,
    permission: 'content.draft.read',
  },
  {
    name: 'not posted',
    method: 'POST',
    url: `${BASE}/items/${ITEM_1}/publishing/not-posted`,
    permission: 'content.write',
  },
  {
    name: 'ask for an Instagram post',
    method: 'POST',
    url: `/v1/tenants/${TENANT_A}/brands/${BRAND_ID}/instagram-posts`,
    permission: 'growth.write',
    payload: { url: 'https://www.instagram.com/p/DhjFkxNDylL/', account: 'someone' },
    ok: 202,
  },
  {
    name: 'an Instagram post',
    method: 'GET',
    url: `/v1/tenants/${TENANT_A}/brands/${BRAND_ID}/instagram-posts/${ITEM_1}`,
    permission: 'growth.read',
  },
];

describe('content publishing routes', () => {
  let api: TestApi;
  let token: string;
  // A server each: connecting a Page is limited per person (ADR 0007), and every test is Alice.
  beforeEach(async () => {
    api = await createTestApi();
    token = await api.tokenFor('idp|alice');
    api.contentPublishingPort.calls.length = 0;
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
  });
  afterEach(async () => {
    await api.app.close();
  });

  const send = (route: Omit<RouteCase, 'name' | 'permission'>, auth = true) =>
    api.app.inject({
      method: route.method,
      url: route.url,
      headers: auth ? { authorization: `Bearer ${token}` } : {},
      ...(route.payload !== undefined && { payload: route.payload }),
    });
  const calls = () => api.contentPublishingPort.calls;

  it.each(ROUTES.flatMap((route) => ROLES.map((role) => [route.name, role, route] as const)))(
    '%s as %s follows its permission',
    async (_name, role, route) => {
      api.world.roles.set(`${ALICE}:${TENANT_A}`, role);
      const response = await send(route);
      const allowed = roleGrants(role, route.permission);
      expect(response.statusCode).toBe(allowed ? (route.ok ?? 200) : 403);
      expect(calls().length > 0).toBe(allowed);
    },
  );

  it.each(ROUTES)('$name: strangers reach nothing', async (route) => {
    expect((await send(route, false)).statusCode).toBe(401);
    const other = { ...route, url: route.url.replace(TENANT_A, TENANT_B) };
    expect((await send(other)).statusCode).toBe(404);
    expect(calls()).toHaveLength(0);
  });

  it('offers the Pages to choose from, and never repeats the token', async () => {
    const url = `${BASE}/channels`;
    const asked = await send({ method: 'POST', url, payload: { token: ` ${TOKEN} ` } });
    expect(asked.json()).toEqual({
      outcome: 'choose_page',
      pages: [{ id: '100', name: 'เพจร้าน' }],
    });
    expect(calls()[0]?.args).toEqual([SCOPE, BRAND_ID, { token: TOKEN }]);
    for (const payload of [{ token: 'short' }, { token: TOKEN, pageId: 'x' }, {}]) {
      const bad = await send({ method: 'POST', url, payload });
      expect(bad.statusCode).toBe(400);
      expect(bad.body).not.toContain(TOKEN);
    }
  });

  it('limits how often a token may be tried', async () => {
    const connect = { method: 'POST' as const, url: `${BASE}/channels`, payload: { token: TOKEN } };
    const codes: number[] = [];
    for (let time = 0; time < 11; time += 1) {
      codes.push((await send(connect)).statusCode);
    }
    expect(codes.slice(0, 10).every((code) => code === 200)).toBe(true);
    expect(codes[10]).toBe(429);
  });

  it('switches the channels it knows only', async () => {
    const payload = { autoPost: false };
    const off = await send({ method: 'PATCH', url: `${BASE}/channels/instagram`, payload });
    expect(off.json()).toMatchObject({ autoPost: false });
    expect(calls()[0]?.args).toEqual([SCOPE, BRAND_ID, 'instagram', false]);
    const bad = await send({ method: 'PATCH', url: `${BASE}/channels/tiktok`, payload });
    expect(bad.statusCode).toBe(400);
  });

  it('reads the results of the last week, or of the week asked for', async () => {
    const url = `/v1/tenants/${TENANT_A}/brands/${BRAND_ID}/reports/channels`;
    expect((await send({ method: 'GET', url })).json()).toEqual(channelResultsDto());
    await send({ method: 'GET', url: `${url}?weekStart=2026-12-14` });
    expect(calls().map((call) => call.args)).toEqual([
      [SCOPE, BRAND_ID, undefined],
      [SCOPE, BRAND_ID, '2026-12-14'],
    ]);
    for (const query of ['weekStart=monday', 'brand=1']) {
      expect((await send({ method: 'GET', url: `${url}?${query}` })).statusCode).toBe(400);
    }
  });

  it('opens a signed image link without a sign-in, and nothing for any other token', async () => {
    const url = (value: string) => `/v1/public/media/${value}`;
    const image = await send({ method: 'GET', url: url(LINK_TOKEN) }, false);
    expect(image.statusCode).toBe(200);
    expect(image.rawPayload).toEqual(LINK_BYTES);
    expect(image.headers).toMatchObject({
      'content-type': 'image/jpeg',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    });
    expect((await send({ method: 'GET', url: url('B'.repeat(118)) }, false)).statusCode).toBe(404);
    expect((await send({ method: 'GET', url: url('..%2f..%2fetc') }, false)).statusCode).toBe(400);
  });
});

describe('content publishing adapter', () => {
  const AT = new Date('2026-12-17T03:00:00Z');
  const account = {
    id: 'c',
    tenantId: TENANT_A,
    brandId: BRAND_ID,
    channel: 'facebook',
    externalId: '100',
    displayName: 'เพจร้าน',
    status: 'active',
    lastError: null,
    autoPostSince: null,
  };
  const publication = {
    status: 'preparing',
    plannedAt: AT,
    sentAt: null,
    retryAt: AT,
    liveUrl: 'https://www.facebook.com/1',
    error: null,
  };
  const adapter = (service: object, links = true, results: object = {}, posts: object = {}) =>
    createContentPublishingAdapter(
      service as PublishingService,
      results as ChannelResultsService,
      posts as InstagramPostService,
      {
        links: links
          ? { open: (token) => (token === 'good' ? ({ file: 1 } as never) : undefined) }
          : undefined,
        store: { open: () => Promise.resolve(undefined) },
      },
    );

  it('asks for an Instagram post as the person, and leaves out what it does not know', async () => {
    const read = { id: 'r1', status: 'waiting', error: null, post: null };
    const post = {
      permalink: 'https://www.instagram.com/p/AAAAA/',
      kind: 'image',
      caption: null,
      likes: null,
      comments: null,
      postedAt: AT,
      pictures: [],
    };
    const request = vi.fn(() => Promise.resolve(ok(read)));
    const get = vi.fn(() => Promise.resolve(ok({ ...read, status: 'found', post })));
    const port = adapter({}, true, {}, { request, get });
    const input = { url: post.permalink, account: 'someone' };
    expect(await port.requestInstagramPost(SCOPE, BRAND_ID, input)).toEqual(
      ok({ id: 'r1', status: 'waiting' }),
    );
    expect(request).toHaveBeenCalledWith({
      tenantId: TENANT_A,
      brandId: BRAND_ID,
      actor: { type: 'user', id: ALICE },
      ...input,
    });
    const { permalink, kind, pictures } = post;
    expect(await port.instagramPost(SCOPE, BRAND_ID, 'r1')).toEqual(
      ok({
        id: 'r1',
        status: 'found',
        post: { permalink, kind, postedAt: AT.toISOString(), pictures },
      }),
    );
    get.mockResolvedValueOnce(
      ok({
        ...read,
        status: 'found',
        error: 'x',
        post: { ...post, caption: 'ก', likes: 1, comments: 2 },
      }) as never,
    );
    expect(await port.instagramPost(SCOPE, BRAND_ID, 'r1')).toMatchObject({
      value: { error: 'x', post: { caption: 'ก', likes: 1, comments: 2 } },
    });
  });

  it('leaves out every number the platform did not give', async () => {
    const week = { start: '2026-12-21', end: '2026-12-27' };
    const none = { reach: null, views: null, engagements: null, profileViews: null };
    const metrics = { reach: 4, engagements: 3, saves: 2, shares: 1 };
    const post = { externalId: '1', kind: 'image', excerpt: null, permalink: null, postedAt: AT };
    const channel = {
      channel: 'instagram',
      name: 'ร้าน',
      status: 'active',
      readAt: null,
      error: null,
      thisWeek: null,
      lastWeek: null,
      postCount: 0,
      topPosts: [],
    };
    const results = vi.fn(() =>
      Promise.resolve(
        ok({
          week,
          previousWeek: week,
          postDays: 90,
          channels: [
            channel,
            {
              ...channel,
              readAt: AT,
              error: 'token_refused',
              thisWeek: { ...none, followers: 9, linkClicks: 0 },
              lastWeek: { ...none, followers: 8, linkClicks: null },
              topPosts: [
                { ...post, metrics: null },
                { ...post, excerpt: 'คำ', permalink: 'https://x.test/1', metrics },
              ],
            },
          ],
        }),
      ),
    );
    const answer = await adapter({}, true, { results }).channelResults(SCOPE, BRAND_ID, undefined);
    const bare = {
      channel: 'instagram',
      name: 'ร้าน',
      status: 'active',
      postCount: 0,
      topPosts: [],
    };
    const at = AT.toISOString();
    expect(answer).toEqual(
      ok({
        week,
        previousWeek: week,
        postDays: 90,
        channels: [
          bare,
          {
            ...bare,
            readAt: at,
            error: 'token_refused',
            thisWeek: { followers: 9, linkClicks: 0 },
            lastWeek: { followers: 8 },
            topPosts: [
              { kind: 'image', postedAt: at },
              {
                kind: 'image',
                excerpt: 'คำ',
                permalink: 'https://x.test/1',
                postedAt: at,
                metrics,
              },
            ],
          },
        ],
      }),
    );
    expect(results).toHaveBeenCalledWith({
      tenantId: TENANT_A,
      brandId: BRAND_ID,
      weekStart: undefined,
    });
  });

  it('wraps the token so it cannot be logged, and leaves out what is empty', async () => {
    const connect = vi.fn(() => Promise.resolve(ok({ kind: 'connected', accounts: [account] })));
    const answer = await adapter({ connect }).connect(SCOPE, BRAND_ID, { token: TOKEN });
    expect(answer).toEqual(
      ok({
        outcome: 'connected',
        accounts: [
          {
            channel: 'facebook',
            externalId: '100',
            displayName: 'เพจร้าน',
            status: 'active',
            autoPost: false,
          },
        ],
      }),
    );
    const [command] = connect.mock.calls[0] as unknown as [{ token: Secret; actor: unknown }];
    expect(command.token).toBeInstanceOf(Secret);
    expect(command.actor).toEqual({ type: 'user', id: ALICE });

    const choose = () =>
      Promise.resolve(ok({ kind: 'choose_page', pages: [{ id: '1', name: 'ก' }] }));
    expect(await adapter({ connect: choose }).connect(SCOPE, BRAND_ID, { token: TOKEN })).toEqual(
      ok({ outcome: 'choose_page', pages: [{ id: '1', name: 'ก' }] }),
    );
  });

  it('shows an item with and without an account or a post', async () => {
    const full = {
      text: 'ก',
      problem: 'needs_media',
      account: { ...account, status: 'needs_attention', lastError: 'x', autoPostSince: AT },
      willPost: false,
      publication,
    };
    const bare = { text: 'ก', problem: null, account: null, willPost: false, publication: null };
    const show = (item: object) =>
      adapter({ itemPublishing: () => Promise.resolve(ok(item)) }).itemPublishing(
        SCOPE,
        BRAND_ID,
        ITEM_1,
      );
    expect(await show(full)).toMatchObject({
      value: {
        problem: 'needs_media',
        account: { lastError: 'x', autoPost: true, autoPostSince: AT.toISOString() },
        publication: { status: 'preparing', retryAt: AT.toISOString() },
      },
    });
    expect(await show(bare)).toEqual(ok({ text: 'ก', willPost: false }));
  });

  it('passes on the rest, with ISO dates', async () => {
    const posted = { ...publication, status: 'failed', sentAt: AT, error: 'not_posted' };
    const problem = {
      itemId: ITEM_1,
      title: 'ก',
      channel: 'facebook',
      status: 'failed',
      error: 'x',
    };
    const port = adapter({
      listChannels: () =>
        Promise.resolve(ok({ accounts: [account], problems: [{ ...problem, plannedAt: AT }] })),
      setAutoPost: () => Promise.resolve(err(new AppError('NOT_FOUND', 'no'))),
      markNotPosted: () => Promise.resolve(ok(posted)),
    });
    expect(await port.listChannels(SCOPE, BRAND_ID)).toMatchObject({
      value: { problems: [{ ...problem, plannedAt: AT.toISOString() }] },
    });
    expect(await port.setAutoPost(SCOPE, BRAND_ID, 'facebook', true)).toMatchObject({ ok: false });
    expect(await port.markNotPosted(SCOPE, BRAND_ID, ITEM_1)).toMatchObject({
      value: { sentAt: AT.toISOString(), error: 'not_posted' },
    });
  });

  it('opens no link without a key, and none that is not signed', async () => {
    expect(await adapter({}).openLink('good')).toBeUndefined();
    expect(await adapter({}).openLink('bad')).toBeUndefined();
    expect(await adapter({}, false).openLink('good')).toBeUndefined();
  });
});
