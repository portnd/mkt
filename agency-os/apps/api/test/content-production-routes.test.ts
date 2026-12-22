import type { ProductionJob, ProductionService, LearningService } from '@agency-os/content';
import { AppError, err, ok } from '@agency-os/kernel';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContentProductionAdapter } from '../src/adapters/content-production.js';
import { ROLES, roleGrants, type Permission } from '../src/auth/permissions.js';
import { JOB_1, planDto, productionJobDto } from './content-production-fakes.js';
import {
  ALICE,
  BRAND_ID,
  createTestApi,
  ITEM_1,
  TENANT_A,
  TENANT_B,
  type TestApi,
} from './fakes.js';

const BRAND = `/v1/tenants/${TENANT_A}/brands/${BRAND_ID}/content`;
const ITEM = `${BRAND}/items/${ITEM_1}/production`;
const TAKE = `/v1/tenants/${TENANT_A}/content/production/take`;
const SCOPE = { tenantId: TENANT_A, userId: ALICE };
const REPORT = { attempt: 1, outcome: 'blocked', note: 'ไม่มีรูปจริง' };
const KEEP = { title: 'ถาม-ตอบราคา', use: 'ลูกค้ากังวลเรื่องราคา', group: 'hook' };
const NINE_STYLES = [
  'cutout-poster',
  'doodle-room',
  'cover-story',
  'swatch-deck',
  'photo-pinboard',
  'grid-reveal',
  'type-beat',
  'chat-bubble',
  'film-strip',
];

interface RouteCase {
  readonly name: string;
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly url: string;
  readonly permission: Permission;
  readonly payload?: Record<string, unknown>;
}
const ROUTES: readonly RouteCase[] = [
  { name: 'queue', method: 'GET', url: `${BRAND}/production`, permission: 'content.draft.read' },
  { name: 'state', method: 'GET', url: ITEM, permission: 'content.draft.read' },
  { name: 'order', method: 'PUT', url: ITEM, permission: 'content.write' },
  { name: 'cancel', method: 'POST', url: `${ITEM}/cancel`, permission: 'content.write' },
  {
    name: 'report',
    method: 'POST',
    url: `${BRAND}/production/${JOB_1}/report`,
    permission: 'content.write',
    payload: REPORT,
  },
  { name: 'take', method: 'POST', url: TAKE, permission: 'content.write' },
  {
    name: 'keep as template',
    method: 'PUT',
    url: `${ITEM}/template`,
    permission: 'content.write',
    payload: KEEP,
  },
  {
    name: 'finish template',
    method: 'POST',
    url: `${BRAND}/production/${JOB_1}/template`,
    permission: 'content.write',
    payload: { attempt: 1, name: 'price-worry' },
  },
  {
    name: 'plan',
    method: 'PUT',
    url: `${BRAND}/production/${JOB_1}/plan`,
    permission: 'content.write',
    payload: { attempt: 1, plan: planDto() },
  },
];

describe('content production routes', () => {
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
    api.contentProductionPort.calls.length = 0;
    api.contentProductionPort.next = undefined;
    api.contentProductionPort.job = productionJobDto();
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
  });
  const send = (route: Pick<RouteCase, 'method' | 'url' | 'payload'>, auth = true) =>
    api.app.inject({
      method: route.method,
      url: route.url,
      headers: auth ? { authorization: `Bearer ${token}` } : {},
      ...(route.payload !== undefined && { payload: route.payload }),
    });
  const calls = () => api.contentProductionPort.calls;

  it.each(ROUTES.flatMap((route) => ROLES.map((role) => [route.name, role, route] as const)))(
    '%s as %s follows its permission',
    async (_name, role, route) => {
      api.world.roles.set(`${ALICE}:${TENANT_A}`, role);
      const allowed = roleGrants(role, route.permission);
      expect((await send(route)).statusCode).toBe(allowed ? 200 : 403);
      expect(calls().length > 0).toBe(allowed);
    },
  );

  it('keeps clients out of the workshop', () => {
    for (const role of ROLES.filter((name) => name.startsWith('client_'))) {
      expect(roleGrants(role, 'content.draft.read')).toBe(false);
      expect(roleGrants(role, 'content.write')).toBe(false);
    }
  });

  it.each(ROUTES)('$name: strangers reach nothing', async (route) => {
    expect((await send(route, false)).statusCode).toBe(401);
    const other = await send({ ...route, url: route.url.replace(TENANT_A, TENANT_B) });
    expect(other.statusCode).toBe(404);
    expect(calls()).toHaveLength(0);
  });

  it('answers with the order, or null when there is none', async () => {
    expect((await send({ method: 'GET', url: `${BRAND}/production` })).json()).toEqual({
      jobs: [productionJobDto()],
    });
    expect((await send({ method: 'PUT', url: ITEM })).json()).toEqual(productionJobDto());
    for (const route of [
      { method: 'GET', url: ITEM },
      { method: 'POST', url: TAKE },
    ] as const) {
      api.contentProductionPort.job = productionJobDto();
      expect((await send(route)).json()).toEqual({ job: productionJobDto() });
      api.contentProductionPort.job = null;
      expect((await send(route)).json()).toEqual({ job: null });
    }
  });

  it('orders in the style asked for, else leaves it out, and refuses one it does not know', async () => {
    await send({ method: 'PUT', url: ITEM, payload: { style: 'cutout-poster' } });
    await send({ method: 'PUT', url: ITEM, payload: {} });
    await send({ method: 'PUT', url: ITEM });
    expect(calls().map(({ args }) => args.slice(1))).toEqual([
      [BRAND_ID, ITEM_1, 'cutout-poster', undefined, undefined],
      [BRAND_ID, ITEM_1, undefined, undefined, undefined],
      [BRAND_ID, ITEM_1, undefined, undefined, undefined],
    ]);
    calls().length = 0;
    for (const payload of [
      { style: 'vintage' },
      // A world of the studio engine is not a style.
      { style: 'cut' },
      { style: 'Doodle-Room' },
      { style: null },
      { style: 'cutout-poster', extra: 1 },
    ]) {
      expect((await send({ method: 'PUT', url: ITEM, payload })).statusCode).toBe(400);
    }
    expect(calls()).toHaveLength(0);
  });

  it('passes on what the team tells Claude with the order, and refuses a wall of text (ADR 0073)', async () => {
    calls().length = 0;
    const said = 'ลองหาจาก Pixabay ด้วย';
    expect(
      (await send({ method: 'PUT', url: ITEM, payload: { instruction: said } })).statusCode,
    ).toBe(200);
    expect(calls().map(({ args }) => args.slice(1))).toEqual([
      [BRAND_ID, ITEM_1, undefined, undefined, said],
    ]);
    calls().length = 0;
    // The service holds the real limit (600 characters); the route only stops absurd bodies.
    for (const payload of [
      { instruction: 'ก'.repeat(2401) },
      { instruction: 7 },
      { instruction: null },
    ]) {
      expect((await send({ method: 'PUT', url: ITEM, payload })).statusCode).toBe(400);
    }
    expect(calls()).toHaveLength(0);
  });

  it('orders in every one of the nine styles (founder, 19 Dec 2026)', async () => {
    calls().length = 0;
    for (const style of NINE_STYLES) {
      expect((await send({ method: 'PUT', url: ITEM, payload: { style } })).statusCode).toBe(200);
    }
    expect(calls().map(({ args }) => args[3])).toEqual(NINE_STYLES);
  });

  it('orders from a template or new as asked, else leaves it out, and refuses another', async () => {
    calls().length = 0;
    await send({ method: 'PUT', url: ITEM, payload: { basis: 'new' } });
    await send({
      method: 'PUT',
      url: ITEM,
      payload: { style: 'cutout-poster', basis: 'template' },
    });
    expect(calls().map(({ args }) => args.slice(1))).toEqual([
      [BRAND_ID, ITEM_1, undefined, 'new', undefined],
      [BRAND_ID, ITEM_1, 'cutout-poster', 'template', undefined],
    ]);
    calls().length = 0;
    for (const payload of [{ basis: 'scratch' }, { basis: '' }, { basis: null }]) {
      expect((await send({ method: 'PUT', url: ITEM, payload })).statusCode).toBe(400);
    }
    expect(calls()).toHaveLength(0);
  });

  it('takes only the kinds asked for, and refuses a kind it does not know', async () => {
    calls().length = 0;
    await send({ method: 'POST', url: TAKE, payload: { kinds: ['ideas'] } });
    expect(calls().at(-1)?.args.slice(1)).toEqual([['ideas']]);
    for (const payload of [{ kinds: [] }, { kinds: ['video'] }, { kinds: ['make'], extra: 1 }]) {
      expect((await send({ method: 'POST', url: TAKE, payload })).statusCode).toBe(400);
    }
  });

  it('orders a piece kept as a template, and refuses words out of bounds', async () => {
    const answer = await send({ method: 'PUT', url: `${ITEM}/template`, payload: KEEP });
    expect(answer.json()).toMatchObject({ kind: 'template', template: { group: 'hook' } });
    expect(calls().at(-1)).toEqual({
      method: 'keepAsTemplate',
      args: [SCOPE, BRAND_ID, ITEM_1, KEEP],
    });
    for (const payload of [
      { ...KEEP, title: '' },
      { ...KEEP, title: 'ก'.repeat(61) },
      { ...KEEP, use: 'ข'.repeat(301) },
      { ...KEEP, group: 'sales' },
      { ...KEEP, extra: 1 },
      { title: 'ก', use: 'ข' },
    ]) {
      expect((await send({ method: 'PUT', url: `${ITEM}/template`, payload })).statusCode).toBe(
        400,
      );
    }
  });

  it('says a template is saved for the try it belongs to', async () => {
    const url = `${BRAND}/production/${JOB_1}/template`;
    const answer = await send({ method: 'POST', url, payload: { attempt: 2, name: 'price' } });
    expect(answer.json()).toMatchObject({ status: 'done', template: { name: 'price' } });
    expect(calls().at(-1)).toEqual({
      method: 'finishTemplate',
      args: [SCOPE, BRAND_ID, JOB_1, { attempt: 2, name: 'price' }],
    });
    for (const payload of [{ attempt: 0, name: 'x' }, { attempt: 1, name: '' }, { attempt: 1 }]) {
      expect((await send({ method: 'POST', url, payload })).statusCode).toBe(400);
    }
  });

  it('says an order to learn is done for the try it belongs to', async () => {
    const url = `${BRAND}/production/${JOB_1}/learned`;
    const answer = await send({ method: 'POST', url, payload: { attempt: 2 } });
    expect(answer.json()).toMatchObject({ kind: 'learn', status: 'done' });
    expect(calls().at(-1)).toEqual({
      method: 'finishLearning',
      args: [SCOPE, BRAND_ID, JOB_1, { attempt: 2 }],
    });
    for (const payload of [{ attempt: 0 }, {}, { attempt: 1, name: 'x' }]) {
      expect((await send({ method: 'POST', url, payload })).statusCode).toBe(400);
    }
  });

  it('passes a report on and refuses a malformed one', async () => {
    const url = `${BRAND}/production/${JOB_1}/report`;
    await send({ method: 'POST', url, payload: REPORT });
    expect(calls()).toEqual([{ method: 'report', args: [SCOPE, BRAND_ID, JOB_1, REPORT] }]);
    calls().length = 0;
    for (const bad of [
      { outcome: 'done' },
      { note: '' },
      { note: 'x'.repeat(501) },
      { attempt: 0 },
      { extra: true },
    ]) {
      const payload = { ...REPORT, ...bad };
      expect((await send({ method: 'POST', url, payload })).statusCode).toBe(400);
    }
    expect(calls()).toHaveLength(0);
  });

  it('passes a plan on, and refuses half a plan', async () => {
    const url = `${BRAND}/production/${JOB_1}/plan`;
    const payload = { attempt: 1, plan: planDto() };
    expect((await send({ method: 'PUT', url, payload })).json()).toMatchObject({
      plan: planDto(),
    });
    expect(calls()).toEqual([{ method: 'plan', args: [SCOPE, BRAND_ID, JOB_1, payload] }]);
    calls().length = 0;
    const { look } = planDto();
    for (const bad of [
      { format: '' },
      { message: '' },
      { rejected: ['one'] },
      { material: [] },
      { look: { ...look, ground: 'yellow' } },
      { look: { ...look, mood: 'fun' } },
      { extra: true },
    ]) {
      const half = { attempt: 1, plan: { ...planDto(), ...bad } };
      expect((await send({ method: 'PUT', url, payload: half })).statusCode).toBe(400);
    }
    expect(calls()).toHaveLength(0);
  });

  it.each(ROUTES)('$name: a refusal keeps its reason', async (route) => {
    api.contentProductionPort.next = err(
      new AppError('CONFLICT', 'No', { details: { reason: 'not_yours' } }),
    );
    expect((await send(route)).statusCode).toBe(409);
  });
});

describe('createContentProductionAdapter', () => {
  const AT = new Date('2026-12-18T03:00:00.000Z');
  const job = {
    id: JOB_1,
    tenantId: TENANT_A,
    brandId: BRAND_ID,
    itemId: ITEM_1,
    kind: 'make',
    style: 'cutout-poster',
    basis: 'new',
    status: 'queued',
    attempts: 0,
    note: null,
    steps: [],
    requestedBy: { type: 'user', id: ALICE },
    requestedAt: AT,
    claimedBy: null,
    claimedAt: null,
    plan: null,
    template: null,
    instruction: null,
    leaseExpiresAt: null,
    finishedAt: null,
  } as unknown as ProductionJob;
  const service = {
    order: vi.fn(() => Promise.resolve(ok(job))),
    cancel: vi.fn(() => Promise.resolve(ok({ ...job, status: 'cancelled', finishedAt: AT }))),
    state: vi.fn(() => Promise.resolve(ok(null))),
    queue: vi.fn(() => Promise.resolve(ok({ jobs: [job] }))),
    take: vi.fn(() => Promise.resolve(ok<ProductionJob | null>(job))),
    plan: vi.fn(() => Promise.resolve(ok({ ...job, plan: planDto() }))),
    keepAsTemplate: vi.fn(() =>
      Promise.resolve(
        ok({
          ...job,
          kind: 'template',
          basis: null,
          template: { title: 'ก', use: 'ข', group: 'hook' },
        }),
      ),
    ),
    finishTemplate: vi.fn(() =>
      Promise.resolve(
        ok({
          ...job,
          kind: 'template',
          basis: null,
          status: 'done',
          finishedAt: AT,
          template: { title: 'ก', use: 'ข', group: 'hook', name: 'price' },
        }),
      ),
    ),
    report: vi.fn(() =>
      Promise.resolve(
        ok({
          ...job,
          status: 'working',
          attempts: 2,
          note: 'x',
          steps: [{ at: AT, note: 'x' }],
          claimedAt: AT,
        }),
      ),
    ),
  };
  const learning = {
    finish: vi.fn(() =>
      Promise.resolve(
        ok({ ...job, itemId: null, kind: 'learn', style: null, basis: null, status: 'done' }),
      ),
    ),
  };
  const port = createContentProductionAdapter(
    service as unknown as ProductionService,
    learning as unknown as LearningService,
  );
  const scope = { tenantId: TENANT_A, userId: ALICE } as Parameters<typeof port.take>[0];
  const ref = { tenantId: TENANT_A, brandId: BRAND_ID, itemId: ITEM_1 };
  const actor = { type: 'user', id: ALICE };
  const base = {
    id: JOB_1,
    brandId: BRAND_ID,
    itemId: ITEM_1,
    kind: 'make',
    style: 'cutout-poster',
    basis: 'new',
  };
  const requestedAt = AT.toISOString();

  it('leaves the item, the style and the basis out of an order for ideas', async () => {
    service.take.mockResolvedValueOnce(
      ok({ ...job, kind: 'ideas', itemId: null, style: null, basis: null }),
    );
    const taken = await port.take(scope);
    expect(taken).toMatchObject({ ok: true, value: { kind: 'ideas' } });
    expect(taken.ok && taken.value).not.toHaveProperty('itemId');
    expect(taken.ok && taken.value).not.toHaveProperty('style');
    expect(taken.ok && taken.value).not.toHaveProperty('basis');
  });

  it('orders in the style and from the basis asked for, and leaves them to the service otherwise', async () => {
    await port.order(scope, BRAND_ID, ITEM_1, 'cutout-poster');
    expect(service.order).toHaveBeenLastCalledWith({ ...ref, actor, style: 'cutout-poster' });
    await port.order(scope, BRAND_ID, ITEM_1, undefined, 'new');
    expect(service.order).toHaveBeenLastCalledWith({ ...ref, actor, basis: 'new' });
    await port.order(scope, BRAND_ID, ITEM_1);
    expect(service.order).toHaveBeenLastCalledWith({ ...ref, actor });
  });

  it('passes the team’s words to the service, and shows them on the order only when there are some', async () => {
    await port.order(scope, BRAND_ID, ITEM_1, undefined, undefined, 'ใช้มือผิวอื่นได้');
    expect(service.order).toHaveBeenLastCalledWith({ ...ref, actor, instruction: 'ใช้มือผิวอื่นได้' });
    service.take.mockResolvedValueOnce(ok({ ...job, instruction: 'ลองหาจาก Pixabay' }));
    const withWords = await port.take(scope);
    expect(withWords).toMatchObject({ ok: true, value: { instruction: 'ลองหาจาก Pixabay' } });
    service.take.mockResolvedValueOnce(ok(job));
    const without = await port.take(scope);
    expect(without.ok && without.value).not.toHaveProperty('instruction');
  });

  it('acts as the signed-in person and leaves out what is not there', async () => {
    const waiting = { ...base, status: 'queued', attempt: 0, steps: [], requestedAt };
    expect(await port.order(scope, BRAND_ID, ITEM_1)).toEqual(ok(waiting));
    expect(service.order).toHaveBeenCalledWith({ ...ref, actor });
    expect(await port.cancel(scope, BRAND_ID, ITEM_1)).toEqual(
      ok({ ...waiting, status: 'cancelled', finishedAt: requestedAt }),
    );
    expect(service.cancel).toHaveBeenCalledWith({ ...ref, actor });
    expect(await port.queue(scope, BRAND_ID)).toEqual(ok([waiting]));
    expect(await port.state(scope, BRAND_ID, ITEM_1)).toEqual(ok(null));
    expect(service.state).toHaveBeenCalledWith(ref);
    expect(await port.take(scope)).toEqual(ok(waiting));
    expect(service.take).toHaveBeenCalledWith({ tenantId: TENANT_A, actor });
    await port.take(scope, ['make']);
    expect(service.take).toHaveBeenLastCalledWith({ tenantId: TENANT_A, actor, kinds: ['make'] });
    service.take.mockResolvedValueOnce(ok(null));
    expect(await port.take(scope)).toEqual(ok(null));
  });

  it('writes the plan down for the try it belongs to, and shows it', async () => {
    expect(await port.plan(scope, BRAND_ID, JOB_1, { attempt: 2, plan: planDto() })).toMatchObject({
      ok: true,
      value: { id: JOB_1, plan: planDto() },
    });
    expect(service.plan).toHaveBeenCalledWith({
      tenantId: TENANT_A,
      brandId: BRAND_ID,
      actor,
      jobId: JOB_1,
      attempt: 2,
      plan: planDto(),
    });
  });

  it('keeps a piece as a template and finishes it, as the signed-in person', async () => {
    const keep = { title: 'ก', use: 'ข', group: 'hook' };
    expect(await port.keepAsTemplate(scope, BRAND_ID, ITEM_1, keep)).toEqual({
      ok: true,
      value: {
        id: JOB_1,
        brandId: BRAND_ID,
        itemId: ITEM_1,
        kind: 'template',
        style: 'cutout-poster',
        status: 'queued',
        attempt: 0,
        steps: [],
        template: keep,
        requestedAt,
      },
    });
    expect(service.keepAsTemplate).toHaveBeenCalledWith({ ...ref, actor, ...keep });
    const learned = await port.finishLearning(scope, BRAND_ID, JOB_1, { attempt: 1 });
    expect(learned).toMatchObject({ ok: true, value: { kind: 'learn', status: 'done' } });
    expect(learned.ok && 'itemId' in learned.value).toBe(false);
    expect(learning.finish).toHaveBeenCalledWith({
      tenantId: TENANT_A,
      brandId: BRAND_ID,
      actor,
      jobId: JOB_1,
      attempt: 1,
    });
    const done = await port.finishTemplate(scope, BRAND_ID, JOB_1, { attempt: 1, name: 'price' });
    expect(done).toMatchObject({
      ok: true,
      value: { template: { name: 'price' }, status: 'done' },
    });
    expect(service.finishTemplate).toHaveBeenCalledWith({
      tenantId: TENANT_A,
      brandId: BRAND_ID,
      actor,
      jobId: JOB_1,
      attempt: 1,
      name: 'price',
    });
  });

  it('sends a report with the try it belongs to', async () => {
    const report = { outcome: 'working', note: 'x' } as const;
    expect(await port.report(scope, BRAND_ID, JOB_1, { attempt: 2, ...report })).toEqual(
      ok({
        ...base,
        status: 'working',
        attempt: 2,
        note: 'x',
        steps: [{ at: requestedAt, note: 'x' }],
        requestedAt,
        takenAt: requestedAt,
      }),
    );
    expect(service.report).toHaveBeenCalledWith({
      tenantId: TENANT_A,
      brandId: BRAND_ID,
      actor,
      jobId: JOB_1,
      attempt: 2,
      report,
    });
  });
});
