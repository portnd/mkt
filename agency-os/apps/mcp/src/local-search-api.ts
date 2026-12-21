import { z } from 'zod';

/**
 * The Local Search part of the Agency OS API (ADR 0050), as the MCP server reads it: recording,
 * listing and updating Google Business Profile listings, recording ratings, importing the brand's own reviews, listing them,
 * drafting and submitting owner replies, listing review requests and recording GEO fact checks.
 * Approving, rejecting, marking posted or sent, resolving escalations and syncing GBP are not
 * here: a person does them in the Ops Console. Who did what, approval ids of other people and
 * timestamps the chat never needs are dropped while parsing. The API never returns reviewer names.
 */

const uuid = z.uuid();
const int = z.int();

export const locationSchema = z
  .object({
    id: uuid,
    placeId: z.string().optional(),
    storeCode: z.string().optional(),
    mapsUrl: z.string().optional(),
    reviewUrl: z.string().optional(),
    name: z.string(),
    address: z.string().optional(),
    categories: z.array(z.string()),
    verified: z.boolean(),
    managerAccess: z.boolean(),
  })
  .strip();

const hoursSchema = z.object({ day: z.string(), opens: z.string(), closes: z.string() }).strip();

/** A listing as the overview returns it: with its opening hours, so an update can keep them. */
export const storedLocationSchema = locationSchema.extend({ hours: z.array(hoursSchema) }).strip();

const overviewLocationsSchema = z.object({ locations: z.array(storedLocationSchema) }).strip();

export const ratingSchema = z
  .object({
    id: uuid,
    locationId: uuid,
    capturedOn: z.string(),
    rating: z.number(),
    reviewCount: int,
    source: z.string(),
  })
  .strip();

const countsSchema = z
  .object({
    searchMobile: int,
    searchDesktop: int,
    mapsMobile: int,
    mapsDesktop: int,
    calls: int,
    messages: int,
    bookings: int,
    directions: int,
    websiteClicks: int,
  })
  .strip();

export const performancePeriodSchema = z
  .object({
    id: uuid,
    locationId: uuid,
    periodStart: z.string(),
    periodEnd: z.string(),
    counts: countsSchema,
    profileViews: int,
    source: z.string(),
  })
  .strip();

export const performanceRecordedSchema = z
  .object({ outcome: z.string(), period: performancePeriodSchema })
  .strip();

export const searchTermSchema = z
  .object({
    locationId: uuid,
    periodStart: z.string(),
    periodEnd: z.string(),
    term: z.string(),
    impressions: int,
    isUpperBound: z.boolean(),
  })
  .strip();

export const termsRecordedSchema = z
  .object({
    periodStart: z.string(),
    periodEnd: z.string(),
    recorded: int,
    redacted: int,
    terms: z.array(searchTermSchema),
  })
  .strip();

const figureChangeSchema = z
  .object({
    current: int,
    previous: int,
    change: int,
    changePercent: int.nullable(),
  })
  .strip();

export const insightsImportSchema = z
  .object({
    periodStart: z.string(),
    periodEnd: z.string(),
    received: int,
    created: int,
    corrected: int,
    unchanged: int,
    unmatched: int,
    rows: z.array(
      z
        .object({
          row: int,
          storeCode: z.string(),
          businessName: z.string(),
          status: z.string(),
          locationId: uuid.optional(),
          ignored: z.array(z.object({ column: z.string(), value: int }).strip()),
        })
        .strip(),
    ),
  })
  .strip();

export const performanceViewSchema = z
  .object({
    periods: z.array(performancePeriodSchema),
    comparisons: z.array(
      z
        .object({
          locationId: uuid,
          currentPeriodId: uuid,
          previousPeriodId: uuid.optional(),
          figures: z.record(z.string(), figureChangeSchema).optional(),
        })
        .strip(),
    ),
    topTerms: z.array(searchTermSchema),
    newestPeriodEnd: z.string().optional(),
    lastUpdatedAt: z.string().optional(),
    stale: z.boolean(),
    staleAfterDays: int,
  })
  .strip();

export const reviewSchema = z
  .object({
    id: uuid,
    locationId: uuid,
    rating: int,
    reviewedOn: z.string(),
    body: z.string().optional(),
    ownerReplied: z.boolean(),
    escalation: z.string(),
  })
  .strip();

const reviewPageSchema = z
  .object({ items: z.array(reviewSchema), nextCursor: z.string().optional() })
  .strip();

export const reviewImportSchema = z
  .object({
    received: int,
    imported: int,
    duplicates: int,
    escalated: int,
    reviews: z.array(reviewSchema),
  })
  .strip();

export const replySchema = z
  .object({
    id: uuid,
    reviewId: uuid,
    body: z.string(),
    status: z.string(),
    approvalId: uuid.optional(),
  })
  .strip();

export const requestSchema = z
  .object({
    id: uuid,
    contact: z.object({ kind: z.string(), ref: z.string() }).strip(),
    trigger: z.string(),
    channel: z.string(),
    message: z.string().optional(),
    status: z.string(),
    skipReason: z.string().optional(),
    createdAt: z.string(),
  })
  .strip();

const requestPageSchema = z
  .object({ items: z.array(requestSchema), nextCursor: z.string().optional() })
  .strip();

export const factCheckSchema = z
  .object({
    id: uuid,
    assistant: z.string(),
    observedOn: z.string(),
    topic: z.string(),
    verdict: z.string(),
    fixTarget: z.string().optional(),
    status: z.string(),
  })
  .strip();

export type GbpLocation = z.output<typeof locationSchema>;
export type StoredGbpLocation = z.output<typeof storedLocationSchema>;
export type OpeningHours = z.output<typeof hoursSchema>;
export type RatingSnapshot = z.output<typeof ratingSchema>;
export type LocalReview = z.output<typeof reviewSchema>;
export type ReviewPage = z.output<typeof reviewPageSchema>;
export type PerformancePeriod = z.output<typeof performancePeriodSchema>;
export type PerformanceRecorded = z.output<typeof performanceRecordedSchema>;
export type TermsRecorded = z.output<typeof termsRecordedSchema>;
export type InsightsImport = z.output<typeof insightsImportSchema>;
export type PerformanceView = z.output<typeof performanceViewSchema>;
export type ReviewImport = z.output<typeof reviewImportSchema>;
export type ReviewReply = z.output<typeof replySchema>;
export type ReviewRequest = z.output<typeof requestSchema>;
export type ReviewRequestPage = z.output<typeof requestPageSchema>;
export type GeoFactCheck = z.output<typeof factCheckSchema>;

export interface GbpLocationInput {
  readonly placeId?: string | undefined;
  readonly storeCode?: string | undefined;
  readonly mapsUrl?: string | undefined;
  readonly reviewUrl?: string | undefined;
  readonly name: string;
  readonly address?: string | undefined;
  readonly categories?: readonly string[] | undefined;
  readonly verified?: boolean | undefined;
  readonly managerAccess?: boolean | undefined;
}

/** Every field of a listing: the API replaces them all on update. */
export interface GbpLocationReplacement extends GbpLocationInput {
  readonly hours: readonly OpeningHours[];
}

export interface PerformanceCountsInput {
  readonly searchMobile: number;
  readonly searchDesktop: number;
  readonly mapsMobile: number;
  readonly mapsDesktop: number;
  readonly calls: number;
  readonly messages: number;
  readonly bookings: number;
  readonly directions: number;
  readonly websiteClicks: number;
}

export interface GeoFactCheckInput {
  readonly observationId?: string | undefined;
  readonly assistant: string;
  readonly observedOn: string;
  readonly question: string;
  readonly answerExcerpt: string;
  readonly topic: string;
  readonly profileFact: string;
  readonly verdict: string;
  readonly proposedFix?: string | undefined;
  readonly fixTarget?: string | undefined;
}

export type LocalSearchSend = <S extends z.ZodType>(
  token: string,
  request: {
    readonly method: 'GET' | 'POST' | 'PUT';
    readonly path: string;
    readonly query?: Record<string, string>;
    readonly body?: unknown;
  },
  schema: S,
) => Promise<z.output<S>>;

export interface LocalSearchApi {
  recordGbpLocation(
    token: string,
    tenantId: string,
    brandId: string,
    location: GbpLocationInput,
  ): Promise<GbpLocation>;
  /** The brand's listings, oldest first, with their opening hours. */
  listGbpLocations(token: string, tenantId: string, brandId: string): Promise<StoredGbpLocation[]>;
  /** Replaces every field of a listing (the API's PUT): send the whole listing. */
  updateGbpLocation(
    token: string,
    tenantId: string,
    brandId: string,
    locationId: string,
    location: GbpLocationReplacement,
  ): Promise<GbpLocation>;
  recordRatingSnapshot(
    token: string,
    tenantId: string,
    brandId: string,
    locationId: string,
    snapshot: {
      readonly capturedOn: string;
      readonly rating: number;
      readonly reviewCount: number;
    },
  ): Promise<RatingSnapshot>;
  importReviews(
    token: string,
    tenantId: string,
    brandId: string,
    locationId: string,
    csv: string,
  ): Promise<ReviewImport>;
  /** The monthly Business Profile Manager Insights file, for the period the caller names. */
  importGbpInsights(
    token: string,
    tenantId: string,
    brandId: string,
    file: { readonly periodStart: string; readonly periodEnd: string; readonly csv: string },
  ): Promise<InsightsImport>;
  recordGbpPerformance(
    token: string,
    tenantId: string,
    brandId: string,
    locationId: string,
    period: {
      readonly periodStart: string;
      readonly periodEnd: string;
      readonly counts: PerformanceCountsInput;
    },
  ): Promise<PerformanceRecorded>;
  recordGbpSearchTerms(
    token: string,
    tenantId: string,
    brandId: string,
    locationId: string,
    batch: {
      readonly periodStart: string;
      readonly periodEnd: string;
      readonly terms: readonly {
        readonly term: string;
        readonly impressions: number;
        readonly isUpperBound?: boolean | undefined;
      }[];
    },
  ): Promise<TermsRecorded>;
  listGbpPerformance(
    token: string,
    tenantId: string,
    brandId: string,
    limit: number,
  ): Promise<PerformanceView>;
  listReviews(
    token: string,
    tenantId: string,
    brandId: string,
    query: {
      readonly escalation?: string | undefined;
      readonly maxRating?: number | undefined;
      readonly limit: number;
      readonly cursor?: string | undefined;
    },
  ): Promise<ReviewPage>;
  getReview(
    token: string,
    tenantId: string,
    brandId: string,
    reviewId: string,
  ): Promise<LocalReview>;
  draftReviewReply(
    token: string,
    tenantId: string,
    brandId: string,
    reviewId: string,
    body: string,
  ): Promise<ReviewReply>;
  submitReviewReply(
    token: string,
    tenantId: string,
    brandId: string,
    replyId: string,
  ): Promise<ReviewReply>;
  listReviewRequests(
    token: string,
    tenantId: string,
    brandId: string,
    query: {
      readonly status?: string | undefined;
      readonly limit: number;
      readonly cursor?: string | undefined;
    },
  ): Promise<ReviewRequestPage>;
  recordGeoFactCheck(
    token: string,
    tenantId: string,
    brandId: string,
    check: GeoFactCheckInput,
  ): Promise<GeoFactCheck>;
}

/** Only the fields given: an absent optional field is left out of the body. */
const defined = (fields: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

export function createLocalSearchApi(send: LocalSearchSend): LocalSearchApi {
  const id = (value: string) => encodeURIComponent(uuid.parse(value));
  const base = (tenantId: string, brandId: string) =>
    `/v1/tenants/${id(tenantId)}/brands/${id(brandId)}/local-search`;

  return {
    recordGbpLocation: (token, tenantId, brandId, location) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/locations`,
          body: defined({
            placeId: location.placeId,
            storeCode: location.storeCode,
            mapsUrl: location.mapsUrl,
            reviewUrl: location.reviewUrl,
            name: location.name,
            address: location.address,
            categories: location.categories,
            verified: location.verified,
            managerAccess: location.managerAccess,
          }),
        },
        locationSchema,
      ),

    listGbpLocations: async (token, tenantId, brandId) =>
      (await send(token, { method: 'GET', path: base(tenantId, brandId) }, overviewLocationsSchema))
        .locations,

    updateGbpLocation: (token, tenantId, brandId, locationId, location) =>
      send(
        token,
        {
          method: 'PUT',
          path: `${base(tenantId, brandId)}/locations/${id(locationId)}`,
          body: defined({
            placeId: location.placeId,
            storeCode: location.storeCode,
            mapsUrl: location.mapsUrl,
            reviewUrl: location.reviewUrl,
            name: location.name,
            address: location.address,
            categories: location.categories,
            hours: location.hours,
            verified: location.verified,
            managerAccess: location.managerAccess,
          }),
        },
        locationSchema,
      ),

    recordRatingSnapshot: (token, tenantId, brandId, locationId, snapshot) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/locations/${id(locationId)}/ratings`,
          body: {
            capturedOn: snapshot.capturedOn,
            rating: snapshot.rating,
            reviewCount: snapshot.reviewCount,
            source: 'manual',
          },
        },
        ratingSchema,
      ),

    importReviews: (token, tenantId, brandId, locationId, csv) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/locations/${id(locationId)}/reviews/import`,
          body: { csv },
        },
        reviewImportSchema,
      ),

    importGbpInsights: (token, tenantId, brandId, file) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/performance/import`,
          body: { periodStart: file.periodStart, periodEnd: file.periodEnd, csv: file.csv },
        },
        insightsImportSchema,
      ),

    recordGbpPerformance: (token, tenantId, brandId, locationId, period) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/locations/${id(locationId)}/performance`,
          body: {
            periodStart: period.periodStart,
            periodEnd: period.periodEnd,
            counts: period.counts,
          },
        },
        performanceRecordedSchema,
      ),

    recordGbpSearchTerms: (token, tenantId, brandId, locationId, batch) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/locations/${id(locationId)}/search-terms`,
          body: {
            periodStart: batch.periodStart,
            periodEnd: batch.periodEnd,
            terms: batch.terms.map((term) => defined(term)),
          },
        },
        termsRecordedSchema,
      ),

    listGbpPerformance: (token, tenantId, brandId, limit) =>
      send(
        token,
        {
          method: 'GET',
          path: `${base(tenantId, brandId)}/performance`,
          query: { limit: String(limit) },
        },
        performanceViewSchema,
      ),

    listReviews: (token, tenantId, brandId, query) =>
      send(
        token,
        {
          method: 'GET',
          path: `${base(tenantId, brandId)}/reviews`,
          query: {
            limit: String(query.limit),
            ...(query.escalation !== undefined && { escalation: query.escalation }),
            ...(query.maxRating !== undefined && { maxRating: String(query.maxRating) }),
            ...(query.cursor !== undefined && { cursor: query.cursor }),
          },
        },
        reviewPageSchema,
      ),

    getReview: (token, tenantId, brandId, reviewId) =>
      send(
        token,
        { method: 'GET', path: `${base(tenantId, brandId)}/reviews/${id(reviewId)}` },
        reviewSchema,
      ),

    draftReviewReply: (token, tenantId, brandId, reviewId, body) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/reviews/${id(reviewId)}/replies`,
          body: { body },
        },
        replySchema,
      ),

    submitReviewReply: (token, tenantId, brandId, replyId) =>
      send(
        token,
        { method: 'POST', path: `${base(tenantId, brandId)}/replies/${id(replyId)}/submit` },
        replySchema,
      ),

    listReviewRequests: (token, tenantId, brandId, query) =>
      send(
        token,
        {
          method: 'GET',
          path: `${base(tenantId, brandId)}/review-requests`,
          query: {
            limit: String(query.limit),
            ...(query.status !== undefined && { status: query.status }),
            ...(query.cursor !== undefined && { cursor: query.cursor }),
          },
        },
        requestPageSchema,
      ),

    recordGeoFactCheck: (token, tenantId, brandId, check) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/geo/fact-checks`,
          body: defined({
            observationId: check.observationId,
            assistant: check.assistant,
            observedOn: check.observedOn,
            question: check.question,
            answerExcerpt: check.answerExcerpt,
            topic: check.topic,
            profileFact: check.profileFact,
            verdict: check.verdict,
            proposedFix: check.proposedFix,
            fixTarget: check.fixTarget,
          }),
        },
        factCheckSchema,
      ),
  };
}
