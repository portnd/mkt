import { resolvePlaybook, type ResolvedPlaybook } from '@agency-os/onboarding/contract';
import {
  AppError,
  err,
  expectOk,
  type Clock,
  type IdGenerator,
  type JsonObject,
  type Result,
  type TenantId,
  type UserId,
} from '@agency-os/kernel';
import { addDays, bangkokDate, notFound, type Actor } from '../domain/common.js';
import { newResearchProgram, type ResearchProgram } from '../domain/program.js';
import type { LaunchProject } from '../domain/stage.js';
import type {
  BrandFacts,
  BrandRef,
  ContentIdeas,
  KeywordMetricsProvider,
  LaunchAnalytics,
  LaunchScope,
  LaunchTransaction,
  LaunchUnitOfWork,
  ResearchSource,
  TopicVideoSource,
} from './ports.js';

export interface WebDependencies {
  readonly uow: LaunchUnitOfWork;
  readonly brands: BrandFacts;
  readonly analytics: LaunchAnalytics;
  readonly research: ResearchSource;
  readonly content: ContentIdeas;
  readonly keywordPlanner: KeywordMetricsProvider;
  readonly youtube: TopicVideoSource;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}

/** Rows a research list reads at most (the module's own caps are lower or equal). */
export const MAX_READ = 2_000;
/** Insight rows the dossier reads per list (insight's own page maximum). */
export const INSIGHT_PAGE = 200;
/** Days of Search Console data behind "where the brand ranks now". */
export const RANKING_DAYS = 28;

export const scopeOf = (tenantId: TenantId, userId?: UserId): LaunchScope => ({
  tenantId,
  ...(userId !== undefined && { userId }),
});

export const noProject = (): AppError =>
  new AppError('NOT_FOUND', 'Launch project not found', {
    details: { reason: 'launch_project_not_found' },
  });

export const noProgram = (): AppError =>
  new AppError('NOT_FOUND', 'Research program not found', {
    details: { reason: 'research_program_not_found' },
  });

export async function withBrand<T>(
  deps: WebDependencies,
  ref: BrandRef,
  work: () => Promise<Result<T, AppError>>,
): Promise<Result<T, AppError>> {
  return (await deps.brands.brandExists(ref)) ? work() : err(notFound('Brand'));
}

/** Runs `work` with the brand's playbook (ADR 0049); NOT_FOUND for an unknown brand. */
export async function withPlaybook<T>(
  deps: WebDependencies,
  ref: BrandRef,
  work: (playbook: ResolvedPlaybook) => Promise<Result<T, AppError>>,
): Promise<Result<T, AppError>> {
  const model = await deps.brands.brandModel(ref);
  return model === null ? err(notFound('Brand')) : work(resolvePlaybook(model));
}

/** Runs `work` on the brand's launch project inside one transaction (NOT_FOUND without one). */
export function withProject<T>(
  deps: WebDependencies,
  ref: BrandRef,
  options: { readonly forUpdate: boolean; readonly userId?: UserId },
  work: (tx: LaunchTransaction, project: LaunchProject) => Promise<Result<T, AppError>>,
): Promise<Result<T, AppError>> {
  return deps.uow.run(scopeOf(ref.tenantId, options.userId), async (tx) => {
    const project = await tx.launches.find(ref.brandId, options.forUpdate);
    return project === undefined ? err(noProject()) : work(tx, project);
  });
}

/** Runs `work` on the brand's research program inside one transaction (NOT_FOUND without one). */
export function withProgram<T>(
  deps: WebDependencies,
  ref: BrandRef,
  options: { readonly forUpdate: boolean; readonly userId?: UserId },
  work: (tx: LaunchTransaction, program: ResearchProgram) => Promise<Result<T, AppError>>,
): Promise<Result<T, AppError>> {
  return deps.uow.run(scopeOf(ref.tenantId, options.userId), async (tx) => {
    const program = await tx.programs.find(ref.brandId, options.forUpdate);
    return program === undefined ? err(noProgram()) : work(tx, program);
  });
}

/**
 * The brand's research program locked for update, created (and audited) on the first research
 * write or scope save: research needs no launch and no intake (ADR 0047).
 */
export async function ensureProgram(
  deps: WebDependencies,
  tx: LaunchTransaction,
  ref: BrandRef,
  actor: Actor,
): Promise<ResearchProgram> {
  const existing = await tx.programs.find(ref.brandId, true);
  if (existing !== undefined) return existing;
  const now = deps.clock.now();
  const fresh = newResearchProgram({
    id: deps.ids.next<'ResearchProgramId'>(),
    tenantId: ref.tenantId,
    brandId: ref.brandId,
    createdBy: actor,
    now,
  });
  const { program, created } = await tx.programs.ensure(fresh.program);
  if (created) {
    await emit(tx, {
      action: 'web.research_program_created',
      actor,
      target: { type: 'research_program', id: program.id },
      metadata: { programId: program.id, brandId: ref.brandId },
      now,
    });
  }
  return program;
}

/** Audit and outbox in the caller's transaction; metadata carries ids and counts, never text. */
export async function emit(
  tx: Pick<LaunchTransaction, 'effects'>,
  event: {
    readonly action: string;
    readonly actor: Actor;
    readonly target: { readonly type: string; readonly id: string };
    readonly metadata: JsonObject;
    readonly now: Date;
  },
): Promise<void> {
  expectOk(
    await tx.effects.audit({
      occurredAt: event.now,
      actor: event.actor,
      action: event.action,
      target: event.target,
      metadata: event.metadata,
    }),
  );
  expectOk(
    await tx.effects.publish({
      aggregateType: event.target.type,
      aggregateId: event.target.id,
      eventType: event.action,
      payload: event.metadata,
      occurredAt: event.now,
    }),
  );
}

/** The ranking window: 28 days ending on Search Console's last synced day (else yesterday). */
export function rankingRange(
  syncedThrough: string | null,
  now: Date,
): { readonly from: string; readonly to: string } {
  const to = syncedThrough ?? addDays(bangkokDate(now), -1);
  return { from: addDays(to, 1 - RANKING_DAYS), to };
}

export const conflictOf = (message: string, details: Record<string, unknown>): AppError =>
  new AppError('CONFLICT', message, { details });

/** Research is recorded while the program collects: never submitted or approved (ADR 0047). */
export const researchClosed = (program: ResearchProgram): AppError =>
  conflictOf(
    'Research can be recorded only while it is collecting: reopen approved research first',
    {
      reason: 'research_closed',
      stage: program.stage,
    },
  );

export const unknownEvidence = (): AppError =>
  conflictOf('Every cited evidence row must be the brand’s own insight evidence', {
    reason: 'unknown_evidence',
  });

export const limitReached = (what: string, max: number): AppError =>
  conflictOf(`A research program holds at most ${String(max)} ${what}`, {
    reason: 'limit_reached',
    max,
  });
