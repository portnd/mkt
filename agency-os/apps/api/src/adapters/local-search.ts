import {
  createApprovalsService,
  createScopedApprovalsUnitOfWork,
  type ApprovalId,
} from '@agency-os/approvals';
import type { ContentService } from '@agency-os/content';
import type { ScopedTransaction } from '@agency-os/db';
import { map, ok, type Clock, type IdGenerator } from '@agency-os/kernel';
import {
  APPROVAL_KINDS,
  type ApprovalGateway,
  type AreaPage,
  type BrandId,
  type ContentIdeas,
  type GeoFactCheck,
  type GeoFactCheckId,
  type GeoResearch,
  type LocalSearchScope,
  type LocalSearchService,
  type Location,
  type LocationId,
  type LocationInput,
  type LocationView,
  type PageOf,
  type PerformanceComparison,
  type PerformancePeriod,
  type RatingSnapshot,
  type ResearchSource,
  type SearchTerm,
  type Review,
  type ReviewId,
  type ReviewReply,
  type ReviewReplyId,
  type ReviewRequest,
  type ReviewRequestId,
} from '@agency-os/local-search';
import type { LocalSearchFactsSource } from '@agency-os/onboarding';
import type { ResearchService } from '@agency-os/web';
import type {
  AreaPageDto,
  GeoFactCheckDto,
  IdPage,
  InsightsImportDto,
  PerformanceComparisonDto,
  PerformancePeriodDto,
  PerformanceRecordedDto,
  GbpPerformanceViewDto,
  SearchTermDto,
  LocalReviewDto,
  LocalSearchPort,
  LocationBody,
  LocationDto,
  LocationViewDto,
  RatingSnapshotDto,
  ReviewReplyDto,
  ReviewRequestDto,
  TenantAccessScope,
} from '../ports.js';

/**
 * The Local Search engine in the composition root (ADR 0050): the HTTP port over its service,
 * and its ports onto other modules' public services: Brand Brain (business model, approved
 * profile), brand research (keywords, GEO baseline), the Content Engine (area page ideas),
 * approvals inside its own transaction, and onboarding's listing facts.
 */

const optional = <K extends string, V>(key: K, value: V | null): Partial<Record<K, V>> =>
  value === null ? {} : ({ [key]: value } as Partial<Record<K, V>>);
const iso = (date: Date | null): string | null => (date === null ? null : date.toISOString());

export function toSnapshotDto(snapshot: RatingSnapshot): RatingSnapshotDto {
  return {
    id: snapshot.id,
    locationId: snapshot.locationId,
    capturedOn: snapshot.capturedOn,
    rating: snapshot.ratingX100 / 100,
    ratingX100: snapshot.ratingX100,
    reviewCount: snapshot.reviewCount,
    source: snapshot.source,
    createdAt: snapshot.createdAt.toISOString(),
  };
}

export function toPeriodDto(period: PerformancePeriod): PerformancePeriodDto {
  const { counts } = period;
  return {
    id: period.id,
    locationId: period.locationId,
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
    counts: { ...counts },
    profileViews:
      counts.searchMobile + counts.searchDesktop + counts.mapsMobile + counts.mapsDesktop,
    source: period.source,
    ...optional('fileSha256', period.fileSha256),
    createdAt: period.createdAt.toISOString(),
    updatedAt: period.updatedAt.toISOString(),
  };
}

export function toTermDto(term: SearchTerm): SearchTermDto {
  return {
    locationId: term.locationId,
    periodStart: term.periodStart,
    periodEnd: term.periodEnd,
    term: term.term,
    impressions: term.impressions,
    isUpperBound: term.isUpperBound,
  };
}

function toComparisonDto(comparison: PerformanceComparison): PerformanceComparisonDto {
  return {
    locationId: comparison.locationId,
    currentPeriodId: comparison.current.id,
    ...optional('previousPeriodId', comparison.previous?.id ?? null),
    ...(comparison.figures !== null && {
      figures: Object.fromEntries(
        Object.entries(comparison.figures).map(([key, figure]) => [key, { ...figure }]),
      ) as NonNullable<PerformanceComparisonDto['figures']>,
    }),
  };
}

export function toLocationDto(location: Location): LocationDto {
  return {
    id: location.id,
    ...optional('placeId', location.placeId),
    ...optional('storeCode', location.storeCode),
    ...optional('mapsUrl', location.mapsUrl),
    ...optional('reviewUrl', location.reviewUrl),
    name: location.name,
    ...optional('address', location.address),
    categories: [...location.categories],
    hours: location.hours.map((entry) => ({ ...entry })),
    verified: location.verified,
    managerAccess: location.managerAccess,
    createdAt: location.createdAt.toISOString(),
    updatedAt: location.updatedAt.toISOString(),
  };
}

function toLocationViewDto(location: LocationView): LocationViewDto {
  return {
    ...toLocationDto(location),
    ...(location.latestRating !== null && { latestRating: toSnapshotDto(location.latestRating) }),
  };
}

export function toReviewDto(review: Review): LocalReviewDto {
  return {
    id: review.id,
    locationId: review.locationId,
    rating: review.rating,
    reviewedOn: review.reviewedOn,
    ...optional('body', review.body),
    redactedItems: review.redactedItems,
    ownerReplied: review.ownerReplied,
    escalation: review.escalation,
    ...optional('escalatedAt', iso(review.escalatedAt)),
    ...optional('resolvedBy', review.resolvedBy),
    ...optional('resolvedAt', iso(review.resolvedAt)),
    ...optional('resolutionNote', review.resolutionNote),
    createdAt: review.createdAt.toISOString(),
  };
}

function decisionFields(item: ReviewReply | ReviewRequest) {
  return {
    ...optional('approvalId', item.approvalId),
    ...optional('decidedBy', item.decidedBy),
    ...optional('decidedAt', iso(item.decidedAt)),
    ...optional('decisionNote', item.decisionNote),
    createdBy: item.createdBy,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

export function toReplyDto(reply: ReviewReply): ReviewReplyDto {
  return {
    id: reply.id,
    reviewId: reply.reviewId,
    body: reply.body,
    status: reply.status,
    ...optional('postedBy', reply.doneBy),
    ...optional('postedAt', iso(reply.doneAt)),
    ...decisionFields(reply),
  };
}

export function toRequestDto(request: ReviewRequest): ReviewRequestDto {
  return {
    id: request.id,
    ...optional('locationId', request.locationId),
    contact: { ...request.contact },
    trigger: request.trigger,
    ...optional('triggerRef', request.triggerRef),
    channel: request.channel,
    ...optional('message', request.message),
    status: request.status,
    ...optional('skipReason', request.skipReason),
    ...optional('sentBy', request.doneBy),
    ...optional('sentAt', iso(request.doneAt)),
    ...decisionFields(request),
  };
}

export function toAreaPageDto(page: AreaPage): AreaPageDto {
  return {
    id: page.id,
    area: page.area,
    keywords: [...page.keywords],
    contentItemId: page.contentItemId,
    createdAt: page.createdAt.toISOString(),
  };
}

export function toFactCheckDto(check: GeoFactCheck): GeoFactCheckDto {
  return {
    id: check.id,
    ...optional('observationId', check.observationId),
    assistant: check.assistant,
    observedOn: check.observedOn,
    question: check.question,
    answerExcerpt: check.answerExcerpt,
    topic: check.topic,
    profileFact: check.profileFact,
    verdict: check.verdict,
    ...optional('proposedFix', check.proposedFix),
    ...optional('fixTarget', check.fixTarget),
    status: check.status,
    ...optional('resolvedBy', check.resolvedBy),
    ...optional('resolvedAt', iso(check.resolvedAt)),
    ...optional('resolutionNote', check.resolutionNote),
    createdBy: check.createdBy,
    createdAt: check.createdAt.toISOString(),
  };
}

function toGeoResearchDto(research: GeoResearch) {
  return {
    ...(research.baseline !== null && { baseline: { ...research.baseline } }),
    current: {
      answers: research.current.answers,
      mentionRate: research.current.mentionRate,
      shareOfVoice: research.current.shareOfVoice,
      ...optional('latestObservedOn', research.current.latestObservedOn),
    },
    ...(research.comparison !== null && { comparison: { ...research.comparison } }),
    observations: research.observations.map((row) => ({ ...row })),
  };
}

function toIdPage<T, V>(page: PageOf<T>, view: (item: T) => V): IdPage<V> {
  return {
    items: page.items.map(view),
    ...(page.nextAfter !== undefined && { nextAfter: page.nextAfter }),
  };
}

/** Route params are validated UUIDs; the database compares them as uuid anyway. */
const lower = (value: string): string => value.toLowerCase();

function locationInput(body: LocationBody): LocationInput {
  return {
    placeId: body.placeId,
    storeCode: body.storeCode,
    mapsUrl: body.mapsUrl,
    reviewUrl: body.reviewUrl,
    name: body.name,
    address: body.address,
    categories: body.categories,
    hours: body.hours,
    verified: body.verified,
    managerAccess: body.managerAccess,
  };
}

/** Adapts the Local Search service to the HTTP layer's port. */
export function createLocalSearchAdapter(service: LocalSearchService): LocalSearchPort {
  const ref = (scope: TenantAccessScope, brandId: string) => ({
    tenantId: scope.tenantId,
    brandId: lower(brandId) as BrandId,
  });
  const command = (scope: TenantAccessScope, brandId: string) => ({
    ...ref(scope, brandId),
    userId: scope.userId,
  });
  const locationId = (id: string) => lower(id) as LocationId;
  const reviewId = (id: string) => lower(id) as ReviewId;
  const replyId = (id: string) => lower(id) as ReviewReplyId;
  const requestId = (id: string) => lower(id) as ReviewRequestId;

  return {
    overview: async (scope, brandId) =>
      map(await service.overview(ref(scope, brandId)), (view) => ({
        gbp: view.gbp,
        locations: view.locations.map(toLocationViewDto),
        reviews: {
          total: view.reviews.total,
          ...optional(
            'averageRating',
            view.reviews.averageX100 === null ? null : view.reviews.averageX100 / 100,
          ),
          negative: view.reviews.negative,
          openEscalations: view.reviews.openEscalations,
        },
        pendingReplies: view.pendingReplies,
        pendingRequests: view.pendingRequests,
      })),
    recordLocation: async (scope, brandId, body) =>
      map(
        await service.recordLocation({ ...command(scope, brandId), location: locationInput(body) }),
        toLocationDto,
      ),
    updateLocation: async (scope, brandId, id, body) =>
      map(
        await service.updateLocation({
          ...command(scope, brandId),
          locationId: locationId(id),
          location: locationInput(body),
        }),
        toLocationDto,
      ),
    listRatings: async (scope, brandId, id) =>
      map(await service.listRatingSnapshots(ref(scope, brandId), locationId(id)), (rows) =>
        rows.map(toSnapshotDto),
      ),
    recordRating: async (scope, brandId, id, snapshot) =>
      map(
        await service.recordRatingSnapshot({
          ...command(scope, brandId),
          locationId: locationId(id),
          snapshot,
        }),
        toSnapshotDto,
      ),
    importReviews: async (scope, brandId, id, csv) =>
      map(
        await service.importReviews({
          ...command(scope, brandId),
          locationId: locationId(id),
          csv,
        }),
        (summary) => ({
          received: summary.received,
          imported: summary.imported,
          duplicates: summary.duplicates,
          escalated: summary.escalated,
          reviews: summary.reviews.map(toReviewDto),
        }),
      ),
    importInsights: async (scope, brandId, body) =>
      map(
        await service.importInsights({ ...command(scope, brandId), ...body }),
        (summary): InsightsImportDto => ({
          periodStart: summary.periodStart,
          periodEnd: summary.periodEnd,
          fileSha256: summary.fileSha256,
          received: summary.received,
          created: summary.created,
          corrected: summary.corrected,
          unchanged: summary.unchanged,
          unmatched: summary.unmatched,
          rows: summary.rows.map((row) => ({
            row: row.row,
            storeCode: row.storeCode,
            businessName: row.businessName,
            status: row.status,
            ...optional('locationId', row.locationId ?? null),
            ...optional('periodId', row.periodId ?? null),
            ignored: row.ignored.map((figure) => ({ ...figure })),
          })),
        }),
      ),
    recordPerformance: async (scope, brandId, id, body) =>
      map(
        await service.recordPerformance({
          ...command(scope, brandId),
          locationId: locationId(id),
          performance: body,
        }),
        (recorded): PerformanceRecordedDto => ({
          outcome: recorded.outcome,
          period: toPeriodDto(recorded.period),
        }),
      ),
    recordSearchTerms: async (scope, brandId, id, body) =>
      map(
        await service.recordSearchTerms({
          ...command(scope, brandId),
          locationId: locationId(id),
          ...body,
        }),
        (recorded) => ({
          periodStart: recorded.periodStart,
          periodEnd: recorded.periodEnd,
          recorded: recorded.recorded,
          redacted: recorded.redacted,
          terms: recorded.terms.map(toTermDto),
        }),
      ),
    listPerformance: async (scope, brandId, limit) =>
      map(
        await service.listPerformance(ref(scope, brandId), limit),
        (view): GbpPerformanceViewDto => ({
          periods: view.periods.map(toPeriodDto),
          comparisons: view.comparisons.map(toComparisonDto),
          topTerms: view.topTerms.map(toTermDto),
          ...optional('newestPeriodEnd', view.newestPeriodEnd),
          ...optional('lastUpdatedAt', iso(view.lastUpdatedAt)),
          stale: view.stale,
          staleAfterDays: view.staleAfterDays,
        }),
      ),
    syncFromGbp: (scope, brandId) => service.syncFromGbp(ref(scope, brandId)),
    listReviews: async (scope, brandId, filter, page) =>
      map(
        await service.listReviews(
          ref(scope, brandId),
          {
            escalation: filter.escalation,
            maxRating: filter.maxRating,
            locationId: filter.locationId === undefined ? undefined : locationId(filter.locationId),
          },
          page,
        ),
        (value) => toIdPage(value, toReviewDto),
      ),
    getReview: async (scope, brandId, id) =>
      map(await service.getReview(ref(scope, brandId), reviewId(id)), toReviewDto),
    resolveEscalation: async (scope, brandId, id, note) =>
      map(
        await service.resolveEscalation({
          ...command(scope, brandId),
          reviewId: reviewId(id),
          note,
        }),
        toReviewDto,
      ),
    draftReply: async (scope, brandId, id, body) =>
      map(
        await service.draftReply({ ...command(scope, brandId), reviewId: reviewId(id), body }),
        toReplyDto,
      ),
    listReplies: async (scope, brandId, filter, page) =>
      map(
        await service.listReplies(
          ref(scope, brandId),
          {
            status: filter.status,
            reviewId: filter.reviewId === undefined ? undefined : reviewId(filter.reviewId),
          },
          page,
        ),
        (value) => toIdPage(value, toReplyDto),
      ),
    getReply: async (scope, brandId, id) =>
      map(await service.getReply(ref(scope, brandId), replyId(id)), toReplyDto),
    updateReply: async (scope, brandId, id, body) =>
      map(
        await service.updateReply({ ...command(scope, brandId), replyId: replyId(id), body }),
        toReplyDto,
      ),
    submitReply: async (scope, brandId, id) =>
      map(
        await service.submitReply({ ...command(scope, brandId), replyId: replyId(id) }),
        toReplyDto,
      ),
    decideReply: async (scope, brandId, id, decision) =>
      map(
        await service.decideReply({
          ...command(scope, brandId),
          replyId: replyId(id),
          decision: decision.decision,
          note: decision.note,
        }),
        toReplyDto,
      ),
    markReplyPosted: async (scope, brandId, id) =>
      map(
        await service.markReplyPosted({ ...command(scope, brandId), replyId: replyId(id) }),
        toReplyDto,
      ),
    listRequests: async (scope, brandId, filter, page) =>
      map(await service.listRequests(ref(scope, brandId), filter, page), (value) =>
        toIdPage(value, toRequestDto),
      ),
    createRequest: async (scope, brandId, request) =>
      map(
        await service.createRequest({
          ...command(scope, brandId),
          request: {
            contact: request.contact,
            channel: request.channel,
            message: request.message,
            locationId:
              request.locationId === undefined ? undefined : locationId(request.locationId),
          },
        }),
        toRequestDto,
      ),
    getRequest: async (scope, brandId, id) =>
      map(await service.getRequest(ref(scope, brandId), requestId(id)), toRequestDto),
    updateRequest: async (scope, brandId, id, changes) =>
      map(
        await service.updateRequest({
          ...command(scope, brandId),
          requestId: requestId(id),
          changes,
        }),
        toRequestDto,
      ),
    submitRequest: async (scope, brandId, id) =>
      map(
        await service.submitRequest({ ...command(scope, brandId), requestId: requestId(id) }),
        toRequestDto,
      ),
    decideRequest: async (scope, brandId, id, decision) =>
      map(
        await service.decideRequest({
          ...command(scope, brandId),
          requestId: requestId(id),
          decision: decision.decision,
          note: decision.note,
        }),
        toRequestDto,
      ),
    markRequestSent: async (scope, brandId, id) =>
      map(
        await service.markRequestSent({ ...command(scope, brandId), requestId: requestId(id) }),
        toRequestDto,
      ),
    listAreaPages: async (scope, brandId) =>
      map(await service.listAreaPages(ref(scope, brandId)), (pages) => pages.map(toAreaPageDto)),
    generateAreaPages: async (scope, brandId) =>
      map(await service.generateAreaPages(command(scope, brandId)), (run) => ({
        created: run.created.map(toAreaPageDto),
        skipped: run.skipped.map((row) => ({ ...row })),
      })),
    geo: async (scope, brandId) =>
      map(await service.geo(ref(scope, brandId)), (view) => ({
        research: toGeoResearchDto(view.research),
        factChecks: view.factChecks.map(toFactCheckDto),
        open: view.open,
      })),
    recordFactCheck: async (scope, brandId, check) =>
      map(
        await service.recordFactCheck({
          ...command(scope, brandId),
          check: {
            ...check,
            observationId:
              check.observationId === undefined ? undefined : lower(check.observationId),
          },
        }),
        toFactCheckDto,
      ),
    resolveFactCheck: async (scope, brandId, id, note) =>
      map(
        await service.resolveFactCheck({
          ...command(scope, brandId),
          factCheckId: lower(id) as GeoFactCheckId,
          note,
        }),
        toFactCheckDto,
      ),
  };
}

/**
 * How the brand sells and what its approved profile says: the module's own adapter over Brand
 * Brain's public service, shared with the worker.
 */
export { createLocalSearchBrandFacts } from '@agency-os/local-search';

/** Keywords per research page: the universe the area pages are matched against. */
const KEYWORD_PAGE = 2_000;

/**
 * The brand research (the web module's public service, ADR 0047): its keyword universe and GEO
 * board. A brand with no research yet reads as empty, never as an error.
 */
export function createLocalSearchResearch(
  research: Pick<ResearchService, 'listKeywords' | 'geo'>,
): ResearchSource {
  return {
    async keywordQueries(ref) {
      const universe = await research.listKeywords(ref, { limit: KEYWORD_PAGE });
      if (!universe.ok) throw universe.error;
      return universe.value.keywords.map((keyword) => keyword.query);
    },
    async geo(ref) {
      const board = await research.geo(ref);
      if (!board.ok) throw board.error;
      const questions = new Map(board.value.questions.map((row) => [row.id, row.question]));
      const summary = board.value.summary;
      return {
        baseline:
          board.value.baseline === null
            ? null
            : {
                capturedOn: board.value.baseline.capturedOn,
                mentionRate: board.value.baseline.summary.mentionRate,
                shareOfVoice: board.value.baseline.summary.shareOfVoice,
              },
        current: {
          answers: summary.answers,
          mentionRate: summary.mentionRate,
          shareOfVoice: summary.shareOfVoice,
          latestObservedOn: summary.latestObservedOn,
        },
        comparison:
          board.value.comparison === null
            ? null
            : {
                daysSinceBaseline: board.value.comparison.daysSinceBaseline,
                mentionRateDelta: board.value.comparison.mentionRateDelta,
                shareOfVoiceDelta: board.value.comparison.shareOfVoiceDelta,
              },
        observations: board.value.observations.map((row) => ({
          id: row.id,
          question: questions.get(row.questionId) ?? '',
          assistant: row.assistant,
          observedOn: row.observedOn,
          brandMentioned: row.brandMentioned,
        })),
      };
    },
  };
}

/** Area page ideas into the Content Engine: a website blog post in Thai, status `idea`. */
export function createLocalSearchContentIdeas(
  content: Pick<ContentService, 'createItem'>,
): ContentIdeas {
  return {
    async createIdea(ref, idea, actor) {
      const created = await content.createItem({
        tenantId: ref.tenantId,
        brandId: ref.brandId,
        input: {
          format: 'blog_post',
          channel: 'website',
          audience: idea.audience,
          language: 'th',
          title: idea.title,
          goal: idea.goal,
          mediaNotes: idea.notes,
        },
        status: 'idea',
        actor,
      });
      return map(created, (item) => ({ itemId: item.id }));
    },
  };
}

/** Onboarding readiness reads the brand's listings through the Local Search service. */
export function createLocalSearchFacts(
  service: Pick<LocalSearchService, 'listingFacts'>,
): LocalSearchFactsSource {
  return { localSearch: (ref) => service.listingFacts(ref) };
}

/**
 * The approvals module bound to the Local Search transaction: the request and the reply or
 * review request it is about commit together. Both kinds are decided only here (the generic
 * decision route refuses them), so `local_search.approve` is the permission that decides them.
 */
export function createLocalSearchApprovals(deps: {
  readonly ids: IdGenerator;
  readonly clock: Clock;
}): (trx: ScopedTransaction, scope: LocalSearchScope) => ApprovalGateway {
  return (trx, scope) => {
    const approvals = createApprovalsService({
      uow: createScopedApprovalsUnitOfWork(trx, scope, deps.ids),
      ids: deps.ids,
      clock: deps.clock,
      moduleDecidedKinds: Object.values(APPROVAL_KINDS),
    });
    return {
      async open(request) {
        const opened = await approvals.request({ tenantId: scope.tenantId, ...request });
        return map(opened, (approval) => ({ approvalId: approval.id }));
      },
      async decide(decision) {
        const decided = await approvals.decide({
          tenantId: scope.tenantId,
          approvalId: decision.approvalId as ApprovalId,
          decision: decision.decision,
          decidedBy: decision.decidedBy,
          kind: decision.kind,
          ...(decision.note !== undefined && { note: decision.note }),
        });
        return decided.ok ? ok(undefined) : decided;
      },
    };
  };
}
