/** The production queue against PostgreSQL 17 (ADR 0062). */
import { createDatabase, type Database } from '@agency-os/db';
import { uuidV7Generator, type AppError, type Result, type TenantId } from '@agency-os/kernel';
import { ManualClock, withClient } from '@agency-os/testing';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { createContentService, type ContentService } from '../src/application/content-service.js';
import type { BrandRef, BrandSource, ItemRef } from '../src/application/ports.js';
import {
  createProductionService,
  type ProductionService,
} from '../src/application/production-service.js';
import type { ProductionPlan } from '../src/domain/production-plan.js';
import {
  MAX_PRODUCTION_ATTEMPTS,
  PRODUCTION_LEASE_MS,
  type ProductionJob,
} from '../src/domain/production.js';
import { createKyselyContentUnitOfWork } from '../src/infrastructure/kysely-content.js';

const { adminUrl, appUrl } = inject('postgres');
const ids = uuidV7Generator;
const TEAM = { type: 'user' as const, id: 'team' };
const WORKER = { type: 'user' as const, id: 'worker' };

function value<T>(result: Result<T, AppError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}
const problem = (result: Result<unknown, AppError>) =>
  result.ok ? 'ok' : [result.error.code, result.error.details?.['reason']];

const GROUNDS = ['#fbe571', '#3c81e4', '#ec695c'] as const;
const plan = (n = 0): ProductionPlan => ({
  format: 'thing from life',
  message: 'สีเจล 750',
  idea: 'ใบเสร็จที่หยุดที่ 750',
  rejected: ['ปฏิทิน: ซ้ำ', 'กล่อง: ใช้แล้ว'],
  look: {
    ground: GROUNDS[n] ?? '#111111',
    typeface: `Face ${String(n)}`,
    motion: `motion ${String(n)}`,
    opening: `opening ${String(n)}`,
  },
  material: ['pictures/hand.jpg'],
  facts: [],
});

describe('production queue (PostgreSQL)', () => {
  let db: Database;
  let content: ContentService;
  let production: ProductionService;
  let ref: BrandRef;
  const known = new Set<string>();
  const clock = new ManualClock('2026-12-18T03:00:00.000Z');
  const brands: BrandSource = {
    brandExists: ({ brandId }) => Promise.resolve(known.has(brandId)),
    approvedGuardrails: () =>
      Promise.resolve({
        profileVersion: 1,
        prohibitedClaims: [],
        avoidTerms: [],
        requiredDisclaimers: [],
      }),
    businessModel: () => Promise.resolve({ businessModel: null, claimPacks: [] }),
  };

  beforeAll(() => {
    db = createDatabase({
      connectionString: appUrl,
      applicationName: 'content-production-tests',
      maxConnections: 6,
      connectionTimeoutMs: 5_000,
      idleTimeoutMs: 1_000,
      statementTimeoutMs: 10_000,
      lockTimeoutMs: 5_000,
      idleInTransactionTimeoutMs: 10_000,
      tls: 'disabled',
    });
    const uow = createKyselyContentUnitOfWork({ db, ids, clock });
    content = createContentService({ uow, brands, ids, clock });
    production = createProductionService({ uow, brands, ids, clock });
  });
  afterAll(() => db.destroy());

  async function brand(tenantId: TenantId = ids.next<'TenantId'>()): Promise<BrandRef> {
    const brandId = ids.next<'BrandId'>();
    await withClient(adminUrl, async (client) => {
      await client.query(
        'INSERT INTO core.tenants (id, slug, name) VALUES ($1, $2, $2) ON CONFLICT DO NOTHING',
        [tenantId, `pq-${randomBytes(5).toString('hex')}`],
      );
      await client.query(
        'INSERT INTO brand_brain.brands (id, tenant_id, name) VALUES ($1, $2, $3)',
        [brandId, tenantId, `Brand ${brandId}`],
      );
    });
    known.add(brandId);
    return { tenantId, brandId };
  }
  // Taking is per workspace, so each test has its own.
  beforeEach(async () => {
    ref = await brand();
  });

  async function piece(
    of: BrandRef = ref,
    title = 'เซ็ตใหม่',
    status: 'idea' | 'draft' = 'draft',
  ): Promise<ItemRef> {
    const input = {
      format: 'caption',
      channel: 'facebook',
      audience: 'b2c',
      language: 'th',
      title,
      body: 'ทำเล็บเจล',
    } as const;
    const item = value(await content.createItem({ ...of, input, status, actor: TEAM }));
    return { ...of, itemId: item.id };
  }
  const order = async (item: ItemRef) => {
    const job = value(await production.order({ ...item, actor: TEAM }));
    clock.advance(1_000);
    return job;
  };
  const take = async (tenantId = ref.tenantId) =>
    value(await production.take({ tenantId, actor: WORKER }));
  const held = async (): Promise<ProductionJob> => {
    const job = await take();
    if (job === null) throw new Error('nothing to take');
    return job;
  };
  const write = (job: ProductionJob, what = plan()) =>
    production.plan({
      tenantId: job.tenantId,
      brandId: job.brandId,
      actor: WORKER,
      jobId: job.id,
      attempt: job.attempts,
      plan: what,
    });
  const audited = (itemId: string) =>
    withClient(adminUrl, async (client) => {
      const { rows } = await client.query<{ action: string }>(
        `SELECT action FROM core.audit_events
         WHERE target_id = $1 AND action LIKE 'content.production_%' ORDER BY occurred_at, id`,
        [itemId],
      );
      return rows.map(({ action }) => action.replace('content.production_', ''));
    });

  it('carries an order from the button to the review, and leaves a record', async () => {
    const item = await piece();
    expect(value(await production.state(item))).toBeNull();
    const ordered = await order(item);
    expect(ordered).toMatchObject({
      kind: 'make',
      style: 'cutout-poster',
      basis: 'template',
      status: 'queued',
      requestedBy: TEAM,
    });
    expect(value(await production.state(item))).toEqual(ordered);

    const job = await held();
    expect(job).toMatchObject({ id: ordered.id, status: 'working', claimedBy: WORKER });
    expect(value(await production.queue(ref)).jobs).toEqual([job]);

    // Nothing is handed in that nobody thought about first.
    expect(problem(await content.submit({ ...item, actor: WORKER }))).toEqual([
      'CONFLICT',
      'plan_missing',
    ]);
    expect(value(await write(job)).plan).toEqual(plan());
    value(await content.submit({ ...item, actor: WORKER }));
    expect(value(await production.state(item))).toMatchObject({
      status: 'done',
      leaseExpiresAt: null,
      finishedAt: clock.now(),
    });
    expect(value(await production.queue(ref)).jobs).toEqual([]);
    expect(await take()).toBeNull();
    expect(await audited(item.itemId)).toEqual(['requested', 'taken', 'done']);
  });

  it('starts the draft of an idea that is ordered, so the worker can hand it in', async () => {
    const item = await piece(ref, 'ยังเป็นไอเดีย', 'idea');
    await order(item);
    const { item: ordered } = value(await content.getItem({ ...item, side: 'team' }));
    expect(ordered.status).toBe('draft');
    value(await write(await held()));
    expect(value(await content.submit({ ...item, actor: WORKER })).status).toBe('in_review');
    const { rows } = await withClient(adminUrl, (client) =>
      client.query<{ action: string }>(
        `SELECT action FROM core.audit_events
         WHERE target_id = $1 AND action = 'content.draft_started'`,
        [item.itemId],
      ),
    );
    expect(rows).toEqual([{ action: 'content.draft_started' }]);
  });

  it('orders a fix of a piece that was sent back, as a new job', async () => {
    const item = await piece();
    await order(item);
    value(await write(await held()));
    value(await content.submit({ ...item, actor: WORKER }));
    const userId = ids.next<'UserId'>();
    await withClient(adminUrl, (client) =>
      client.query(
        `INSERT INTO core.users (id, idp_subject, email, display_name)
         VALUES ($1, $2, $3, 'Reviewer')`,
        [userId, `idp|${userId}`, `${userId}@example.com`],
      ),
    );
    value(await content.requestChanges({ ...item, userId, side: 'team', comment: 'ตัวใหญ่ขึ้น' }));
    const fix = await order(item);
    expect(fix).toMatchObject({ kind: 'fix', status: 'queued', attempts: 0 });
    expect(await held()).toMatchObject({ id: fix.id, kind: 'fix' });
  });

  it('orders a piece in the style asked for, else in the one it had, else the default', async () => {
    const item = await piece();
    const asked = value(await production.order({ ...item, actor: TEAM, style: 'cutout-poster' }));
    expect(asked).toMatchObject({ style: 'cutout-poster' });
    // A style the house does not know is refused, also while the piece already waits.
    expect(problem(await production.order({ ...item, actor: TEAM, style: 'vintage' }))).toEqual([
      'VALIDATION_FAILED',
      undefined,
    ]);
    value(await production.cancel({ ...item, actor: TEAM }));
    const style = (jobId: string, to: string | null) =>
      withClient(adminUrl, (client) =>
        client.query('UPDATE content.production_jobs SET style = $2 WHERE id = $1', [jobId, to]),
      );
    // An order written before styles existed reads as the default.
    await style(asked.id, null);
    expect(value(await production.state(item))).toMatchObject({
      id: asked.id,
      style: 'cutout-poster',
    });
    // Without a style, the piece is ordered again in the one it had (a style that stopped being
    // ready falls back to the default: production-style.test.ts).
    await style(asked.id, 'film-strip');
    expect(value(await production.state(item))).toMatchObject({ style: 'film-strip' });
    const again = await order(item);
    expect(again).toMatchObject({ style: 'film-strip' });
    expect(value(await production.state(item))).toEqual(again);
    await expect(style(again.id, 'Not A Style')).rejects.toThrow(/production_jobs_style_valid/);
    const { rows } = await withClient(adminUrl, (client) =>
      client.query<{ style: unknown }>(
        `SELECT metadata -> 'style' AS style FROM core.audit_events
         WHERE target_id = $1 AND action = 'content.production_requested' ORDER BY occurred_at, id`,
        [item.itemId],
      ),
    );
    expect(rows).toEqual([{ style: 'cutout-poster' }, { style: 'film-strip' }]);
  });

  it('orders a piece from a template or new as asked, else as it was ordered last', async () => {
    const item = await piece();
    const asked = value(await production.order({ ...item, actor: TEAM, basis: 'new' }));
    expect(asked).toMatchObject({ style: 'cutout-poster', basis: 'new' });
    // A basis the house does not know is refused, also while the piece already waits.
    expect(problem(await production.order({ ...item, actor: TEAM, basis: 'scratch' }))).toEqual([
      'VALIDATION_FAILED',
      undefined,
    ]);
    // The piece already waits: it keeps its order and the basis it was ordered with.
    expect(value(await production.order({ ...item, actor: TEAM, basis: 'template' }))).toEqual(
      asked,
    );
    value(await production.cancel({ ...item, actor: TEAM }));
    // Ordered again without a basis: made new again, as last time.
    const again = await order(item);
    expect(again).toMatchObject({ basis: 'new' });
    value(await production.cancel({ ...item, actor: TEAM }));
    const basis = (jobId: string, to: string | null) =>
      withClient(adminUrl, (client) =>
        client.query('UPDATE content.production_jobs SET basis = $2 WHERE id = $1', [jobId, to]),
      );
    // An order written before the choice existed started from a template, and reads so.
    await basis(again.id, null);
    expect(value(await production.state(item))).toMatchObject({ id: again.id, basis: 'template' });
    const third = value(await production.order({ ...item, actor: TEAM, style: 'cutout-poster' }));
    expect(third).toMatchObject({ basis: 'template' });
    await expect(basis(third.id, 'scratch')).rejects.toThrow(/production_jobs_basis_valid/);
    const { rows } = await withClient(adminUrl, (client) =>
      client.query<{ basis: unknown }>(
        `SELECT metadata -> 'basis' AS basis FROM core.audit_events
         WHERE target_id = $1 AND action = 'content.production_requested' ORDER BY occurred_at, id`,
        [item.itemId],
      ),
    );
    expect(rows).toEqual([{ basis: 'new' }, { basis: 'new' }, { basis: 'template' }]);
  });

  it('keeps one order however often the button is pressed, also at the same moment', async () => {
    const item = await piece();
    const jobs = await Promise.all([1, 2, 3].map(() => production.order({ ...item, actor: TEAM })));
    expect(new Set(jobs.map((job) => value(job).id)).size).toBe(1);
    expect(await audited(item.itemId)).toEqual(['requested']);
  });

  it('lets every piece of a brand keep one look, and plans only for the order it holds', async () => {
    const jobs: ProductionJob[] = [];
    for (const n of [0, 1, 2]) {
      await order(await piece(ref, `ชิ้นที่ ${String(n)}`));
      jobs.push(await held());
    }
    const [first, second, third] = jobs as [ProductionJob, ProductionJob, ProductionJob];
    // Founder, 18 Dec 2026: a brand keeps its look, so an earlier piece's look is no reason to refuse.
    expect(value(await write(first)).plan).toEqual(plan());
    expect(value(await write(second)).plan).toEqual(plan());
    expect(
      value(await write(third, { ...plan(), format: 'the work up close' })).plan?.look,
    ).toEqual(plan().look);

    value(
      await production.cancel({
        ...ref,
        itemId: second.itemId as string as ItemRef['itemId'],
        actor: TEAM,
      }),
    );
    expect(problem(await write(second, plan(1)))).toEqual(['CONFLICT', 'not_yours']);
    expect(problem(await write({ ...third, id: ids.next<'ProductionJobId'>() }))).toEqual([
      'NOT_FOUND',
      undefined,
    ]);
  });

  it('hands out the oldest order first and never the same one twice', async () => {
    const other = await brand(ref.tenantId);
    const first = await order(await piece(other));
    const second = await order(await piece());
    const taken = await Promise.all([take(), take(), take()]);
    const given = taken.flatMap((job) => (job === null ? [] : [job.id]));
    expect(given).toHaveLength(2);
    expect(new Set(given)).toEqual(new Set([first.id, second.id]));
    expect(first.requestedAt < second.requestedAt).toBe(true);
  });

  it('hands out only the kinds a shift asks for', async () => {
    const made = await order(await piece());
    const only = (kinds: readonly ('ideas' | 'make' | 'fix')[]) =>
      production.take({ tenantId: ref.tenantId, actor: WORKER, kinds });
    expect(value(await only(['ideas']))).toBeNull();
    expect(value(await only(['fix', 'make']))).toMatchObject({ id: made.id, status: 'working' });
  });

  it('never hands out another workspace’s order', async () => {
    await order(await piece());
    const stranger = await brand();
    expect(await take(stranger.tenantId)).toBeNull();
    expect(value(await production.queue(stranger)).jobs).toEqual([]);
    expect(await held()).toMatchObject({ tenantId: ref.tenantId });
  });

  it('gives a silent worker’s job to the next one, and tells the first to stop', async () => {
    const item = await piece();
    await order(item);
    const lost = await held();
    clock.advance(PRODUCTION_LEASE_MS - 1);
    expect(await take()).toBeNull();
    clock.advance(1);
    const job = await held();
    expect(job).toMatchObject({ id: lost.id, attempts: 2 });
    const report = { outcome: 'working', note: 'ตัดคลิป' } as const;
    const say = (attempt: number) =>
      production.report({ ...ref, actor: WORKER, jobId: job.id, attempt, report });
    expect(problem(await say(1))).toEqual(['CONFLICT', 'not_yours']);
    const steps = [{ at: clock.now(), note: 'ตัดคลิป' }];
    expect(value(await say(2))).toMatchObject({ status: 'working', steps });
    expect(value(await production.state(item))).toMatchObject({ note: 'ตัดคลิป', steps });
  });

  it('stops trying after three dropped tries and takes the next order', async () => {
    const item = await piece();
    await order(item);
    for (let i = 0; i < MAX_PRODUCTION_ATTEMPTS; i += 1) {
      await held();
      clock.advance(PRODUCTION_LEASE_MS);
    }
    const next = await order(await piece());
    expect(await held()).toMatchObject({ id: next.id });
    expect(value(await production.state(item))).toMatchObject({ status: 'blocked' });
    expect((await audited(item.itemId)).at(-1)).toBe('blocked');
  });

  it('gives a blocked piece back with the reason, and it can be ordered again', async () => {
    const item = await piece();
    await order(item);
    const { id: jobId, attempts: attempt } = await held();
    const report = { outcome: 'blocked', note: 'ไม่มีรูปงานจริง' } as const;
    value(await production.report({ ...ref, actor: WORKER, jobId, attempt, report }));
    expect(value(await production.queue(ref)).jobs).toMatchObject([
      { status: 'blocked', note: 'ไม่มีรูปงานจริง' },
    ]);
    expect(await take()).toBeNull();
    const again = await order(item);
    expect(again.id).not.toBe(jobId);
    // Only the newest order of a piece counts.
    expect(value(await production.queue(ref)).jobs).toMatchObject([{ status: 'queued' }]);
    expect(await audited(item.itemId)).toEqual(['requested', 'taken', 'blocked', 'requested']);
  });

  it('keeps what the team told Claude with an order, for that order only (ADR 0073)', async () => {
    const item = await piece();
    const said = 'ลองหาจาก Pixabay ด้วย\nหรือใช้มือผิวอื่นได้เลย';
    const first = value(
      await production.order({ ...item, actor: TEAM, instruction: `  ${said}  ` }),
    );
    expect(first.instruction).toBe(said);
    expect(value(await production.state(item))).toMatchObject({ instruction: said });
    // The piece already waits: it keeps its order and the words it was ordered with.
    expect(
      value(await production.order({ ...item, actor: TEAM, instruction: 'อย่างอื่น' })).instruction,
    ).toBe(said);
    const { id: jobId, attempts: attempt } = await held();
    value(
      await production.report({
        ...ref,
        actor: WORKER,
        jobId,
        attempt,
        report: { outcome: 'blocked', note: 'หารูปไม่เจอ' },
      }),
    );
    // Ordered again with new words, the new order carries them; with none, it carries none.
    const again = value(await production.order({ ...item, actor: TEAM, instruction: 'ใช้มือผิวอื่น' }));
    expect(again.instruction).toBe('ใช้มือผิวอื่น');
    value(await production.cancel({ ...item, actor: TEAM }));
    expect(value(await production.order({ ...item, actor: TEAM })).instruction).toBeNull();
    // The record says words were given, never what they were.
    const { rows } = await withClient(adminUrl, (client) =>
      client.query<{ with: unknown; text: boolean }>(
        `SELECT metadata -> 'withInstruction' AS with, metadata::text LIKE '%Pixabay%' AS text
           FROM core.audit_events
          WHERE target_id = $1 AND action = 'content.production_requested' ORDER BY occurred_at, id`,
        [item.itemId],
      ),
    );
    expect(rows.map((row) => row.with)).toEqual([true, true, null]);
    expect(rows.some((row) => row.text)).toBe(false);
  });

  it('refuses words that are too long or hold a control character, and takes blank as nothing', async () => {
    const item = await piece();
    for (const instruction of ['ก'.repeat(601), 'a\u0000b']) {
      expect(problem(await production.order({ ...item, actor: TEAM, instruction }))).toEqual([
        'VALIDATION_FAILED',
        undefined,
      ]);
    }
    expect(
      value(await production.order({ ...item, actor: TEAM, instruction: '  ' })).instruction,
    ).toBeNull();
  });

  it('lets the database refuse words that are blank, padded or too long', async () => {
    const item = await piece();
    const job = await order(item);
    const set = (to: string | null) =>
      withClient(adminUrl, (client) =>
        client.query('UPDATE content.production_jobs SET instruction = $2 WHERE id = $1', [
          job.id,
          to,
        ]),
      );
    await expect(set('')).rejects.toThrow(/production_jobs_instruction_valid/);
    await expect(set(' x ')).rejects.toThrow(/production_jobs_instruction_valid/);
    await expect(set('ก'.repeat(601))).rejects.toThrow(/production_jobs_instruction_valid/);
    await expect(set('ก'.repeat(600))).resolves.toBeDefined();
  });

  it('takes an order back, also from the one working on it', async () => {
    const item = await piece();
    expect(problem(await production.cancel({ ...item, actor: TEAM }))).toEqual([
      'CONFLICT',
      'not_queued',
    ]);
    await order(item);
    const { id: jobId, attempts: attempt } = await held();
    expect(value(await production.cancel({ ...item, actor: TEAM }))).toMatchObject({
      status: 'cancelled',
    });
    const report = { outcome: 'working', note: 'x' } as const;
    expect(
      problem(await production.report({ ...ref, actor: WORKER, jobId, attempt, report })),
    ).toEqual(['CONFLICT', 'not_yours']);
    expect(await audited(item.itemId)).toEqual(['requested', 'taken', 'cancelled']);
  });

  it('closes the order of a piece that is put away or finished by hand', async () => {
    const archived = await piece();
    await order(archived);
    value(await content.archive({ ...archived, actor: TEAM }));
    expect(value(await production.state(archived))).toMatchObject({ status: 'cancelled' });
    const byHand = await piece();
    await order(byHand);
    value(await content.submit({ ...byHand, actor: TEAM }));
    expect(value(await production.state(byHand))).toMatchObject({ status: 'done', attempts: 0 });
    expect(await take()).toBeNull();
  });

  async function approved(): Promise<ItemRef> {
    const item = await piece();
    const userId = ids.next<'UserId'>();
    await withClient(adminUrl, (client) =>
      client.query(
        'INSERT INTO core.users (id, idp_subject, email, display_name) VALUES ($1,$2,$3,$2)',
        [userId, `sub-${userId}`, `${userId}@example.com`],
      ),
    );
    value(await content.submit({ ...item, actor: TEAM }));
    value(await content.approve({ ...item, userId, side: 'team' }));
    return item;
  }
  const keep = { title: 'ถาม-ตอบราคา', use: 'ลูกค้ากังวลเรื่องราคา', group: 'hook' };

  it('keeps an approved piece as a template: ordered, taken, saved, and recorded', async () => {
    const item = await approved();
    const ordered = value(await production.keepAsTemplate({ ...item, actor: TEAM, ...keep }));
    expect(ordered).toMatchObject({
      kind: 'template',
      style: 'cutout-poster',
      basis: null,
      plan: null,
      status: 'queued',
      template: keep,
    });
    // Pressing again keeps the one order.
    clock.advance(1_000);
    expect(value(await production.keepAsTemplate({ ...item, actor: TEAM, ...keep })).id).toBe(
      ordered.id,
    );
    expect(
      value(await production.take({ ...ref, actor: WORKER, kinds: ['make', 'fix'] })),
    ).toBeNull();
    const job = value(await production.take({ ...ref, actor: WORKER, kinds: ['template'] }));
    if (job === null) throw new Error('nothing to take');
    expect(problem(await write(job))).toEqual(['CONFLICT', 'not_a_piece']);
    const finish = { ...ref, actor: WORKER, jobId: job.id, attempt: job.attempts };
    expect(problem(await production.finishTemplate({ ...finish, name: 'New' }))).toEqual([
      'VALIDATION_FAILED',
      undefined,
    ]);
    const done = value(await production.finishTemplate({ ...finish, name: 'worry-answer-2' }));
    expect(done).toMatchObject({
      status: 'done',
      note: 'เก็บเป็นแม่แบบ worry-answer-2 แล้ว',
      template: { ...keep, name: 'worry-answer-2' },
    });
    expect(value(await production.state(item))).toEqual(done);
    expect(problem(await production.keepAsTemplate({ ...item, actor: TEAM, ...keep }))).toEqual([
      'CONFLICT',
      'already_kept',
    ]);
    expect(await audited(item.itemId)).toEqual(['requested', 'taken', 'done']);
  });

  it('keeps only an approved piece, with a name and a known group, and finishes only templates', async () => {
    const draft = await piece();
    expect(problem(await production.keepAsTemplate({ ...draft, actor: TEAM, ...keep }))).toEqual([
      'CONFLICT',
      'not_approved',
    ]);
    const item = await approved();
    for (const wrong of [{ title: ' ' }, { use: '' }, { group: 'sales' }]) {
      expect(
        problem(await production.keepAsTemplate({ ...item, actor: TEAM, ...keep, ...wrong })),
      ).toEqual(['VALIDATION_FAILED', undefined]);
    }
    await order(draft);
    const job = await held();
    expect(
      problem(
        await production.finishTemplate({
          ...ref,
          actor: WORKER,
          jobId: job.id,
          attempt: job.attempts,
          name: 'make-one',
        }),
      ),
    ).toEqual(['CONFLICT', 'not_a_template']);
  });

  it('refuses a piece in review, an unknown piece, job or brand', async () => {
    const item = await piece();
    value(await content.submit({ ...item, actor: TEAM }));
    expect(problem(await production.order({ ...item, actor: TEAM }))).toEqual([
      'CONFLICT',
      undefined,
    ]);
    const elsewhere = { ...(await brand()), itemId: item.itemId };
    const jobId = ids.next<'ProductionJobId'>();
    const report = { outcome: 'working', note: 'x' } as const;
    const unknown = ['NOT_FOUND', undefined];
    expect(problem(await production.order({ ...elsewhere, actor: TEAM }))).toEqual(unknown);
    expect(problem(await production.cancel({ ...elsewhere, actor: TEAM }))).toEqual(unknown);
    expect(problem(await production.state(elsewhere))).toEqual(unknown);
    const reporting = { actor: WORKER, jobId, attempt: 1, report };
    expect(problem(await production.report({ ...elsewhere, ...reporting }))).toEqual(unknown);
    expect(problem(await production.report({ ...item, ...reporting }))).toEqual(unknown);
    expect(problem(await production.queue({ ...ref, brandId: ids.next<'BrandId'>() }))).toEqual(
      unknown,
    );
  });
});
