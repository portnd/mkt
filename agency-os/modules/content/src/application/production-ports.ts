import type { TenantId, UserId } from '@agency-os/kernel';
import type { BrandId, ContentItemId } from '../domain/content-item.js';
import type { ContentIdea, CustomerGroups, IdeaBatch, IdeaId } from '../domain/ideas.js';
import type { ProductionJob, ProductionJobId, ProductionKind } from '../domain/production.js';
import type {
  HelperHeartbeat,
  ProductionHelper,
  ProductionHelperId,
} from '../domain/production-helper.js';

/** Production orders of the transaction's tenant (RLS, ADR 0062). */
export interface ProductionJobStore {
  insert(job: ProductionJob): Promise<void>;
  update(job: ProductionJob): Promise<void>;
  /** The item's queued or working job, locked for the rest of the transaction. */
  openForUpdate(itemId: ContentItemId): Promise<ProductionJob | undefined>;
  /**
   * The brand's queued or working order for ideas, locked. Asking for one also keeps others from
   * asking until the transaction ends, so two people never start the same research.
   */
  openIdeasForUpdate(brandId: BrandId): Promise<ProductionJob | undefined>;
  /** The brand's newest order for ideas, whatever became of it. */
  latestIdeas(brandId: BrandId): Promise<ProductionJob | undefined>;
  /** The brand's queued or working order to learn, locked as {@link openIdeasForUpdate} is. */
  openLearningForUpdate(brandId: BrandId): Promise<ProductionJob | undefined>;
  /** The brand's newest order to learn, whatever became of it. */
  latestLearning(brandId: BrandId): Promise<ProductionJob | undefined>;
  /** How many orders to learn the brand had since `since`. */
  learningOrderedSince(brandId: BrandId, since: Date): Promise<number>;
  findForUpdate(brandId: BrandId, jobId: ProductionJobId): Promise<ProductionJob | undefined>;
  /** The item's newest job, whatever became of it. */
  latest(brandId: BrandId, itemId: ContentItemId): Promise<ProductionJob | undefined>;
  /**
   * The oldest job of the workspace that is free at `now`, locked. Jobs another worker is taking
   * at this moment are skipped, never waited for.
   */
  /** The oldest job a worker may take now, of one of `kinds` when given. */
  nextFreeForUpdate(
    now: Date,
    kinds?: readonly ProductionKind[],
  ): Promise<ProductionJob | undefined>;
  /**
   * The newest job of each item of the brand, and its newest order for ideas, when they still
   * matter: waiting, being worked on, or blocked. Oldest order first, at most `limit`. Orders to
   * learn are left out: the inspiration board shows those.
   */
  current(brandId: BrandId, limit: number): Promise<ProductionJob[]>;
  /**
   * Every brand's jobs a worker could take at `now`: queued, or working with a lease that ran out.
   * Oldest order first, at most `limit`. Nothing is locked: this only says that work waits.
   */
  waiting(now: Date, limit: number): Promise<ProductionJob[]>;
}

/** The computers that start Claude when an order waits, of the transaction's tenant (RLS). */
export interface ProductionHelperStore {
  /** Only the SHA-256 of the key (lower-case hex) is stored. */
  insert(helper: ProductionHelper, tokenSha256: string, at: Date): Promise<void>;
  /** Helpers that were not revoked, the first connected first, at most `limit`. */
  connected(limit: number): Promise<ProductionHelper[]>;
  /** Locked for the rest of the transaction. */
  findForUpdate(id: ProductionHelperId): Promise<ProductionHelper | undefined>;
  revoke(id: ProductionHelperId, at: Date): Promise<void>;
  /** Writes down what the helper said at `at`; false when it was revoked meanwhile. */
  recordSeen(id: ProductionHelperId, heartbeat: HelperHeartbeat, at: Date): Promise<boolean>;
}

/** Which helper a key belongs to, looked up before the tenant is known (its own transaction). */
export interface HelperKeys {
  /** The helper whose key hashes to `tokenSha256` (lower-case hex), revoked or not. */
  find(tokenSha256: string): Promise<
    | {
        readonly id: ProductionHelperId;
        readonly tenantId: TenantId;
        /** Whoever connected the computer; Claude on it acts on their behalf (ADR 0069). */
        readonly connectedBy: UserId;
        readonly revoked: boolean;
      }
    | undefined
  >;
}

/** Cryptographically secure random bytes (node:crypto in production, fixed bytes in tests). */
export interface SecureRandom {
  bytes(length: number): Uint8Array;
}

/** Waits `ms`; resolves false at once when `signal` aborts (the caller went away). */
export type Pause = (ms: number, signal: AbortSignal) => Promise<boolean>;

/** Ideas of the transaction's tenant (RLS, ADR 0062). */
export interface IdeaStore {
  insert(batch: IdeaBatch): Promise<void>;
  /** The brand's newest round, its ideas in order. */
  latest(brandId: BrandId): Promise<IdeaBatch | undefined>;
  /** Those of the ideas the brand has, locked, in order. */
  findForUpdate(brandId: BrandId, ids: readonly IdeaId[]): Promise<ContentIdea[]>;
  markOrdered(idea: IdeaId, itemId: ContentItemId, at: Date): Promise<void>;
}

/** Who the brand sells to, as a person confirmed it (insight and Brand Brain, composition root). */
export interface CustomerSource {
  customers(ref: {
    readonly tenantId: TenantId;
    readonly brandId: BrandId;
  }): Promise<CustomerGroups>;
}
