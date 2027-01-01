/** A brand's weekly order for ideas against PostgreSQL 17 (ADR 0082). */
import { createDatabase as open, type Database } from '@agency-os/db';
import { AppError, err, ok, uuidV7Generator, type Result, type TenantId } from '@agency-os/kernel';
import { ManualClock, withClient } from '@agency-os/testing';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { createIdeaService, type IdeaService } from '../src/application/idea-service.js';
import type { BrandRef, BrandSource } from '../src/application/ports.js';
import {
  createWeeklyIdeasRunner,
  WEEKLY_IDEAS_ACTOR,
} from '../src/application/weekly-ideas-runner.js';
import {
  createWeeklyIdeasService,
  type WeeklyIdeasService,
} from '../src/application/weekly-ideas-service.js';
import { createKyselyContentUnitOfWork } from '../src/infrastructure/kysely-content.js';
import { createWeeklyIdeasTenantDirectory } from '../src/infrastructure/kysely-weekly-ideas.js';

const { adminUrl, appUrl, relayUrl } = inject('postgres');
const ids = uuidV7Generator;
const PERSON = { type: 'user' as const, id: 'person-1' };
/** Monday 4 January 2027, 08:00 in Bangkok. */
const MONDAY = '2027-01-04T01:00:00.000Z';

function value<T>(result: Result<T, AppError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}
const query = <T>(sql: string, params: unknown[] = []) =>
  withClient(adminUrl, async (client) => (await client.query<T & object>(sql, params)).rows);

describe('weekly ideas (PostgreSQL)', () => {
  let db: Database;
  let relay: Database;
  let ideas: IdeaService;
  let service: WeeklyIdeasService;
  let research: ReturnType<typeof vi.fn<IdeaService['research']>>;
  const onFailure = vi.fn();
  const clock = new ManualClock(MONDAY);
  const known = new Set<string>();
  const brands: BrandSource = {
    brandExists: (ref) => Promise.resolve(known.has(`${ref.tenantId}${ref.brandId}`)),
    approvedGuardrails: () => Promise.resolve(null),
    businessModel: (ref) =>
      Promise.resolve(
        known.has(`${ref.tenantId}${ref.brandId}`) ? { businessModel: null, claimPacks: [] } : null,
      ),
  };
  const connect = (url: string) =>
    open({
      connectionString: url,
      applicationName: 'weekly-ideas-tests',
      maxConnections: 4,
      connectionTimeoutMs: 5_000,
      idleTimeoutMs: 1_000,
      statementTimeoutMs: 10_000,
      lockTimeoutMs: 5_000,
      idleInTransactionTimeoutMs: 10_000,
      tls: 'disabled',
    });
  const uow = () => createKyselyContentUnitOfWork({ db, ids, clock });
  const runner = () =>
    createWeeklyIdeasRunner({ uow: uow(), ideas: { research }, clock, onFailure });

  beforeAll(() => {
    db = connect(appUrl);
    relay = connect(relayUrl);
    const unit = uow();
    ideas = createIdeaService({
      uow: unit,
      brands,
      customers: { customers: () => Promise.resolve({ personas: [], audiences: [] }) },
      ids,
      clock,
    });
    service = createWeeklyIdeasService({ uow: unit, brands, clock });
  });
  afterAll(async () => {
    await db.destroy();
    await relay.destroy();
  });

  async function brand(tenantId: TenantId = ids.next<'TenantId'>()): Promise<BrandRef> {
    const brandId = ids.next<'BrandId'>();
    await withClient(adminUrl, async (client) => {
      await client.query(
        'INSERT INTO core.tenants (id, slug, name) VALUES ($1, $2, $2) ON CONFLICT DO NOTHING',
        [tenantId, `wk-${randomBytes(5).toString('hex')}`],
      );
      await client.query(
        'INSERT INTO brand_brain.brands (id, tenant_id, name) VALUES ($1, $2, $3)',
        [brandId, tenantId, `Brand ${brandId}`],
      );
    });
    known.add(`${tenantId}${brandId}`);
    return { tenantId, brandId };
  }
  const switchOn = (ref: BrandRef) => service.set({ ...ref, actor: PERSON, enabled: true });
  const jobs = (ref: BrandRef) =>
    query<{ kind: string; requested_by_id: string }>(
      `SELECT kind, requested_by_id FROM content.production_jobs WHERE brand_id = $1`,
      [ref.brandId],
    );

  beforeEach(() => {
    clock.set(MONDAY);
    onFailure.mockClear();
    // The real service by default; a test replaces it to make a brand fail.
    research = vi.fn<IdeaService['research']>((command) => ideas.research(command));
  });

  it('is off for a brand that was never switched, and keeps it off', async () => {
    const ref = await brand();
    expect(value(await service.get(ref))).toEqual({
      enabled: false,
      changedBy: null,
      changedAt: null,
      lastOrderedAt: null,
    });
    expect(await runner().order(ref.tenantId)).toEqual({
      enabled: 0,
      ordered: 0,
      skipped: 0,
      failed: 0,
    });
    expect(await jobs(ref)).toEqual([]);
  });

  it('switches on and off by a person, with an audit line each time', async () => {
    const ref = await brand();
    const on = value(await switchOn(ref));
    expect(on).toMatchObject({ enabled: true, changedBy: 'person-1', lastOrderedAt: null });
    expect(value(await service.get(ref))).toEqual(on);
    clock.set('2027-01-05T01:00:00.000Z');
    const off = value(await service.set({ ...ref, actor: PERSON, enabled: false }));
    expect(off).toMatchObject({ enabled: false, changedAt: new Date('2027-01-05T01:00:00.000Z') });
    const lines = await query<{ metadata: { enabled: boolean; before: boolean } }>(
      `SELECT metadata FROM core.audit_events
        WHERE target_id = $1 AND action = 'content.weekly_ideas_set' ORDER BY occurred_at, id`,
      [ref.brandId],
    );
    expect(lines.map(({ metadata }) => [metadata.before, metadata.enabled])).toEqual([
      [false, true],
      [true, false],
    ]);
  });

  it('refuses a worker or agent, an unknown brand and a brand of another tenant', async () => {
    const ref = await brand();
    for (const type of ['system', 'agent'] as const) {
      const refused = await service.set({ ...ref, actor: { type, id: 'x' }, enabled: true });
      expect(refused.ok ? 'ok' : refused.error.code).toBe('FORBIDDEN');
    }
    const stranger = { tenantId: ids.next<'TenantId'>(), brandId: ids.next<'BrandId'>() };
    for (const result of [
      await service.get(stranger),
      await service.set({ ...stranger, actor: PERSON, enabled: true }),
    ]) {
      expect(result.ok ? 'ok' : result.error.code).toBe('NOT_FOUND');
    }
    const other = await brand();
    await switchOn(other);
    const crossed = await service.get({ tenantId: ref.tenantId, brandId: other.brandId });
    expect(crossed.ok ? 'ok' : crossed.error.code).toBe('NOT_FOUND');
    expect(value(await service.get(ref)).enabled).toBe(false);
  });

  it('orders ideas for a brand that is on, once per week', async () => {
    const ref = await brand();
    await switchOn(ref);
    expect(await runner().order(ref.tenantId)).toMatchObject({ enabled: 1, ordered: 1, failed: 0 });
    expect(await jobs(ref)).toEqual([{ kind: 'ideas', requested_by_id: WEEKLY_IDEAS_ACTOR.id }]);
    expect(value(await service.get(ref)).lastOrderedAt).toEqual(new Date(MONDAY));
    const audit = await query<{ actor_type: string }>(
      `SELECT actor_type FROM core.audit_events
        WHERE target_id = $1 AND action = 'content.production_requested'`,
      [ref.brandId],
    );
    expect(audit).toEqual([{ actor_type: 'system' }]);

    // The catch-up run and a second run later the same week place nothing.
    clock.set('2027-01-04T05:00:00.000Z');
    expect(await runner().order(ref.tenantId)).toMatchObject({ ordered: 0, skipped: 1 });
    clock.set('2027-01-10T16:00:00.000Z');
    expect(await runner().order(ref.tenantId)).toMatchObject({ ordered: 0, skipped: 1 });
    expect(await jobs(ref)).toHaveLength(1);
  });

  it('orders again the next week, and keeps an order that is still open', async () => {
    const ref = await brand();
    await switchOn(ref);
    await runner().order(ref.tenantId);
    clock.set('2027-01-11T01:00:00.000Z');
    expect(await runner().order(ref.tenantId)).toMatchObject({ ordered: 1, skipped: 0 });
    // Last week's order was never taken, so the same open order is kept, not a second one.
    expect(await jobs(ref)).toHaveLength(1);
    expect(value(await service.get(ref)).lastOrderedAt).toEqual(
      new Date('2027-01-11T01:00:00.000Z'),
    );
  });

  it('switching off stops the order, and switching on again keeps the week it was made', async () => {
    const ref = await brand();
    await switchOn(ref);
    await runner().order(ref.tenantId);
    value(await service.set({ ...ref, actor: PERSON, enabled: false }));
    clock.set('2027-01-11T01:00:00.000Z');
    expect(await runner().order(ref.tenantId)).toMatchObject({ enabled: 0, ordered: 0 });
    await switchOn(ref);
    expect(value(await service.get(ref)).lastOrderedAt).toEqual(new Date(MONDAY));
  });

  it('orders for two brands, and one that fails never stops the other', async () => {
    const good = await brand();
    const bad = await brand(good.tenantId);
    await switchOn(bad);
    await switchOn(good);
    research.mockImplementation((command) =>
      command.brandId === bad.brandId
        ? Promise.resolve(err(new AppError('INTERNAL', 'down')))
        : ideas.research(command),
    );
    expect(await runner().order(good.tenantId)).toEqual({
      enabled: 2,
      ordered: 1,
      skipped: 0,
      failed: 1,
    });
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(bad, expect.any(AppError));
    expect(await jobs(good)).toHaveLength(1);
    expect(await jobs(bad)).toEqual([]);
    expect(value(await service.get(bad)).lastOrderedAt).toBeNull();

    // A brand that throws is the same; the next run tries the failed one again.
    research.mockImplementation((command) =>
      command.brandId === bad.brandId
        ? Promise.reject(new Error('boom'))
        : Promise.resolve(ok({} as never)),
    );
    expect(await runner().order(good.tenantId)).toMatchObject({
      ordered: 0,
      skipped: 1,
      failed: 1,
    });
    research.mockImplementation((command) => ideas.research(command));
    expect(await runner().order(good.tenantId)).toMatchObject({
      ordered: 1,
      skipped: 1,
      failed: 0,
    });
    expect(await jobs(bad)).toHaveLength(1);
  });

  it('is isolated per tenant and lists only tenants that have a brand switched on', async () => {
    const mine = await brand();
    const idle = await brand();
    const off = await brand();
    await switchOn(mine);
    await switchOn(off);
    value(await service.set({ ...off, actor: PERSON, enabled: false }));

    // Another tenant's row is invisible to this tenant's scope.
    const none = await createKyselyContentUnitOfWork({ db, ids, clock }).run(
      { tenantId: idle.tenantId },
      (tx) => tx.weeklyIdeas.enabledBrands(),
    );
    expect(none).toEqual([]);

    const directory = createWeeklyIdeasTenantDirectory(relay);
    const listed = await directory.withWeeklyIdeas({ limit: 1_000 });
    expect(listed).toContain(mine.tenantId);
    expect(listed).not.toContain(idle.tenantId);
    expect(listed).not.toContain(off.tenantId);
    expect(await directory.withWeeklyIdeas({ after: mine.tenantId, limit: 1 })).not.toContain(
      mine.tenantId,
    );
    // The scheduler role reads no more than the tenant and the flag.
    await expect(
      relay.selectFrom('content.weekly_idea_settings').select('changed_by_id').execute(),
    ).rejects.toThrow();
  });
});
