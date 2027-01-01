import type { AuditEventInput, RecordedAuditEvent } from '@agency-os/audit';
import type { AppError, JsonObject, Result, TenantId, UserId } from '@agency-os/kernel';
import type { OutboxEventId, OutboxEventInput } from '@agency-os/outbox';
import type { CampaignDay, ItemFacts, MetaDay } from '../domain/attribution.js';
import type {
  InspirationLink,
  InspirationLinkId,
  InspirationStatus,
} from '../domain/inspiration.js';
import type { InspirationKey, InspirationKeyId } from '../domain/inbox-key.js';
import type { InboxQuestion, InboxQuestionId } from '../domain/inbox-question.js';
import type { Lesson, LessonId, LessonStatus } from '../domain/lesson.js';
import type { RoundFacts } from '../domain/scorecard.js';
import type { GrowthSettings } from '../domain/settings.js';
import type { ScopedFacts } from '../domain/lesson.js';
import type {
  Actor,
  BrandId,
  TrendObservation,
  TrendSignal,
  TrendSignalId,
  TrendState,
  TrendStatus,
} from '../domain/trend-signal.js';

export interface BrandRef {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
}

export interface StoredObservation extends TrendObservation {
  readonly recordedBy: Actor;
}

export interface TrendStateChange {
  readonly signalId: TrendSignalId;
  readonly fromState: TrendState | null;
  readonly toState: TrendState;
  readonly momentum: number;
  readonly changedAt: Date;
}

export interface SignalListQuery {
  readonly status?: TrendStatus | undefined;
  readonly state?: TrendState | undefined;
  readonly limit: number;
}

/** Trend signals of the transaction's tenant (RLS). */
export interface TrendSignalStore {
  insert(signal: TrendSignal): Promise<void>;
  /** Replaces the mutable columns; returns the row as stored. */
  update(signal: TrendSignal): Promise<TrendSignal>;
  find(brandId: BrandId, id: TrendSignalId): Promise<TrendSignal | undefined>;
  findByTopic(
    brandId: BrandId,
    sourceType: TrendSignal['sourceType'],
    topicKey: string,
    forUpdate: boolean,
  ): Promise<TrendSignal | undefined>;
  /** Highest momentum first; dismissed only when asked for by status. */
  list(brandId: BrandId, query: SignalListQuery): Promise<TrendSignal[]>;
  /** Signals of the brand that are not faded (the daily lifecycle). */
  live(brandId: BrandId, limit: number): Promise<TrendSignal[]>;
  /** Which of `ids` belong to the brand. */
  existing(brandId: BrandId, ids: readonly string[]): Promise<string[]>;
  byIds(brandId: BrandId, ids: readonly string[]): Promise<TrendSignal[]>;
  /** Brands of the tenant with live signals. */
  brandsWithLiveSignals(): Promise<BrandId[]>;
  /** Inserts or replaces the signal's observation of that day. */
  observe(signal: TrendSignal, observation: StoredObservation): Promise<void>;
  /** The signal's observations since `from` (inclusive), any order. */
  observations(signalId: TrendSignalId, from: string): Promise<StoredObservation[]>;
  recordStateChange(change: TrendStateChange): Promise<void>;
  stateChanges(signalId: TrendSignalId, limit: number): Promise<TrendStateChange[]>;
}

export interface InspirationListQuery {
  readonly status?: InspirationStatus | undefined;
  readonly limit: number;
}

/** Inspiration links of the transaction's tenant (RLS); every method stays inside one brand. */
export interface InspirationStore {
  insert(link: InspirationLink): Promise<void>;
  /** Replaces the status and what was learned; returns the row as stored. */
  update(link: InspirationLink): Promise<InspirationLink>;
  find(
    brandId: BrandId,
    id: InspirationLinkId,
    forUpdate: boolean,
  ): Promise<InspirationLink | undefined>;
  findByKey(
    brandId: BrandId,
    urlKey: string,
    forUpdate: boolean,
  ): Promise<InspirationLink | undefined>;
  /** Newest first; dismissed only when asked for by status. */
  list(brandId: BrandId, query: InspirationListQuery): Promise<InspirationLink[]>;
  /** Links waiting for Claude (status new). */
  countWaiting(brandId: BrandId): Promise<number>;
}

/** Send-only keys of the transaction's tenant (RLS); every method stays inside one brand. */
export interface InspirationKeyStore {
  /** Stores a key: its hash, never the key. */
  insert(key: InspirationKey, tokenSha256: string): Promise<void>;
  find(
    brandId: BrandId,
    id: InspirationKeyId,
    forUpdate: boolean,
  ): Promise<InspirationKey | undefined>;
  /** The keys that work, newest first. A revoked key is history: the audit log has it. */
  list(brandId: BrandId, limit: number): Promise<InspirationKey[]>;
  countActive(brandId: BrandId): Promise<number>;
  revoke(id: InspirationKeyId, at: Date): Promise<void>;
  touch(id: InspirationKeyId, at: Date): Promise<void>;
}

/** Which key a presented key is, looked up before the tenant is known (its own transaction). */
export interface InspirationKeyLookup {
  /** The key whose hash is `tokenSha256` (lower-case hex), revoked or not. */
  find(tokenSha256: string): Promise<FoundInspirationKey | undefined>;
}

export interface FoundInspirationKey {
  readonly id: InspirationKeyId;
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly revoked: boolean;
  readonly answersQuestions: boolean;
}

/** Questions for the client's bot (ADR 0083), of the transaction's tenant; inside one brand. */
export interface InboxQuestionStore {
  insert(question: InboxQuestion): Promise<void>;
  findForUpdate(brandId: BrandId, id: InboxQuestionId): Promise<InboxQuestion | undefined>;
  /** Newest first. */
  list(brandId: BrandId, limit: number): Promise<InboxQuestion[]>;
  countOpen(brandId: BrandId): Promise<number>;
  /** The open ones, oldest first, each marked as read at `at` unless it was before. */
  fetchOpen(brandId: BrandId, at: Date): Promise<InboxQuestion[]>;
  /** Writes an open question's end: its answer, or that it was withdrawn. */
  close(question: InboxQuestion): Promise<void>;
}

/** Cryptographically secure random bytes (node:crypto in production, fixed bytes in tests). */
export interface SecureRandom {
  bytes(length: number): Uint8Array;
}

export interface LessonStore {
  insert(lesson: Lesson): Promise<void>;
  update(lesson: Lesson): Promise<Lesson>;
  find(brandId: BrandId, id: LessonId, forUpdate: boolean): Promise<Lesson | undefined>;
  /** Newest first. */
  list(
    brandId: BrandId,
    query: { readonly status?: LessonStatus | undefined; readonly limit: number },
  ): Promise<Lesson[]>;
  /** Approved lessons with nothing pending, across the tenant's brands (the weekly re-check). */
  approvedForRecheck(limit: number): Promise<Lesson[]>;
}

export interface SettingsStore {
  find(brandId: BrandId): Promise<GrowthSettings | undefined>;
  save(brandId: BrandId, settings: GrowthSettings, by: Actor): Promise<void>;
}

/** The playbook gate (modules/approvals), inside the lesson's own transaction. */
export interface LessonGate {
  open(request: {
    readonly approvalId: string;
    readonly lesson: Lesson;
    readonly action: 'adopt' | 'retire';
    readonly requestedBy: Actor;
    readonly summary: JsonObject;
  }): Promise<Result<void, AppError>>;
  decide(decision: {
    readonly approvalId: string;
    readonly decision: 'approve' | 'reject';
    readonly by: UserId;
    readonly note?: string | undefined;
  }): Promise<Result<void, AppError>>;
}

export interface GrowthEffects {
  audit(event: Omit<AuditEventInput, 'tenantId'>): Promise<Result<RecordedAuditEvent, AppError>>;
  publish(event: Omit<OutboxEventInput, 'tenantId'>): Promise<Result<OutboxEventId, AppError>>;
}

export interface GrowthTransaction {
  readonly signals: TrendSignalStore;
  readonly inspiration: InspirationStore;
  readonly inspirationKeys: InspirationKeyStore;
  readonly inboxQuestions: InboxQuestionStore;
  readonly lessons: LessonStore;
  readonly settings: SettingsStore;
  readonly gate: LessonGate;
  readonly effects: GrowthEffects;
}

export interface GrowthScope {
  readonly tenantId: TenantId;
  readonly userId?: UserId;
}

export interface GrowthUnitOfWork {
  run<T>(scope: GrowthScope, work: (tx: GrowthTransaction) => Promise<T>): Promise<T>;
}

/**
 * The brand as Brand Brain knows it (public service, through the composition root): whether it
 * exists, and the approved profile's offer and audience names and guardrails.
 */
export interface BrandFacts {
  brandExists(ref: BrandRef): Promise<boolean>;
  approvedProfile(ref: BrandRef): Promise<{
    readonly version: number;
    readonly offers: readonly string[];
    readonly audiences: readonly string[];
    readonly prohibitedClaims: readonly string[];
    readonly avoidTerms: readonly string[];
    readonly requiredDisclaimers: readonly string[];
  } | null>;
}

/** What the growth loop reads from modules/content (ids, brief, review history; no words). */
export interface ContentFacts {
  publishedItems(
    ref: BrandRef,
    window: { start: Date; end: Date },
    limit: number,
  ): Promise<readonly ItemFacts[]>;
  itemsUsingTrends(
    ref: BrandRef,
    limit: number,
  ): Promise<
    readonly {
      readonly id: string;
      readonly title: string;
      readonly status: string;
      readonly trendSignalIds: readonly string[];
      readonly plannedAt: Date | null;
    }[]
  >;
  reviewRounds(
    ref: BrandRef,
    window: { start: Date; end: Date },
    limit: number,
  ): Promise<readonly (RoundFacts & ScopedFacts)[]>;
  /**
   * The brand's published, embedded items closest to `vector`, closest first (ADR 0043). The only
   * read that returns words: the title, the hook and the body's opening, as examples to learn from.
   */
  similarPublished(
    ref: BrandRef,
    vector: readonly number[],
    limit: number,
  ): Promise<readonly SimilarItemFacts[]>;
  /** Published items of the brand, and how many of them have a vector. */
  embeddingCoverage(
    ref: BrandRef,
  ): Promise<{ readonly published: number; readonly embedded: number }>;
}

/** A published item close in topic to a brief, with the words an example needs. */
export interface SimilarItemFacts extends ItemFacts {
  readonly hook: string | null;
  readonly bodyExcerpt: string;
  readonly bodyTruncated: boolean;
  readonly similarity: number;
}

/** What the growth loop reads from modules/analytics (aggregates only). */
export interface OwnedData {
  searchConsoleBrands(
    tenantId: TenantId,
  ): Promise<readonly { brandId: BrandId; syncedThrough: string }[]>;
  searchQueryWindows(
    ref: BrandRef,
    query: {
      readonly end: string;
      readonly minRecentImpressions: number;
      readonly queries?: readonly string[];
      readonly limit: number;
    },
  ): Promise<readonly { query: string; recentImpressions: number; baselineImpressions: number }[]>;
  contentCampaignDays(
    ref: BrandRef,
    range: { from: string; to: string },
    limit: number,
  ): Promise<readonly CampaignDay[]>;
  metaCampaignDays(
    ref: BrandRef,
    range: { from: string; to: string },
    limit: number,
  ): Promise<readonly MetaDay[]>;
}

/** Finds tenants with work across tenants (the scheduler role). */
export interface GrowthTenantDirectory {
  /** Tenants with active analytics connections (Search Console collection), by id. */
  withOwnedData(page: {
    readonly after?: TenantId;
    readonly limit: number;
  }): Promise<readonly TenantId[]>;
  /** Tenants with signals that are not faded. */
  withLiveTrends(page: {
    readonly after?: TenantId;
    readonly limit: number;
  }): Promise<readonly TenantId[]>;
  /** Tenants with approved lessons. */
  withApprovedLessons(page: {
    readonly after?: TenantId;
    readonly limit: number;
  }): Promise<readonly TenantId[]>;
}
