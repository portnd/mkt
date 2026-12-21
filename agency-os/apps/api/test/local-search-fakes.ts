import { AppError, ok } from '@agency-os/kernel';
import type {
  AreaPageDto,
  GeoFactCheckDto,
  LocalReviewDto,
  LocalSearchPort,
  LocationDto,
  PerformancePeriodDto,
  RatingSnapshotDto,
  ReviewReplyDto,
  ReviewRequestDto,
} from '../src/ports.js';

export const LOCAL_BRAND = '00000000-0000-7000-8000-0000000000b2';
export const LOCATION_1 = '00000000-0000-7000-8000-0000000000c2';
export const REVIEW_1 = '00000000-0000-7000-8000-0000000000c3';
export const REPLY_1 = '00000000-0000-7000-8000-0000000000c4';
export const REQUEST_1 = '00000000-0000-7000-8000-0000000000c5';
export const FACT_CHECK_1 = '00000000-0000-7000-8000-0000000000c6';
const OWNER = '00000000-0000-7000-8000-0000000000a1';
const APPROVAL = '00000000-0000-7000-8000-0000000000e8';
const ITEM = '00000000-0000-7000-8000-0000000000e9';
const AT = '2026-12-04T03:00:00.000Z';

export const locationDto = (): LocationDto => ({
  id: LOCATION_1,
  placeId: 'ChIJfictional0001',
  reviewUrl: 'https://g.page/r/fictional/review',
  name: 'Lampang Solar Demo',
  categories: ['Solar energy contractor'],
  hours: [{ day: 'mon', opens: '08:00', closes: '17:00' }],
  verified: true,
  managerAccess: true,
  createdAt: AT,
  updatedAt: AT,
});

export const snapshotDto = (): RatingSnapshotDto => ({
  id: '00000000-0000-7000-8000-0000000000c7',
  locationId: LOCATION_1,
  capturedOn: '2026-12-03',
  rating: 4.7,
  ratingX100: 470,
  reviewCount: 32,
  source: 'manual',
  createdAt: AT,
});

export const PERIOD_1 = '00000000-0000-7000-8000-0000000000c9';

export const periodDto = (overrides: Partial<PerformancePeriodDto> = {}): PerformancePeriodDto => ({
  id: PERIOD_1,
  locationId: LOCATION_1,
  periodStart: '2026-11-01',
  periodEnd: '2026-11-30',
  counts: {
    searchMobile: 1276,
    searchDesktop: 204,
    mapsMobile: 786,
    mapsDesktop: 52,
    calls: 179,
    messages: 0,
    bookings: 0,
    directions: 218,
    websiteClicks: 60,
  },
  profileViews: 2318,
  source: 'csv',
  fileSha256: 'a'.repeat(64),
  createdAt: AT,
  updatedAt: AT,
  ...overrides,
});

export const reviewDto = (): LocalReviewDto => ({
  id: REVIEW_1,
  locationId: LOCATION_1,
  rating: 2,
  reviewedOn: '2026-12-01',
  body: 'ช่างมาช้ากว่านัด [redacted-name] ไม่ได้แจ้ง',
  redactedItems: 1,
  ownerReplied: false,
  escalation: 'open',
  escalatedAt: AT,
  createdAt: AT,
});

export const replyDto = (overrides: Partial<ReviewReplyDto> = {}): ReviewReplyDto => ({
  id: REPLY_1,
  reviewId: REVIEW_1,
  body: 'ขออภัยค่ะ รบกวนติดต่อเราทางไลน์ของร้านเพื่อให้เราดูแลต่อ',
  status: 'pending_approval',
  approvalId: APPROVAL,
  createdBy: { type: 'user', id: OWNER },
  createdAt: AT,
  updatedAt: AT,
  ...overrides,
});

export const requestDto = (overrides: Partial<ReviewRequestDto> = {}): ReviewRequestDto => ({
  id: REQUEST_1,
  locationId: LOCATION_1,
  contact: { kind: 'pipeline_account', ref: '00000000-0000-7000-8000-0000000000d1' },
  trigger: 'deal_won',
  triggerRef: '00000000-0000-7000-8000-0000000000d2',
  channel: 'line',
  message: 'ขอบคุณที่ใช้บริการค่ะ',
  status: 'draft',
  createdBy: { type: 'system', id: 'local-search-trigger' },
  createdAt: AT,
  updatedAt: AT,
  ...overrides,
});

export const areaPageDto = (): AreaPageDto => ({
  id: '00000000-0000-7000-8000-0000000000c8',
  area: 'ลำปาง',
  keywords: ['ติดตั้งโซลาร์เซลล์ ลำปาง'],
  contentItemId: ITEM,
  createdAt: AT,
});

export const factCheckDto = (): GeoFactCheckDto => ({
  id: FACT_CHECK_1,
  assistant: 'chatgpt',
  observedOn: '2026-12-02',
  question: 'ติดตั้งโซลาร์ลำปางที่ไหนดี',
  answerExcerpt: 'ราคาเริ่มต้น 50,000 บาท',
  topic: 'price',
  profileFact: 'ราคาเริ่มต้น 89,000 บาท สำหรับ 3 kW',
  verdict: 'inaccurate',
  proposedFix: 'อัปเดตราคาในหน้าเว็บและ GBP',
  fixTarget: 'website',
  status: 'open',
  createdBy: { type: 'user', id: OWNER },
  createdAt: AT,
});

interface LocalSearchCall {
  method: keyof LocalSearchPort;
  args: unknown[];
}

/** A scripted Local Search port that records its calls; `next` fails the next call once. */
export function fakeLocalSearch(): LocalSearchPort & {
  calls: LocalSearchCall[];
  next: { ok: false; error: AppError } | undefined;
} {
  const port = {
    calls: [] as LocalSearchCall[],
    next: undefined as { ok: false; error: AppError } | undefined,
  };
  const answer = <T>(method: keyof LocalSearchPort, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  const methods: LocalSearchPort = {
    overview: (...args) =>
      answer('overview', args, {
        gbp: { state: 'not_configured' as const, reason: 'gbp_not_configured' },
        locations: [{ ...locationDto(), latestRating: snapshotDto() }],
        reviews: { total: 3, averageRating: 4.33, negative: 1, openEscalations: 1 },
        pendingReplies: 1,
        pendingRequests: 0,
      }),
    recordLocation: (...args) => answer('recordLocation', args, locationDto()),
    updateLocation: (...args) => answer('updateLocation', args, locationDto()),
    listRatings: (...args) => answer('listRatings', args, [snapshotDto()]),
    recordRating: (...args) => answer('recordRating', args, snapshotDto()),
    importReviews: (...args) =>
      answer('importReviews', args, {
        received: 1,
        imported: 1,
        duplicates: 0,
        escalated: 1,
        reviews: [reviewDto()],
      }),
    importInsights: (...args) =>
      answer('importInsights', args, {
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
        fileSha256: 'a'.repeat(64),
        received: 2,
        created: 1,
        corrected: 0,
        unchanged: 0,
        unmatched: 1,
        rows: [
          {
            row: 3,
            storeCode: '14102936934552325159',
            businessName: 'Example Nails',
            status: 'created' as const,
            locationId: LOCATION_1,
            periodId: PERIOD_1,
            ignored: [],
          },
          {
            row: 4,
            storeCode: '999',
            businessName: 'Other',
            status: 'no_listing' as const,
            ignored: [{ column: 'food orders', value: 4 }],
          },
        ],
      }),
    recordPerformance: (...args) =>
      answer('recordPerformance', args, { outcome: 'created' as const, period: periodDto() }),
    recordSearchTerms: (...args) =>
      answer('recordSearchTerms', args, {
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
        recorded: 1,
        redacted: 0,
        terms: [
          {
            locationId: LOCATION_1,
            periodStart: '2026-11-01',
            periodEnd: '2026-11-30',
            term: 'ร้านเล็บ ลำปาง',
            impressions: 15,
            isUpperBound: true,
          },
        ],
      }),
    listPerformance: (...args) =>
      answer('listPerformance', args, {
        periods: [
          periodDto(),
          periodDto({
            id: '00000000-0000-7000-8000-0000000000ca',
            periodStart: '2026-10-01',
            periodEnd: '2026-10-31',
            profileViews: 2000,
          }),
        ],
        comparisons: [
          {
            locationId: LOCATION_1,
            currentPeriodId: PERIOD_1,
            previousPeriodId: '00000000-0000-7000-8000-0000000000ca',
            figures: {
              profileViews: { current: 2318, previous: 2000, change: 318, changePercent: 16 },
              calls: { current: 179, previous: 0, change: 179, changePercent: null },
              directions: { current: 218, previous: 200, change: 18, changePercent: 9 },
              websiteClicks: { current: 60, previous: 60, change: 0, changePercent: 0 },
              bookings: { current: 0, previous: 0, change: 0, changePercent: null },
            },
          },
        ],
        topTerms: [
          {
            locationId: LOCATION_1,
            periodStart: '2026-11-01',
            periodEnd: '2026-11-30',
            term: 'ร้านเล็บ ลำปาง',
            impressions: 15,
            isUpperBound: true,
          },
        ],
        newestPeriodEnd: '2026-11-30',
        lastUpdatedAt: AT,
        stale: false,
        staleAfterDays: 40,
      }),
    // The connector always refuses until GBP API access (C5).
    syncFromGbp: (...args) => {
      port.calls.push({ method: 'syncFromGbp', args });
      const failure = port.next;
      port.next = undefined;
      return Promise.resolve(
        failure ?? {
          ok: false as const,
          error: new AppError('DEPENDENCY_UNAVAILABLE', 'GBP API access is pending', {
            details: { reason: 'gbp_not_configured' },
          }),
        },
      );
    },
    listReviews: (...args) =>
      answer('listReviews', args, { items: [reviewDto()], nextAfter: REVIEW_1 }),
    getReview: (...args) => answer('getReview', args, reviewDto()),
    resolveEscalation: (...args) =>
      answer('resolveEscalation', args, {
        ...reviewDto(),
        escalation: 'resolved' as const,
        resolvedBy: OWNER,
        resolvedAt: AT,
      }),
    draftReply: (...args) => {
      const { approvalId: _submitted, ...draft } = replyDto({ status: 'draft' });
      return answer('draftReply', args, draft);
    },
    listReplies: (...args) => answer('listReplies', args, { items: [replyDto()] }),
    getReply: (...args) => answer('getReply', args, replyDto()),
    updateReply: (...args) => answer('updateReply', args, replyDto({ status: 'draft' })),
    submitReply: (...args) => answer('submitReply', args, replyDto()),
    decideReply: (...args) =>
      answer('decideReply', args, replyDto({ status: 'approved', decidedBy: OWNER })),
    markReplyPosted: (...args) =>
      answer('markReplyPosted', args, replyDto({ status: 'posted', postedBy: OWNER })),
    listRequests: (...args) =>
      answer('listRequests', args, { items: [requestDto()], nextAfter: REQUEST_1 }),
    createRequest: (...args) => answer('createRequest', args, requestDto({ trigger: 'manual' })),
    getRequest: (...args) => answer('getRequest', args, requestDto()),
    updateRequest: (...args) => answer('updateRequest', args, requestDto()),
    submitRequest: (...args) =>
      answer('submitRequest', args, requestDto({ status: 'pending_approval' })),
    decideRequest: (...args) => answer('decideRequest', args, requestDto({ status: 'approved' })),
    markRequestSent: (...args) =>
      answer('markRequestSent', args, requestDto({ status: 'sent', sentBy: OWNER })),
    listAreaPages: (...args) => answer('listAreaPages', args, [areaPageDto()]),
    generateAreaPages: (...args) =>
      answer('generateAreaPages', args, {
        created: [areaPageDto()],
        skipped: [{ area: 'เชียงใหม่', reason: 'no_keyword' as const }],
      }),
    geo: (...args) =>
      answer('geo', args, {
        research: {
          current: { answers: 4, mentionRate: 0.25, shareOfVoice: null },
          observations: [],
        },
        factChecks: [factCheckDto()],
        open: 1,
      }),
    recordFactCheck: (...args) => answer('recordFactCheck', args, factCheckDto()),
    resolveFactCheck: (...args) =>
      answer('resolveFactCheck', args, {
        ...factCheckDto(),
        status: 'fixed' as const,
        resolvedBy: OWNER,
        resolvedAt: AT,
      }),
  };
  return Object.assign(port, methods);
}
