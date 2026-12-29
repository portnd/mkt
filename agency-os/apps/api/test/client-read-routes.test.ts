import { AppError, err } from '@agency-os/kernel';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ROLES, roleGrants, type Permission } from '../src/auth/permissions.js';
import {
  clientReadViewDto,
  designCheckDto,
  readDto,
  shownDesignDto,
  STATEMENT_ID,
  statementDto,
} from './client-read-fakes.js';
import { ALICE, BRAND_ID, createTestApi, TENANT_A, TENANT_B, type TestApi } from './fakes.js';

const BASE = `/v1/tenants/${TENANT_A}/brands/${BRAND_ID}/client-read`;
const SCOPE = { tenantId: TENANT_A, userId: ALICE };

interface RouteCase {
  readonly name: string;
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly url: string;
  readonly permission: Permission;
  readonly payload?: Record<string, unknown>;
  readonly status?: number;
  readonly call: string;
  readonly args: readonly unknown[];
  readonly answer?: unknown;
}

const ITEM = { voice: 'client', quote: 'ภาพดูอึดอัดไป', saidOn: '2026-12-01' };
const READ = {
  summary: 'แบรนด์มาก่อนตัวบุคคล',
  priorities: ['แบรนด์'],
  meanings: [{ statementId: STATEMENT_ID, meaning: 'เปิดหน้าด้วยแบรนด์' }],
  rules: [{ text: 'ภาพแรกไม่ใช่รูปผู้ก่อตั้ง', statementIds: [STATEMENT_ID] }],
};
const DESIGN = { round: '1', name: 'หน้าแรก', look: 'พื้นขาว', shownOn: '2026-12-02' };
const CHECK = {
  readVersion: 1,
  designName: 'หน้าแรก',
  designLook: 'พื้นขาว',
  answers: [{ statementId: STATEMENT_ID, result: 'answers', seenIn: 'ชื่อแบรนด์บนสุด' }],
};
const write = { method: 'POST', permission: 'web.client_read.write' } as const;

/** Every client read route with a valid request and the permission it must require. */
const ROUTES: readonly RouteCase[] = [
  {
    name: 'view',
    method: 'GET',
    url: BASE,
    permission: 'web.client_read.read',
    call: 'view',
    args: [],
    answer: clientReadViewDto(),
  },
  {
    ...write,
    name: 'save read',
    method: 'PUT',
    url: BASE,
    payload: READ,
    call: 'save',
    args: [READ],
    answer: readDto(),
  },
  {
    ...write,
    name: 'record statements',
    url: `${BASE}/statements`,
    payload: { items: [ITEM] },
    call: 'recordStatements',
    args: [[ITEM]],
    answer: { recorded: [statementDto()], duplicates: 0 },
  },
  {
    ...write,
    name: 'erase statement',
    url: `${BASE}/statements/${STATEMENT_ID}/erase`,
    status: 204,
    call: 'eraseStatement',
    args: [STATEMENT_ID],
  },
  {
    ...write,
    name: 'record shown design',
    url: `${BASE}/designs`,
    payload: DESIGN,
    call: 'recordShownDesign',
    args: [DESIGN],
    answer: shownDesignDto(),
  },
  {
    ...write,
    name: 'check design',
    url: `${BASE}/checks`,
    payload: CHECK,
    call: 'checkDesign',
    args: [CHECK],
    answer: designCheckDto(),
  },
];

describe('client read routes', () => {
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
    api.clientReadPort.calls.length = 0;
    api.clientReadPort.next = undefined;
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
  });

  const send = (route: Pick<RouteCase, 'method' | 'url' | 'payload'>, auth = true) =>
    api.app.inject({
      method: route.method,
      url: route.url,
      ...(auth && { headers: { authorization: `Bearer ${token}` } }),
      ...(route.payload !== undefined && { payload: route.payload }),
    });

  it.each(ROUTES.flatMap((route) => ROLES.map((role) => [route.name, role, route] as const)))(
    '%s as %s follows the permission matrix',
    async (_name, role, route) => {
      api.world.roles.set(`${ALICE}:${TENANT_A}`, role);
      const allowed = roleGrants(role, route.permission);
      const response = await send(route);
      expect(response.statusCode).toBe(allowed ? (route.status ?? 200) : 403);
      expect(api.clientReadPort.calls).toHaveLength(allowed ? 1 : 0);
    },
  );

  it.each(ROUTES)(
    '$name: passes the request as sent and answers as the module does',
    async (route) => {
      const response = await send(route);
      expect(api.clientReadPort.calls).toEqual([
        { method: route.call, args: [SCOPE, BRAND_ID, ...route.args] },
      ]);
      expect(response.body === '' ? undefined : response.json()).toEqual(route.answer);
    },
  );

  it.each(ROUTES)('$name: anonymous callers and non-members reach nothing', async (route) => {
    expect((await send(route, false)).statusCode).toBe(401);
    const other = await send({ ...route, url: route.url.replaceAll(TENANT_A, TENANT_B) });
    expect(other.statusCode).toBe(404);
    expect(api.clientReadPort.calls).toHaveLength(0);
  });

  it.each([
    ['no statements', 'POST', '/statements', { items: [] }],
    ['a voice of its own', 'POST', '/statements', { items: [{ ...ITEM, voice: 'claude' }] }],
    ['an outcome sent by the caller', 'POST', '/checks', { ...CHECK, outcome: 'ready' }],
    [
      'a rule without a statement',
      'PUT',
      '',
      { ...READ, rules: [{ text: 'x', statementIds: [] }] },
    ],
    ['a http page', 'POST', '/designs', { ...DESIGN, url: 'http://brand.example/' }],
    ['a malformed statement id', 'POST', '/statements/nope/erase', undefined],
  ] as const)('refuses %s before the module is called', async (_name, method, path, payload) => {
    const response = await send({
      method,
      url: `${BASE}${path}`,
      ...(payload !== undefined && { payload }),
    });
    expect(response.statusCode).toBe(400);
    expect(api.clientReadPort.calls).toHaveLength(0);
  });

  it.each(ROUTES)('$name: a refusal carries its reason, never the message', async (route) => {
    api.clientReadPort.next = err(
      new AppError('CONFLICT', 'secret internal detail', {
        details: { reason: 'client_read_stale' },
      }),
    );
    const response = await send(route);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ details: { reason: 'client_read_stale' } });
    expect(response.body).not.toContain('secret internal detail');
  });
});
