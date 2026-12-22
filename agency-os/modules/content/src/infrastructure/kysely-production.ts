import type { ContentProductionJobs, ScopedTransaction } from '@agency-os/db';
import type { TenantId } from '@agency-os/kernel';
import { sql, type Selectable } from 'kysely';
import type { ProductionJobStore } from '../application/production-ports.js';
import type { Actor, ActorType, BrandId, ContentItemId } from '../domain/content-item.js';
import {
  isBrandOrder,
  PRODUCTION_KINDS,
  PRODUCTION_STATUSES,
  type ProductionJob,
  type ProductionJobId,
  type ProductionStep,
} from '../domain/production.js';
import type { ProductionPlan } from '../domain/production-plan.js';
import { DEFAULT_BASIS, PRODUCTION_BASIS_IDS } from '../domain/production-basis.js';
import { DEFAULT_STYLE, PRODUCTION_STYLE_IDS } from '../domain/production-style.js';
import type { TemplateOrder } from '../domain/production-template.js';
import { narrow } from './narrow.js';

const ACTOR_TYPES: readonly ActorType[] = ['user', 'agent', 'system'];
const OPEN = ['queued', 'working'] as const;
/** What a person still has to know about; done and cancelled orders are history. */
const CURRENT = [...OPEN, 'blocked'] as const;

const actor = (type: string, id: string): Actor => ({
  type: narrow(ACTOR_TYPES, type, 'actor type'),
  id,
});

/** Written only by {@link progress}; anything else in the column is a bug, not input. */
/** Plans saved before the format was asked for name none. */
const withFormat = (
  plan: Omit<ProductionPlan, 'format'> & { format?: string },
): ProductionPlan => ({
  ...plan,
  format: plan.format ?? '',
});

function toSteps(value: unknown): ProductionStep[] {
  if (!Array.isArray(value)) throw new TypeError('Corrupt production steps');
  return (value as { at: string; note: string }[]).map(({ at, note }) => ({
    at: new Date(at),
    note,
  }));
}

function toJob(row: Selectable<ContentProductionJobs>, tenantId: TenantId): ProductionJob {
  const kind = narrow(PRODUCTION_KINDS, row.kind, 'production kind');
  return {
    id: row.id as ProductionJobId,
    tenantId,
    brandId: row.brand_id as BrandId,
    itemId: row.item_id as ContentItemId | null,
    kind,
    // A piece written by code older than 0070 names none: it is made in the default.
    style:
      row.style !== null
        ? narrow(PRODUCTION_STYLE_IDS, row.style, 'production style')
        : isBrandOrder(kind)
          ? null
          : DEFAULT_STYLE,
    // A piece ordered before 0073 names none: it started from a template, as all did then.
    basis:
      row.basis !== null
        ? narrow(PRODUCTION_BASIS_IDS, row.basis, 'production basis')
        : isBrandOrder(kind) || kind === 'template'
          ? null
          : DEFAULT_BASIS,
    // Written only from a checked order, like the plan; the database checks its shape.
    template: row.template === null ? null : (row.template as unknown as TemplateOrder),
    instruction: row.instruction,
    status: narrow(PRODUCTION_STATUSES, row.status, 'production status'),
    attempts: Number(row.attempts),
    note: row.note,
    steps: toSteps(row.steps),
    // Written only from a checked plan, like the steps.
    plan: row.plan === null ? null : withFormat(row.plan as unknown as ProductionPlan),
    requestedBy: actor(row.requested_by_type, row.requested_by_id),
    requestedAt: row.requested_at,
    claimedBy:
      row.claimed_by_type === null || row.claimed_by_id === null
        ? null
        : actor(row.claimed_by_type, row.claimed_by_id),
    claimedAt: row.claimed_at,
    leaseExpiresAt: row.lease_expires_at,
    finishedAt: row.finished_at,
  };
}

/** What a job may change after it was ordered. */
const progress = (job: ProductionJob) => ({
  status: job.status,
  attempts: job.attempts,
  note: job.note,
  steps: JSON.stringify(job.steps),
  plan: job.plan === null ? null : JSON.stringify(job.plan),
  template: job.template === null ? null : JSON.stringify(job.template),
  claimed_by_type: job.claimedBy?.type ?? null,
  claimed_by_id: job.claimedBy?.id ?? null,
  claimed_at: job.claimedAt,
  lease_expires_at: job.leaseExpiresAt,
  finished_at: job.finishedAt,
});

export function productionJobStore(trx: ScopedTransaction, tenantId: TenantId): ProductionJobStore {
  const jobs = () =>
    trx.selectFrom('content.production_jobs').selectAll().where('tenant_id', '=', tenantId);
  const one = (row: Selectable<ContentProductionJobs> | undefined) =>
    row === undefined ? undefined : toJob(row, tenantId);
  /** The brand's open order of a kind that is for the whole brand, locked. */
  const openForBrand = async (kind: 'ideas' | 'learn', brandId: BrandId) => {
    // There may be no row to lock yet, so the brand itself is the lock.
    const key = `content.${kind}:${brandId}`;
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`.execute(trx);
    return one(
      await jobs()
        .where('brand_id', '=', brandId)
        .where('kind', '=', kind)
        .where('status', 'in', OPEN)
        .forUpdate()
        .executeTakeFirst(),
    );
  };
  const latestForBrand = async (kind: 'ideas' | 'learn', brandId: BrandId) =>
    one(
      await jobs()
        .where('brand_id', '=', brandId)
        .where('item_id', 'is', null)
        .where('kind', '=', kind)
        .orderBy('id', 'desc')
        .limit(1)
        .executeTakeFirst(),
    );

  return {
    async insert(job) {
      await trx
        .insertInto('content.production_jobs')
        .values({
          id: job.id,
          tenant_id: tenantId,
          brand_id: job.brandId,
          item_id: job.itemId,
          kind: job.kind,
          style: job.style,
          basis: job.basis,
          instruction: job.instruction,
          requested_by_type: job.requestedBy.type,
          requested_by_id: job.requestedBy.id,
          requested_at: job.requestedAt,
          ...progress(job),
        })
        .execute();
    },

    async update(job) {
      await trx
        .updateTable('content.production_jobs')
        .set((eb) => ({ ...progress(job), updated_at: eb.fn('now') }))
        .where('tenant_id', '=', tenantId)
        .where('id', '=', job.id)
        .execute();
    },

    async openForUpdate(itemId) {
      return one(
        await jobs()
          .where('item_id', '=', itemId)
          .where('status', 'in', OPEN)
          .forUpdate()
          .executeTakeFirst(),
      );
    },

    openIdeasForUpdate: (brandId) => openForBrand('ideas', brandId),
    openLearningForUpdate: (brandId) => openForBrand('learn', brandId),
    latestIdeas: (brandId) => latestForBrand('ideas', brandId),
    latestLearning: (brandId) => latestForBrand('learn', brandId),

    async learningOrderedSince(brandId, since) {
      const row = await trx
        .selectFrom('content.production_jobs')
        .select(sql<number>`count(*)::int`.as('ordered'))
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('item_id', 'is', null)
        .where('kind', '=', 'learn')
        .where('requested_at', '>=', since)
        .executeTakeFirstOrThrow();
      return row.ordered;
    },

    async findForUpdate(brandId, jobId) {
      return one(
        await jobs()
          .where('brand_id', '=', brandId)
          .where('id', '=', jobId)
          .forUpdate()
          .executeTakeFirst(),
      );
    },

    async latest(brandId, itemId) {
      return one(
        await jobs()
          .where('brand_id', '=', brandId)
          .where('item_id', '=', itemId)
          .orderBy('id', 'desc')
          .limit(1)
          .executeTakeFirst(),
      );
    },

    async nextFreeForUpdate(now, kinds) {
      return one(
        await jobs()
          .$if(kinds !== undefined, (query) => query.where('kind', 'in', [...(kinds ?? [])]))
          .where((eb) =>
            eb.or([
              eb('status', '=', 'queued'),
              eb.and([eb('status', '=', 'working'), eb('lease_expires_at', '<=', now)]),
            ]),
          )
          .orderBy('requested_at')
          .orderBy('id')
          .limit(1)
          .forUpdate()
          .skipLocked()
          .executeTakeFirst(),
      );
    },

    async waiting(now, limit) {
      // The same rows nextFreeForUpdate takes from, through production_jobs_queue_idx.
      const rows = await jobs()
        .where('status', 'in', OPEN)
        .where((eb) =>
          eb.or([
            eb('status', '=', 'queued'),
            eb.and([eb('status', '=', 'working'), eb('lease_expires_at', '<=', now)]),
          ]),
        )
        .orderBy('requested_at')
        .orderBy('id')
        .limit(limit)
        .execute();
      return rows.map((row) => toJob(row, tenantId));
    },

    async current(brandId, limit) {
      const newest = trx
        .selectFrom('content.production_jobs')
        .distinctOn('item_id')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        // Learning has its own page; here it would hide an older order for ideas (both have no item).
        .where('kind', '<>', 'learn')
        .orderBy('item_id')
        .orderBy('id', 'desc');
      const rows = await trx
        .selectFrom(newest.as('job'))
        .selectAll()
        .where('status', 'in', CURRENT)
        .orderBy('requested_at')
        .orderBy('id')
        .limit(limit)
        .execute();
      return rows.map((row) => toJob(row, tenantId));
    },
  };
}
