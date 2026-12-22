/** Orders to learn from the inspiration board, against PostgreSQL 17 (ADR 0078). */
import { createDatabase, type Database } from '@agency-os/db';
import { uuidV7Generator, type AppError, type Result, type TenantId } from '@agency-os/kernel';
import { ManualClock, withClient } from '@agency-os/testing';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { createIdeaService } from '../src/application/idea-service.js';
import {
  createLearningService,
  MAX_LEARNING_ORDERS_PER_DAY,
  type LearningService,
} from '../src/application/learning-service.js';
import type { BrandRef } from '../src/application/ports.js';
import {
  createProductionService,
  type ProductionService,
} from '../src/application/production-service.js';
import type { ProductionJob } from '../src/domain/production.js';
import { createKyselyContentUnitOfWork } from '../src/infrastructure/kysely-content.js';

const { adminUrl, appUrl } = inject('postgres');
const ids = uuidV7Generator;
const BOT = { type: 'agent' as const, id: 'inspiration-key:1' };
const GAM = { type: 'user' as const, id: 'gam' };
const WORKER = { type: 'user' as const, id: 'worker' };
const HOUR = 3_600_000;

function value<T>(result: Result<T, AppError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}
function present<T>(row: T | null): T {
  if (row === null) throw new Error('expected a job');
  return row;
}
const problem = (result: Result<unknown, AppError>) =>
  result.ok ? 'ok' : [result.error.code, result.error.details?.['reason']];

describe('learning orders (PostgreSQL)', () => {
  let db: Database;
  let learning: LearningService;
  let production: ProductionService;
  let ref: BrandRef;
  const known = new Set<string>();
  const clock = new ManualClock('2026-12-22T03:00:00.000Z');

  beforeAll(() => {
    db = createDatabase({
      connectionString: appUrl,
      applicationName: 'content-learning-tests',
      maxConnections: 6,
      connectionTimeoutMs: 5_000,
      idleTimeoutMs: 1_000,
      statementTimeoutMs: 10_000,
      lockTimeoutMs: 5_000,
      idleInTransactionTimeoutMs: 10_000,
      tls: 'disabled',
    });
    const brands = {
      brandExists: ({ brandId }: BrandRef) => Promise.resolve(known.has(brandId)),
    };
    const deps = { uow: createKyselyContentUnitOfWork({ db, ids, clock }), brands, ids, clock };
    learning = createLearningService(deps);
    production = createProductionService(deps);
  });
  afterAll(() => db.destroy());

  async function brand(tenantId: TenantId = ids.next<'TenantId'>()): Promise<BrandRef> {
    const brandId = ids.next<'BrandId'>();
    await withClient(adminUrl, async (client) => {
      await client.query(
        'INSERT INTO core.tenants (id, slug, name) VALUES ($1, $2, $2) ON CONFLICT DO NOTHING',
        [tenantId, `lq-${randomBytes(5).toString('hex')}`],
      );
      await client.query(
        'INSERT INTO brand_brain.brands (id, tenant_id, name) VALUES ($1, $2, $3)',
        [brandId, tenantId, `Brand ${brandId}`],
      );
    });
    known.add(brandId);
    return { tenantId, brandId };
  }
  beforeEach(async () => {
    ref = await brand();
  });

  const arrived = (of: BrandRef = ref) => learning.linksArrived({ ...of, actor: BOT });
  const take = async () =>
    value(await production.take({ tenantId: ref.tenantId, actor: WORKER, kinds: ['learn'] }));
  const finish = (job: ProductionJob, attempt = job.attempts) =>
    learning.finish({ ...ref, actor: WORKER, jobId: job.id, attempt });

  it('queues one order however many links arrive, also at the same moment', async () => {
    const orders = await Promise.all([arrived(), arrived(), arrived()]);
    const jobs = orders.map((order) => present(value(order)));
    expect(new Set(jobs.map((job) => job.id)).size).toBe(1);
    expect(jobs[0]).toMatchObject({
      kind: 'learn',
      status: 'queued',
      itemId: null,
      style: null,
      basis: null,
      requestedBy: BOT,
    });
    // Links that come while Claude works join that order.
    const taken = present(await take());
    expect(present(value(await arrived())).id).toBe(taken.id);
  });

  it('is taken, reported and finished like any order, and then new links queue another', async () => {
    const first = present(value(await arrived()));
    const taken = present(await take());
    expect(taken).toMatchObject({ id: first.id, status: 'working', attempts: 1 });
    value(
      await production.report({
        ...ref,
        actor: WORKER,
        jobId: taken.id,
        attempt: 1,
        report: { outcome: 'working', note: 'กำลังอ่านลิงก์' },
      }),
    );
    expect(value(await finish(taken))).toMatchObject({ status: 'done' });
    expect(value(await learning.state(ref))).toMatchObject({ id: first.id, status: 'done' });
    expect(problem(await finish(taken))).toEqual(['CONFLICT', 'not_yours']);
    expect(await take()).toBeNull();
    expect(present(value(await arrived())).id).not.toBe(first.id);
    const audit = await withClient(adminUrl, (client) =>
      client.query<{ action: string }>(
        `SELECT action FROM core.audit_events WHERE tenant_id = $1 ORDER BY seq`,
        [ref.tenantId],
      ),
    );
    expect(audit.rows.map((row) => row.action)).toEqual([
      'content.production_requested',
      'content.production_taken',
      'content.production_done',
      'content.production_requested',
    ]);
  });

  it('caps what links alone may order in a day, but never a person', async () => {
    for (let index = 0; index < MAX_LEARNING_ORDERS_PER_DAY; index += 1) {
      value(await arrived());
      value(await finish(present(await take())));
      clock.advance(60_000);
    }
    expect(value(await arrived())).toBeNull();
    const asked = value(await learning.request({ ...ref, actor: GAM }));
    expect(asked).toMatchObject({ status: 'queued', requestedBy: GAM });
    expect(value(await learning.request({ ...ref, actor: GAM })).id).toBe(asked.id);
    value(await finish(present(await take())));
    clock.advance(25 * HOUR);
    expect(present(value(await arrived())).status).toBe('queued');
  });

  it('neither hides nor closes an order for ideas, and never shows among the pieces', async () => {
    const ideas = createIdeas();
    const research = value(await ideas.research({ ...ref, actor: GAM }));
    const learn = present(value(await arrived()));
    expect(value(await ideas.board(ref)).research?.id).toBe(research.id);
    expect(value(await production.queue(ref)).jobs.map((job) => job.id)).toEqual([research.id]);
    expect(value(await learning.state(ref))?.id).toBe(learn.id);
    const taken = present(
      value(await production.take({ tenantId: ref.tenantId, actor: WORKER, kinds: ['ideas'] })),
    );
    expect(problem(await finish(taken))).toEqual(['CONFLICT', 'not_learning']);
  });

  it('keeps brands and workspaces apart, and says when a brand or an order is unknown', async () => {
    const sister = await brand(ref.tenantId);
    const stranger = await brand();
    const mine = present(value(await arrived()));
    expect(present(value(await arrived(sister))).id).not.toBe(mine.id);
    expect(value(await learning.state(stranger))).toBeNull();
    const ghost = { ...ref, brandId: ids.next<'BrandId'>() };
    for (const result of [
      await arrived(ghost),
      await learning.request({ ...ghost, actor: GAM }),
      await learning.state(ghost),
      await learning.finish({ ...stranger, actor: WORKER, jobId: mine.id, attempt: 1 }),
    ]) {
      expect(problem(result)).toEqual(['NOT_FOUND', undefined]);
    }
  });

  it('has no plan, and the database keeps the order bare', async () => {
    const job = present(value(await arrived()));
    const change = (set: string) =>
      withClient(adminUrl, (client) =>
        client.query(`UPDATE content.production_jobs SET ${set} WHERE id = $1`, [job.id]),
      );
    await expect(change("style = 'cutout-poster'")).rejects.toThrow(
      'production_jobs_learn_is_bare',
    );
    await expect(change("instruction = 'x'")).rejects.toThrow('production_jobs_');
    await expect(change("kind = 'make'")).rejects.toThrow('production_jobs_item_fits_kind');
    await expect(
      withClient(adminUrl, (client) =>
        client.query(
          `INSERT INTO content.production_jobs
             (id, tenant_id, brand_id, kind, status, requested_by_type, requested_by_id, requested_at)
           VALUES ($1, $2, $3, 'learn', 'queued', 'user', 'x', now())`,
          [ids.next(), ref.tenantId, ref.brandId],
        ),
      ),
    ).rejects.toThrow('production_jobs_one_open_learn_idx');
  });

  const createIdeas = () =>
    createIdeaService({
      uow: createKyselyContentUnitOfWork({ db, ids, clock }),
      brands: {
        brandExists: ({ brandId }) => Promise.resolve(known.has(brandId)),
        businessModel: () => Promise.resolve({ businessModel: null, claimPacks: [] }),
      },
      customers: { customers: () => Promise.reject(new Error('not asked')) },
      ids,
      clock,
    });
});
