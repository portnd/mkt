import type { Client } from 'openapi-fetch';
import { ApiProblem } from './problem';
import type { paths } from './schema';

/**
 * The Local Search API (ADR 0050) as the console uses it: listings and ratings, the brand's own
 * reviews (de-identified on import), owner replies, review requests, area pages and GEO fact
 * checks. Nothing here posts on Google or sends a message: a person does that by hand.
 */

type Json<P extends keyof paths, M extends keyof paths[P], S extends number> = paths[P][M] extends {
  responses: Record<S, { content: { 'application/json': infer T } }>;
}
  ? T
  : never;

type Body<P extends keyof paths, M extends keyof paths[P]> = paths[P][M] extends {
  requestBody?: { content: { 'application/json': infer B } };
}
  ? B
  : never;

const L = '/v1/tenants/{tenantId}/brands/{brandId}/local-search' as const;

export type LocalOverview = Json<typeof L, 'get', 200>;
export type GbpState = LocalOverview['gbp'];
export type LocationView = LocalOverview['locations'][number];
export type Location = Json<`${typeof L}/locations`, 'post', 201>;
export type LocationInput = Body<`${typeof L}/locations`, 'post'>;
export type OpeningHours = Location['hours'][number];
export type Day = OpeningHours['day'];
export type RatingSnapshot = Json<`${typeof L}/locations/{locationId}/ratings`, 'post', 201>;
export type RatingInput = Body<`${typeof L}/locations/{locationId}/ratings`, 'post'>;
export type PerformanceView = Json<`${typeof L}/performance`, 'get', 200>;
export type PerformancePeriod = PerformanceView['periods'][number];
export type PerformanceComparison = PerformanceView['comparisons'][number];
export type SearchTerm = PerformanceView['topTerms'][number];
export type HeadlineFigure = keyof NonNullable<PerformanceComparison['figures']>;
export type ReviewImport = Json<`${typeof L}/locations/{locationId}/reviews/import`, 'post', 200>;
export type Review = Json<`${typeof L}/reviews/{reviewId}`, 'get', 200>;
export type Escalation = Review['escalation'];
export type ReviewReply = Json<`${typeof L}/replies/{replyId}`, 'get', 200>;
export type ReplyStatus = ReviewReply['status'];
export type ReviewRequest = Json<`${typeof L}/review-requests/{requestId}`, 'get', 200>;
export type RequestStatus = ReviewRequest['status'];
export type ReviewRequestInput = Body<`${typeof L}/review-requests`, 'post'>;
export type ContactKind = ReviewRequest['contact']['kind'];
export type RequestChannel = ReviewRequest['channel'];
export type RequestTrigger = ReviewRequest['trigger'];
export type AreaPage = Json<`${typeof L}/area-pages`, 'get', 200>['items'][number];
export type AreaPageRun = Json<`${typeof L}/area-pages/generate`, 'post', 200>;
export type AreaSkipReason = AreaPageRun['skipped'][number]['reason'];
export type LocalGeoView = Json<`${typeof L}/geo`, 'get', 200>;
export type GeoFactCheck = LocalGeoView['factChecks'][number];
export type GeoFactCheckInput = Body<`${typeof L}/geo/fact-checks`, 'post'>;
export type FactTopic = GeoFactCheck['topic'];
export type Verdict = GeoFactCheck['verdict'];
export type FixTarget = NonNullable<GeoFactCheck['fixTarget']>;
export type GeoAssistant = GeoFactCheck['assistant'];
export type FactCheckStatus = GeoFactCheck['status'];
export type LocalDecision = 'approve' | 'reject';

/** Lists show the first page only; the API caps a page at 100 items. */
const PAGE_SIZE = 100;

/** Two years of months, across a few listings: what the performance card draws. */
const PERFORMANCE_PERIODS = 24;

interface Outcome<T> {
  readonly data?: T;
  readonly error?: unknown;
  readonly response: Response;
}

function unwrap<T>(outcome: Outcome<T>): T {
  if (outcome.response.ok && outcome.data !== undefined) return outcome.data;
  throw ApiProblem.from(outcome.response, outcome.error);
}

type Brand = (tenantId: string, brandId: string) => Promise<unknown>;

export interface LocalSearchClient {
  readonly overview: (tenantId: string, brandId: string) => Promise<LocalOverview>;
  readonly recordLocation: (
    tenantId: string,
    brandId: string,
    location: LocationInput,
  ) => Promise<Location>;
  readonly updateLocation: (
    tenantId: string,
    brandId: string,
    locationId: string,
    location: LocationInput,
  ) => Promise<Location>;
  readonly listRatings: (
    tenantId: string,
    brandId: string,
    locationId: string,
  ) => Promise<readonly RatingSnapshot[]>;
  readonly recordRating: (
    tenantId: string,
    brandId: string,
    locationId: string,
    snapshot: RatingInput,
  ) => Promise<RatingSnapshot>;
  readonly importReviews: (
    tenantId: string,
    brandId: string,
    locationId: string,
    csv: string,
  ) => Promise<ReviewImport>;
  /** The Google profile performance read from the monthly Insights file (ADR 0074). */
  readonly listPerformance: (
    tenantId: string,
    brandId: string,
    limit?: number,
  ) => Promise<PerformanceView>;
  /** Refused (503 `gbp_not_configured`) until GBP API access (C5). */
  readonly syncFromGbp: Brand;
  readonly listReviews: (
    tenantId: string,
    brandId: string,
    filter?: { readonly escalation?: Escalation; readonly maxRating?: number },
  ) => Promise<readonly Review[]>;
  readonly getReview: (tenantId: string, brandId: string, reviewId: string) => Promise<Review>;
  readonly resolveEscalation: (
    tenantId: string,
    brandId: string,
    reviewId: string,
    note: string,
  ) => Promise<Review>;
  readonly draftReply: (
    tenantId: string,
    brandId: string,
    reviewId: string,
    body: string,
  ) => Promise<ReviewReply>;
  readonly listReplies: (
    tenantId: string,
    brandId: string,
    status?: ReplyStatus,
  ) => Promise<readonly ReviewReply[]>;
  readonly getReply: (tenantId: string, brandId: string, replyId: string) => Promise<ReviewReply>;
  readonly updateReply: (
    tenantId: string,
    brandId: string,
    replyId: string,
    body: string,
  ) => Promise<ReviewReply>;
  readonly submitReply: (
    tenantId: string,
    brandId: string,
    replyId: string,
  ) => Promise<ReviewReply>;
  readonly decideReply: (
    tenantId: string,
    brandId: string,
    replyId: string,
    decision: LocalDecision,
    note?: string,
  ) => Promise<ReviewReply>;
  readonly markReplyPosted: (
    tenantId: string,
    brandId: string,
    replyId: string,
  ) => Promise<ReviewReply>;
  readonly listRequests: (
    tenantId: string,
    brandId: string,
    status?: RequestStatus,
  ) => Promise<readonly ReviewRequest[]>;
  readonly createRequest: (
    tenantId: string,
    brandId: string,
    request: ReviewRequestInput,
  ) => Promise<ReviewRequest>;
  readonly getRequest: (
    tenantId: string,
    brandId: string,
    requestId: string,
  ) => Promise<ReviewRequest>;
  readonly updateRequest: (
    tenantId: string,
    brandId: string,
    requestId: string,
    changes: { readonly message?: string; readonly channel?: RequestChannel },
  ) => Promise<ReviewRequest>;
  readonly submitRequest: (
    tenantId: string,
    brandId: string,
    requestId: string,
  ) => Promise<ReviewRequest>;
  readonly decideRequest: (
    tenantId: string,
    brandId: string,
    requestId: string,
    decision: LocalDecision,
    note?: string,
  ) => Promise<ReviewRequest>;
  readonly markRequestSent: (
    tenantId: string,
    brandId: string,
    requestId: string,
  ) => Promise<ReviewRequest>;
  readonly listAreaPages: (tenantId: string, brandId: string) => Promise<readonly AreaPage[]>;
  readonly generateAreaPages: (tenantId: string, brandId: string) => Promise<AreaPageRun>;
  readonly geo: (tenantId: string, brandId: string) => Promise<LocalGeoView>;
  readonly recordFactCheck: (
    tenantId: string,
    brandId: string,
    check: GeoFactCheckInput,
  ) => Promise<GeoFactCheck>;
  readonly resolveFactCheck: (
    tenantId: string,
    brandId: string,
    factCheckId: string,
    note: string,
  ) => Promise<GeoFactCheck>;
}

export function createLocalSearchClient(client: Client<paths>): LocalSearchClient {
  const brand = (tenantId: string, brandId: string) => ({ path: { tenantId, brandId } });
  const decisionBody = (note: string | undefined) => (note === undefined ? {} : { note });

  return {
    async overview(tenantId, brandId) {
      return unwrap(await client.GET(L, { params: brand(tenantId, brandId) }));
    },
    async recordLocation(tenantId, brandId, location) {
      return unwrap(
        await client.POST(`${L}/locations`, { params: brand(tenantId, brandId), body: location }),
      );
    },
    async updateLocation(tenantId, brandId, locationId, location) {
      return unwrap(
        await client.PUT(`${L}/locations/{locationId}`, {
          params: { path: { tenantId, brandId, locationId } },
          body: location,
        }),
      );
    },
    async listRatings(tenantId, brandId, locationId) {
      const page = unwrap(
        await client.GET(`${L}/locations/{locationId}/ratings`, {
          params: { path: { tenantId, brandId, locationId } },
        }),
      );
      return page.items;
    },
    async recordRating(tenantId, brandId, locationId, snapshot) {
      return unwrap(
        await client.POST(`${L}/locations/{locationId}/ratings`, {
          params: { path: { tenantId, brandId, locationId } },
          body: snapshot,
        }),
      );
    },
    async importReviews(tenantId, brandId, locationId, csv) {
      return unwrap(
        await client.POST(`${L}/locations/{locationId}/reviews/import`, {
          params: { path: { tenantId, brandId, locationId } },
          body: { csv },
        }),
      );
    },
    async listPerformance(tenantId, brandId, limit = PERFORMANCE_PERIODS) {
      return unwrap(
        await client.GET(`${L}/performance`, {
          params: { ...brand(tenantId, brandId), query: { limit } },
        }),
      );
    },
    async syncFromGbp(tenantId, brandId) {
      return unwrap(await client.POST(`${L}/gbp/sync`, { params: brand(tenantId, brandId) }));
    },
    async listReviews(tenantId, brandId, filter = {}) {
      const page = unwrap(
        await client.GET(`${L}/reviews`, {
          params: { ...brand(tenantId, brandId), query: { ...filter, limit: PAGE_SIZE } },
        }),
      );
      return page.items;
    },
    async getReview(tenantId, brandId, reviewId) {
      return unwrap(
        await client.GET(`${L}/reviews/{reviewId}`, {
          params: { path: { tenantId, brandId, reviewId } },
        }),
      );
    },
    async resolveEscalation(tenantId, brandId, reviewId, note) {
      return unwrap(
        await client.POST(`${L}/reviews/{reviewId}/resolve-escalation`, {
          params: { path: { tenantId, brandId, reviewId } },
          body: { note },
        }),
      );
    },
    async draftReply(tenantId, brandId, reviewId, body) {
      return unwrap(
        await client.POST(`${L}/reviews/{reviewId}/replies`, {
          params: { path: { tenantId, brandId, reviewId } },
          body: { body },
        }),
      );
    },
    async listReplies(tenantId, brandId, status) {
      const page = unwrap(
        await client.GET(`${L}/replies`, {
          params: {
            ...brand(tenantId, brandId),
            query: { limit: PAGE_SIZE, ...(status !== undefined && { status }) },
          },
        }),
      );
      return page.items;
    },
    async getReply(tenantId, brandId, replyId) {
      return unwrap(
        await client.GET(`${L}/replies/{replyId}`, {
          params: { path: { tenantId, brandId, replyId } },
        }),
      );
    },
    async updateReply(tenantId, brandId, replyId, body) {
      return unwrap(
        await client.PUT(`${L}/replies/{replyId}`, {
          params: { path: { tenantId, brandId, replyId } },
          body: { body },
        }),
      );
    },
    async submitReply(tenantId, brandId, replyId) {
      return unwrap(
        await client.POST(`${L}/replies/{replyId}/submit`, {
          params: { path: { tenantId, brandId, replyId } },
        }),
      );
    },
    async decideReply(tenantId, brandId, replyId, decision, note) {
      const options = {
        params: { path: { tenantId, brandId, replyId } },
        body: decisionBody(note),
      };
      return unwrap(
        decision === 'approve'
          ? await client.POST(`${L}/replies/{replyId}/approve`, options)
          : await client.POST(`${L}/replies/{replyId}/reject`, options),
      );
    },
    async markReplyPosted(tenantId, brandId, replyId) {
      return unwrap(
        await client.POST(`${L}/replies/{replyId}/mark-posted`, {
          params: { path: { tenantId, brandId, replyId } },
        }),
      );
    },
    async listRequests(tenantId, brandId, status) {
      const page = unwrap(
        await client.GET(`${L}/review-requests`, {
          params: {
            ...brand(tenantId, brandId),
            query: { limit: PAGE_SIZE, ...(status !== undefined && { status }) },
          },
        }),
      );
      return page.items;
    },
    async createRequest(tenantId, brandId, request) {
      return unwrap(
        await client.POST(`${L}/review-requests`, {
          params: brand(tenantId, brandId),
          body: request,
        }),
      );
    },
    async getRequest(tenantId, brandId, requestId) {
      return unwrap(
        await client.GET(`${L}/review-requests/{requestId}`, {
          params: { path: { tenantId, brandId, requestId } },
        }),
      );
    },
    async updateRequest(tenantId, brandId, requestId, changes) {
      return unwrap(
        await client.PUT(`${L}/review-requests/{requestId}`, {
          params: { path: { tenantId, brandId, requestId } },
          body: changes,
        }),
      );
    },
    async submitRequest(tenantId, brandId, requestId) {
      return unwrap(
        await client.POST(`${L}/review-requests/{requestId}/submit`, {
          params: { path: { tenantId, brandId, requestId } },
        }),
      );
    },
    async decideRequest(tenantId, brandId, requestId, decision, note) {
      const options = {
        params: { path: { tenantId, brandId, requestId } },
        body: decisionBody(note),
      };
      return unwrap(
        decision === 'approve'
          ? await client.POST(`${L}/review-requests/{requestId}/approve`, options)
          : await client.POST(`${L}/review-requests/{requestId}/reject`, options),
      );
    },
    async markRequestSent(tenantId, brandId, requestId) {
      return unwrap(
        await client.POST(`${L}/review-requests/{requestId}/mark-sent`, {
          params: { path: { tenantId, brandId, requestId } },
        }),
      );
    },
    async listAreaPages(tenantId, brandId) {
      const page = unwrap(
        await client.GET(`${L}/area-pages`, { params: brand(tenantId, brandId) }),
      );
      return page.items;
    },
    async generateAreaPages(tenantId, brandId) {
      return unwrap(
        await client.POST(`${L}/area-pages/generate`, { params: brand(tenantId, brandId) }),
      );
    },
    async geo(tenantId, brandId) {
      return unwrap(await client.GET(`${L}/geo`, { params: brand(tenantId, brandId) }));
    },
    async recordFactCheck(tenantId, brandId, check) {
      return unwrap(
        await client.POST(`${L}/geo/fact-checks`, {
          params: brand(tenantId, brandId),
          body: check,
        }),
      );
    },
    async resolveFactCheck(tenantId, brandId, factCheckId, note) {
      return unwrap(
        await client.POST(`${L}/geo/fact-checks/{factCheckId}/resolve`, {
          params: { path: { tenantId, brandId, factCheckId } },
          body: { note },
        }),
      );
    },
  };
}
