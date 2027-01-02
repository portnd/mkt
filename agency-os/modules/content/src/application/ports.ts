import type { AuditEventInput, RecordedAuditEvent } from '@agency-os/audit';
import type { AppError, JsonObject, Result, TenantId, UserId } from '@agency-os/kernel';
import type { OutboxEventId, OutboxEventInput } from '@agency-os/outbox';
import type {
  Actor,
  BrandId,
  ContentAudience,
  ContentChannel,
  ContentFormat,
  ContentGoal,
  ContentItem,
  ContentItemId,
  ContentStatus,
  HookType,
  ReviewSide,
} from '../domain/content-item.js';
import type { MediaAssetId } from '../domain/media.js';
import type { MediaAssetStore, MediaReviewStore } from './media-ports.js';
import type { IdeaStore, ProductionHelperStore, ProductionJobStore } from './production-ports.js';
import type { ChannelResultsStore } from './channel-ports.js';
import type { InstagramPostReadStore } from './instagram-post-ports.js';
import type { WeeklyIdeasStore } from './weekly-ideas-ports.js';
import type { ChannelCredentials, PublishingStore } from './publishing-ports.js';
import type { WorkshopFileStore } from './workshop-ports.js';
import type { BrandModelFacts } from '@agency-os/onboarding/contract';
import type { GuardrailRules } from '../domain/guardrails.js';
import type { ContentMetrics, MetricsSummaryRow, SummaryWindow } from '../domain/metrics.js';
import type { MetricSource, PlatformMetrics } from '../domain/post-insights.js';

export interface BrandRef {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
}

export interface ItemRef extends BrandRef {
  readonly itemId: ContentItemId;
}

export interface ItemListQuery {
  /** These statuses; without them every status except archived. */
  readonly statuses?: readonly ContentStatus[] | undefined;
  readonly limit: number;
  /** Keyset: items created before this one (ids are time-ordered UUIDv7). */
  readonly before?: ContentItemId | undefined;
}

export interface RecordedMetrics extends ContentMetrics {
  /** Saves and shares, read from the platform; 0 until the worker has read the post. */
  readonly saves: number;
  readonly shares: number;
  /** Who last wrote reach and engagements. */
  readonly source: MetricSource;
  /** When the worker last read the platform's numbers; null when it never has. */
  readonly collectedAt: Date | null;
  readonly recordedAt: Date;
  readonly recordedBy: Actor;
}

/** Content items of the transaction's tenant (RLS); every method stays inside one brand. */
export interface ContentItemStore {
  insert(item: ContentItem): Promise<void>;
  find(brandId: BrandId, id: ContentItemId): Promise<ContentItem | undefined>;
  /** Locks the row for the rest of the transaction (SELECT … FOR UPDATE). */
  findForUpdate(brandId: BrandId, id: ContentItemId): Promise<ContentItem | undefined>;
  /** Returns the item as stored (the database stamps `updated_at`). */
  update(item: ContentItem): Promise<ContentItem>;
  /** Newest first. */
  list(brandId: BrandId, query: ItemListQuery): Promise<ContentItem[]>;
  /**
   * Items planned in [start, end), earliest first, at most `limit`: of these statuses, or every
   * one but archived.
   */
  plannedBetween(
    brandId: BrandId,
    window: SummaryWindow,
    limit: number,
    statuses?: readonly ContentStatus[],
  ): Promise<ContentItem[]>;
}

export interface MetricsStore {
  /** Inserts or replaces the item's recorded results. */
  record(
    brandId: BrandId,
    itemId: ContentItemId,
    metrics: ContentMetrics,
    by: Actor,
  ): Promise<RecordedMetrics>;
  /**
   * Writes the numbers the platform reported for the item's post and when they were read (ADR
   * 0075). Link clicks and bookings, which the platform does not report, are left as recorded.
   */
  recordPlatform(
    brandId: BrandId,
    itemId: ContentItemId,
    metrics: PlatformMetrics,
    collectedAt: Date,
    by: Actor,
  ): Promise<RecordedMetrics>;
  find(brandId: BrandId, itemId: ContentItemId): Promise<RecordedMetrics | undefined>;
  /** Totals per format and channel over items published in the window. */
  summary(brandId: BrandId, window: SummaryWindow): Promise<MetricsSummaryRow[]>;
}

/**
 * The review gate (modules/approvals), inside the same transaction as the item: an item enters
 * review exactly when its approval request opens, and leaves it exactly when that is decided.
 */
export interface ReviewGate {
  open(request: {
    readonly approvalId: string;
    readonly item: ContentItem;
    readonly requestedBy: Actor;
    /** What the approvals queue shows: ids, labels and counts only. */
    readonly summary: JsonObject;
  }): Promise<Result<void, AppError>>;
  decide(decision: {
    readonly approvalId: string;
    readonly decision: 'approve' | 'reject';
    readonly by: UserId;
    readonly note?: string | undefined;
  }): Promise<Result<void, AppError>>;
}

/** One review round: a submission and, once a person decides, its outcome (ADR 0040). */
export interface ReviewRound {
  /** The round's `content.review` approval request. */
  readonly approvalId: string;
  readonly itemId: ContentItemId;
  readonly brandId: BrandId;
  /** 1 for the first submission of the item, counting every later one. */
  readonly round: number;
  readonly submittedAt: Date;
  readonly findings: number;
  readonly missingDisclaimers: number;
  readonly outcome: 'approved' | 'changes_requested' | null;
  readonly decidedAt: Date | null;
}

/** What a round put in front of its reviewer: the caption and the files, as submitted. */
export interface RoundShown {
  readonly body: string;
  readonly hashtags: readonly string[];
  readonly mediaIds: readonly MediaAssetId[];
}

/** Who closed a round and what they wrote (0066). */
export interface RoundDecision {
  readonly outcome: 'approved' | 'changes_requested';
  readonly decidedAt: Date;
  readonly side: ReviewSide;
  readonly comment: string | null;
}

/** A closed round as the piece page compares it; rounds before 0066 have no side or snapshot. */
export interface DecidedRound {
  readonly round: number;
  readonly outcome: 'approved' | 'changes_requested';
  readonly decidedAt: Date;
  readonly side: ReviewSide | null;
  readonly comment: string | null;
  readonly shown: RoundShown | null;
}

/** Review rounds of the transaction's tenant, written with the item's own transitions. */
export interface ReviewRoundStore {
  /** How many rounds the item has had. */
  count(itemId: ContentItemId): Promise<number>;
  insert(round: ReviewRound, shown: RoundShown): Promise<void>;
  decide(approvalId: string, decision: RoundDecision): Promise<void>;
  /** The item's closed rounds, newest first; only those `side` decided when it is given. */
  decided(itemId: ContentItemId, side?: ReviewSide): Promise<DecidedRound[]>;
  /** Whether a client-visible item of the brand had the file in a round the client decided. */
  shownToClient(brandId: BrandId, assetId: MediaAssetId): Promise<boolean>;
}

/** Side effects that commit atomically with the item change. */
export interface ContentEffects {
  audit(event: Omit<AuditEventInput, 'tenantId'>): Promise<Result<RecordedAuditEvent, AppError>>;
  publish(event: Omit<OutboxEventInput, 'tenantId'>): Promise<Result<OutboxEventId, AppError>>;
}

/** What an item's embedding is made from, read inside the tenant's transaction. */
export interface EmbeddingSourceRow {
  readonly itemId: ContentItemId;
  readonly brandId: BrandId;
  readonly status: ContentStatus;
  readonly title: string;
  readonly hook: string | null;
  readonly body: string;
}

/** The stored embedding state of an item (never the vector itself). */
export interface ItemEmbeddingState {
  readonly status: 'embedded' | 'failed';
  readonly sourceSha256: string;
}

/**
 * Vectors of published items (ADR 0043), one row per item, replaced in place. The brand of a
 * row is always the item's own, taken from the item row by the write itself.
 */
export interface ItemEmbeddingStore {
  /** The item's text and status; `forUpdate` locks the item row. */
  source(itemId: ContentItemId, forUpdate: boolean): Promise<EmbeddingSourceRow | undefined>;
  find(itemId: ContentItemId): Promise<ItemEmbeddingState | undefined>;
  saveEmbedded(
    itemId: ContentItemId,
    embedding: {
      readonly sourceSha256: string;
      readonly model: string;
      readonly vector: readonly number[];
      readonly at: Date;
    },
  ): Promise<void>;
  saveFailed(itemId: ContentItemId, sourceSha256: string, reason: string): Promise<void>;
  /**
   * Published items with no vector yet, at most `limit`: never tried first (by id), then the
   * oldest failures, so one item that keeps failing cannot hold the rest back.
   */
  pending(limit: number): Promise<ContentItemId[]>;
}

export interface ContentTransaction {
  readonly items: ContentItemStore;
  readonly metrics: MetricsStore;
  readonly reviews: ReviewGate;
  readonly rounds: ReviewRoundStore;
  readonly embeddings: ItemEmbeddingStore;
  readonly media: MediaAssetStore;
  readonly mediaReviews: MediaReviewStore;
  readonly production: ProductionJobStore;
  readonly helpers: ProductionHelperStore;
  readonly workshop: WorkshopFileStore;
  readonly ideas: IdeaStore;
  readonly publishing: PublishingStore;
  readonly channels: ChannelResultsStore;
  readonly weeklyIdeas: WeeklyIdeasStore;
  readonly instagramPosts: InstagramPostReadStore;
  readonly credentials: ChannelCredentials;
  readonly effects: ContentEffects;
}

export interface ContentScope {
  readonly tenantId: TenantId;
  readonly userId?: UserId;
}

/** Runs `work` in one database transaction under the tenant's RLS scope. */
export interface ContentUnitOfWork {
  run<T>(scope: ContentScope, work: (tx: ContentTransaction) => Promise<T>): Promise<T>;
}

/**
 * The brand as Brand Brain knows it, through its public API (no cross-module table reads):
 * whether the tenant has the brand, and the guardrails of its approved profile (null when no
 * profile is approved yet).
 */
export interface BrandSource {
  brandExists(ref: BrandRef): Promise<boolean>;
  /**
   * The approved profile's guardrails with the brand's resolved claim packs (ADR 0049; a legacy
   * brand has `health_wellness`); null when no profile is approved yet.
   */
  approvedGuardrails(ref: BrandRef): Promise<GuardrailRules | null>;
  /** How the brand sells (ADR 0049), for its playbook; null when the tenant has no such brand. */
  businessModel(ref: BrandRef): Promise<BrandModelFacts | null>;
}

/**
 * Whether trend signal ids exist for the brand (modules/growth, through the composition root).
 * Returns the ids it does not know.
 */
export interface TrendSignalCheck {
  unknownSignals(ref: BrandRef, ids: readonly string[]): Promise<readonly string[]>;
}

/** What the insight module says about naming a persona on an item (ADR 0035). */
export type PersonaUse =
  | { readonly usable: true; readonly audience: ContentAudience }
  | { readonly usable: false; readonly reason: 'not_found' | 'not_confirmed' };

/**
 * Whether an item may newly name a persona (modules/insight, through the composition root): only
 * a confirmed persona of the brand (founder rule: a person confirms every persona before use).
 */
export interface PersonaCheck {
  personaUse(ref: BrandRef, personaId: string): Promise<PersonaUse>;
}

/** An item published for a persona: what leads per persona reads (ADR 0035 §6). */
export interface PersonaItemFacts {
  readonly itemId: ContentItemId;
  readonly personaId: string;
  readonly publishedAt: Date;
}

/** What the growth loop reads about a published item (ADR 0040): the brief, never the words. */
export interface PublishedItemFacts {
  readonly id: ContentItemId;
  readonly title: string;
  readonly format: ContentFormat;
  readonly channel: ContentChannel;
  readonly audience: ContentAudience;
  readonly goal: ContentGoal | null;
  readonly hookType: HookType | null;
  readonly trendSignalIds: readonly string[];
  readonly variantGroup: string | null;
  readonly variantLabel: string | null;
  readonly publishedAt: Date;
}

/** An item still on its way out (not published, not archived) that builds on trend signals. */
export interface PlannedTrendUse {
  readonly id: ContentItemId;
  readonly title: string;
  readonly status: ContentStatus;
  readonly trendSignalIds: readonly string[];
  readonly plannedAt: Date | null;
}

/** A review round with its item's brief and the item's history before it. */
export interface ReviewRoundFacts extends ReviewRound {
  readonly format: ContentFormat;
  readonly channel: ContentChannel;
  readonly audience: ContentAudience;
  readonly goal: ContentGoal | null;
  readonly hookType: HookType | null;
  /** When the item was first submitted (its round 1). */
  readonly firstSubmittedAt: Date;
  /** Approved rounds of the item before this one. */
  readonly priorApprovals: number;
}

/** A published item close in topic to a query vector, with the words an example needs. */
export interface SimilarItem extends PublishedItemFacts {
  readonly hook: string | null;
  /** The body's opening (`EXAMPLE_EXCERPT_CHARS`, 1,500 characters). */
  readonly bodyExcerpt: string;
  readonly bodyTruncated: boolean;
  /** Cosine similarity in [-1, 1]; higher is closer. */
  readonly similarity: number;
}

/** Read-only queries for the growth loop, in the tenant's scope (RLS). */
export interface ContentInsights {
  /**
   * The brand's published, embedded items closest to `vector`, closest first, at most `limit`
   * (ADR 0043). Archived items are left out.
   */
  similarPublished(ref: BrandRef, vector: readonly number[], limit: number): Promise<SimilarItem[]>;
  /** How many of the brand's published items there are, and how many have a vector. */
  embeddingCoverage(
    ref: BrandRef,
  ): Promise<{ readonly published: number; readonly embedded: number }>;
  /** Items published in [start, end), earliest first, at most `limit`. */
  publishedItems(
    ref: BrandRef,
    window: SummaryWindow,
    limit: number,
  ): Promise<PublishedItemFacts[]>;
  /** Items not published or archived that list trend signals, newest first, at most `limit`. */
  itemsUsingTrends(ref: BrandRef, limit: number): Promise<PlannedTrendUse[]>;
  /** Rounds submitted or decided in [start, end), earliest submission first, at most `limit`. */
  reviewRounds(ref: BrandRef, window: SummaryWindow, limit: number): Promise<ReviewRoundFacts[]>;
  /** Items with a persona published in [start, end), earliest first, at most `limit`. */
  personaItems(ref: BrandRef, window: SummaryWindow, limit: number): Promise<PersonaItemFacts[]>;
}
