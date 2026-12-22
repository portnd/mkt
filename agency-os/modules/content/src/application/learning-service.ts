import {
  AppError,
  err,
  expectOk,
  ok,
  type Clock,
  type IdGenerator,
  type Result,
} from '@agency-os/kernel';
import type { Actor } from '../domain/content-item.js';
import {
  finishLearning,
  orderLearning,
  type ProductionJob,
  type ProductionJobId,
} from '../domain/production.js';
import type { BrandRef, BrandSource, ContentTransaction, ContentUnitOfWork } from './ports.js';
import { auditJob } from './production-audit.js';

/**
 * Orders to learn a brand gets by itself in a day. New links join the order that is open, so a
 * day of normal use needs a few; the cap keeps a bot that sends a link a minute from keeping
 * Claude busy all day. Links past it wait for the next order; a person may always ask for one.
 */
export const MAX_LEARNING_ORDERS_PER_DAY = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

type Acting = BrandRef & { readonly actor: Actor };

/**
 * Orders for Claude to go through the links waiting on a brand's inspiration board (ADR 0078),
 * in the queue the connected computers already watch. One order covers every link that waits.
 */
export interface LearningService {
  /**
   * New links arrived. An order that already waits or runs covers them; null when the brand had
   * its orders for the day.
   */
  linksArrived(command: Acting): Promise<Result<ProductionJob | null, AppError>>;
  /** A person asks for it now, whatever the day's count. */
  request(command: Acting): Promise<Result<ProductionJob, AppError>>;
  /** The brand's newest order to learn, or null before the first one. */
  state(ref: BrandRef): Promise<Result<ProductionJob | null, AppError>>;
  /** The worker went through the links that waited: the order is done. */
  finish(
    command: Acting & { readonly jobId: ProductionJobId; readonly attempt: number },
  ): Promise<Result<ProductionJob, AppError>>;
}

const notFound = (what: string) => new AppError('NOT_FOUND', `${what} not found`);

export function createLearningService(deps: {
  readonly uow: ContentUnitOfWork;
  readonly brands: Pick<BrandSource, 'brandExists'>;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}): LearningService {
  /** Queues a new order. Call with the brand's lock held (openLearningForUpdate). */
  const place = async (tx: ContentTransaction, command: Acting, now: Date) => {
    const id = deps.ids.next<'ProductionJobId'>();
    const job = orderLearning(command, { id, by: command.actor, now });
    await tx.production.insert(job);
    expectOk(await auditJob(tx, job, 'requested', command.actor, now));
    return job;
  };

  return {
    async linksArrived(command) {
      if (!(await deps.brands.brandExists(command))) return err(notFound('Brand'));
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const open = await tx.production.openLearningForUpdate(command.brandId);
        if (open !== undefined) return ok(open);
        const now = deps.clock.now();
        const since = new Date(now.getTime() - DAY_MS);
        const today = await tx.production.learningOrderedSince(command.brandId, since);
        return ok(today >= MAX_LEARNING_ORDERS_PER_DAY ? null : await place(tx, command, now));
      });
    },

    async request(command) {
      if (!(await deps.brands.brandExists(command))) return err(notFound('Brand'));
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const open = await tx.production.openLearningForUpdate(command.brandId);
        return ok(open ?? (await place(tx, command, deps.clock.now())));
      });
    },

    async state(ref) {
      const [exists, job] = await Promise.all([
        deps.brands.brandExists(ref),
        deps.uow.run({ tenantId: ref.tenantId }, (tx) => tx.production.latestLearning(ref.brandId)),
      ]);
      return exists ? ok(job ?? null) : err(notFound('Brand'));
    },

    finish: (command) =>
      deps.uow.run(
        { tenantId: command.tenantId },
        async (tx): Promise<Result<ProductionJob, AppError>> => {
          const job = await tx.production.findForUpdate(command.brandId, command.jobId);
          if (job === undefined) return err(notFound('Production job'));
          const now = deps.clock.now();
          const done = finishLearning(job, command.attempt, now);
          if (!done.ok) return done;
          await tx.production.update(done.value);
          expectOk(await auditJob(tx, done.value, 'done', command.actor, now));
          return done;
        },
      ),
  };
}
