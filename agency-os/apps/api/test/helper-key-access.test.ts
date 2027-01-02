import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '../src/auth/permissions.js';
import { access, HELPER, HELPER_READS, helperMayCall } from '../src/http/access.js';
import { HELPER_1, HELPER_KEY, productionJobDto } from './content-production-fakes.js';
import { ALICE, BRAND_1, createTestApi, TENANT_A, TENANT_B, type TestApi } from './fakes.js';

/**
 * Claude on a connected computer signs in with the computer's key (ADR 0069): its own workspace,
 * on behalf of whoever connected it, only the reads and writes an order needs.
 */
describe('helperMayCall', () => {
  it('opens a tenant route marked for helpers, whatever the method', () => {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(helperMayCall(access.tenant('content.write', HELPER), method)).toBe(true);
    }
  });

  it('opens only reads of what HELPER_READS lists, and nothing else unmarked', () => {
    for (const permission of PERMISSIONS) {
      const route = access.tenant(permission);
      expect(helperMayCall(route, 'GET')).toBe(HELPER_READS.has(permission));
      expect(helperMayCall(route, 'HEAD')).toBe(HELPER_READS.has(permission));
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        expect(helperMayCall(route, method)).toBe(false);
      }
    }
  });

  it('never reads people: customers, the pipeline, members, budgets, approvals or audits', () => {
    for (const permission of HELPER_READS) {
      expect(permission.endsWith('.read')).toBe(true);
      expect(/^(booking|pipeline|member|budget|approval|audit)\./.test(permission)).toBe(false);
    }
  });

  it('opens a route outside a tenant only when marked for helpers', () => {
    for (const route of [access.public(), access.authenticated(), access.platform()]) {
      expect(helperMayCall(route, 'GET')).toBe(false);
    }
    expect(helperMayCall(access.authenticated(HELPER), 'GET')).toBe(true);
    expect(access.authenticated()).toEqual({ kind: 'authenticated' });
  });

  it('marks a route for helpers only when asked', () => {
    expect(access.tenant('content.write')).toEqual({ kind: 'tenant', permission: 'content.write' });
    expect(access.tenant('content.write', HELPER)).toEqual({
      kind: 'tenant',
      permission: 'content.write',
      helper: true,
    });
  });
});

describe('a helper key on the API', () => {
  let api: TestApi;
  const TAKE = `/v1/tenants/${TENANT_A}/content/production/take`;
  const ITEMS = `/v1/tenants/${TENANT_A}/brands/${BRAND_1}/content/items`;
  const BOOKINGS = `/v1/tenants/${TENANT_A}/brands/${BRAND_1}/booking/bookings?from=2026-12-06T17:00:00Z&to=2026-12-13T17:00:00Z`;
  const ITEM = `${ITEMS}/00000000-0000-7000-8000-0000000000c1`;

  beforeAll(async () => {
    api = await createTestApi();
  });
  afterAll(async () => {
    await api.app.close();
  });
  beforeEach(() => {
    api.contentProductionHelpersPort.caller = {
      helperId: HELPER_1,
      tenantId: TENANT_A,
      connectedBy: ALICE,
    };
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
    api.world.roles.set(`${ALICE}:${TENANT_B}`, 'agency_owner');
    api.contentProductionPort.calls.length = 0;
    api.contentProductionPort.job = productionJobDto();
  });
  const send = (
    method: 'GET' | 'POST',
    url: string,
    authorization = `Helper ${HELPER_KEY}`,
    payload?: Record<string, unknown>,
  ) =>
    api.app.inject({
      method,
      url,
      headers: { authorization },
      ...(payload !== undefined && { payload }),
    });

  it('takes an order on behalf of whoever connected the computer', async () => {
    const taken = await send('POST', TAKE, undefined, { kinds: ['make'] });
    expect(taken.statusCode).toBe(200);
    expect(taken.json()).toEqual({ job: productionJobDto() });
    expect(api.contentProductionPort.calls.at(-1)?.args[0]).toEqual({
      tenantId: TENANT_A,
      userId: ALICE,
    });
  });

  it('reads the brand’s work', async () => {
    expect((await send('GET', ITEMS)).statusCode).toBe(200);
  });

  it('learns from the board for an order, but never adds to it, asks for one or makes a key', async () => {
    const board = `/v1/tenants/${TENANT_A}/brands/${BRAND_1}/growth/inspiration`;
    const link = `${board}/00000000-0000-7000-8000-0000000000d4`;
    expect((await send('GET', board)).statusCode).toBe(200);
    const learned = { summary: 'ก', takeaway: 'ข' };
    expect((await send('POST', `${link}/learned`, undefined, learned)).statusCode).toBe(200);
    const status = { status: 'unreadable' };
    expect((await send('POST', `${link}/status`, undefined, status)).statusCode).toBe(200);
    const done = `/v1/tenants/${TENANT_A}/brands/${BRAND_1}/content/production/00000000-0000-7000-8000-0000000000e1/learned`;
    expect((await send('POST', done, undefined, { attempt: 1 })).statusCode).toBe(200);
    for (const [path, body] of [
      ['', { text: 'https://a.example/1' }],
      ['/reading', undefined],
      ['/keys', { label: 'x' }],
    ] as const) {
      expect((await send('POST', `${board}${path}`, undefined, body)).statusCode).toBe(403);
    }
  });

  it('refuses a write no order needs, before the service hears of it', async () => {
    const before = api.contentPort.calls.length;
    for (const action of ['archive', 'revise', 'unschedule']) {
      expect((await send('POST', `${ITEM}/${action}`)).statusCode).toBe(403);
    }
    expect(api.contentPort.calls.length).toBe(before);
  });

  it('refuses reads of customers’ personal data', async () => {
    const before = api.bookingPort.calls.length;
    expect((await send('GET', BOOKINGS)).statusCode).toBe(403);
    expect(api.bookingPort.calls.length).toBe(before);
  });

  it('finds only its own workspace, and never operates the platform', async () => {
    const memberships = api.world.memberships;
    api.world.memberships = [
      { tenantId: TENANT_A, tenantName: 'A', role: 'agency_owner' },
      { tenantId: TENANT_B, tenantName: 'B', role: 'agency_owner' },
    ];
    try {
      const me = await send('GET', '/v1/me');
      expect(me.statusCode).toBe(200);
      const body = me.json<{ userId: string; platformOperator: boolean; memberships: unknown[] }>();
      expect(body.userId).toBe(ALICE);
      expect(body.platformOperator).toBe(false);
      expect(body.memberships).toEqual([expect.objectContaining({ tenantId: TENANT_A })]);
    } finally {
      api.world.memberships = memberships;
    }
  });

  it('opens no other route outside a workspace', async () => {
    // Even when the person who connected it operates the platform.
    api.world.operators.add(ALICE);
    try {
      expect((await send('GET', '/v1/platform/tenants')).statusCode).toBe(403);
    } finally {
      api.world.operators.delete(ALICE);
    }
  });

  it('stays in its own workspace, even where the person is a member', async () => {
    const other = await send('POST', TAKE.replace(TENANT_A, TENANT_B), undefined, {
      kinds: ['make'],
    });
    expect(other.statusCode).toBe(404);
    expect(api.contentProductionPort.calls).toHaveLength(0);
  });

  it('never goes past the role of whoever connected it', async () => {
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'client_viewer');
    expect((await send('POST', TAKE, undefined, { kinds: ['make'] })).statusCode).toBe(403);
    api.world.roles.delete(`${ALICE}:${TENANT_A}`);
    expect((await send('POST', TAKE, undefined, { kinds: ['make'] })).statusCode).toBe(404);
    expect(api.contentProductionPort.calls).toHaveLength(0);
  });

  it('refuses an unknown, revoked or malformed key like a bad login', async () => {
    for (const authorization of [
      `Helper ${'x'.repeat(43)}`,
      `Helper ${HELPER_KEY.slice(1)}`,
      `Helper ${HELPER_KEY}=`,
      `helper ${HELPER_KEY}`,
      HELPER_KEY,
    ]) {
      expect((await send('POST', TAKE, authorization, { kinds: ['make'] })).statusCode).toBe(401);
    }
    expect(api.contentProductionPort.calls).toHaveLength(0);
  });
});

/**
 * What the agency-os MCP tools call for an order (take_production_job and the brief, workshop,
 * media, item and ideas tools). Closing one of these stops every order on a connected computer:
 * on 20 Dec 2026 `/v1/me`, which take_production_job asks first, was shut and every order ended.
 */
const T = '/v1/tenants/:tenantId';
const B = `${T}/brands/:brandId`;
const WORKER_ROUTES = [
  'GET /v1/me',
  `POST ${T}/content/production/take`,
  `GET ${B}`,
  `GET ${B}/profiles`,
  `GET ${B}/profiles/approved`,
  `GET ${B}/documents`,
  `POST ${B}/content/workshop/downloads`,
  `POST ${B}/content/workshop/uploads`,
  `GET ${B}/content/workshop/file`,
  `PUT ${B}/content/production/:jobId/plan`,
  `POST ${B}/content/production/:jobId/report`,
  `POST ${B}/content/production/:jobId/template`,
  `GET ${B}/content/items`,
  `GET ${B}/content/items/:itemId`,
  `PATCH ${B}/content/items/:itemId`,
  `POST ${B}/content/items/:itemId/guardrail-check`,
  `POST ${B}/content/items/:itemId/submit`,
  `GET ${B}/content/media`,
  `POST ${B}/content/media/uploads`,
  `GET ${B}/content/items/:itemId/media`,
  `PUT ${B}/content/items/:itemId/media`,
  `POST ${B}/content/ideas`,
  `GET ${B}/growth/trends`,
  `POST ${B}/instagram-posts`,
  `GET ${B}/instagram-posts/:readId`,
  `GET ${B}/reports/channels`,
  `GET ${B}/growth/scorecard`,
  `POST ${B}/growth/examples`,
  `GET ${B}/insight/personas`,
  `GET ${B}/insight/findings`,
  `GET ${B}/insight/evidence`,
  `GET ${B}/connections`,
  `GET ${B}/reports/marketing-daily`,
] as const;

describe('routes a helper key opens', () => {
  let api: TestApi;
  beforeAll(async () => {
    api = await createTestApi();
  });
  afterAll(async () => {
    await api.app.close();
  });
  const opens = (route: string): boolean => {
    const policy = api.app.routeAccess.get(route);
    if (policy === undefined) throw new Error(`no route ${route}`);
    return helperMayCall(policy, route.split(' ')[0] ?? '');
  };

  it.each(WORKER_ROUTES)('opens %s, which a worker calls', (route) => {
    expect(opens(route)).toBe(true);
  });

  it('opens exactly these writes, so a new one is a decision with a test', () => {
    const writes = [...api.app.routeAccess.keys()]
      .filter((route) => !/^(GET|HEAD) /.test(route) && opens(route))
      .sort();
    expect(writes).toEqual(
      [
        `POST ${T}/content/production/take`,
        `POST ${B}/content/workshop/downloads`,
        `POST ${B}/content/workshop/uploads`,
        `PUT ${B}/content/production/:jobId/plan`,
        `POST ${B}/content/production/:jobId/report`,
        `POST ${B}/content/production/:jobId/template`,
        // An order to learn: what each link taught, and the end of the order (ADR 0078).
        `POST ${B}/content/production/:jobId/learned`,
        `POST ${B}/growth/inspiration/:linkId/learned`,
        `POST ${B}/growth/inspiration/:linkId/status`,
        // Seeing the post itself, through Meta's API (ADR 0084).
        `POST ${B}/instagram-posts`,
        `PATCH ${B}/content/items/:itemId`,
        `POST ${B}/content/items/:itemId/guardrail-check`,
        `POST ${B}/content/items/:itemId/submit`,
        `POST ${B}/content/media/uploads`,
        `PUT ${B}/content/items/:itemId/media`,
        `POST ${B}/content/ideas`,
        `POST ${B}/growth/examples`,
      ].sort(),
    );
  });
});
