import type { IdeaBatch, ProductionJob, WeeklyIdeas } from '@agency-os/content';
import { AppError, err, ok } from '@agency-os/kernel';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContentIdeasAdapter, createCustomerSource } from '../src/adapters/content-ideas.js';
import { ROLES, roleGrants, type Permission } from '../src/auth/permissions.js';
import {
  IDEA_1,
  ideaBoardDto,
  ideasJobDto,
  JOB_1,
  productionJobDto,
} from './content-production-fakes.js';
import {
  ALICE,
  BRAND_ID,
  createTestApi,
  ITEM_1,
  TENANT_A,
  TENANT_B,
  type TestApi,
} from './fakes.js';

const BASE = `/v1/tenants/${TENANT_A}/brands/${BRAND_ID}/content/ideas`;
const SCOPE = { tenantId: TENANT_A, userId: ALICE };
const IDEA = {
  title: 'เล็บสุภาพไปประชุมได้',
  hook: 'เล็บแบบไหนใส่สูทแล้วสวย',
  reason: 'โพสต์เล็บเรียบได้คนทักมากกว่า',
  brief: 'คลิปสั้นจากงานจริงสามชุด',
};
const GROUP = { name: 'คนทำงาน', audience: 'b2c', ideas: [IDEA, IDEA, IDEA] };
const FOUND = {
  jobId: JOB_1,
  attempt: 1,
  learned: { worked: ['คลิปก่อนและหลัง'], notWorked: [], gaps: [] },
  groups: [GROUP],
};

interface RouteCase {
  readonly name: string;
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly url: string;
  readonly permission: Permission;
  readonly status: number;
  readonly payload?: Record<string, unknown>;
}
const write = { permission: 'content.write', status: 200 } as const;
const SAVE: RouteCase = {
  ...write,
  name: 'save',
  method: 'POST',
  url: BASE,
  status: 201,
  payload: FOUND,
};
const ORDER: RouteCase = {
  ...write,
  name: 'order',
  method: 'POST',
  url: `${BASE}/order`,
  payload: { ideaIds: [IDEA_1] },
};
const SET_WEEKLY: RouteCase = {
  ...write,
  name: 'setWeekly',
  method: 'PUT',
  url: `${BASE}/weekly`,
  payload: { enabled: true },
};
const ROUTES: readonly RouteCase[] = [
  { name: 'board', method: 'GET', url: BASE, permission: 'content.draft.read', status: 200 },
  { ...write, name: 'research', method: 'PUT', url: `${BASE}/research` },
  { ...write, name: 'cancelResearch', method: 'POST', url: `${BASE}/research/cancel` },
  SAVE,
  ORDER,
  {
    name: 'weekly',
    method: 'GET',
    url: `${BASE}/weekly`,
    permission: 'content.draft.read',
    status: 200,
  },
  SET_WEEKLY,
];

describe('content ideas routes', () => {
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
    api.contentIdeasPort.calls.length = 0;
    api.contentIdeasPort.next = undefined;
    api.contentIdeasPort.found = ideaBoardDto();
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
  });
  const send = (route: Pick<RouteCase, 'method' | 'url' | 'payload'>, auth = true) =>
    api.app.inject({
      method: route.method,
      url: route.url,
      headers: auth ? { authorization: `Bearer ${token}` } : {},
      ...(route.payload !== undefined && { payload: route.payload }),
    });
  const calls = () => api.contentIdeasPort.calls;

  it.each(ROUTES.flatMap((route) => ROLES.map((role) => [route.name, role, route] as const)))(
    '%s as %s follows its permission',
    async (_name, role, route) => {
      api.world.roles.set(`${ALICE}:${TENANT_A}`, role);
      const allowed = roleGrants(role, route.permission);
      expect((await send(route)).statusCode).toBe(allowed ? route.status : 403);
      expect(calls().map(({ method }) => method)).toEqual(allowed ? [route.name] : []);
    },
  );

  it.each(ROUTES)('$name: strangers reach nothing', async (route) => {
    expect((await send(route, false)).statusCode).toBe(401);
    const other = await send({ ...route, url: route.url.replace(TENANT_A, TENANT_B) });
    expect(other.statusCode).toBe(404);
    expect(calls()).toHaveLength(0);
  });

  it('answers with the ideas, and with nulls before the first round', async () => {
    const board = { method: 'GET', url: BASE } as const;
    expect((await send(board)).json()).toEqual(ideaBoardDto());
    api.contentIdeasPort.found = { batch: null, research: null };
    expect((await send(board)).json()).toEqual({ batch: null, research: null });
    const research = await send({ method: 'PUT', url: `${BASE}/research` });
    expect(research.json()).toEqual(ideasJobDto());
  });

  it('passes the findings and the picks on as they came', async () => {
    expect((await send(SAVE)).json()).toEqual({ saved: 3 });
    expect((await send(ORDER)).json()).toEqual({ jobs: [productionJobDto({ kind: 'make' })] });
    await send({ ...ORDER, payload: { ideaIds: [IDEA_1], style: 'cutout-poster' } });
    await send({ ...ORDER, payload: { ideaIds: [IDEA_1], style: 'film-strip' } });
    await send({ ...ORDER, payload: { ideaIds: [IDEA_1], basis: 'new' } });
    await send({ ...ORDER, payload: { ideaIds: [IDEA_1], basis: 'template' } });
    expect(calls()).toEqual([
      { method: 'save', args: [SCOPE, BRAND_ID, FOUND] },
      { method: 'order', args: [SCOPE, BRAND_ID, [IDEA_1], undefined, undefined] },
      { method: 'order', args: [SCOPE, BRAND_ID, [IDEA_1], 'cutout-poster', undefined] },
      { method: 'order', args: [SCOPE, BRAND_ID, [IDEA_1], 'film-strip', undefined] },
      { method: 'order', args: [SCOPE, BRAND_ID, [IDEA_1], undefined, 'new'] },
      { method: 'order', args: [SCOPE, BRAND_ID, [IDEA_1], undefined, 'template'] },
    ]);
  });

  it('reads and switches the weekly order', async () => {
    const weekly = await send({ method: 'GET', url: `${BASE}/weekly` });
    expect(weekly.json()).toEqual({ enabled: false });
    const set = await send(SET_WEEKLY);
    expect(set.json()).toEqual({ enabled: true, changedAt: '2026-12-18T03:00:00.000Z' });
    await send({ ...SET_WEEKLY, payload: { enabled: false } });
    expect(calls().slice(1)).toEqual([
      { method: 'setWeekly', args: [SCOPE, BRAND_ID, true] },
      { method: 'setWeekly', args: [SCOPE, BRAND_ID, false] },
    ]);
  });

  it.each([{}, { enabled: 'yes' }, { enabled: null }, { enabled: true, extra: 1 }])(
    'setWeekly refuses %j',
    async (payload) => {
      expect((await send({ ...SET_WEEKLY, payload })).statusCode).toBe(400);
      expect(calls()).toHaveLength(0);
    },
  );

  it.each([
    ['save', { learned: {} }],
    ['save', { groups: [] }],
    ['save', { groups: [{ ...GROUP, ideas: [] }] }],
    ['save', { groups: [{ ...GROUP, audience: 'x' }] }],
    ['save', { groups: [{ ...GROUP, ideas: [IDEA, IDEA, { ...IDEA, extra: 1 }] }] }],
    ['save', { attempt: 0 }],
    ['order', { ideaIds: [] }],
    ['order', { ideaIds: ['x'] }],
    ['order', { extra: true }],
    ['order', { style: 'vintage' }],
    // A world of the studio engine is not a style.
    ['order', { style: 'doodle' }],
    ['order', { style: null }],
    ['order', { basis: 'scratch' }],
    ['order', { basis: 'Template' }],
    ['order', { basis: null }],
  ])('%s refuses %j', async (name, bad) => {
    const route = name === 'save' ? SAVE : ORDER;
    const sent = await send({ ...route, payload: { ...route.payload, ...bad } });
    expect(sent.statusCode).toBe(400);
    expect(calls()).toHaveLength(0);
  });

  it.each(ROUTES)('$name: a refusal keeps its status', async (route) => {
    api.contentIdeasPort.next = err(new AppError('CONFLICT', 'No'));
    expect((await send(route)).statusCode).toBe(409);
  });
});

describe('createContentIdeasAdapter', () => {
  const AT = new Date('2026-12-18T03:00:00.000Z');
  const job = {
    id: JOB_1,
    brandId: BRAND_ID,
    itemId: null,
    kind: 'ideas',
    style: null,
    basis: null,
    status: 'queued',
    attempts: 0,
    note: null,
    steps: [],
    requestedAt: AT,
    claimedAt: null,
    plan: null,
    template: null,
    finishedAt: null,
  } as unknown as ProductionJob;
  const bare = {
    id: IDEA_1,
    ...IDEA,
    group: 'คนทำงาน',
    audience: 'b2c',
    personaId: null,
    hookType: null,
    goal: null,
    sources: [],
    itemId: null,
  };
  const more = { hookType: 'question', goal: 'line_add', personaId: ALICE, itemId: ITEM_1 };
  const batch = {
    id: JOB_1,
    createdAt: AT,
    learned: FOUND.learned,
    ideas: [bare, { ...bare, ...more }, { ...bare, group: 'เจ้าสาว' }],
  } as unknown as IdeaBatch;
  const service = {
    board: vi.fn(() => Promise.resolve(ok({ batch, research: job }))),
    research: vi.fn(() => Promise.resolve(ok(job))),
    cancelResearch: vi.fn(() => Promise.resolve(ok(job))),
    save: vi.fn(() => Promise.resolve(ok(batch))),
    order: vi.fn(() => Promise.resolve(ok([job]))),
  };
  const setting = { enabled: true, changedBy: ALICE, changedAt: AT, lastOrderedAt: AT };
  const weekly = {
    get: vi.fn(() => Promise.resolve(ok<WeeklyIdeas>(setting))),
    set: vi.fn(() => Promise.resolve(ok<WeeklyIdeas>(setting))),
  };
  const port = createContentIdeasAdapter(service, weekly);
  const scope = SCOPE as Parameters<typeof port.board>[0];
  const ref = { tenantId: TENANT_A, brandId: BRAND_ID };
  const acting = { ...ref, actor: { type: 'user', id: ALICE } };
  const at = AT.toISOString();
  const jobDto = {
    id: JOB_1,
    brandId: BRAND_ID,
    kind: 'ideas',
    status: 'queued',
    attempt: 0,
    steps: [],
    requestedAt: at,
  };

  it('groups the ideas and leaves out what is not there', async () => {
    const plain = { id: IDEA_1, ...IDEA, audience: 'b2c', sources: [] };
    expect(await port.board(scope, BRAND_ID)).toEqual(
      ok({
        batch: {
          id: JOB_1,
          createdAt: at,
          learned: FOUND.learned,
          groups: [
            { name: 'คนทำงาน', ideas: [plain, { ...plain, ...more }] },
            { name: 'เจ้าสาว', ideas: [plain] },
          ],
        },
        research: jobDto,
      }),
    );
    expect(service.board).toHaveBeenCalledWith(ref);
    service.board.mockResolvedValueOnce(ok({ batch: null, research: null }) as never);
    expect(await port.board(scope, BRAND_ID)).toEqual(ok({ batch: null, research: null }));
  });

  it('switches the weekly order as the signed-in person, and never says who did', async () => {
    const dto = { enabled: true, changedAt: at, lastOrderedAt: at };
    expect(await port.setWeekly(scope, BRAND_ID, true)).toEqual(ok(dto));
    expect(weekly.set).toHaveBeenCalledWith({ ...acting, enabled: true });
    expect(await port.weekly(scope, BRAND_ID)).toEqual(ok(dto));
    expect(weekly.get).toHaveBeenCalledWith(ref);
    weekly.get.mockResolvedValueOnce(
      ok({ enabled: false, changedBy: null, changedAt: null, lastOrderedAt: null }),
    );
    expect(await port.weekly(scope, BRAND_ID)).toEqual(ok({ enabled: false }));
  });

  it('acts as the signed-in person', async () => {
    expect(await port.research(scope, BRAND_ID)).toEqual(ok(jobDto));
    expect(service.research).toHaveBeenCalledWith(acting);
    expect(await port.cancelResearch(scope, BRAND_ID)).toEqual(ok(jobDto));
    expect(service.cancelResearch).toHaveBeenCalledWith(acting);
    expect(await port.save(scope, BRAND_ID, FOUND)).toEqual(ok({ saved: 3 }));
    expect(service.save).toHaveBeenCalledWith({ ...acting, ...FOUND });
    expect(await port.order(scope, BRAND_ID, [IDEA_1])).toEqual(ok([jobDto]));
    expect(service.order).toHaveBeenCalledWith({ ...acting, ideaIds: [IDEA_1] });
    await port.order(scope, BRAND_ID, [IDEA_1], 'cutout-poster');
    expect(service.order).toHaveBeenLastCalledWith({
      ...acting,
      ideaIds: [IDEA_1],
      style: 'cutout-poster',
    });
    await port.order(scope, BRAND_ID, [IDEA_1], undefined, 'new');
    expect(service.order).toHaveBeenLastCalledWith({ ...acting, ideaIds: [IDEA_1], basis: 'new' });
  });
});

describe('createCustomerSource', () => {
  type Args = Parameters<typeof createCustomerSource>;
  const source = (personas: unknown, profile: unknown) => {
    const listPersonas = vi.fn(() => Promise.resolve(personas));
    const parts = [
      { listPersonas },
      { getApprovedProfile: () => Promise.resolve(profile) },
    ] as unknown as Args;
    const found = createCustomerSource(...parts);
    return { listPersonas, customers: (of: never) => found.customers(of) };
  };
  const ref = { tenantId: TENANT_A, brandId: BRAND_ID } as never;
  const missing = err(new AppError('NOT_FOUND', 'none'));
  const down = err(new AppError('DEPENDENCY_UNAVAILABLE', 'down'));

  it('reads confirmed personas and the approved profile', async () => {
    const persona = { id: ALICE, name: 'มด', audience: 'b2c' };
    const found = source(
      ok([{ ...persona, status: 'confirmed' }]),
      ok({ profile: { audiences: [{ name: 'เจ้าสาว', description: 'x' }] } }),
    );
    expect(await found.customers(ref)).toEqual({ personas: [persona], audiences: ['เจ้าสาว'] });
    expect(found.listPersonas).toHaveBeenCalledWith(ref, { status: 'confirmed', limit: 200 });
  });

  it('works without a profile, but never hides a failure', async () => {
    expect(await source(ok([]), missing).customers(ref)).toEqual({ personas: [], audiences: [] });
    await expect(source(down, missing).customers(ref)).rejects.toThrow('down');
    await expect(source(ok([]), down).customers(ref)).rejects.toThrow('down');
  });
});
