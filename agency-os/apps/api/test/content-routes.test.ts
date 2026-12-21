import { AppError, err } from '@agency-os/kernel';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ROLES, roleGrants, type Permission, type Role } from '../src/auth/permissions.js';
import {
  ALICE,
  BRAND_ID,
  contentItemDto,
  createTestApi,
  ITEM_1,
  TENANT_A,
  TENANT_B,
  type TestApi,
} from './fakes.js';

const BASE = `/v1/tenants/${TENANT_A}/brands/${BRAND_ID}/content`;
const ITEM = `${BASE}/items/${ITEM_1}`;
const SCOPE = { tenantId: TENANT_A, userId: ALICE, side: 'team' as const };

interface RouteCase {
  readonly name: string;
  readonly method: 'GET' | 'POST' | 'PATCH' | 'PUT';
  readonly url: string;
  readonly permission: Permission;
  readonly payload?: Record<string, unknown>;
  readonly status?: number;
}

const DRAFT = {
  format: 'caption',
  channel: 'instagram',
  audience: 'b2c',
  language: 'th',
  title: 'Sound bath วันอาทิตย์',
  body: 'ผ่อนคลายกับเสียงชามร้อง',
};

/** Every content route with a valid request and the permission it must require. */
const ROUTES: readonly RouteCase[] = [
  { name: 'list items', method: 'GET', url: `${BASE}/items`, permission: 'content.read' },
  {
    name: 'create item',
    method: 'POST',
    url: `${BASE}/items`,
    permission: 'content.write',
    payload: DRAFT,
    status: 201,
  },
  { name: 'get item', method: 'GET', url: ITEM, permission: 'content.read' },
  { name: 'review rounds', method: 'GET', url: `${ITEM}/rounds`, permission: 'content.read' },
  {
    name: 'update item',
    method: 'PATCH',
    url: ITEM,
    permission: 'content.write',
    payload: { body: 'ใหม่' },
  },
  {
    name: 'guardrail check',
    method: 'POST',
    url: `${ITEM}/guardrail-check`,
    permission: 'content.write',
  },
  { name: 'start draft', method: 'POST', url: `${ITEM}/draft`, permission: 'content.write' },
  { name: 'submit', method: 'POST', url: `${ITEM}/submit`, permission: 'content.write' },
  {
    name: 'pass to client',
    method: 'POST',
    url: `${ITEM}/pass-to-client`,
    permission: 'content.review',
    payload: {},
  },
  {
    name: 'approve',
    method: 'POST',
    url: `${ITEM}/approve`,
    permission: 'content.approve',
    payload: {},
  },
  {
    name: 'request changes',
    method: 'POST',
    url: `${ITEM}/request-changes`,
    permission: 'content.approve',
    payload: { comment: 'ตัดคำว่ารักษา' },
  },
  {
    name: 'schedule',
    method: 'POST',
    url: `${ITEM}/schedule`,
    permission: 'content.write',
    payload: { plannedAt: '2026-12-04T19:00:00+07:00' },
  },
  { name: 'unschedule', method: 'POST', url: `${ITEM}/unschedule`, permission: 'content.write' },
  {
    name: 'publish',
    method: 'POST',
    url: `${ITEM}/publish`,
    permission: 'content.write',
    payload: { liveUrl: 'https://www.instagram.com/p/abc/' },
  },
  { name: 'archive', method: 'POST', url: `${ITEM}/archive`, permission: 'content.write' },
  { name: 'revise', method: 'POST', url: `${ITEM}/revise`, permission: 'content.write' },
  {
    name: 'record metrics',
    method: 'PUT',
    url: `${ITEM}/metrics`,
    permission: 'content.write',
    payload: { reach: 1200, engagements: 80, linkClicks: 9, bookings: 1 },
  },
  {
    name: 'calendar',
    method: 'GET',
    url: `${BASE}/calendar?period=week&date=2026-12-02`,
    permission: 'content.read',
  },
  {
    name: 'metrics summary',
    method: 'GET',
    url: `${BASE}/metrics/summary?from=2026-12-01&to=2026-12-31`,
    permission: 'content.read',
  },
];

describe('content routes', () => {
  let api: TestApi;
  let token: string;

  beforeAll(async () => {
    api = await createTestApi();
    token = await api.tokenFor('idp|alice');
  });

  afterAll(async () => {
    await api.app.close();
  });

  beforeEach(() => {
    api.contentPort.calls.length = 0;
    api.contentPort.next = undefined;
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
  });

  const send = (route: Pick<RouteCase, 'method' | 'url' | 'payload'>, auth = true) =>
    api.app.inject({
      method: route.method,
      url: route.url,
      ...(auth && { headers: { authorization: `Bearer ${token}` } }),
      ...(route.payload !== undefined && { payload: route.payload }),
    });

  const asRole = (role: Role) => {
    api.world.roles.set(`${ALICE}:${TENANT_A}`, role);
  };

  describe('authorization matrix (every role × every route)', () => {
    const cases = ROUTES.flatMap((route) =>
      ROLES.map((role) => ({ route, role, allowed: roleGrants(role, route.permission) })),
    );
    const allowed = cases
      .filter((c) => c.allowed)
      .map((c) => [c.route.name, c.role, c.route] as const);
    const denied = cases
      .filter((c) => !c.allowed)
      .map((c) => [c.route.name, c.role, c.route] as const);

    it('exercises both outcomes', () => {
      expect(allowed.length).toBeGreaterThan(0);
      expect(denied.length).toBeGreaterThan(0);
    });

    it.each(allowed)('%s as %s is allowed', async (_name, role, route) => {
      asRole(role);
      const response = await send(route);
      expect(response.statusCode).toBe(route.status ?? 200);
      expect(api.contentPort.calls).toHaveLength(1);
    });

    it.each(denied)(
      '%s as %s is forbidden before the module is called',
      async (_name, role, route) => {
        asRole(role);
        const response = await send(route);
        expect(response.statusCode).toBe(403);
        expect(response.json()).toMatchObject({ code: 'FORBIDDEN' });
        expect(api.contentPort.calls).toHaveLength(0);
      },
    );

    it('lets only the Creative Director side and the client sign content off', () => {
      expect(ROLES.filter((role) => roleGrants(role, 'content.approve'))).toEqual([
        'agency_owner',
        'creative',
        'client_admin',
        'client_approver',
      ]);
    });
  });

  it.each(ROUTES)('$name: anonymous callers get 401 and reach nothing', async (route) => {
    const response = await send(route, false);
    expect(response.statusCode).toBe(401);
    expect(api.contentPort.calls).toHaveLength(0);
  });

  it.each(ROUTES)(
    '$name: a non-member gets 404 for the tenant and reaches nothing',
    async (route) => {
      const response = await send({ ...route, url: route.url.replaceAll(TENANT_A, TENANT_B) });
      expect(response.statusCode).toBe(404);
      expect(api.contentPort.calls).toHaveLength(0);
    },
  );

  it('lists items with an opaque cursor and passes it back as the keyset', async () => {
    const first = await send({ method: 'GET', url: `${BASE}/items?status=in_review&limit=1` });
    const body = first.json<{ items: unknown[]; nextCursor: string }>();
    expect(body.items).toEqual([contentItemDto()]);
    expect(body.nextCursor).toEqual(expect.any(String));
    await send({
      method: 'GET',
      url: `${BASE}/items?cursor=${encodeURIComponent(body.nextCursor)}`,
    });
    expect(api.contentPort.calls.map((call) => call.args)).toEqual([
      [SCOPE, BRAND_ID, { status: 'in_review', limit: 1, before: undefined }],
      [SCOPE, BRAND_ID, { status: undefined, limit: 50, before: ITEM_1 }],
    ]);
    const bad = await send({ method: 'GET', url: `${BASE}/items?cursor=garbage` });
    expect(bad.statusCode).toBe(400);
  });

  it('tells the module which side is asking, from the role alone', async () => {
    const reads = [
      `${BASE}/items`,
      ITEM,
      `${ITEM}/rounds`,
      `${BASE}/calendar?period=week&date=2026-12-02`,
    ];
    for (const [role, side] of [
      ['engineer', 'team'],
      ['client_admin', 'client'],
      ['client_viewer', 'client'],
    ] as const) {
      asRole(role);
      for (const url of reads) await send({ method: 'GET', url });
      expect(api.contentPort.calls.splice(0).map((call) => call.args[0])).toEqual(
        reads.map(() => ({ ...SCOPE, side })),
      );
    }
    asRole('client_approver');
    const payload = { soundHeard: true };
    await send({ method: 'POST', url: `${ITEM}/approve`, payload });
    expect(api.contentPort.calls.at(-1)?.args).toEqual([
      { ...SCOPE, side: 'client' },
      BRAND_ID,
      ITEM_1,
      { outcome: 'approve', comment: undefined, soundHeard: true },
    ]);
    const claimed = await send({
      method: 'POST',
      url: `${ITEM}/approve`,
      payload: { side: 'team' },
    });
    expect(claimed.statusCode).toBe(400);
  });

  it('lists the review rounds with what each showed', async () => {
    const response = await send({ method: 'GET', url: `${ITEM}/rounds` });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      items: [
        {
          round: 1,
          outcome: 'changes_requested',
          decidedAt: '2026-12-03T03:00:00.000Z',
          side: 'client',
          comment: 'ขอราคา 750 เหมือนเดิม',
          shown: { body: 'เจล 790 บาท', hashtags: ['เล็บเจล'], files: [] },
        },
      ],
    });
    expect(api.contentPort.calls[0]).toEqual({
      method: 'reviewRounds',
      args: [SCOPE, BRAND_ID, ITEM_1],
    });
  });

  it('passes an item on with what the person heard', async () => {
    await send({ method: 'POST', url: `${ITEM}/pass-to-client`, payload: { soundHeard: true } });
    expect(api.contentPort.calls[0]).toEqual({
      method: 'passToClient',
      args: [SCOPE, BRAND_ID, ITEM_1, true],
    });
  });

  it('creates a draft by default, or an idea, with the validated body', async () => {
    await send({ method: 'POST', url: `${BASE}/items`, payload: DRAFT });
    await send({
      method: 'POST',
      url: `${BASE}/items`,
      payload: {
        ...DRAFT,
        status: 'idea',
        mediaNotes: null,
        plannedAt: '2026-12-04T19:00:00+07:00',
      },
    });
    expect(api.contentPort.calls.map((call) => call.args[2])).toEqual([
      { ...DRAFT, status: 'draft' },
      { ...DRAFT, status: 'idea', mediaNotes: null, plannedAt: '2026-12-04T19:00:00+07:00' },
    ]);
  });

  it.each([
    ['an unknown format', { ...DRAFT, format: 'tweet' }],
    ['an unknown field', { ...DRAFT, publishNow: true }],
    ['a media link that is not https', { ...DRAFT, mediaLinks: ['http://drive.example.com/a'] }],
    ['a planned time without an offset', { ...DRAFT, plannedAt: '2026-12-04T19:00:00' }],
    ['a body over 50,000 characters', { ...DRAFT, body: 'a'.repeat(50_001) }],
  ])('refuses to create with %s before the module is called', async (_name, payload) => {
    const response = await send({ method: 'POST', url: `${BASE}/items`, payload });
    expect(response.statusCode).toBe(400);
    expect(api.contentPort.calls).toHaveLength(0);
  });

  it('returns an item with its findings, review and recorded results', async () => {
    const response = await send({ method: 'GET', url: ITEM });
    expect(response.json()).toMatchObject({
      id: ITEM_1,
      status: 'published',
      guardrailCheck: { findings: [{ field: 'body' }, { field: 'hashtags', index: 0 }] },
      metrics: { reach: 1200, bookings: 1 },
    });
  });

  it('maps each simple transition path to its action', async () => {
    for (const path of ['draft', 'submit', 'unschedule', 'archive', 'revise']) {
      await send({ method: 'POST', url: `${ITEM}/${path}` });
    }
    expect(api.contentPort.calls.map((call) => call.args[3])).toEqual([
      'start_draft',
      'submit',
      'unschedule',
      'archive',
      'revise',
    ]);
  });

  it('decides with the comment, which request-changes requires', async () => {
    await send({ method: 'POST', url: `${ITEM}/approve`, payload: { comment: 'ดี' } });
    await send({ method: 'POST', url: `${ITEM}/request-changes`, payload: { comment: 'แก้' } });
    expect(api.contentPort.calls.map((call) => call.args[3])).toEqual([
      { outcome: 'approve', comment: 'ดี' },
      { outcome: 'request_changes', comment: 'แก้' },
    ]);
    const empty = await send({ method: 'POST', url: `${ITEM}/request-changes`, payload: {} });
    expect(empty.statusCode).toBe(400);
    const long = await send({
      method: 'POST',
      url: `${ITEM}/approve`,
      payload: { comment: 'ก'.repeat(2_001) },
    });
    expect(long.statusCode).toBe(400);
    expect(api.contentPort.calls).toHaveLength(2);
  });

  it('schedules, publishes and records results with the validated bodies', async () => {
    await send({
      method: 'POST',
      url: `${ITEM}/schedule`,
      payload: { plannedAt: '2026-12-04T19:00:00+07:00' },
    });
    await send({
      method: 'POST',
      url: `${ITEM}/publish`,
      payload: { liveUrl: 'https://www.instagram.com/p/abc/', publishedAt: '2026-12-04T12:00:00Z' },
    });
    await send({
      method: 'PUT',
      url: `${ITEM}/metrics`,
      payload: { reach: 1200, engagements: 80, linkClicks: 9, bookings: 1 },
    });
    expect(api.contentPort.calls.map((call) => [call.method, call.args[3]])).toEqual([
      ['schedule', '2026-12-04T19:00:00+07:00'],
      [
        'publish',
        { liveUrl: 'https://www.instagram.com/p/abc/', publishedAt: '2026-12-04T12:00:00Z' },
      ],
      ['recordMetrics', { reach: 1200, engagements: 80, linkClicks: 9, bookings: 1 }],
    ]);
    for (const [url, payload] of [
      [`${ITEM}/publish`, { liveUrl: 'http://instagram.com/p/1' }],
      [`${ITEM}/schedule`, { plannedAt: 'tomorrow' }],
    ] as const) {
      expect((await send({ method: 'POST', url, payload })).statusCode).toBe(400);
    }
    expect(
      (
        await send({
          method: 'PUT',
          url: `${ITEM}/metrics`,
          payload: { reach: -1, engagements: 0, linkClicks: 0, bookings: 0 },
        })
      ).statusCode,
    ).toBe(400);
    expect(api.contentPort.calls).toHaveLength(3);
  });

  it('serves the calendar and the summary with validated dates', async () => {
    const week = await send({ method: 'GET', url: `${BASE}/calendar?date=2026-12-02` });
    expect(week.json()).toMatchObject({ period: 'week', from: '2026-11-30', to: '2026-12-07' });
    const summary = await send({
      method: 'GET',
      url: `${BASE}/metrics/summary?from=2026-12-01&to=2026-12-31`,
    });
    expect(summary.json()).toEqual({
      items: [
        {
          format: 'caption',
          channel: 'instagram',
          published: 2,
          measured: 1,
          reach: 1200,
          engagements: 80,
          linkClicks: 9,
          bookings: 1,
          saves: 40,
          shares: 5,
        },
      ],
    });
    expect(api.contentPort.calls.map((call) => call.args[2])).toEqual([
      { period: 'week', date: '2026-12-02' },
      { from: '2026-12-01', to: '2026-12-31' },
    ]);
    expect(
      (await send({ method: 'GET', url: `${BASE}/calendar?date=02-12-2026` })).statusCode,
    ).toBe(400);
  });

  it.each([
    ['NOT_FOUND', 404],
    ['CONFLICT', 409],
    ['VALIDATION_FAILED', 400],
  ] as const)('turns a module %s into %d without leaking the message', async (code, status) => {
    api.contentPort.next = err(new AppError(code, 'secret internal detail'));
    const response = await send({ method: 'POST', url: `${ITEM}/submit` });
    expect(response.statusCode).toBe(status);
    expect(response.json()).toMatchObject({ code });
    expect(response.body).not.toContain('secret internal detail');
  });
});
