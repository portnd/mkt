import type { ProductionHelper, ProductionHelperService, ProductionJob } from '@agency-os/content';
import { AppError, err, ok } from '@agency-os/kernel';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContentProductionHelperAdapter } from '../src/adapters/content-production-helpers.js';
import { ROLES, roleGrants, type Permission } from '../src/auth/permissions.js';
import {
  HELPER_1,
  HELPER_KEY,
  HELPER_OWNER,
  helperPresenceDto,
  JOB_1,
  waitingJobDto,
} from './content-production-fakes.js';
import { ALICE, createTestApi, TENANT_A, TENANT_B, type TestApi } from './fakes.js';

const BASE = `/v1/tenants/${TENANT_A}/content/production`;
const WAIT = '/v1/public/production-helper/wait';
const BEAT = { running: 1, diskFreeGb: 120.5 };
const SCOPE = { tenantId: TENANT_A, userId: ALICE };

interface RouteCase {
  readonly name: string;
  readonly method: 'GET' | 'POST' | 'DELETE';
  readonly url: string;
  readonly permission: Permission;
  readonly ok: number;
  readonly payload?: Record<string, unknown>;
}
const CONNECT: RouteCase = {
  name: 'connect',
  method: 'POST',
  url: `${BASE}/helpers`,
  permission: 'content.review',
  ok: 201,
  payload: { name: 'Mac' },
};
const REVOKE: RouteCase = {
  name: 'revoke',
  method: 'DELETE',
  url: `${BASE}/helpers/${HELPER_1}`,
  permission: 'content.review',
  ok: 204,
};
const ROUTES: readonly RouteCase[] = [
  CONNECT,
  { name: 'list', method: 'GET', url: `${BASE}/helpers`, permission: 'content.review', ok: 200 },
  REVOKE,
  {
    name: 'presence',
    method: 'GET',
    url: `${BASE}/helper`,
    permission: 'content.draft.read',
    ok: 200,
  },
];

describe('content production helper routes', () => {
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
    api.contentProductionHelpersPort.calls.length = 0;
    api.contentProductionHelpersPort.next = undefined;
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
  });
  const send = (route: Pick<RouteCase, 'method' | 'url' | 'payload'>, auth = true) =>
    api.app.inject({
      method: route.method,
      url: route.url,
      headers: auth ? { authorization: `Bearer ${token}` } : {},
      ...(route.payload !== undefined && { payload: route.payload }),
    });
  const wait = (authorization: string | undefined, payload: unknown = BEAT) =>
    api.app.inject({
      method: 'POST',
      url: WAIT,
      headers: authorization === undefined ? {} : { authorization },
      payload: payload as Record<string, unknown>,
    });
  const calls = () => api.contentProductionHelpersPort.calls;

  it.each(ROUTES.flatMap((route) => ROLES.map((role) => [route.name, role, route] as const)))(
    '%s as %s follows its permission',
    async (_name, role, route) => {
      api.world.roles.set(`${ALICE}:${TENANT_A}`, role);
      const allowed = roleGrants(role, route.permission);
      expect((await send(route)).statusCode).toBe(allowed ? route.ok : 403);
      expect(calls().length > 0).toBe(allowed);
    },
  );

  it('lets only the agency connect a computer or see whether one is on', () => {
    for (const role of ROLES.filter((name) => name.startsWith('client_'))) {
      expect(roleGrants(role, 'content.review')).toBe(false);
      expect(roleGrants(role, 'content.draft.read')).toBe(false);
    }
  });

  it.each(ROUTES)('$name: strangers reach nothing', async (route) => {
    expect((await send(route, false)).statusCode).toBe(401);
    const other = await send({ ...route, url: route.url.replace(TENANT_A, TENANT_B) });
    expect(other.statusCode).toBe(404);
    expect(calls()).toHaveLength(0);
  });

  it('shows the key once, on connecting, and passes the rest through', async () => {
    const connected = await send(CONNECT);
    expect(connected.json()).toEqual({ id: HELPER_1, name: 'Mac', token: HELPER_KEY });
    expect((await send({ method: 'GET', url: `${BASE}/helpers` })).json()).toEqual({
      helpers: [
        { id: HELPER_1, name: 'Mac', createdAt: '2026-12-19T02:00:00.000Z', online: false },
      ],
    });
    expect((await send({ method: 'GET', url: `${BASE}/helper` })).json()).toEqual(
      helperPresenceDto(),
    );
    const revoked = await send({ method: 'DELETE', url: `${BASE}/helpers/${HELPER_1}` });
    expect(revoked.body).toBe('');
    expect(calls().map(({ method, args }) => [method, args])).toEqual([
      ['connect', [SCOPE, 'Mac']],
      ['list', [SCOPE]],
      ['presence', [SCOPE]],
      ['revoke', [SCOPE, HELPER_1]],
    ]);
  });

  it('refuses a name or an id that is not one', async () => {
    for (const payload of [{ name: '' }, { name: 'x'.repeat(81) }, { name: 'Mac', extra: 1 }, {}]) {
      const answer = await send({ method: 'POST', url: `${BASE}/helpers`, payload });
      expect(answer.statusCode).toBe(400);
    }
    expect((await send({ method: 'DELETE', url: `${BASE}/helpers/nope` })).statusCode).toBe(400);
    expect(calls()).toHaveLength(0);
  });

  it('keeps the reason of a refusal', async () => {
    api.contentProductionHelpersPort.next = err(
      new AppError('CONFLICT', 'No', { details: { reason: 'too_many_helpers' } }),
    );
    const answer = await send(CONNECT);
    expect(answer.statusCode).toBe(409);
    expect(answer.json()).toMatchObject({ details: { reason: 'too_many_helpers' } });
    api.contentProductionHelpersPort.next = err(new AppError('NOT_FOUND', 'No'));
    expect((await send(REVOKE)).statusCode).toBe(404);
  });

  describe('waiting', () => {
    it.each([
      ['no header', undefined],
      ['a bearer token', `Bearer ${'k'.repeat(43)}`],
      ['a short key', `Helper ${'k'.repeat(42)}`],
      ['a long key', `Helper ${'k'.repeat(44)}`],
      ['padding', `Helper ${'k'.repeat(42)}=`],
      ['a second word', `Helper ${HELPER_KEY} x`],
      ['lower case', `helper ${HELPER_KEY}`],
      ['an unknown key', `Helper ${'u'.repeat(43)}`],
    ])('answers 401 with nothing more for %s', async (_case, authorization) => {
      const answer = await wait(authorization);
      expect(answer.statusCode).toBe(401);
      expect(Object.keys(answer.json<Record<string, unknown>>()).sort()).toEqual([
        'code',
        'requestId',
        'status',
        'title',
        'type',
      ]);
      expect(calls()).toHaveLength(0);
    });

    it('refuses a stranger before looking at the body', async () => {
      expect((await wait(undefined, { running: 99 })).statusCode).toBe(401);
    });

    it.each([
      { running: 9, diskFreeGb: 1 },
      { running: 1.5, diskFreeGb: 1 },
      { running: 1, diskFreeGb: -1 },
      { running: 1, diskFreeGb: 100_001 },
      { running: 1 },
      { ...BEAT, extra: true },
    ])('refuses a report out of range: %o', async (payload) => {
      expect((await wait(`Helper ${HELPER_KEY}`, payload)).statusCode).toBe(400);
      expect(calls()).toHaveLength(0);
    });

    it('holds the question and answers when an order arrives', async () => {
      const port = api.contentProductionHelpersPort;
      const started = port.waiting;
      const answer = wait(`Helper ${HELPER_KEY}`);
      await started;
      expect(calls()).toEqual([
        {
          method: 'wait',
          args: [
            { helperId: HELPER_1, tenantId: TENANT_A, connectedBy: HELPER_OWNER },
            BEAT,
            { signal: expect.any(AbortSignal) as AbortSignal, holdMs: 5_000, intervalMs: 1_000 },
          ],
        },
      ]);
      port.arrive([waitingJobDto()]);
      const answered = await answer;
      expect(answered.statusCode).toBe(200);
      expect(answered.json()).toEqual({ jobs: [waitingJobDto()] });
      expect(port.abandoned).toBe(false);
    });

    it('answers no jobs when the hold runs out', async () => {
      const port = api.contentProductionHelpersPort;
      const started = port.waiting;
      const answer = wait(`Helper ${HELPER_KEY}`);
      await started;
      port.arrive([]);
      expect((await answer).json()).toEqual({ jobs: [] });
    });

    it('passes a key revoked meanwhile on as 401', async () => {
      api.contentProductionHelpersPort.next = err(new AppError('UNAUTHENTICATED', 'gone'));
      expect((await wait(`Helper ${HELPER_KEY}`)).statusCode).toBe(401);
    });

    it('stops looking when the helper hangs up', async () => {
      const port = api.contentProductionHelpersPort;
      await api.app.listen({ port: 0, host: '127.0.0.1' });
      try {
        const { port: listening } = api.app.server.address() as AddressInfo;
        const started = port.waiting;
        const body = JSON.stringify(BEAT);
        const hangingUp = httpRequest({
          host: '127.0.0.1',
          port: listening,
          method: 'POST',
          path: WAIT,
          headers: {
            authorization: `Helper ${HELPER_KEY}`,
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(body),
          },
        });
        hangingUp.on('error', () => undefined);
        hangingUp.end(body);
        await started;
        expect(port.abandoned).toBe(false);
        hangingUp.destroy();
        await vi.waitFor(() => {
          expect(port.abandoned).toBe(true);
        });
      } finally {
        await api.app.close();
        api = await createTestApi();
        token = await api.tokenFor('idp|alice');
      }
    });
  });
});

describe('progress route', () => {
  const PROGRESS = `/v1/public/production-helper/jobs/${JOB_1}/progress`;
  const BODY = { brandId: waitingJobDto().brandId, attempt: 2 };
  let api: TestApi;
  beforeAll(async () => {
    api = await createTestApi();
  });
  afterAll(async () => {
    await api.app.close();
  });
  beforeEach(() => {
    api.contentProductionHelpersPort.calls.length = 0;
    api.contentProductionHelpersPort.next = undefined;
  });
  const progress = (authorization: string | undefined, payload: unknown = BODY, url = PROGRESS) =>
    api.app.inject({
      method: 'POST',
      url,
      headers: authorization === undefined ? {} : { authorization },
      payload: payload as Record<string, unknown>,
    });
  const calls = () => api.contentProductionHelpersPort.calls;

  it('says Claude still runs, as the helper whose key it is, and nothing else', async () => {
    const answer = await progress(`Helper ${HELPER_KEY}`);
    expect(answer.statusCode).toBe(200);
    expect(answer.json()).toEqual({ added: true });
    expect(calls()).toEqual([
      {
        method: 'progress',
        args: [
          { helperId: HELPER_1, tenantId: TENANT_A, connectedBy: HELPER_OWNER },
          { brandId: BODY.brandId, jobId: JOB_1, attempt: 2 },
        ],
      },
    ]);
  });

  it.each([
    ['no header', undefined],
    ['a bearer token', `Bearer ${'k'.repeat(43)}`],
    ['a short key', `Helper ${'k'.repeat(42)}`],
    ['an unknown key', `Helper ${'u'.repeat(43)}`],
  ])('answers 401 with nothing more for %s, before the body', async (_case, authorization) => {
    const answer = await progress(authorization, { attempt: 'x' });
    expect(answer.statusCode).toBe(401);
    expect(Object.keys(answer.json<Record<string, unknown>>()).sort()).toEqual([
      'code',
      'requestId',
      'status',
      'title',
      'type',
    ]);
    expect(calls()).toHaveLength(0);
  });

  it.each([
    { attempt: 1 },
    { brandId: 'nope', attempt: 1 },
    { ...BODY, attempt: 0 },
    { ...BODY, attempt: 4 },
    { ...BODY, attempt: 1.5 },
    { ...BODY, note: 'any words' },
  ])('refuses a body it does not expect: %o', async (payload) => {
    expect((await progress(`Helper ${HELPER_KEY}`, payload)).statusCode).toBe(400);
    expect(calls()).toHaveLength(0);
  });

  it('refuses a job id that is not one', async () => {
    const url = '/v1/public/production-helper/jobs/nope/progress';
    expect((await progress(`Helper ${HELPER_KEY}`, BODY, url)).statusCode).toBe(400);
    expect(calls()).toHaveLength(0);
  });

  it.each([
    [
      409,
      new AppError('CONFLICT', 'No', { details: { reason: 'not_yours' } }),
      { details: { reason: 'not_yours' } },
    ],
    [
      409,
      new AppError('CONFLICT', 'No', { details: { reason: 'not_taken' } }),
      { details: { reason: 'not_taken' } },
    ],
    [404, new AppError('NOT_FOUND', 'No'), { code: 'NOT_FOUND' }],
    [401, new AppError('UNAUTHENTICATED', 'gone'), { code: 'UNAUTHENTICATED' }],
  ])('passes a refusal on as %i', async (status, error, body) => {
    api.contentProductionHelpersPort.next = err(error);
    const answer = await progress(`Helper ${HELPER_KEY}`);
    expect(answer.statusCode).toBe(status);
    expect(answer.json()).toMatchObject(body);
  });
});

describe('waiting route limits', () => {
  it('gives each helper its own budget and every unknown key its address’s', async () => {
    const api = await createTestApi({
      rateLimit: {
        max: 1_000,
        timeWindowMs: 60_000,
        productionHelpers: { callsPerMinute: 2, progressPerMinute: 1_000 },
      },
    });
    try {
      const port = api.contentProductionHelpersPort;
      const unknown = () =>
        api.app.inject({
          method: 'POST',
          url: WAIT,
          headers: { authorization: `Helper ${'u'.repeat(43)}` },
          payload: BEAT,
        });
      expect((await unknown()).statusCode).toBe(401);
      expect((await unknown()).statusCode).toBe(401);
      expect((await unknown()).statusCode).toBe(429);

      const known = async () => {
        const started = port.waiting;
        const answer = api.app.inject({
          method: 'POST',
          url: WAIT,
          headers: { authorization: `Helper ${HELPER_KEY}` },
          payload: BEAT,
        });
        // A refused question never reaches the port, so it never starts waiting.
        const settled = await Promise.race([started.then(() => 'waiting'), answer]);
        if (settled === 'waiting') port.arrive([]);
        return (await answer).statusCode;
      };
      expect(await known()).toBe(200);
      expect(await known()).toBe(200);
      expect(await known()).toBe(429);
    } finally {
      await api.app.close();
    }
  });
});

describe('progress route limits', () => {
  it('gives each helper its own budget, apart from waiting', async () => {
    const api = await createTestApi({
      rateLimit: {
        max: 1_000,
        timeWindowMs: 60_000,
        productionHelpers: { callsPerMinute: 1, progressPerMinute: 2 },
      },
    });
    try {
      const send = (key: string) =>
        api.app.inject({
          method: 'POST',
          url: `/v1/public/production-helper/jobs/${JOB_1}/progress`,
          headers: { authorization: `Helper ${key}` },
          payload: { brandId: waitingJobDto().brandId, attempt: 1 },
        });
      expect((await send(HELPER_KEY)).statusCode).toBe(200);
      expect((await send(HELPER_KEY)).statusCode).toBe(200);
      expect((await send(HELPER_KEY)).statusCode).toBe(429);
      expect((await send('u'.repeat(43))).statusCode).toBe(401);
      expect((await send('u'.repeat(43))).statusCode).toBe(401);
      expect((await send('u'.repeat(43))).statusCode).toBe(429);
    } finally {
      await api.app.close();
    }
  });
});

describe('createContentProductionHelperAdapter', () => {
  const AT = new Date('2026-12-19T03:00:00.000Z');
  const helper = {
    id: HELPER_1,
    tenantId: TENANT_A,
    name: 'Mac',
    createdBy: ALICE,
    createdAt: AT,
    lastSeenAt: null,
    diskFreeGb: null,
    running: null,
    revokedAt: null,
  } as unknown as ProductionHelper;
  const job = (overrides: Partial<ProductionJob> = {}) =>
    ({
      id: JOB_1,
      tenantId: TENANT_A,
      brandId: waitingJobDto().brandId,
      itemId: waitingJobDto().itemId,
      kind: 'make',
      attempts: 0,
      ...overrides,
    }) as unknown as ProductionJob;
  const service = {
    connect: vi.fn(() => Promise.resolve(ok({ helper, token: HELPER_KEY }))),
    revoke: vi.fn(() => Promise.resolve(ok(undefined))),
    connected: vi.fn(() =>
      Promise.resolve(
        ok([
          { helper, online: false },
          { helper: { ...helper, lastSeenAt: AT }, online: true },
        ]),
      ),
    ),
    presence: vi.fn(() =>
      Promise.resolve(
        ok({
          presence: { online: true, seen: { at: AT, diskFreeGb: 9.5, running: 2 } },
          waiting: [job()],
        }),
      ),
    ),
    authenticate: vi.fn(() =>
      Promise.resolve(ok({ id: HELPER_1, tenantId: TENANT_A, connectedBy: HELPER_OWNER })),
    ),
    wait: vi.fn(() =>
      Promise.resolve(ok([job(), job({ kind: 'ideas', itemId: null, attempts: 1 })])),
    ),
    progress: vi.fn(() => Promise.resolve(ok({ added: false }))),
  };
  const port = createContentProductionHelperAdapter(service as unknown as ProductionHelperService);
  const scope = SCOPE as Parameters<typeof port.list>[0];

  it('connects as the signed-in person and hands the key back once', async () => {
    expect(await port.connect(scope, 'Mac')).toEqual(
      ok({ id: HELPER_1, name: 'Mac', token: HELPER_KEY }),
    );
    expect(service.connect).toHaveBeenCalledWith({ tenantId: TENANT_A, name: 'Mac', by: ALICE });
    await port.revoke(scope, HELPER_1);
    expect(service.revoke).toHaveBeenCalledWith({
      tenantId: TENANT_A,
      helperId: HELPER_1,
      by: ALICE,
    });
  });

  it('lists computers with when they last asked, once they did', async () => {
    expect(await port.list(scope)).toEqual(
      ok([
        { id: HELPER_1, name: 'Mac', createdAt: AT.toISOString(), online: false },
        {
          id: HELPER_1,
          name: 'Mac',
          createdAt: AT.toISOString(),
          lastSeenAt: AT.toISOString(),
          online: true,
        },
      ]),
    );
  });

  it('says how the computer is, and nothing when none ever asked', async () => {
    expect(await port.presence(scope)).toEqual(
      ok({
        online: true,
        lastSeenAt: AT.toISOString(),
        diskFreeGb: 9.5,
        running: 2,
        waitingJobIds: [JOB_1],
      }),
    );
    service.presence.mockResolvedValueOnce(
      ok({ presence: { online: false, seen: null }, waiting: [] }) as never,
    );
    expect(await port.presence(scope)).toEqual(ok({ online: false, waitingJobIds: [] }));
  });

  it('checks a key and waits as its helper, leaving the item out of an order for ideas', async () => {
    expect(await port.authenticate(HELPER_KEY)).toEqual(
      ok({ helperId: HELPER_1, tenantId: TENANT_A, connectedBy: HELPER_OWNER }),
    );
    service.authenticate.mockResolvedValueOnce(err(new AppError('UNAUTHENTICATED', 'x')) as never);
    expect((await port.authenticate('x')).ok).toBe(false);
    const signal = new AbortController().signal;
    expect(
      await port.wait({ helperId: HELPER_1, tenantId: TENANT_A }, BEAT, {
        signal,
        holdMs: 10,
        intervalMs: 5,
      }),
    ).toEqual(
      ok([
        waitingJobDto(),
        { id: JOB_1, kind: 'ideas', brandId: waitingJobDto().brandId, attempt: 2 },
      ]),
    );
    expect(service.wait).toHaveBeenCalledWith({
      helper: { id: HELPER_1, tenantId: TENANT_A },
      heartbeat: BEAT,
      signal,
      holdMs: 10,
      intervalMs: 5,
    });
  });

  it('says Claude still runs as the helper, on the job and try it names', async () => {
    const brandId = waitingJobDto().brandId;
    expect(
      await port.progress(
        { helperId: HELPER_1, tenantId: TENANT_A },
        { brandId, jobId: JOB_1, attempt: 2 },
      ),
    ).toEqual(ok({ added: false }));
    expect(service.progress).toHaveBeenCalledWith({
      helper: { id: HELPER_1, tenantId: TENANT_A },
      brandId,
      jobId: JOB_1,
      attempt: 2,
    });
  });
});
