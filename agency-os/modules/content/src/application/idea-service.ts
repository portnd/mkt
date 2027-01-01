import {
  AppError,
  err,
  expectOk,
  ok,
  type Clock,
  type IdGenerator,
  type Result,
} from '@agency-os/kernel';
import { resolvePlaybook } from '@agency-os/onboarding/contract';
import { checkGoalFits, type Actor } from '../domain/content-item.js';
import {
  createIdeaBatch,
  itemFromIdea,
  MAX_BATCH_IDEAS,
  type IdeaBatch,
  type IdeaGroupInput,
  type IdeaId,
  type Learned,
} from '../domain/ideas.js';
import {
  checkHeld,
  orderIdeas,
  orderProduction,
  settleJob,
  type ProductionJob,
  type ProductionJobId,
} from '../domain/production.js';
import { checkBasis, DEFAULT_BASIS } from '../domain/production-basis.js';
import { checkStyle, DEFAULT_STYLE } from '../domain/production-style.js';
import { ids, target } from './item-moves.js';
import type { BrandRef, BrandSource, ContentUnitOfWork } from './ports.js';
import { auditJob } from './production-audit.js';
import type { CustomerSource } from './production-ports.js';

export interface IdeaBoard {
  /** The newest round of ideas; null before the first one. */
  readonly batch: IdeaBatch | null;
  /** The newest order for ideas and how it goes; null before the first one. */
  readonly research: ProductionJob | null;
}

type Acting = BrandRef & { readonly actor: Actor };

/**
 * Ideas for a brand (ADR 0062): a person asks for a round, a worker outside the system researches
 * and proposes ideas for every customer group, and the person picks the ones to make.
 */
export interface IdeaService {
  board(ref: BrandRef): Promise<Result<IdeaBoard, AppError>>;
  /** Queues a round of research; a round that already waits or runs is kept. */
  research(command: Acting): Promise<Result<ProductionJob, AppError>>;
  cancelResearch(command: Acting): Promise<Result<ProductionJob, AppError>>;
  /** What the worker that holds the order found. It closes the order. */
  save(
    command: Acting & {
      readonly jobId: ProductionJobId;
      readonly attempt: number;
      readonly learned: Learned;
      readonly groups: readonly IdeaGroupInput[];
    },
  ): Promise<Result<IdeaBatch, AppError>>;
  /**
   * Makes a piece of each idea and queues it, all or none. An idea that was ordered before keeps
   * its piece, so sending this twice is safe. Every new piece is made in `style` and starts from
   * `basis` (a template, or new), each the default when none is given. Answers with the new orders.
   */
  order(
    command: Acting & {
      readonly ideaIds: readonly string[];
      readonly style?: string;
      readonly basis?: string;
    },
  ): Promise<Result<readonly ProductionJob[], AppError>>;
}

const notFound = (what: string) => new AppError('NOT_FOUND', `${what} not found`);

/**
 * Places the order for a round of ideas. Apart from {@link createIdeaService} so the worker, which
 * knows nothing of customers, can place the weekly order (ADR 0082) through the same code.
 */
export function createIdeaResearcher(deps: {
  readonly uow: ContentUnitOfWork;
  readonly brands: Pick<BrandSource, 'brandExists'>;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}): Pick<IdeaService, 'research'> {
  return {
    async research(command) {
      if (!(await deps.brands.brandExists(command))) return err(notFound('Brand'));
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const open = await tx.production.openIdeasForUpdate(command.brandId);
        if (open !== undefined) return ok(open);
        const now = deps.clock.now();
        const job = orderIdeas(command, {
          id: deps.ids.next<'ProductionJobId'>(),
          by: command.actor,
          now,
        });
        await tx.production.insert(job);
        expectOk(await auditJob(tx, job, 'requested', command.actor, now));
        return ok(job);
      });
    },
  };
}

export function createIdeaService(deps: {
  readonly uow: ContentUnitOfWork;
  readonly brands: Pick<BrandSource, 'brandExists' | 'businessModel'>;
  readonly customers: CustomerSource;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}): IdeaService {
  const researcher = createIdeaResearcher(deps);
  return {
    async board(ref) {
      const [exists, board] = await Promise.all([
        deps.brands.brandExists(ref),
        deps.uow.run({ tenantId: ref.tenantId }, async (tx) => ({
          batch: (await tx.ideas.latest(ref.brandId)) ?? null,
          research: (await tx.production.latestIdeas(ref.brandId)) ?? null,
        })),
      ]);
      return exists ? ok(board) : err(notFound('Brand'));
    },

    research: (command) => researcher.research(command),

    cancelResearch: (command) =>
      deps.uow.run(
        { tenantId: command.tenantId },
        async (tx): Promise<Result<ProductionJob, AppError>> => {
          const open = await tx.production.openIdeasForUpdate(command.brandId);
          if (open === undefined) {
            return err(
              new AppError('CONFLICT', 'Nobody is asked for ideas', {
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

    async save(command) {
      const [model, customers] = await Promise.all([
        deps.brands.businessModel(command),
        deps.customers.customers(command),
      ]);
      if (model === null) return err(notFound('Brand'));
      const now = deps.clock.now();
      const created = createIdeaBatch(command, {
        id: deps.ids.next<'IdeaBatchId'>(),
        tenantId: command.tenantId,
        brandId: command.brandId,
        jobId: command.jobId,
        createdBy: command.actor,
        now,
        nextIdeaId: () => deps.ids.next<'IdeaId'>(),
        customers,
      });
      if (!created.ok) return created;
      const goals = resolvePlaybook(model).contentGoals;
      for (const idea of created.value.ideas) {
        const issue = checkGoalFits(idea.goal, goals);
        if (issue !== undefined) return err(issue);
      }
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const job = await tx.production.findForUpdate(command.brandId, command.jobId);
        if (job?.kind !== 'ideas') return err(notFound('Production job'));
        const held = checkHeld(job, command.attempt);
        if (!held.ok) return held;
        await tx.ideas.insert(created.value);
        const done = settleJob(job, 'done', now);
        await tx.production.update(done);
        expectOk(await auditJob(tx, done, 'done', command.actor, now));
        return created;
      });
    },

    async order(command) {
      const wanted = [...new Set(command.ideaIds.map((id) => id.toLowerCase()))] as IdeaId[];
      if (wanted.length < 1 || wanted.length > MAX_BATCH_IDEAS) {
        return err(
          new AppError('VALIDATION_FAILED', `Pick 1–${String(MAX_BATCH_IDEAS)} ideas`, {
            details: { field: 'ideaIds' },
          }),
        );
      }
      const style = command.style === undefined ? ok(DEFAULT_STYLE) : checkStyle(command.style);
      if (!style.ok) return style;
      const basis = command.basis === undefined ? ok(DEFAULT_BASIS) : checkBasis(command.basis);
      if (!basis.ok) return basis;
      const [model, customers] = await Promise.all([
        deps.brands.businessModel(command),
        deps.customers.customers(command),
      ]);
      if (model === null) return err(notFound('Brand'));
      const goals = resolvePlaybook(model).contentGoals;
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const ideas = await tx.ideas.findForUpdate(command.brandId, wanted);
        if (ideas.length < wanted.length) return err(notFound('Idea'));
        const now = deps.clock.now();
        const jobs: ProductionJob[] = [];
        for (const idea of ideas) {
          if (idea.itemId !== null) continue;
          // The business model may have changed since the research; the piece is still wanted.
          const goal = checkGoalFits(idea.goal, goals) === undefined ? idea.goal : null;
          const item = expectOk(
            itemFromIdea(
              { ...idea, goal },
              {
                id: deps.ids.next<'ContentItemId'>(),
                by: command.actor,
                now,
                personas: customers.personas,
              },
            ),
          );
          await tx.items.insert(item);
          expectOk(
            await tx.effects.audit({
              occurredAt: now,
              actor: command.actor,
              action: 'content.item_created',
              target: target(item),
              metadata: {
                ...ids(item),
                status: item.status,
                format: item.format,
                ideaId: idea.id,
              },
            }),
          );
          await tx.ideas.markOrdered(idea.id, item.id, now);
          const job = expectOk(
            orderProduction(
              item,
              { id: deps.ids.next<'ProductionJobId'>(), by: command.actor, now },
              { style: style.value, basis: basis.value },
            ),
          );
          await tx.production.insert(job);
          expectOk(await auditJob(tx, job, 'requested', command.actor, now));
          jobs.push(job);
        }
        return ok(jobs);
      });
    },
  };
}
