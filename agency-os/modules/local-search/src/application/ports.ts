import type { AuditEventInput, RecordedAuditEvent } from '@agency-os/audit';
import type { AppError, JsonObject, Result, TenantId, UserId } from '@agency-os/kernel';
import type { Audience, BrandModelFacts, LeadConversion } from '@agency-os/onboarding/contract';
import type { OutboxEventId, OutboxEventInput } from '@agency-os/outbox';
import type { Decision, LocalSearchApprovalKind } from '../domain/approval.js';
import type { AreaPage } from '../domain/area-page.js';
import type { FactCheckStatus, GeoAssistant, GeoFactCheck } from '../domain/geo-fact-check.js';
import type {
  ActorRef,
  BrandId,
  GeoFactCheckId,
  LocationId,
  PerformancePeriodId,
  ReviewId,
  ReviewReplyId,
  ReviewRequestId,
} from '../domain/ids.js';
import type { Location } from '../domain/location.js';
import type { PerformancePeriod } from '../domain/performance.js';
import type { RatingSnapshot } from '../domain/rating.js';
import type { ReplyStatus, ReviewReply } from '../domain/reply.js';
import type { Escalation, ImportedReview, Review } from '../domain/review.js';
import type { SearchTerm } from '../domain/search-term.js';
import type {
  ContactRef,
  RequestStatus,
  RequestTrigger,
  ReviewRequest,
} from '../domain/review-request.js';

export type Actor = ActorRef;

export interface BrandRef {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
}

/** Keyset page over ids (UUIDv7, so creation order): `after` is the last id already seen. */
export interface Page {
  readonly limit: number;
  readonly after?: string | undefined;
}

export interface PageOf<T> {
  readonly items: readonly T[];
  /** Id of the last item when another page may follow. */
  readonly nextAfter?: string;
}

/**
 * The approvals module inside the local-search transaction: opening and deciding a request
 * commits or rolls back with the reply or review request it is about.
 * - `open`: a pending request; its id is stored on the record.
 * - `decide`: decides the request of that kind exactly once (`CONFLICT` if already decided).
 */
export interface ApprovalGateway {
  open(request: {
    readonly kind: LocalSearchApprovalKind;
    readonly subject: { readonly type: string; readonly id: string };
    readonly requestedBy: Actor;
    /** What the approver needs beside the record: ids and ratings, never review text or names. */
    readonly payload: JsonObject;
  }): Promise<Result<{ readonly approvalId: string }, AppError>>;
  decide(decision: {
    readonly approvalId: string;
    readonly kind: LocalSearchApprovalKind;
    readonly decision: Decision;
    readonly decidedBy: UserId;
    readonly note?: string | undefined;
  }): Promise<Result<void, AppError>>;
}

export interface ReviewFilter {
  readonly escalation?: Escalation | undefined;
  /** Only reviews with at most this many stars. */
  readonly maxRating?: number | undefined;
  readonly locationId?: LocationId | undefined;
}

export interface ReviewStats {
  readonly total: number;
  /** Average stars × 100 over the imported reviews, or null without any. */
  readonly averageX100: number | null;
  readonly negative: number;
  readonly openEscalations: number;
}

/** What onboarding readiness reads (ADR 0050): listings, managed ones and verified ones. */
export interface ListingFacts {
  readonly locations: number;
  readonly managerAccess: number;
  readonly verified: number;
}

export type NewRecord<T> = Omit<T, 'createdAt' | 'updatedAt'>;

/**
 * Local-search records in one tenant-scoped transaction (RLS). Writes to a brand or parent the
 * tenant does not have fail as `NOT_FOUND` (foreign keys); duplicates as `CONFLICT`;
 * `find…(…, 'update')` locks the row for the rest of the transaction.
 */
export interface LocalSearchStore {
  insertLocation(location: NewRecord<Location>): Promise<Result<Location, AppError>>;
  findLocation(brandId: BrandId, id: LocationId, lock?: 'update'): Promise<Location | undefined>;
  updateLocation(location: Location): Promise<Result<Location, AppError>>;
  listLocations(brandId: BrandId): Promise<readonly Location[]>;
  listingFacts(brandId: BrandId): Promise<ListingFacts>;

  insertSnapshot(
    snapshot: Omit<RatingSnapshot, 'createdAt'>,
  ): Promise<Result<RatingSnapshot, AppError>>;
  listSnapshots(
    brandId: BrandId,
    locationId: LocationId,
    limit: number,
  ): Promise<readonly RatingSnapshot[]>;
  /** The newest snapshot of each listing of the brand (one query). */
  latestSnapshots(brandId: BrandId): Promise<readonly RatingSnapshot[]>;

  /**
   * The brand's listings that have one of these store codes, locked for the rest of the
   * transaction (in id order, so two imports cannot deadlock): an import then reads and writes
   * the listings' periods without a race.
   */
  lockLocationsByStoreCode(
    brandId: BrandId,
    storeCodes: readonly string[],
  ): Promise<readonly Location[]>;
  /** Periods of these listings that share at least one day with `periodStart`..`periodEnd`. */
  periodsOverlapping(
    brandId: BrandId,
    locationIds: readonly LocationId[],
    periodStart: string,
    periodEnd: string,
  ): Promise<readonly PerformancePeriod[]>;
  insertPeriod(
    period: Omit<PerformancePeriod, 'createdAt' | 'updatedAt'>,
  ): Promise<Result<PerformancePeriod, AppError>>;
  /** Replaces the figures, source, file hash and recorder of a stored period (a correction). */
  updatePeriod(
    id: PerformancePeriodId,
    change: Pick<PerformancePeriod, 'counts' | 'source' | 'fileSha256' | 'recordedBy'>,
  ): Promise<PerformancePeriod>;
  /** The brand's newest periods first (by period end), whatever the listing. */
  listPeriods(brandId: BrandId, limit: number): Promise<readonly PerformancePeriod[]>;
  /** The terms stored for one listing and period, most seen first. */
  listTerms(
    brandId: BrandId,
    locationId: LocationId,
    periodStart: string,
    periodEnd: string,
  ): Promise<readonly SearchTerm[]>;
  /** Inserts new terms and corrects those already stored for the period (same term). */
  upsertTerms(
    terms: readonly Omit<SearchTerm, 'createdAt' | 'updatedAt'>[],
  ): Promise<Result<readonly SearchTerm[], AppError>>;
  /**
   * The top `perPeriod` terms (most seen first) of each listing's newest performance period, in
   * one query.
   */
  topTermsOfLatestPeriods(brandId: BrandId, perPeriod: number): Promise<readonly SearchTerm[]>;

  /** Inserts the new ones and skips reviews already stored (same listing and dedupe key). */
  insertReviews(
    rows: readonly (ImportedReview & {
      readonly id: ReviewId;
      readonly brandId: BrandId;
      readonly locationId: LocationId;
      readonly escalatedAt: Date | null;
      readonly importedBy: Actor;
    })[],
  ): Promise<readonly Review[]>;
  findReview(brandId: BrandId, id: ReviewId, lock?: 'update'): Promise<Review | undefined>;
  updateReviewEscalation(review: Review): Promise<Review>;
  listReviews(brandId: BrandId, filter: ReviewFilter, page: Page): Promise<PageOf<Review>>;
  reviewStats(brandId: BrandId): Promise<ReviewStats>;
  /** Replies and review requests waiting for a person's decision. */
  pendingApprovals(
    brandId: BrandId,
  ): Promise<{ readonly replies: number; readonly requests: number }>;

  insertReply(reply: NewRecord<ReviewReply>): Promise<Result<ReviewReply, AppError>>;
  findReply(brandId: BrandId, id: ReviewReplyId, lock?: 'update'): Promise<ReviewReply | undefined>;
  updateReply(reply: ReviewReply): Promise<ReviewReply>;
  listReplies(
    brandId: BrandId,
    filter: { readonly status?: ReplyStatus | undefined; readonly reviewId?: ReviewId | undefined },
    page: Page,
  ): Promise<PageOf<ReviewReply>>;

  /** Serialises review requests for one contact until the transaction ends (the frequency cap). */
  lockContact(brandId: BrandId, contact: ContactRef): Promise<void>;
  contactHistory(
    brandId: BrandId,
    contact: ContactRef,
  ): Promise<readonly { readonly status: RequestStatus; readonly createdAt: Date }[]>;
  findTriggered(
    brandId: BrandId,
    trigger: RequestTrigger,
    triggerRef: string,
  ): Promise<ReviewRequest | undefined>;
  /**
   * `createdAt` comes from the service's clock: the frequency cap compares it with the same clock,
   * so it must never be the database's own time.
   */
  insertRequest(
    request: NewRecord<ReviewRequest>,
    createdAt: Date,
  ): Promise<Result<ReviewRequest, AppError>>;
  findRequest(
    brandId: BrandId,
    id: ReviewRequestId,
    lock?: 'update',
  ): Promise<ReviewRequest | undefined>;
  updateRequest(request: ReviewRequest): Promise<ReviewRequest>;
  listRequests(
    brandId: BrandId,
    filter: { readonly status?: RequestStatus | undefined },
    page: Page,
  ): Promise<PageOf<ReviewRequest>>;

  listAreaPages(brandId: BrandId): Promise<readonly AreaPage[]>;
  insertAreaPage(page: Omit<AreaPage, 'createdAt'>): Promise<Result<AreaPage, AppError>>;

  insertFactCheck(check: NewRecord<GeoFactCheck>): Promise<Result<GeoFactCheck, AppError>>;
  findFactCheck(
    brandId: BrandId,
    id: GeoFactCheckId,
    lock?: 'update',
  ): Promise<GeoFactCheck | undefined>;
  updateFactCheck(check: GeoFactCheck): Promise<GeoFactCheck>;
  /** The newest fact checks (newest first) and how many are still open. */
  recentFactChecks(
    brandId: BrandId,
    limit: number,
  ): Promise<{ readonly recent: readonly GeoFactCheck[]; readonly open: number }>;
  listFactChecks(
    brandId: BrandId,
    filter: { readonly status?: FactCheckStatus | undefined },
    page: Page,
  ): Promise<PageOf<GeoFactCheck>>;
}

/** Side effects that commit atomically with the change (ENGINEERING_STANDARDS §5). */
export interface LocalSearchEffects {
  audit(event: Omit<AuditEventInput, 'tenantId'>): Promise<Result<RecordedAuditEvent, AppError>>;
  publish(event: Omit<OutboxEventInput, 'tenantId'>): Promise<Result<OutboxEventId, AppError>>;
}

export interface LocalSearchTransaction {
  readonly store: LocalSearchStore;
  readonly effects: LocalSearchEffects;
  readonly approvals: ApprovalGateway;
}

export interface LocalSearchScope {
  readonly tenantId: TenantId;
  readonly userId?: UserId;
}

/** Runs `work` in one database transaction under the tenant's RLS scope. */
export interface LocalSearchUnitOfWork {
  run<T>(scope: LocalSearchScope, work: (tx: LocalSearchTransaction) => Promise<T>): Promise<T>;
}

/** What Brand Brain knows about the brand, through its public service (composition root). */
export interface BrandFacts {
  /** How the brand sells (ADR 0049), or null when the tenant has no such brand. */
  brandModel(ref: BrandRef): Promise<BrandModelFacts | null>;
  /**
   * From the approved Brand Profile: its service areas and prohibited claims; null when no
   * profile is approved yet.
   */
  approvedProfile(ref: BrandRef): Promise<{
    readonly serviceAreas: readonly string[];
    readonly prohibitedClaims: readonly string[];
  } | null>;
}

/** One GEO observation of the brand research, as the fact check cites it. */
export interface GeoObservationRef {
  readonly id: string;
  readonly question: string;
  readonly assistant: GeoAssistant;
  readonly observedOn: string;
  readonly brandMentioned: boolean;
}

/** The research GEO baseline (ADR 0044/0047), as the Local Search engine reads it. */
export interface GeoResearch {
  readonly baseline: {
    readonly capturedOn: string;
    readonly mentionRate: number | null;
    readonly shareOfVoice: number | null;
  } | null;
  readonly current: {
    readonly answers: number;
    readonly mentionRate: number | null;
    readonly shareOfVoice: number | null;
    readonly latestObservedOn: string | null;
  };
  readonly comparison: {
    readonly daysSinceBaseline: number;
    readonly mentionRateDelta: number | null;
    readonly shareOfVoiceDelta: number | null;
  } | null;
  readonly observations: readonly GeoObservationRef[];
}

/** The brand research (the web module's public service, ADR 0047); never its tables. */
export interface ResearchSource {
  /** The keyword universe's queries, best first (empty before research starts). */
  keywordQueries(ref: BrandRef): Promise<readonly string[]>;
  geo(ref: BrandRef): Promise<GeoResearch>;
}

/** An area page idea for the Content Engine (website blog post, status idea). */
export interface ContentIdea {
  readonly title: string;
  readonly audience: Audience;
  readonly goal: LeadConversion;
  readonly notes: string;
}

/** The Content Engine's public service, through the composition root. */
export interface ContentIdeas {
  createIdea(
    ref: BrandRef,
    idea: ContentIdea,
    actor: Actor,
  ): Promise<Result<{ readonly itemId: string }, AppError>>;
}

/** Whether a connector can run, and why not (as the research collectors, ADR 0044 §5). */
export type ConnectorStatus =
  { readonly state: 'ready' } | { readonly state: 'not_configured'; readonly reason: string };

/**
 * Google Business Profile API (reviews, ratings, replies): refused until the agency has API access
 * and a token (C5). Until then listings, ratings and reviews are recorded by hand or by CSV.
 */
export interface GbpConnector {
  readonly status: ConnectorStatus;
  sync(ref: BrandRef): Promise<Result<never, AppError>>;
}
