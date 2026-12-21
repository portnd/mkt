/** Local Search in the composition root: the HTTP port, DTOs and the ports onto other modules. */
import { AppError, err, ok, type TenantId, type UserId } from '@agency-os/kernel';
import type {
  AreaPage,
  BrandId,
  GeoFactCheck,
  LocalSearchService,
  Location,
  PerformancePeriod,
  RatingSnapshot,
  SearchTerm,
  Review,
  ReviewReply,
  ReviewRequest,
} from '@agency-os/local-search';
import type { ResearchService } from '@agency-os/web';
import { describe, expect, it, vi } from 'vitest';
import {
  createLocalSearchAdapter,
  createLocalSearchBrandFacts,
  createLocalSearchContentIdeas,
  createLocalSearchFacts,
  createLocalSearchResearch,
  toAreaPageDto,
  toFactCheckDto,
  toLocationDto,
  toPeriodDto,
  toReplyDto,
  toRequestDto,
  toReviewDto,
  toSnapshotDto,
  toTermDto,
} from './local-search.js';

const T = new Date('2026-12-04T03:00:00.000Z');
const SCOPE = {
  tenantId: '00000000-0000-7000-8000-00000000000a' as TenantId,
  userId: '00000000-0000-7000-8000-0000000000a1' as UserId,
};
const BRAND = '00000000-0000-7000-8000-0000000000B1';
const ID = '00000000-0000-7000-8000-0000000000C1';
const brandId = BRAND.toLowerCase() as BrandId;
const id = ID.toLowerCase();
const ref = { tenantId: SCOPE.tenantId, brandId };
const command = { ...ref, userId: SCOPE.userId };
const USER = { type: 'user' as const, id: SCOPE.userId };

const location: Location = {
  id: id as never,
  brandId,
  placeId: null,
  storeCode: null,
  mapsUrl: 'https://maps.example/place',
  reviewUrl: null,
  name: 'Demo',
  address: null,
  categories: ['Solar'],
  hours: [{ day: 'mon', opens: '08:00', closes: '17:00' }],
  verified: false,
  managerAccess: true,
  createdBy: USER,
  createdAt: T,
  updatedAt: T,
};
const snapshot: RatingSnapshot = {
  id: id as never,
  brandId,
  locationId: id as never,
  capturedOn: '2026-12-03',
  ratingX100: 470,
  reviewCount: 32,
  source: 'manual',
  recordedBy: USER,
  createdAt: T,
};
const review: Review = {
  id: id as never,
  brandId,
  locationId: id as never,
  externalHash: 'a'.repeat(64),
  rating: 5,
  reviewedOn: '2026-12-01',
  body: null,
  redactedItems: 0,
  ownerReplied: false,
  escalation: 'none',
  escalatedAt: null,
  resolvedBy: null,
  resolvedAt: null,
  resolutionNote: null,
  importedBy: USER,
  createdAt: T,
};
const decision = {
  approvalId: null,
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  doneBy: null,
  doneAt: null,
  createdBy: USER,
  createdAt: T,
  updatedAt: T,
};
const reply: ReviewReply = {
  id: id as never,
  brandId,
  reviewId: id as never,
  body: 'ขอบคุณค่ะ',
  status: 'draft',
  ...decision,
};
const request: ReviewRequest = {
  id: id as never,
  brandId,
  locationId: null,
  contact: { kind: 'external', ref: 'JOB-1' },
  trigger: 'manual',
  triggerRef: null,
  channel: 'line',
  message: null,
  status: 'draft',
  skipReason: null,
  ...decision,
};
const areaPage: AreaPage = {
  id: id as never,
  brandId,
  area: 'ลำปาง',
  areaKey: 'ลำปาง',
  keywords: ['โซลาร์ ลำปาง'],
  contentItemId: id,
  createdBy: USER,
  createdAt: T,
};
const factCheck: GeoFactCheck = {
  id: id as never,
  brandId,
  observationId: null,
  assistant: 'gemini',
  observedOn: '2026-12-02',
  question: 'q',
  answerExcerpt: 'a',
  topic: 'hours',
  profileFact: 'f',
  verdict: 'accurate',
  proposedFix: null,
  fixTarget: null,
  status: 'no_action',
  resolvedBy: null,
  resolvedAt: null,
  resolutionNote: null,
  createdBy: USER,
  createdAt: T,
  updatedAt: T,
};

describe('local search DTOs', () => {
  it('leaves empty optional fields out and turns the stored rating back into stars', () => {
    expect(toLocationDto(location)).toEqual({
      id,
      mapsUrl: 'https://maps.example/place',
      name: 'Demo',
      categories: ['Solar'],
      hours: [{ day: 'mon', opens: '08:00', closes: '17:00' }],
      verified: false,
      managerAccess: true,
      createdAt: T.toISOString(),
      updatedAt: T.toISOString(),
    });
    expect(toSnapshotDto(snapshot)).toMatchObject({ rating: 4.7, ratingX100: 470 });
    expect(toReviewDto(review)).toEqual({
      id,
      locationId: id,
      rating: 5,
      reviewedOn: '2026-12-01',
      redactedItems: 0,
      ownerReplied: false,
      escalation: 'none',
      createdAt: T.toISOString(),
    });
    expect(toReplyDto(reply)).toEqual({
      id,
      reviewId: id,
      body: 'ขอบคุณค่ะ',
      status: 'draft',
      createdBy: USER,
      createdAt: T.toISOString(),
      updatedAt: T.toISOString(),
    });
    expect(toRequestDto(request)).toEqual({
      id,
      contact: { kind: 'external', ref: 'JOB-1' },
      trigger: 'manual',
      channel: 'line',
      status: 'draft',
      createdBy: USER,
      createdAt: T.toISOString(),
      updatedAt: T.toISOString(),
    });
    expect(toFactCheckDto(factCheck)).toEqual({
      id,
      assistant: 'gemini',
      observedOn: '2026-12-02',
      question: 'q',
      answerExcerpt: 'a',
      topic: 'hours',
      profileFact: 'f',
      verdict: 'accurate',
      status: 'no_action',
      createdBy: USER,
      createdAt: T.toISOString(),
    });
    expect(toAreaPageDto(areaPage)).toEqual({
      id,
      area: 'ลำปาง',
      keywords: ['โซลาร์ ลำปาง'],
      contentItemId: id,
      createdAt: T.toISOString(),
    });
  });

  it('shows every optional fact once it is there', () => {
    const later = new Date('2026-12-05T03:00:00.000Z');
    expect(
      toReviewDto({
        ...review,
        rating: 2,
        body: 'ช้า',
        escalation: 'resolved',
        escalatedAt: T,
        resolvedBy: SCOPE.userId,
        resolvedAt: later,
        resolutionNote: 'โทรแล้ว',
      }),
    ).toMatchObject({
      body: 'ช้า',
      escalatedAt: T.toISOString(),
      resolvedBy: SCOPE.userId,
      resolvedAt: later.toISOString(),
      resolutionNote: 'โทรแล้ว',
    });
    const decided = {
      approvalId: id,
      decidedBy: SCOPE.userId,
      decidedAt: T,
      decisionNote: 'ok',
      doneBy: SCOPE.userId,
      doneAt: later,
    };
    expect(toReplyDto({ ...reply, ...decided, status: 'posted' })).toMatchObject({
      approvalId: id,
      decidedBy: SCOPE.userId,
      decidedAt: T.toISOString(),
      decisionNote: 'ok',
      postedBy: SCOPE.userId,
      postedAt: later.toISOString(),
    });
    expect(
      toRequestDto({
        ...request,
        ...decided,
        status: 'sent',
        locationId: id as never,
        trigger: 'deal_won',
        triggerRef: id,
        message: 'm',
      }),
    ).toMatchObject({
      locationId: id,
      triggerRef: id,
      message: 'm',
      sentBy: SCOPE.userId,
      sentAt: later.toISOString(),
    });
    expect(
      toRequestDto({ ...request, status: 'skipped', skipReason: 'frequency_cap' }),
    ).toMatchObject({ skipReason: 'frequency_cap' });
    expect(
      toLocationDto({
        ...location,
        placeId: 'ChIJfictional0001',
        storeCode: '14102936934552325159',
        reviewUrl: 'https://g.page/r',
        address: 'ลำปาง',
      }),
    ).toMatchObject({
      placeId: 'ChIJfictional0001',
      storeCode: '14102936934552325159',
      reviewUrl: 'https://g.page/r',
      address: 'ลำปาง',
    });
    expect(
      toFactCheckDto({
        ...factCheck,
        observationId: id,
        verdict: 'inaccurate',
        proposedFix: 'fix',
        fixTarget: 'website',
        status: 'fixed',
        resolvedBy: SCOPE.userId,
        resolvedAt: later,
        resolutionNote: 'done',
      }),
    ).toMatchObject({
      observationId: id,
      proposedFix: 'fix',
      fixTarget: 'website',
      resolvedBy: SCOPE.userId,
      resolvedAt: later.toISOString(),
      resolutionNote: 'done',
    });
  });
});

/** What each service method answers, by name. */
function answerFor(method: string): unknown {
  switch (method) {
    case 'overview':
      return {
        gbp: { state: 'not_configured', reason: 'gbp_not_configured' },
        locations: [
          { ...location, latestRating: snapshot },
          { ...location, latestRating: null },
        ],
        reviews: { total: 2, averageX100: 433, negative: 1, openEscalations: 1 },
        pendingReplies: 1,
        pendingRequests: 2,
      };
    case 'recordLocation':
    case 'updateLocation':
      return location;
    case 'listRatingSnapshots':
      return [snapshot];
    case 'recordRatingSnapshot':
      return snapshot;
    case 'importReviews':
      return { received: 2, imported: 1, duplicates: 1, escalated: 0, reviews: [review] };
    case 'listReviews':
      return { items: [review], nextAfter: id };
    case 'getReview':
    case 'resolveEscalation':
      return review;
    case 'listReplies':
      return { items: [reply] };
    case 'listRequests':
      return { items: [request], nextAfter: id };
    case 'listAreaPages':
      return [areaPage];
    case 'generateAreaPages':
      return { created: [areaPage], skipped: [{ area: 'น่าน', reason: 'no_keyword' }] };
    case 'geo':
      return {
        research: {
          baseline: { capturedOn: '2026-11-01', mentionRate: 0.1, shareOfVoice: 0.2 },
          current: { answers: 3, mentionRate: 0.3, shareOfVoice: null, latestObservedOn: null },
          comparison: { daysSinceBaseline: 33, mentionRateDelta: 0.2, shareOfVoiceDelta: null },
          observations: [
            {
              id,
              question: 'q',
              assistant: 'chatgpt',
              observedOn: '2026-12-01',
              brandMentioned: true,
            },
          ],
        },
        factChecks: [factCheck],
        open: 0,
      };
    case 'recordFactCheck':
    case 'resolveFactCheck':
      return factCheck;
    case 'syncFromGbp':
      return undefined;
    default:
      return method.includes('Request') ? request : reply;
  }
}

function recordingService(): { service: LocalSearchService; calls: [string, unknown[]][] } {
  const calls: [string, unknown[]][] = [];
  const service = new Proxy(
    {},
    {
      get:
        (_target, name) =>
        (...args: unknown[]) => {
          calls.push([String(name), args]);
          return Promise.resolve(ok(answerFor(String(name))));
        },
    },
  ) as LocalSearchService;
  return { service, calls };
}

describe('createLocalSearchAdapter', () => {
  it('scopes every call to the tenant and brand, with lower-cased ids, and maps DTOs', async () => {
    const { service, calls } = recordingService();
    const port = createLocalSearchAdapter(service);
    const page = { limit: 10 };
    const body = { name: 'Demo', mapsUrl: 'https://maps.example/place' };
    const results = [
      await port.overview(SCOPE, BRAND),
      await port.recordLocation(SCOPE, BRAND, body),
      await port.updateLocation(SCOPE, BRAND, ID, body),
      await port.listRatings(SCOPE, BRAND, ID),
      await port.recordRating(SCOPE, BRAND, ID, {
        capturedOn: '2026-12-03',
        rating: 4.7,
        reviewCount: 32,
      }),
      await port.importReviews(SCOPE, BRAND, ID, 'rating,date\n5,2026-12-01\n'),
      await port.syncFromGbp(SCOPE, BRAND),
      await port.listReviews(SCOPE, BRAND, { escalation: 'open', locationId: ID }, page),
      await port.listReviews(SCOPE, BRAND, {}, page),
      await port.getReview(SCOPE, BRAND, ID),
      await port.resolveEscalation(SCOPE, BRAND, ID, 'n'),
      await port.draftReply(SCOPE, BRAND, ID, 'b'),
      await port.listReplies(SCOPE, BRAND, { reviewId: ID }, page),
      await port.listReplies(SCOPE, BRAND, {}, page),
      await port.getReply(SCOPE, BRAND, ID),
      await port.updateReply(SCOPE, BRAND, ID, 'b'),
      await port.submitReply(SCOPE, BRAND, ID),
      await port.decideReply(SCOPE, BRAND, ID, { decision: 'approve', note: 'ok' }),
      await port.markReplyPosted(SCOPE, BRAND, ID),
      await port.listRequests(SCOPE, BRAND, { status: 'draft' }, page),
      await port.createRequest(SCOPE, BRAND, {
        contact: { kind: 'external', ref: 'JOB-1' },
        channel: 'line',
        locationId: ID,
      }),
      await port.createRequest(SCOPE, BRAND, {
        contact: { kind: 'external', ref: 'JOB-1' },
        channel: 'line',
      }),
      await port.getRequest(SCOPE, BRAND, ID),
      await port.updateRequest(SCOPE, BRAND, ID, { channel: 'sms' }),
      await port.submitRequest(SCOPE, BRAND, ID),
      await port.decideRequest(SCOPE, BRAND, ID, { decision: 'reject' }),
      await port.markRequestSent(SCOPE, BRAND, ID),
      await port.listAreaPages(SCOPE, BRAND),
      await port.generateAreaPages(SCOPE, BRAND),
      await port.geo(SCOPE, BRAND),
      await port.recordFactCheck(SCOPE, BRAND, {
        observationId: ID,
        assistant: 'chatgpt',
        observedOn: '2026-12-01',
        question: 'q',
        answerExcerpt: 'a',
        topic: 'price',
        profileFact: 'f',
        verdict: 'accurate',
      }),
      await port.recordFactCheck(SCOPE, BRAND, {
        assistant: 'chatgpt',
        observedOn: '2026-12-01',
        question: 'q',
        answerExcerpt: 'a',
        topic: 'price',
        profileFact: 'f',
        verdict: 'accurate',
      }),
      await port.resolveFactCheck(SCOPE, BRAND, ID, 'n'),
    ];
    expect(results.every((result) => result.ok)).toBe(true);

    const args = Object.fromEntries(calls.map(([name, values]) => [name, values]));
    expect(args['overview']).toEqual([ref]);
    expect(args['updateLocation']).toEqual([
      expect.objectContaining({ ...command, locationId: id }),
    ]);
    expect(args['listRatingSnapshots']).toEqual([ref, id]);
    expect(args['importReviews']).toEqual([
      { ...command, locationId: id, csv: 'rating,date\n5,2026-12-01\n' },
    ]);
    expect(args['decideReply']).toEqual([
      { ...command, replyId: id, decision: 'approve', note: 'ok' },
    ]);
    expect(args['decideRequest']).toEqual([
      { ...command, requestId: id, decision: 'reject', note: undefined },
    ]);
    expect(args['resolveFactCheck']).toEqual([{ ...command, factCheckId: id, note: 'n' }]);
    const reviewLists = calls.filter(([name]) => name === 'listReviews').map(([, v]) => v[1]);
    expect(reviewLists).toEqual([
      { escalation: 'open', maxRating: undefined, locationId: id },
      { escalation: undefined, maxRating: undefined, locationId: undefined },
    ]);
    const replyLists = calls.filter(([name]) => name === 'listReplies').map(([, v]) => v[1]);
    expect(replyLists).toEqual([
      { status: undefined, reviewId: id },
      { status: undefined, reviewId: undefined },
    ]);
    const requests = calls
      .filter(([name]) => name === 'createRequest')
      .map(([, v]) => (v[0] as { request: { locationId?: string } }).request.locationId);
    expect(requests).toEqual([id, undefined]);
    const checks = calls
      .filter(([name]) => name === 'recordFactCheck')
      .map(([, v]) => (v[0] as { check: { observationId?: string } }).check.observationId);
    expect(checks).toEqual([id, undefined]);

    const [overview] = results;
    const locations = (
      overview as { value: { locations: { latestRating?: { rating: number } }[] } }
    ).value.locations;
    expect(locations.map((row) => row.latestRating?.rating)).toEqual([4.7, undefined]);
    expect(Object.keys(locations[1] ?? {})).not.toContain('latestRating');
    expect(overview).toMatchObject({
      ok: true,
      value: {
        gbp: { state: 'not_configured', reason: 'gbp_not_configured' },
        reviews: { total: 2, averageRating: 4.33, negative: 1, openEscalations: 1 },
        pendingReplies: 1,
        pendingRequests: 2,
      },
    });
    expect(results[7]).toMatchObject({ ok: true, value: { items: [{ id }], nextAfter: id } });
    expect(results[12]).toEqual({ ok: true, value: { items: [toReplyDto(reply)] } });
    expect(results[28]).toMatchObject({
      value: { created: [{ area: 'ลำปาง' }], skipped: [{ area: 'น่าน', reason: 'no_keyword' }] },
    });
    expect(results[29]).toMatchObject({
      value: {
        research: {
          baseline: { capturedOn: '2026-11-01' },
          current: { answers: 3 },
          comparison: { daysSinceBaseline: 33 },
          observations: [{ id, brandMentioned: true }],
        },
        open: 0,
      },
    });
  });

  it('leaves out an average, a baseline and a comparison that do not exist yet', async () => {
    const service = {
      overview: () =>
        Promise.resolve(
          ok({
            gbp: { state: 'ready' },
            locations: [],
            reviews: { total: 0, averageX100: null, negative: 0, openEscalations: 0 },
            pendingReplies: 0,
            pendingRequests: 0,
          }),
        ),
      geo: () =>
        Promise.resolve(
          ok({
            research: {
              baseline: null,
              current: {
                answers: 0,
                mentionRate: null,
                shareOfVoice: null,
                latestObservedOn: '2026-12-01',
              },
              comparison: null,
              observations: [],
            },
            factChecks: [],
            open: 0,
          }),
        ),
    } as unknown as LocalSearchService;
    const port = createLocalSearchAdapter(service);
    expect(await port.overview(SCOPE, BRAND)).toEqual({
      ok: true,
      value: {
        gbp: { state: 'ready' },
        locations: [],
        reviews: { total: 0, negative: 0, openEscalations: 0 },
        pendingReplies: 0,
        pendingRequests: 0,
      },
    });
    expect(await port.geo(SCOPE, BRAND)).toEqual({
      ok: true,
      value: {
        research: {
          current: {
            answers: 0,
            mentionRate: null,
            shareOfVoice: null,
            latestObservedOn: '2026-12-01',
          },
          observations: [],
        },
        factChecks: [],
        open: 0,
      },
    });
  });

  it('passes a module refusal through unchanged', async () => {
    const refusal = err(new AppError('CONFLICT', 'no'));
    const service = {
      submitReply: () => Promise.resolve(refusal),
    } as unknown as LocalSearchService;
    expect(await createLocalSearchAdapter(service).submitReply(SCOPE, BRAND, ID)).toBe(refusal);
  });
});

describe('ports onto other modules', () => {
  const brandRecord = {
    id: brandId,
    tenantId: SCOPE.tenantId,
    name: 'B',
    businessModel: 'quote_project' as const,
    claimPacks: ['financial_return' as const],
    createdAt: T,
  };

  it('reads the business model and the approved profile, NOT_FOUND as null', async () => {
    const found = createLocalSearchBrandFacts({
      getBrand: () => Promise.resolve(ok(brandRecord)),
      getApprovedProfile: () =>
        Promise.resolve(
          ok({
            profile: {
              serviceAreas: ['ลำปาง'],
              guardrails: { prohibitedClaims: ['คืนทุนแน่นอน'], requiredDisclaimers: [] },
            },
          } as never),
        ),
    });
    expect(await found.brandModel(ref)).toEqual({
      businessModel: 'quote_project',
      claimPacks: ['financial_return'],
    });
    expect(await found.approvedProfile(ref)).toEqual({
      serviceAreas: ['ลำปาง'],
      prohibitedClaims: ['คืนทุนแน่นอน'],
    });
    const missing = createLocalSearchBrandFacts({
      getBrand: () => Promise.resolve(err(new AppError('NOT_FOUND', 'Brand not found'))),
      getApprovedProfile: () => Promise.resolve(err(new AppError('NOT_FOUND', 'No profile'))),
    });
    expect(await missing.brandModel(ref)).toBeNull();
    expect(await missing.approvedProfile(ref)).toBeNull();
  });

  it('propagates any other Brand Brain failure', async () => {
    const broken = createLocalSearchBrandFacts({
      getBrand: () => Promise.resolve(err(new AppError('INTERNAL', 'db down'))),
      getApprovedProfile: () => Promise.resolve(err(new AppError('INTERNAL', 'db down'))),
    });
    await expect(broken.brandModel(ref)).rejects.toThrow('db down');
    await expect(broken.approvedProfile(ref)).rejects.toThrow('db down');
  });

  it('reads the research keyword queries and maps the GEO board', async () => {
    const listKeywords = vi.fn(() =>
      Promise.resolve(ok({ keywords: [{ query: 'โซลาร์ ลำปาง' }, { query: 'solar lampang' }] })),
    );
    const geo = vi.fn(() =>
      Promise.resolve(
        ok({
          questions: [{ id: 'q1', question: 'ติดโซลาร์ที่ไหนดี' }],
          summary: {
            answers: 2,
            mentionRate: 0.5,
            shareOfVoice: 0.25,
            latestObservedOn: '2026-12-02',
          },
          baseline: {
            capturedOn: '2026-11-01',
            summary: { mentionRate: 0.1, shareOfVoice: null },
          },
          comparison: { daysSinceBaseline: 33, mentionRateDelta: 0.4, shareOfVoiceDelta: null },
          observations: [
            {
              id: 'o1',
              questionId: 'q1',
              assistant: 'chatgpt',
              observedOn: '2026-12-02',
              brandMentioned: true,
            },
            {
              id: 'o2',
              questionId: 'gone',
              assistant: 'gemini',
              observedOn: '2026-12-01',
              brandMentioned: false,
            },
          ],
        }),
      ),
    );
    const research = createLocalSearchResearch({ listKeywords, geo } as unknown as Pick<
      ResearchService,
      'listKeywords' | 'geo'
    >);
    expect(await research.keywordQueries(ref)).toEqual(['โซลาร์ ลำปาง', 'solar lampang']);
    expect(listKeywords).toHaveBeenCalledWith(ref, { limit: 2_000 });
    expect(await research.geo(ref)).toEqual({
      baseline: { capturedOn: '2026-11-01', mentionRate: 0.1, shareOfVoice: null },
      current: { answers: 2, mentionRate: 0.5, shareOfVoice: 0.25, latestObservedOn: '2026-12-02' },
      comparison: { daysSinceBaseline: 33, mentionRateDelta: 0.4, shareOfVoiceDelta: null },
      observations: [
        {
          id: 'o1',
          question: 'ติดโซลาร์ที่ไหนดี',
          assistant: 'chatgpt',
          observedOn: '2026-12-02',
          brandMentioned: true,
        },
        // A question no longer on the board leaves the text empty rather than failing.
        {
          id: 'o2',
          question: '',
          assistant: 'gemini',
          observedOn: '2026-12-01',
          brandMentioned: false,
        },
      ],
    });
  });

  it('reads a board without a baseline, and propagates research failures', async () => {
    const empty = createLocalSearchResearch({
      listKeywords: () => Promise.resolve(err(new AppError('INTERNAL', 'keywords down'))),
      geo: () =>
        Promise.resolve(
          ok({
            questions: [],
            summary: { answers: 0, mentionRate: null, shareOfVoice: null, latestObservedOn: null },
            baseline: null,
            comparison: null,
            observations: [],
          }),
        ),
    } as unknown as Pick<ResearchService, 'listKeywords' | 'geo'>);
    expect(await empty.geo(ref)).toEqual({
      baseline: null,
      current: { answers: 0, mentionRate: null, shareOfVoice: null, latestObservedOn: null },
      comparison: null,
      observations: [],
    });
    await expect(empty.keywordQueries(ref)).rejects.toThrow('keywords down');
    const broken = createLocalSearchResearch({
      listKeywords: () => Promise.resolve(ok({ keywords: [] })),
      geo: () => Promise.resolve(err(new AppError('INTERNAL', 'geo down'))),
    } as unknown as Pick<ResearchService, 'listKeywords' | 'geo'>);
    await expect(broken.geo(ref)).rejects.toThrow('geo down');
  });

  it('sends an area page idea to the Content Engine as a Thai website blog post idea', async () => {
    const createItem = vi.fn(() => Promise.resolve(ok({ id: 'item-1' })));
    const ideas = createLocalSearchContentIdeas({ createItem } as never);
    const idea = {
      title: 't',
      audience: 'b2c' as const,
      goal: 'quote_request' as const,
      notes: 'n',
    };
    expect(await ideas.createIdea(ref, idea, USER)).toEqual({
      ok: true,
      value: { itemId: 'item-1' },
    });
    expect(createItem).toHaveBeenCalledWith({
      tenantId: ref.tenantId,
      brandId: ref.brandId,
      input: {
        format: 'blog_post',
        channel: 'website',
        audience: 'b2c',
        language: 'th',
        title: 't',
        goal: 'quote_request',
        mediaNotes: 'n',
      },
      status: 'idea',
      actor: USER,
    });
    const refusal = err(new AppError('VALIDATION_FAILED', 'bad goal'));
    const refusing = createLocalSearchContentIdeas({
      createItem: () => Promise.resolve(refusal),
    });
    expect(await refusing.createIdea(ref, idea, USER)).toEqual(refusal);
  });

  it('gives onboarding the listing facts from the service', async () => {
    const facts = { locations: 2, managerAccess: 1, verified: 1 };
    const listingFacts = vi.fn(() => Promise.resolve(facts));
    expect(await createLocalSearchFacts({ listingFacts }).localSearch(ref)).toBe(facts);
    expect(listingFacts).toHaveBeenCalledWith(ref);
  });
});

describe('performance', () => {
  const counts = {
    searchMobile: 1276,
    searchDesktop: 204,
    mapsMobile: 786,
    mapsDesktop: 52,
    calls: 179,
    messages: 0,
    bookings: 0,
    directions: 218,
    websiteClicks: 60,
  };
  const period: PerformancePeriod = {
    id: id as never,
    brandId,
    locationId: id as never,
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    counts,
    source: 'csv',
    fileSha256: 'a'.repeat(64),
    recordedBy: USER,
    createdAt: T,
    updatedAt: T,
  };
  const term: SearchTerm = {
    id: id as never,
    brandId,
    locationId: id as never,
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    term: 'ร้านเล็บ',
    impressions: 15,
    isUpperBound: true,
    recordedBy: USER,
    createdAt: T,
    updatedAt: T,
  };

  it('sums the four view columns and leaves an absent file hash out', () => {
    expect(toPeriodDto(period)).toEqual({
      id,
      locationId: id,
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      counts,
      profileViews: 2318,
      source: 'csv',
      fileSha256: 'a'.repeat(64),
      createdAt: T.toISOString(),
      updatedAt: T.toISOString(),
    });
    expect(
      Object.keys(toPeriodDto({ ...period, fileSha256: null, source: 'manual' })),
    ).not.toContain('fileSha256');
    expect(toTermDto(term)).toEqual({
      locationId: id,
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      term: 'ร้านเล็บ',
      impressions: 15,
      isUpperBound: true,
    });
  });

  it('scopes the calls, lower-cases ids and maps every answer', async () => {
    const calls: [string, unknown[]][] = [];
    const answers: Record<string, unknown> = {
      importInsights: {
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
        fileSha256: 'b'.repeat(64),
        received: 2,
        created: 1,
        corrected: 0,
        unchanged: 0,
        unmatched: 1,
        rows: [
          {
            row: 3,
            storeCode: '1',
            businessName: 'A',
            status: 'created',
            locationId: id,
            periodId: id,
            ignored: [{ column: 'food orders', value: 4 }],
          },
          { row: 4, storeCode: '2', businessName: 'B', status: 'no_listing', ignored: [] },
        ],
      },
      recordPerformance: { outcome: 'corrected', period },
      recordSearchTerms: {
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
        recorded: 1,
        redacted: 0,
        terms: [term],
      },
      listPerformance: {
        periods: [period],
        comparisons: [
          {
            locationId: id,
            current: period,
            previous: { ...period, id: 'prev' },
            figures: {
              profileViews: { current: 2, previous: 1, change: 1, changePercent: 100 },
            },
          },
          { locationId: 'solo', current: period, previous: null, figures: null },
        ],
        topTerms: [term],
        newestPeriodEnd: '2026-11-30',
        lastUpdatedAt: T,
        stale: true,
        staleAfterDays: 40,
      },
    };
    const service = new Proxy(
      {},
      {
        get:
          (_target, name) =>
          (...args: unknown[]) => {
            calls.push([String(name), args]);
            return Promise.resolve(ok(answers[String(name)]));
          },
      },
    ) as LocalSearchService;
    const port = createLocalSearchAdapter(service);
    const imported = await port.importInsights(SCOPE, BRAND, {
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      csv: 'x',
    });
    const recorded = await port.recordPerformance(SCOPE, BRAND, ID, {
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      counts,
    });
    const terms = await port.recordSearchTerms(SCOPE, BRAND, ID, {
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      terms: [{ term: 'ร้านเล็บ', impressions: 15, isUpperBound: true }],
    });
    const view = await port.listPerformance(SCOPE, BRAND, 12);

    expect(calls.map(([name]) => name)).toEqual([
      'importInsights',
      'recordPerformance',
      'recordSearchTerms',
      'listPerformance',
    ]);
    expect(calls[0]?.[1]).toEqual([
      { ...command, periodStart: '2026-11-01', periodEnd: '2026-11-30', csv: 'x' },
    ]);
    expect(calls[1]?.[1]).toEqual([
      {
        ...command,
        locationId: id,
        performance: { periodStart: '2026-11-01', periodEnd: '2026-11-30', counts },
      },
    ]);
    expect(calls[2]?.[1]).toEqual([
      expect.objectContaining({ ...command, locationId: id, periodStart: '2026-11-01' }),
    ]);
    expect(calls[3]?.[1]).toEqual([ref, 12]);

    expect(imported).toMatchObject({
      ok: true,
      value: {
        created: 1,
        unmatched: 1,
        rows: [
          { status: 'created', locationId: id, periodId: id, ignored: [{ column: 'food orders' }] },
          { status: 'no_listing' },
        ],
      },
    });
    const rows = imported.ok ? imported.value.rows : [];
    expect(Object.keys(rows[1] ?? {})).not.toContain('locationId');
    expect(recorded).toMatchObject({
      ok: true,
      value: { outcome: 'corrected', period: { profileViews: 2318 } },
    });
    expect(terms).toMatchObject({
      ok: true,
      value: { recorded: 1, terms: [{ isUpperBound: true }] },
    });
    expect(view).toMatchObject({
      ok: true,
      value: {
        periods: [{ id }],
        comparisons: [
          {
            locationId: id,
            currentPeriodId: id,
            previousPeriodId: 'prev',
            figures: { profileViews: { changePercent: 100 } },
          },
          { locationId: 'solo' },
        ],
        topTerms: [{ term: 'ร้านเล็บ' }],
        newestPeriodEnd: '2026-11-30',
        lastUpdatedAt: T.toISOString(),
        stale: true,
        staleAfterDays: 40,
      },
    });
    const solo = view.ok ? view.value.comparisons[1] : undefined;
    expect(Object.keys(solo ?? {}).sort()).toEqual(['currentPeriodId', 'locationId']);
  });

  it('leaves out the newest date and update time before the first period', async () => {
    const service = new Proxy(
      {},
      {
        get: () => () =>
          Promise.resolve(
            ok({
              periods: [],
              comparisons: [],
              topTerms: [],
              newestPeriodEnd: null,
              lastUpdatedAt: null,
              stale: false,
              staleAfterDays: 40,
            }),
          ),
      },
    ) as LocalSearchService;
    const view = await createLocalSearchAdapter(service).listPerformance(SCOPE, BRAND, 24);
    expect(view).toEqual({
      ok: true,
      value: { periods: [], comparisons: [], topTerms: [], stale: false, staleAfterDays: 40 },
    });
  });
});
