import {
  type AppError,
  err,
  ok,
  type Clock,
  type IdGenerator,
  type JsonObject,
  type Result,
} from '@agency-os/kernel';
import {
  currentStatements,
  currentVerdicts,
  gateProblem,
  isStale,
  MAX_SHOWN_DESIGNS,
  MAX_STATEMENTS,
  MAX_STATEMENTS_PER_CALL,
  newClientRead,
  newDesignCheck,
  newShownDesign,
  newStatement,
  rejectedDesigns,
  statementKey,
  unreadStatements,
  type CheckOutcome,
  type ClientRead,
  type ClientReadInput,
  type ClientStatement,
  type DesignCheck,
  type DesignCheckId,
  type DesignCheckInput,
  type ShownDesign,
  type ShownDesignInput,
  type StatementId,
  type StatementInput,
} from '../domain/client-read.js';
import { conflict, invalid, notFound, phraseKey, type Actor } from '../domain/common.js';
import type { ClientReadTransaction, ClientReadUnitOfWork } from './client-read-ports.js';
import { emit, scopeOf } from './context.js';
import type { BrandFacts, BrandRef } from './ports.js';

export interface ClientReadDependencies {
  readonly uow: ClientReadUnitOfWork;
  readonly brands: Pick<BrandFacts, 'brandExists'>;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}

/** Checks a view carries (the newest). */
export const VIEW_CHECKS = 10;

/**
 * Where the understanding stands: nothing recorded; words but no read; words the read has not
 * taken in (or that were corrected or erased since); or a read that holds everything said.
 */
export type ClientReadState = 'empty' | 'unread' | 'stale' | 'ready';

export interface ShownDesignView {
  readonly design: ShownDesign;
  readonly verdicts: readonly ClientStatement[];
  readonly rejected: boolean;
  readonly outcome: CheckOutcome | null;
}

/** Everything an agent needs before it designs, in one answer. */
export interface ClientReadView {
  readonly state: ClientReadState;
  readonly read: ClientRead | null;
  /** What counts now, by the day it was said. */
  readonly statements: readonly ClientStatement[];
  /** Statements the read has not taken in. */
  readonly unread: readonly StatementId[];
  readonly designs: readonly ShownDesignView[];
  readonly checks: readonly DesignCheck[];
}

export interface ClientReadService {
  view(ref: BrandRef): Promise<Result<ClientReadView, AppError>>;
  /** All or nothing; the same words recorded twice are kept once. */
  recordStatements(
    ref: BrandRef,
    inputs: readonly StatementInput[],
    actor: Actor,
  ): Promise<
    Result<{ readonly recorded: readonly ClientStatement[]; readonly duplicates: number }, AppError>
  >;
  eraseStatement(ref: BrandRef, id: string, actor: Actor): Promise<Result<void, AppError>>;
  recordShownDesign(
    ref: BrandRef,
    input: ShownDesignInput,
    actor: Actor,
  ): Promise<Result<ShownDesign, AppError>>;
  saveRead(
    ref: BrandRef,
    input: ClientReadInput,
    actor: Actor,
  ): Promise<Result<ClientRead, AppError>>;
  checkDesign(
    ref: BrandRef,
    input: DesignCheckInput,
    actor: Actor,
  ): Promise<Result<DesignCheck, AppError>>;
}

const limit = (what: string, max: number) =>
  conflict(`A brand keeps at most ${String(max)} ${what}`, { reason: 'limit_reached', max });

/**
 * The client read (ADR 0079): exact words in, one understanding out, and every design checked
 * against it before the client sees it. Audit and outbox carry ids and counts, never the words.
 */
export function createClientReadService(deps: ClientReadDependencies): ClientReadService {
  /** One transaction on a brand that exists; writers take turns per brand. */
  async function on<T>(
    ref: BrandRef,
    write: boolean,
    work: (tx: ClientReadTransaction) => Promise<Result<T, AppError>>,
  ): Promise<Result<T, AppError>> {
    if (!(await deps.brands.brandExists(ref))) return err(notFound('Brand'));
    return deps.uow.run(scopeOf(ref.tenantId), async (tx) => {
      if (write) await tx.lockBrand(ref.brandId);
      return work(tx);
    });
  }

  const record = (
    tx: ClientReadTransaction,
    event: {
      readonly action: string;
      readonly type: string;
      readonly id: string;
      readonly ref: BrandRef;
      readonly actor: Actor;
      readonly now: Date;
      readonly facts?: JsonObject;
    },
  ) =>
    emit(tx, {
      action: event.action,
      actor: event.actor,
      target: { type: event.type, id: event.id },
      metadata: { brandId: event.ref.brandId, ...event.facts },
      now: event.now,
    });

  const contextOf = <I extends string>(ref: BrandRef, actor: Actor, id: I, now: Date) => ({
    id,
    tenantId: ref.tenantId,
    brandId: ref.brandId,
    actor,
    now,
  });

  return {
    view: (ref) =>
      on(ref, false, async (tx) => {
        const statements = await tx.statements.list(ref.brandId);
        const designs = await tx.designs.list(ref.brandId);
        const read = (await tx.reads.latest(ref.brandId)) ?? null;
        const checks = await tx.checks.list(ref.brandId, VIEW_CHECKS);
        const outcomes = await tx.checks.outcomes(
          ref.brandId,
          designs.flatMap((design) => design.checkId ?? []),
        );
        const current = currentStatements(statements);
        const verdicts = currentVerdicts(statements);
        const rejected = new Set(rejectedDesigns(designs, statements).map((row) => row.id));
        const withoutRead: ClientReadState = current.length === 0 ? 'empty' : 'unread';
        return ok({
          state: read === null ? withoutRead : isStale(read, statements) ? 'stale' : 'ready',
          read,
          statements: current,
          unread: unreadStatements(read, statements).map((statement) => statement.id),
          designs: designs.map((design) => ({
            design,
            verdicts: verdicts.filter((statement) => statement.shownDesignId === design.id),
            rejected: rejected.has(design.id),
            outcome: design.checkId === null ? null : (outcomes.get(design.checkId) ?? null),
          })),
          checks,
        });
      }),

    recordStatements: (ref, inputs, actor) =>
      on(ref, true, async (tx) => {
        if (inputs.length < 1 || inputs.length > MAX_STATEMENTS_PER_CALL) {
          return err(
            invalid(
              'client statement',
              'items',
              `record 1–${String(MAX_STATEMENTS_PER_CALL)} statements at a time`,
            ),
          );
        }
        const now = deps.clock.now();
        const known = await tx.statements.list(ref.brandId);
        const designs = new Set<string>((await tx.designs.list(ref.brandId)).map((row) => row.id));
        const replaceable = new Set<string>(currentStatements(known).map((row) => row.id));
        const keys = new Set(currentStatements(known).map(statementKey));
        const recorded: ClientStatement[] = [];
        for (const input of inputs) {
          const made = newStatement(
            input,
            contextOf(ref, actor, deps.ids.next<'ClientStatementId'>(), now),
          );
          if (!made.ok) return made;
          const statement = made.value;
          if (statement.shownDesignId !== null && !designs.has(statement.shownDesignId)) {
            return err(
              conflict('The reaction is to a design that is not recorded as shown', {
                reason: 'unknown_design',
              }),
            );
          }
          if (statement.replacesId !== null) {
            // Deleting it as well means one correction per statement within the same call.
            if (!replaceable.delete(statement.replacesId)) {
              return err(
                conflict('The corrected statement is unknown, corrected already or erased', {
                  reason: 'unknown_statement',
                }),
              );
            }
          } else if (keys.has(statementKey(statement))) {
            continue;
          }
          keys.add(statementKey(statement));
          recorded.push(statement);
        }
        if (known.length + recorded.length > MAX_STATEMENTS) {
          return err(limit('statements', MAX_STATEMENTS));
        }
        const [first] = recorded;
        if (first !== undefined) {
          await tx.statements.insert(recorded);
          await record(tx, {
            action: 'web.client_statements_recorded',
            type: 'client_statement',
            id: first.id,
            ref,
            actor,
            now,
            facts: {
              statementIds: recorded.map((row) => row.id),
              redactedItems: recorded.reduce((sum, row) => sum + row.redactedItems, 0),
            },
          });
        }
        return ok({ recorded, duplicates: inputs.length - recorded.length });
      }),

    eraseStatement: (ref, id, actor) =>
      on(ref, true, async (tx) => {
        const now = deps.clock.now();
        if (!(await tx.statements.erase(ref.brandId, id as StatementId, now))) {
          return err(notFound('Client statement'));
        }
        await record(tx, {
          action: 'web.client_statement_erased',
          type: 'client_statement',
          id,
          ref,
          actor,
          now,
        });
        return ok(undefined);
      }),

    recordShownDesign: (ref, input, actor) =>
      on(ref, true, async (tx) => {
        const now = deps.clock.now();
        const made = newShownDesign(
          input,
          contextOf(ref, actor, deps.ids.next<'ShownDesignId'>(), now),
        );
        if (!made.ok) return made;
        const design = made.value;
        const designs = await tx.designs.list(ref.brandId);
        if (designs.some((row) => row.round === design.round && row.name === design.name)) {
          return err(
            conflict('This round already has a design with this name', {
              reason: 'design_exists',
            }),
          );
        }
        if (designs.length >= MAX_SHOWN_DESIGNS) return err(limit('designs', MAX_SHOWN_DESIGNS));
        const check =
          design.checkId === null
            ? null
            : ((await tx.checks.find(ref.brandId, design.checkId)) ?? null);
        if (design.checkId !== null && check === null) return err(notFound('Design check'));
        if (check !== null && phraseKey(check.designName) !== phraseKey(design.name)) {
          return err(
            conflict('The check is of another design', { reason: 'check_of_other_design' }),
          );
        }
        const problem = gateProblem(design, {
          check,
          read: (await tx.reads.latest(ref.brandId)) ?? null,
          firstReadAt: (await tx.reads.firstSavedAt(ref.brandId)) ?? null,
          statements: await tx.statements.list(ref.brandId),
        });
        if (problem !== undefined && design.shownReason === null) {
          return err(
            conflict('The design needs a passed check, or a person’s reason to show it', {
              reason: problem,
            }),
          );
        }
        await tx.designs.insert(design);
        await record(tx, {
          action: 'web.design_shown',
          type: 'shown_design',
          id: design.id,
          ref,
          actor,
          now,
          facts: { checkId: design.checkId, overridden: problem ?? null },
        });
        return ok(design);
      }),

    saveRead: (ref, input, actor) =>
      on(ref, true, async (tx) => {
        const now = deps.clock.now();
        const previous = await tx.reads.latest(ref.brandId);
        const made = newClientRead(input, await tx.statements.list(ref.brandId), {
          ...contextOf(ref, actor, deps.ids.next<'ClientReadId'>(), now),
          version: (previous?.version ?? 0) + 1,
        });
        if (!made.ok) return made;
        const read = made.value;
        await tx.reads.insert(read);
        await record(tx, {
          action: 'web.client_read_saved',
          type: 'client_read',
          id: read.id,
          ref,
          actor,
          now,
          facts: {
            version: read.version,
            statements: read.meanings.length,
            setAside: read.setAside.length,
          },
        });
        return ok(read);
      }),

    checkDesign: (ref, input, actor) =>
      on(ref, true, async (tx) => {
        const now = deps.clock.now();
        const made = newDesignCheck(
          input,
          {
            read: (await tx.reads.latest(ref.brandId)) ?? null,
            statements: await tx.statements.list(ref.brandId),
            designs: await tx.designs.list(ref.brandId),
          },
          contextOf<DesignCheckId>(ref, actor, deps.ids.next<'DesignCheckId'>(), now),
        );
        if (!made.ok) return made;
        const check = made.value;
        await tx.checks.insert(check);
        await record(tx, {
          action: 'web.design_checked',
          type: 'design_check',
          id: check.id,
          ref,
          actor,
          now,
          facts: { readVersion: check.readVersion, outcome: check.outcome },
        });
        return ok(check);
      }),
  };
}
