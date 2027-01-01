import type { Embedder } from '@agency-os/agent-runtime';
import type { Clock, IdGenerator, TenantId } from '@agency-os/kernel';
import { createInbox, type Inbox } from './inbox.js';
import { createInboxQuestions, type InboxQuestions } from './inbox-questions.js';
import {
  createInspiration,
  type Inspiration,
  type InspirationDependencies,
} from './inspiration.js';
import { createLearning, type Learning } from './learning.js';
import { createPlaybook, type Playbook } from './playbook.js';
import type {
  BrandFacts,
  ContentFacts,
  GrowthTenantDirectory,
  GrowthUnitOfWork,
  InspirationKeyLookup,
  OwnedData,
  SecureRandom,
} from './ports.js';
import { createScorecard, type GrowthScorecard } from './scorecard.js';
import { createTrendOperations, type TrendOperations } from './trends.js';
import type { AppError, Result } from '@agency-os/kernel';
import type { BrandRef } from './ports.js';

/** Tenants listed per scheduler page. */
export const GROWTH_TENANT_PAGE = 200;

export interface GrowthServiceDependencies {
  readonly uow: GrowthUnitOfWork;
  readonly brands: BrandFacts;
  readonly content: ContentFacts;
  readonly owned: OwnedData;
  /** True when text holds personal identifiers; such text is never stored. */
  readonly containsPersonalData: (text: string) => boolean;
  /**
   * Embeds briefs for winning-example search (ADR 0043). Without it, or without a provider key,
   * the search answers "embeddings not configured" and nothing else changes.
   */
  readonly embedder?: Embedder;
  /** The scheduler's cross-tenant lists; only the worker has them. */
  readonly tenants?: GrowthTenantDirectory;
  /**
   * The send-only keys of the inspiration board (ADR 0077). Without them no key can be made and
   * every key reads as unknown.
   */
  readonly inboxRandom?: SecureRandom;
  readonly inboxKeys?: InspirationKeyLookup;
  /** Told when links wait for Claude, so an order to learn from them can be queued (ADR 0078). */
  readonly linksWaiting?: InspirationDependencies['linksWaiting'];
  readonly ids: IdGenerator;
  readonly clock: Clock;
}

export interface TenantPage {
  readonly tenantIds: readonly TenantId[];
  readonly next?: TenantId;
}

export type GrowthService = TrendOperations &
  Inspiration &
  Inbox &
  InboxQuestions &
  Playbook &
  Learning & {
    scorecard(ref: BrandRef, weeks: number): Promise<Result<GrowthScorecard, AppError>>;
    /** Tenants for the daily trend scan: owned data or live trends, merged by id. */
    listTrendScanTenants(after?: TenantId): Promise<TenantPage>;
    /** Tenants for the weekly lesson re-check. */
    listRecheckTenants(after?: TenantId): Promise<TenantPage>;
  };

/** Merges sorted id pages from several sources into one page of `limit` ids. */
export function mergeTenantPages(
  pages: readonly (readonly TenantId[])[],
  limit: number,
): TenantPage {
  const merged = [...new Set(pages.flat())].sort();
  const tenantIds = merged.slice(0, limit);
  const last = tenantIds.at(-1);
  // Another page may follow when any source filled its page or the merge overflowed.
  const more = merged.length > limit || pages.some((page) => page.length >= limit);
  return more && last !== undefined ? { tenantIds, next: last } : { tenantIds };
}

/** The Growth Content Loop (ADR 0040) as one service. */
export function createGrowthService(deps: GrowthServiceDependencies): GrowthService {
  const directory = (): GrowthTenantDirectory => {
    if (deps.tenants === undefined)
      throw new Error('The growth tenant directory is not configured');
    return deps.tenants;
  };
  const page = (after: TenantId | undefined) => ({
    ...(after !== undefined && { after }),
    limit: GROWTH_TENANT_PAGE,
  });
  const inspiration = createInspiration(deps);
  return {
    ...createTrendOperations(deps),
    ...inspiration,
    ...createInbox(
      {
        uow: deps.uow,
        brands: deps.brands,
        ids: deps.ids,
        clock: deps.clock,
        ...(deps.inboxRandom !== undefined && { random: deps.inboxRandom }),
        ...(deps.inboxKeys !== undefined && { keys: deps.inboxKeys }),
      },
      inspiration,
    ),
    ...createInboxQuestions(deps),
    ...createPlaybook(deps),
    ...createLearning(deps),
    scorecard: createScorecard(deps),
    async listTrendScanTenants(after) {
      const tenants = directory();
      const [owned, live] = await Promise.all([
        tenants.withOwnedData(page(after)),
        tenants.withLiveTrends(page(after)),
      ]);
      return mergeTenantPages([owned, live], GROWTH_TENANT_PAGE);
    },
    async listRecheckTenants(after) {
      return mergeTenantPages(
        [await directory().withApprovedLessons(page(after))],
        GROWTH_TENANT_PAGE,
      );
    },
  };
}
