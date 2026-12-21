import { AppError, err } from '@agency-os/kernel';
import { MAX_CSV_BYTES } from '@agency-os/local-search/contract';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ROLES, roleGrants, type Permission, type Role } from '../src/auth/permissions.js';
import { ALICE, createTestApi, TENANT_A, TENANT_B, type TestApi } from './fakes.js';
import {
  FACT_CHECK_1,
  LOCAL_BRAND,
  LOCATION_1,
  REPLY_1,
  REQUEST_1,
  REVIEW_1,
  reviewDto,
} from './local-search-fakes.js';

const BASE = `/v1/tenants/${TENANT_A}/brands/${LOCAL_BRAND}/local-search`;
const LOCATION = `${BASE}/locations/${LOCATION_1}`;
const REVIEW = `${BASE}/reviews/${REVIEW_1}`;
const REPLY = `${BASE}/replies/${REPLY_1}`;
const REQUEST = `${BASE}/review-requests/${REQUEST_1}`;
const SCOPE = { tenantId: TENANT_A, userId: ALICE };

interface RouteCase {
  readonly name: string;
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly url: string;
  readonly permission: Permission;
  readonly payload?: Record<string, unknown>;
  readonly status?: number;
}

const LOCATION_BODY = {
  placeId: 'ChIJfictional0001',
  name: 'Lampang Solar Demo',
  categories: ['Solar energy contractor'],
  hours: [{ day: 'mon', opens: '08:00', closes: '17:00' }],
  verified: true,
  managerAccess: true,
};
const CSV = 'rating,date,text\n2,2026-12-01,ช่างมาช้า\n';
const INSIGHTS_BODY = {
  periodStart: '2026-11-01',
  periodEnd: '2026-11-30',
  csv: 'Store code,Calls\n1,2\n',
};
const PERFORMANCE_BODY = {
  periodStart: '2026-11-01',
  periodEnd: '2026-11-30',
  counts: {
    searchMobile: 1,
    searchDesktop: 2,
    mapsMobile: 3,
    mapsDesktop: 4,
    calls: 5,
    messages: 6,
    bookings: 7,
    directions: 8,
    websiteClicks: 9,
  },
};
const TERMS_BODY = {
  periodStart: '2026-11-01',
  periodEnd: '2026-11-30',
  terms: [{ term: 'ร้านเล็บ ลำปาง', impressions: 15, isUpperBound: true }],
};
const FACT_CHECK = {
  assistant: 'chatgpt',
  observedOn: '2026-12-02',
  question: 'ติดตั้งโซลาร์ลำปางที่ไหนดี',
  answerExcerpt: 'ราคาเริ่มต้น 50,000 บาท',
  topic: 'price',
  profileFact: 'ราคาเริ่มต้น 89,000 บาท สำหรับ 3 kW',
  verdict: 'inaccurate',
  proposedFix: 'อัปเดตราคาในหน้าเว็บ',
  fixTarget: 'website',
};
const REQUEST_BODY = {
  contact: { kind: 'external', ref: 'JOB-2026-001' },
  channel: 'line',
};

/** Every local-search route with a valid request and the permission it must require. */
const ROUTES: readonly RouteCase[] = [
  { name: 'overview', method: 'GET', url: BASE, permission: 'local_search.read' },
  {
    name: 'record location',
    method: 'POST',
    url: `${BASE}/locations`,
    permission: 'local_search.write',
    payload: LOCATION_BODY,
    status: 201,
  },
  {
    name: 'update location',
    method: 'PUT',
    url: LOCATION,
    permission: 'local_search.write',
    payload: LOCATION_BODY,
  },
  {
    name: 'list ratings',
    method: 'GET',
    url: `${LOCATION}/ratings`,
    permission: 'local_search.read',
  },
  {
    name: 'record rating',
    method: 'POST',
    url: `${LOCATION}/ratings`,
    permission: 'local_search.write',
    payload: { capturedOn: '2026-12-03', rating: 4.7, reviewCount: 32 },
    status: 201,
  },
  {
    name: 'import reviews',
    method: 'POST',
    url: `${LOCATION}/reviews/import`,
    permission: 'local_search.write',
    payload: { csv: CSV },
  },
  {
    name: 'import insights',
    method: 'POST',
    url: `${BASE}/performance/import`,
    permission: 'local_search.write',
    payload: INSIGHTS_BODY,
  },
  {
    name: 'list performance',
    method: 'GET',
    url: `${BASE}/performance`,
    permission: 'local_search.read',
  },
  {
    name: 'record performance',
    method: 'POST',
    url: `${LOCATION}/performance`,
    permission: 'local_search.write',
    payload: PERFORMANCE_BODY,
  },
  {
    name: 'record search terms',
    method: 'POST',
    url: `${LOCATION}/search-terms`,
    permission: 'local_search.write',
    payload: TERMS_BODY,
  },
  {
    name: 'gbp sync',
    method: 'POST',
    url: `${BASE}/gbp/sync`,
    permission: 'local_search.write',
    status: 503,
  },
  { name: 'list reviews', method: 'GET', url: `${BASE}/reviews`, permission: 'local_search.read' },
  { name: 'get review', method: 'GET', url: REVIEW, permission: 'local_search.read' },
  {
    name: 'resolve escalation',
    method: 'POST',
    url: `${REVIEW}/resolve-escalation`,
    permission: 'local_search.write',
    payload: { note: 'โทรคุยแล้ว ลูกค้าพอใจ' },
  },
  {
    name: 'draft reply',
    method: 'POST',
    url: `${REVIEW}/replies`,
    permission: 'local_search.write',
    payload: { body: 'ขออภัยค่ะ รบกวนติดต่อเราทางไลน์ของร้าน' },
    status: 201,
  },
  { name: 'list replies', method: 'GET', url: `${BASE}/replies`, permission: 'local_search.read' },
  { name: 'get reply', method: 'GET', url: REPLY, permission: 'local_search.read' },
  {
    name: 'update reply',
    method: 'PUT',
    url: REPLY,
    permission: 'local_search.write',
    payload: { body: 'ขอบคุณมากค่ะ' },
  },
  {
    name: 'submit reply',
    method: 'POST',
    url: `${REPLY}/submit`,
    permission: 'local_search.write',
  },
  {
    name: 'approve reply',
    method: 'POST',
    url: `${REPLY}/approve`,
    permission: 'local_search.approve',
    payload: {},
  },
  {
    name: 'reject reply',
    method: 'POST',
    url: `${REPLY}/reject`,
    permission: 'local_search.approve',
    payload: { note: 'ปรับน้ำเสียง' },
  },
  {
    name: 'mark reply posted',
    method: 'POST',
    url: `${REPLY}/mark-posted`,
    permission: 'local_search.write',
  },
  {
    name: 'list requests',
    method: 'GET',
    url: `${BASE}/review-requests`,
    permission: 'local_search.read',
  },
  {
    name: 'create request',
    method: 'POST',
    url: `${BASE}/review-requests`,
    permission: 'local_search.write',
    payload: REQUEST_BODY,
    status: 201,
  },
  { name: 'get request', method: 'GET', url: REQUEST, permission: 'local_search.read' },
  {
    name: 'update request',
    method: 'PUT',
    url: REQUEST,
    permission: 'local_search.write',
    payload: { channel: 'sms' },
  },
  {
    name: 'submit request',
    method: 'POST',
    url: `${REQUEST}/submit`,
    permission: 'local_search.write',
  },
  {
    name: 'approve request',
    method: 'POST',
    url: `${REQUEST}/approve`,
    permission: 'local_search.approve',
    payload: {},
  },
  {
    name: 'reject request',
    method: 'POST',
    url: `${REQUEST}/reject`,
    permission: 'local_search.approve',
    payload: {},
  },
  {
    name: 'mark request sent',
    method: 'POST',
    url: `${REQUEST}/mark-sent`,
    permission: 'local_search.write',
  },
  {
    name: 'list area pages',
    method: 'GET',
    url: `${BASE}/area-pages`,
    permission: 'local_search.read',
  },
  {
    name: 'generate area pages',
    method: 'POST',
    url: `${BASE}/area-pages/generate`,
    permission: 'local_search.write',
  },
  { name: 'geo', method: 'GET', url: `${BASE}/geo`, permission: 'local_search.read' },
  {
    name: 'record fact check',
    method: 'POST',
    url: `${BASE}/geo/fact-checks`,
    permission: 'local_search.write',
    payload: FACT_CHECK,
    status: 201,
  },
  {
    name: 'resolve fact check',
    method: 'POST',
    url: `${BASE}/geo/fact-checks/${FACT_CHECK_1}/resolve`,
    permission: 'local_search.write',
    payload: { note: 'แก้ราคาบนเว็บแล้ว' },
  },
];

describe('local search routes', () => {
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
    api.localSearchPort.calls.length = 0;
    api.localSearchPort.next = undefined;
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

  const calls = () => api.localSearchPort.calls;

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
      expect(calls()).toHaveLength(1);
    });

    it.each(denied)(
      '%s as %s is forbidden before the module is called',
      async (_name, role, route) => {
        asRole(role);
        const response = await send(route);
        expect(response.statusCode).toBe(403);
        expect(response.json()).toMatchObject({ code: 'FORBIDDEN' });
        expect(calls()).toHaveLength(0);
      },
    );
  });

  it.each(ROUTES)('$name: anonymous callers get 401 and reach nothing', async (route) => {
    const response = await send(route, false);
    expect(response.statusCode).toBe(401);
    expect(calls()).toHaveLength(0);
  });

  it.each(ROUTES)(
    '$name: a non-member gets 404 for the tenant and reaches nothing',
    async (route) => {
      const response = await send({ ...route, url: route.url.replaceAll(TENANT_A, TENANT_B) });
      expect(response.statusCode).toBe(404);
      expect(calls()).toHaveLength(0);
    },
  );

  it.each([
    ['a location with an unknown field', 'POST', `${BASE}/locations`, { ...LOCATION_BODY, x: 1 }],
    ['a location without a name', 'POST', `${BASE}/locations`, { placeId: 'ChIJfictional0001' }],
    [
      'opening hours on an unknown day',
      'PUT',
      LOCATION,
      { ...LOCATION_BODY, hours: [{ day: 'funday', opens: '08:00', closes: '17:00' }] },
    ],
    [
      'a rating above five stars',
      'POST',
      `${LOCATION}/ratings`,
      { capturedOn: '2026-12-03', rating: 5.5, reviewCount: 1 },
    ],
    [
      'a gbp_api rating source',
      'POST',
      `${LOCATION}/ratings`,
      { capturedOn: '2026-12-03', rating: 4.5, reviewCount: 1, source: 'gbp_api' },
    ],
    ['an Insights file without dates', 'POST', `${BASE}/performance/import`, { csv: 'x' }],
    [
      'an Insights file with a bad date',
      'POST',
      `${BASE}/performance/import`,
      { ...INSIGHTS_BODY, periodStart: '2026-9-20' },
    ],
    [
      'an Insights file over the size limit',
      'POST',
      `${BASE}/performance/import`,
      { ...INSIGHTS_BODY, csv: 'a'.repeat(MAX_CSV_BYTES + 1) },
    ],
    [
      'a negative performance figure',
      'POST',
      `${LOCATION}/performance`,
      { ...PERFORMANCE_BODY, counts: { ...PERFORMANCE_BODY.counts, calls: -1 } },
    ],
    [
      'a performance figure over a billion',
      'POST',
      `${LOCATION}/performance`,
      { ...PERFORMANCE_BODY, counts: { ...PERFORMANCE_BODY.counts, calls: 1_000_000_001 } },
    ],
    [
      'a performance period with a missing figure',
      'POST',
      `${LOCATION}/performance`,
      { ...PERFORMANCE_BODY, counts: { searchMobile: 1 } },
    ],
    [
      'a performance period with an unknown figure',
      'POST',
      `${LOCATION}/performance`,
      { ...PERFORMANCE_BODY, counts: { ...PERFORMANCE_BODY.counts, food_orders: 1 } },
    ],
    [
      'performance with a source the caller picks',
      'POST',
      `${LOCATION}/performance`,
      { ...PERFORMANCE_BODY, source: 'gbp_api' },
    ],
    ['no search terms', 'POST', `${LOCATION}/search-terms`, { ...TERMS_BODY, terms: [] }],
    [
      'more than 100 search terms',
      'POST',
      `${LOCATION}/search-terms`,
      {
        ...TERMS_BODY,
        terms: Array.from({ length: 101 }, (_, i) => ({ term: `t${String(i)}`, impressions: 1 })),
      },
    ],
    [
      'a search term over 200 characters',
      'POST',
      `${LOCATION}/search-terms`,
      { ...TERMS_BODY, terms: [{ term: 'x'.repeat(201), impressions: 1 }] },
    ],
    [
      'a search term with a negative figure',
      'POST',
      `${LOCATION}/search-terms`,
      { ...TERMS_BODY, terms: [{ term: 'x', impressions: -1 }] },
    ],
    [
      'a store code that is not digits',
      'POST',
      `${BASE}/locations`,
      { ...LOCATION_BODY, storeCode: 'ab' },
    ],
    ['an empty CSV', 'POST', `${LOCATION}/reviews/import`, { csv: '' }],
    [
      'a CSV over the size limit',
      'POST',
      `${LOCATION}/reviews/import`,
      { csv: 'a'.repeat(MAX_CSV_BYTES + 1) },
    ],
    ['an empty reply', 'POST', `${REVIEW}/replies`, { body: '' }],
    ['a reply over 4,096 characters', 'PUT', REPLY, { body: 'ก'.repeat(4_097) }],
    [
      'an unknown contact kind',
      'POST',
      `${BASE}/review-requests`,
      { ...REQUEST_BODY, contact: { kind: 'phone', ref: '0812345678' } },
    ],
    ['an unknown channel', 'POST', `${BASE}/review-requests`, { ...REQUEST_BODY, channel: 'fax' }],
    ['a request edit with an unknown field', 'PUT', REQUEST, { status: 'sent' }],
    [
      'a decision note over 2,000 characters',
      'POST',
      `${REPLY}/approve`,
      { note: 'ก'.repeat(2_001) },
    ],
    ['an unknown verdict', 'POST', `${BASE}/geo/fact-checks`, { ...FACT_CHECK, verdict: 'meh' }],
    [
      'an unknown assistant',
      'POST',
      `${BASE}/geo/fact-checks`,
      { ...FACT_CHECK, assistant: 'oracle' },
    ],
    ['a resolve without a note', 'POST', `${REVIEW}/resolve-escalation`, {}],
  ] as const)('refuses %s before the module is called', async (_name, method, url, payload) => {
    const response = await send({ method, url, payload });
    expect(response.statusCode).toBe(400);
    expect(calls()).toHaveLength(0);
  });

  it.each([
    `${BASE}/reviews?maxRating=0`,
    `${BASE}/reviews?maxRating=6`,
    `${BASE}/reviews?escalation=maybe`,
    `${BASE}/reviews?locationId=not-a-uuid`,
    `${BASE}/reviews?cursor=garbage`,
    `${BASE}/replies?status=sent`,
    `${BASE}/review-requests?status=posted`,
    `${BASE}/review-requests?limit=101`,
    `${BASE}/performance?limit=0`,
    `${BASE}/performance?limit=105`,
  ])('refuses the query %s', async (url) => {
    expect((await send({ method: 'GET', url })).statusCode).toBe(400);
    expect(calls()).toHaveLength(0);
  });

  it('accepts a CSV exactly at the size limit through the route body limit', async () => {
    const response = await send({
      method: 'POST',
      url: `${LOCATION}/reviews/import`,
      payload: { csv: 'a'.repeat(MAX_CSV_BYTES) },
    });
    expect(response.statusCode).toBe(200);
  });

  it('passes the location, rating and CSV through to the module', async () => {
    await send({ method: 'POST', url: `${BASE}/locations`, payload: LOCATION_BODY });
    await send({
      method: 'POST',
      url: `${LOCATION}/ratings`,
      payload: { capturedOn: '2026-12-03', rating: 4.7, reviewCount: 32, source: 'csv' },
    });
    await send({ method: 'POST', url: `${LOCATION}/reviews/import`, payload: { csv: CSV } });
    expect(calls().map((call) => [call.method, call.args])).toEqual([
      ['recordLocation', [SCOPE, LOCAL_BRAND, LOCATION_BODY]],
      [
        'recordRating',
        [
          SCOPE,
          LOCAL_BRAND,
          LOCATION_1,
          { capturedOn: '2026-12-03', rating: 4.7, reviewCount: 32, source: 'csv' },
        ],
      ],
      ['importReviews', [SCOPE, LOCAL_BRAND, LOCATION_1, CSV]],
    ]);
  });

  it('passes the Insights file, performance and search terms through to the module', async () => {
    const imported = await send({
      method: 'POST',
      url: `${BASE}/performance/import`,
      payload: INSIGHTS_BODY,
    });
    expect(imported.statusCode).toBe(200);
    expect(imported.json()).toMatchObject({
      created: 1,
      unmatched: 1,
      rows: [{ status: 'created' }, { status: 'no_listing', ignored: [{ column: 'food orders' }] }],
    });
    expect(
      (
        await send({ method: 'POST', url: `${LOCATION}/performance`, payload: PERFORMANCE_BODY })
      ).json(),
    ).toMatchObject({ outcome: 'created', period: { profileViews: 2318, source: 'csv' } });
    expect(
      (await send({ method: 'POST', url: `${LOCATION}/search-terms`, payload: TERMS_BODY })).json(),
    ).toMatchObject({ recorded: 1, terms: [{ isUpperBound: true }] });
    const view = await send({ method: 'GET', url: `${BASE}/performance?limit=12` });
    expect(view.json()).toMatchObject({
      periods: [{ periodEnd: '2026-11-30' }, { periodEnd: '2026-10-31' }],
      comparisons: [
        { figures: { profileViews: { changePercent: 16 }, calls: { changePercent: null } } },
      ],
      topTerms: [{ term: 'ร้านเล็บ ลำปาง' }],
      stale: false,
      staleAfterDays: 40,
    });
    expect(calls().map((call) => [call.method, call.args])).toEqual([
      ['importInsights', [SCOPE, LOCAL_BRAND, INSIGHTS_BODY]],
      ['recordPerformance', [SCOPE, LOCAL_BRAND, LOCATION_1, PERFORMANCE_BODY]],
      ['recordSearchTerms', [SCOPE, LOCAL_BRAND, LOCATION_1, TERMS_BODY]],
      ['listPerformance', [SCOPE, LOCAL_BRAND, 12]],
    ]);
    // The default is two years of months.
    await send({ method: 'GET', url: `${BASE}/performance` });
    expect(calls().at(-1)?.args).toEqual([SCOPE, LOCAL_BRAND, 24]);
  });

  it('shows the overview with the GBP connector state', async () => {
    const response = await send({ method: 'GET', url: BASE });
    expect(response.json()).toMatchObject({
      gbp: { state: 'not_configured', reason: 'gbp_not_configured' },
      locations: [{ id: LOCATION_1, latestRating: { rating: 4.7, ratingX100: 470 } }],
      reviews: { total: 3, openEscalations: 1 },
    });
  });

  it('wraps the rating history and area pages in items', async () => {
    expect((await send({ method: 'GET', url: `${LOCATION}/ratings` })).json()).toMatchObject({
      items: [{ ratingX100: 470 }],
    });
    expect((await send({ method: 'GET', url: `${BASE}/area-pages` })).json()).toMatchObject({
      items: [{ area: 'ลำปาง' }],
    });
  });

  it('lists reviews with filters and an opaque cursor that round-trips', async () => {
    const first = await send({
      method: 'GET',
      url: `${BASE}/reviews?escalation=open&maxRating=3&locationId=${LOCATION_1}&limit=1`,
    });
    const body = first.json<{ items: unknown[]; nextCursor: string }>();
    expect(body.items).toEqual([reviewDto()]);
    expect(body.nextCursor).toEqual(expect.any(String));
    await send({
      method: 'GET',
      url: `${BASE}/reviews?cursor=${encodeURIComponent(body.nextCursor)}`,
    });
    expect(calls().map((call) => call.args.slice(2))).toEqual([
      [{ escalation: 'open', maxRating: 3, locationId: LOCATION_1 }, { limit: 1 }],
      [
        { escalation: undefined, maxRating: undefined, locationId: undefined },
        { limit: 50, after: REVIEW_1 },
      ],
    ]);
  });

  it('lists replies and requests with their filters; no cursor when nothing follows', async () => {
    const replies = await send({
      method: 'GET',
      url: `${BASE}/replies?status=pending_approval&reviewId=${REVIEW_1}`,
    });
    expect(replies.json<{ nextCursor?: string }>().nextCursor).toBeUndefined();
    const requests = await send({ method: 'GET', url: `${BASE}/review-requests?status=draft` });
    expect(requests.json<{ nextCursor?: string }>().nextCursor).toEqual(expect.any(String));
    expect(calls().map((call) => call.args[2])).toEqual([
      { status: 'pending_approval', reviewId: REVIEW_1 },
      { status: 'draft' },
    ]);
  });

  it('decides replies and requests with an optional note', async () => {
    await send({ method: 'POST', url: `${REPLY}/approve`, payload: { note: 'ok' } });
    await send({ method: 'POST', url: `${REPLY}/reject`, payload: {} });
    await send({ method: 'POST', url: `${REQUEST}/approve`, payload: {} });
    await send({ method: 'POST', url: `${REQUEST}/reject`, payload: { note: 'ไม่ใช่ตอนนี้' } });
    expect(calls().map((call) => [call.method, call.args[3]])).toEqual([
      ['decideReply', { decision: 'approve', note: 'ok' }],
      ['decideReply', { decision: 'reject', note: undefined }],
      ['decideRequest', { decision: 'approve', note: undefined }],
      ['decideRequest', { decision: 'reject', note: 'ไม่ใช่ตอนนี้' }],
    ]);
  });

  it('passes reply bodies, request changes, notes and fact checks through', async () => {
    await send({ method: 'POST', url: `${REVIEW}/replies`, payload: { body: 'ขอบคุณค่ะ' } });
    await send({ method: 'PUT', url: REPLY, payload: { body: 'ขอบคุณมากค่ะ' } });
    await send({
      method: 'POST',
      url: `${BASE}/review-requests`,
      payload: { ...REQUEST_BODY, message: 'ขอบคุณที่ใช้บริการค่ะ', locationId: LOCATION_1 },
    });
    await send({ method: 'PUT', url: REQUEST, payload: { message: 'ขอบคุณค่ะ' } });
    await send({
      method: 'POST',
      url: `${REVIEW}/resolve-escalation`,
      payload: { note: 'โทรแล้ว' },
    });
    await send({ method: 'POST', url: `${BASE}/geo/fact-checks`, payload: FACT_CHECK });
    await send({
      method: 'POST',
      url: `${BASE}/geo/fact-checks/${FACT_CHECK_1}/resolve`,
      payload: { note: '' },
    });
    expect(calls().map((call) => [call.method, call.args.slice(2)])).toEqual([
      ['draftReply', [REVIEW_1, 'ขอบคุณค่ะ']],
      ['updateReply', [REPLY_1, 'ขอบคุณมากค่ะ']],
      ['createRequest', [{ ...REQUEST_BODY, message: 'ขอบคุณที่ใช้บริการค่ะ', locationId: LOCATION_1 }]],
      ['updateRequest', [REQUEST_1, { message: 'ขอบคุณค่ะ' }]],
      ['resolveEscalation', [REVIEW_1, 'โทรแล้ว']],
      ['recordFactCheck', [FACT_CHECK]],
      ['resolveFactCheck', [FACT_CHECK_1, '']],
    ]);
  });

  it('returns the area page run and the GEO view', async () => {
    expect(
      (await send({ method: 'POST', url: `${BASE}/area-pages/generate` })).json(),
    ).toMatchObject({
      created: [{ area: 'ลำปาง' }],
      skipped: [{ area: 'เชียงใหม่', reason: 'no_keyword' }],
    });
    expect((await send({ method: 'GET', url: `${BASE}/geo` })).json()).toMatchObject({
      research: { current: { answers: 4, mentionRate: 0.25 }, observations: [] },
      factChecks: [{ id: FACT_CHECK_1, verdict: 'inaccurate' }],
      open: 1,
    });
  });

  it('answers 503 while the GBP API is not configured, without server-side details', async () => {
    const response = await send({ method: 'POST', url: `${BASE}/gbp/sync` });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ code: 'DEPENDENCY_UNAVAILABLE' });
    expect(response.body).not.toContain('pending');
    expect(calls().map((call) => call.args)).toEqual([[SCOPE, LOCAL_BRAND]]);
  });

  it.each([
    ['NOT_FOUND', 404],
    ['CONFLICT', 409],
    ['VALIDATION_FAILED', 400],
  ] as const)('turns a module %s into %d without leaking the message', async (code, status) => {
    api.localSearchPort.next = err(new AppError(code, 'secret internal detail'));
    const response = await send({ method: 'POST', url: `${REPLY}/submit` });
    expect(response.statusCode).toBe(status);
    expect(response.json()).toMatchObject({ code });
    expect(response.body).not.toContain('secret internal detail');
  });
});
