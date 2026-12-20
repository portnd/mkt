import {
  AppError,
  err,
  expectOk,
  ok,
  type Clock,
  type IdGenerator,
  type Result,
  type TenantId,
} from '@agency-os/kernel';
import { transition, type Actor } from '../domain/content-item.js';
import type { ProductionPlan } from '../domain/production-plan.js';
import {
  finishTemplate,
  orderProduction,
  orderTemplate,
  checkInstruction,
  planJob,
  reportJob,
  settleJob,
  takeJob,
  type ProductionJob,
  type ProductionJobId,
  type ProductionKind,
  type ProductionReport,
} from '../domain/production.js';
import { basisAgain, checkBasis } from '../domain/production-basis.js';
import { checkStyle, styleAgain } from '../domain/production-style.js';
import { checkTemplateOrder } from '../domain/production-template.js';
import type { BrandRef, BrandSource, ContentUnitOfWork, ItemRef } from './ports.js';
import { persistMove } from './item-moves.js';
import { auditJob } from './production-audit.js';

/** Jobs one brand's page shows at most. */
export const MAX_QUEUE_JOBS = 100;

export interface ProductionQueue {
  readonly jobs: readonly ProductionJob[];
}

type Acting = ItemRef & { readonly actor: Actor };

/**
 * Orders from the console that a worker outside the system takes and hands back (ADR 0062). The
 * system never makes anything itself; a job is done when its item is submitted
 * for review, or its ideas are saved.
 */
export interface ProductionService {
  /**
   * Queues the item in `style`, starting from `basis` (a template, or new); each one left out is
   * taken from the item's last order, else the default. An item that already waits or is being
   * made keeps its job, its style and its basis.
   */
  order(
    command: Acting & {
      readonly style?: string;
      readonly basis?: string;
      /** What the team tells Claude with this order (ADR 0073); up to MAX_INSTRUCTION_CHARS. */
      readonly instruction?: string;
    },
  ): Promise<Result<ProductionJob, AppError>>;
  /**
   * Queues an order to keep the approved item as a template (ADR 0068), in the style it was made
   * in. An item that already waits keeps its job; one kept before is `CONFLICT` `already_kept`.
   */
  keepAsTemplate(
    command: Acting & { readonly title: string; readonly use: string; readonly group: string },
  ): Promise<Result<ProductionJob, AppError>>;
  /** The worker of a template order saved `templates/<name>.json`: the order is done. */
  finishTemplate(
    command: BrandRef & {
      readonly actor: Actor;
      readonly jobId: ProductionJobId;
      readonly attempt: number;
      readonly name: string;
    },
  ): Promise<Result<ProductionJob, AppError>>;
  /** Takes the order back. A worker that has it is told at its next report. */
  cancel(command: Acting): Promise<Result<ProductionJob, AppError>>;
  /** The item's newest job, or null when it was never ordered. */
  state(ref: ItemRef): Promise<Result<ProductionJob | null, AppError>>;
  queue(ref: BrandRef): Promise<Result<ProductionQueue, AppError>>;
  /** Hands the oldest free job of the workspace to the caller; null when nothing waits. */
  take(command: {
    readonly tenantId: TenantId;
    readonly actor: Actor;
    /** Only orders of these kinds, so a shift can cap how many clips render at once. */
    readonly kinds?: readonly ProductionKind[];
  }): Promise<Result<ProductionJob | null, AppError>>;
  /** Writes down what the piece is going to be, before it is made. */
  plan(
    command: BrandRef & {
      readonly actor: Actor;
      readonly jobId: ProductionJobId;
      readonly attempt: number;
      readonly plan: ProductionPlan;
    },
  ): Promise<Result<ProductionJob, AppError>>;
  report(
    command: BrandRef & {
      readonly actor: Actor;
      readonly jobId: ProductionJobId;
      readonly attempt: number;
      readonly report: ProductionReport;
    },
  ): Promise<Result<ProductionJob, AppError>>;
}

const notFound = (what: string) => new AppError('NOT_FOUND', `${what} not found`);

export function createProductionService(deps: {
  readonly uow: ContentUnitOfWork;
  readonly brands: Pick<BrandSource, 'brandExists'>;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}): ProductionService {
  return {
    async order(command) {
      const asked = command.style === undefined ? ok(undefined) : checkStyle(command.style);
      if (!asked.ok) return asked;
      const askedBasis = command.basis === undefined ? ok(undefined) : checkBasis(command.basis);
      if (!askedBasis.ok) return askedBasis;
      const said = checkInstruction(command.instruction);
      if (!said.ok) return said;
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        // The item's lock also keeps two orders for it from racing each other.
        const item = await tx.items.findForUpdate(command.brandId, command.itemId);
        if (item === undefined) return err(notFound('Content item'));
        const open = await tx.production.openForUpdate(item.id);
        if (open !== undefined) return ok(open);
        const last =
          asked.value === undefined || askedBasis.value === undefined
            ? await tx.production.latest(command.brandId, item.id)
            : undefined;
        const making = {
          style: asked.value ?? styleAgain(last?.style),
          basis: askedBasis.value ?? basisAgain(last?.basis),
          instruction: said.value,
        };
        const now = deps.clock.now();
        const id = deps.ids.next<'ProductionJobId'>();
        const ordered = orderProduction(item, { id, by: command.actor, now }, making);
        if (!ordered.ok) return ordered;
        // Someone is making it now: a draft, which the worker can hand in for review.
        if (item.status === 'idea') {
          const start = { action: 'start_draft' } as const;
          const started = expectOk(transition(item, start, now));
          await persistMove(tx, item, started, start, command.actor, now);
        }
        await tx.production.insert(ordered.value);
        expectOk(await auditJob(tx, ordered.value, 'requested', command.actor, now));
        return ordered;
      });
    },

    async keepAsTemplate(command) {
      const keep = checkTemplateOrder(command);
      if (!keep.ok) return keep;
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const item = await tx.items.findForUpdate(command.brandId, command.itemId);
        if (item === undefined) return err(notFound('Content item'));
        const open = await tx.production.openForUpdate(item.id);
        if (open !== undefined) return ok(open);
        const last = await tx.production.latest(command.brandId, item.id);
        if (last?.kind === 'template' && last.status === 'done') {
          return err(
            new AppError('CONFLICT', 'This piece is a template already', {
              details: { reason: 'already_kept', name: last.template?.name ?? null },
            }),
          );
        }
        const now = deps.clock.now();
        const id = deps.ids.next<'ProductionJobId'>();
        const style = styleAgain(last?.style);
        const ordered = orderTemplate(item, { id, by: command.actor, now }, keep.value, style);
        if (!ordered.ok) return ordered;
        await tx.production.insert(ordered.value);
        expectOk(await auditJob(tx, ordered.value, 'requested', command.actor, now));
        return ordered;
      });
    },

    finishTemplate: (command) =>
      deps.uow.run(
        { tenantId: command.tenantId },
        async (tx): Promise<Result<ProductionJob, AppError>> => {
          const job = await tx.production.findForUpdate(command.brandId, command.jobId);
          if (job === undefined) return err(notFound('Production job'));
          const now = deps.clock.now();
          const done = finishTemplate(job, command.attempt, command.name, now);
          if (!done.ok) return done;
          await tx.production.update(done.value);
          expectOk(await auditJob(tx, done.value, 'done', command.actor, now));
          return done;
        },
      ),

    cancel: (command) =>
      deps.uow.run(
        { tenantId: command.tenantId },
        async (tx): Promise<Result<ProductionJob, AppError>> => {
          const item = await tx.items.findForUpdate(command.brandId, command.itemId);
          if (item === undefined) return err(notFound('Content item'));
          const open = await tx.production.openForUpdate(item.id);
          if (open === undefined) {
            return err(
              new AppError('CONFLICT', 'This piece is not in the queue', {
                details: { reason: 'not_queued' },
              }),
            );
          }
          const now = deps.clock.now();
          const cancelled = settleJob(open, 'cancelled', now);
          await tx.production.update(cancelled);
          expectOk(await auditJob(tx, cancelled, 'cancelled', command.actor, now));
          return ok(cancelled);
        },
      ),

    state: (ref) =>
      deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        const item = await tx.items.find(ref.brandId, ref.itemId);
        if (item === undefined) return err(notFound('Content item'));
        return ok((await tx.production.latest(ref.brandId, item.id)) ?? null);
      }),

    async queue(ref) {
      const [exists, jobs] = await Promise.all([
        deps.brands.brandExists(ref),
        deps.uow.run({ tenantId: ref.tenantId }, (tx) =>
          tx.production.current(ref.brandId, MAX_QUEUE_JOBS),
        ),
      ]);
      return exists ? ok({ jobs }) : err(notFound('Brand'));
    },

    take: (command) =>
      deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const now = deps.clock.now();
        // Ends: every round closes one job for good, or returns.
        for (;;) {
          const free = await tx.production.nextFreeForUpdate(now, command.kinds);
          if (free === undefined) return ok(null);
          const taken = takeJob(free, command.actor, now);
          await tx.production.update(taken);
          const held = taken.status === 'working';
          expectOk(await auditJob(tx, taken, held ? 'taken' : 'blocked', command.actor, now));
          if (held) return ok(taken);
        }
      }),

    plan: (command) =>
      deps.uow.run(
        { tenantId: command.tenantId },
        async (tx): Promise<Result<ProductionJob, AppError>> => {
          const job = await tx.production.findForUpdate(command.brandId, command.jobId);
          if (job === undefined) return err(notFound('Production job'));
          const planned = planJob(job, command.attempt, command.plan, deps.clock.now());
          if (planned.ok) await tx.production.update(planned.value);
          return planned;
        },
      ),

    report: (command) =>
      deps.uow.run(
        { tenantId: command.tenantId },
        async (tx): Promise<Result<ProductionJob, AppError>> => {
          const job = await tx.production.findForUpdate(command.brandId, command.jobId);
          if (job === undefined) return err(notFound('Production job'));
          const now = deps.clock.now();
          const reported = reportJob(job, command.attempt, command.report, now);
          if (!reported.ok) return reported;
          await tx.production.update(reported.value);
          if (reported.value.status === 'blocked') {
            expectOk(await auditJob(tx, reported.value, 'blocked', command.actor, now));
          }
          return reported;
        },
      ),
  };
}
