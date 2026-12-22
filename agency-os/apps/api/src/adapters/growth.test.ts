import type {
  BrandId,
  NextTests,
  WinningExamples,
  GrowthScorecard,
  GrowthService,
  Lesson,
  LessonId,
  TrendSignal,
  TrendSignalId,
} from '@agency-os/growth';
import { AppError, err, ok, type TenantId, type UserId } from '@agency-os/kernel';
import { describe, expect, it, vi } from 'vitest';
import {
  createGrowthAdapter,
  createLandingPageSource,
  createTrendSignalCheck,
  toLessonDto,
  toNextTestsDto,
  toScorecardDto,
  toTrendSignalDto,
  toWinningExamplesDto,
} from './growth.js';

const TENANT = '01938f3e-0000-7000-8000-000000000001' as TenantId;
const BRAND = '01938f3e-0000-7000-8000-000000000003' as BrandId;
const MEMBER_ID = '01938f3e-0000-7000-8000-0000000000a1' as UserId;
const SCOPE = { tenantId: TENANT, userId: MEMBER_ID };
const AT = new Date('2026-12-02T03:00:00.000Z');

const signal: TrendSignal = {
  id: '01938f3e-0000-7000-8000-0000000000d2' as TrendSignalId,
  tenantId: TENANT,
  brandId: BRAND,
  sourceType: 'search_console_rising',
  topic: 'sound bath',
  topicKey: 'sound bath',
  summary: 'Search demand',
  sourceUrl: null,
  relatedOffer: null,
  relatedAudience: 'HR teams',
  status: 'new',
  state: 'rising',
  momentum: 50,
  peakMomentum: 50,
  stateChangedAt: AT,
  firstObservedOn: '2026-12-01',
  lastObservedOn: '2026-12-01',
  observationCount: 1,
  createdBy: { type: 'system', id: 'growth-trend-scan' },
  createdAt: AT,
  updatedAt: AT,
};

const evaluation = {
  outcome: 'holds' as const,
  from: '2026-11-01',
  to: '2026-11-30',
  scopeItems: 3,
  otherItems: 3,
  scopeValue: 7,
  otherValue: null,
};

const lesson: Lesson = {
  id: '01938f3e-0000-7000-8000-0000000000d3' as LessonId,
  tenantId: TENANT,
  brandId: BRAND,
  statement: 'Reels win',
  area: 'format',
  metric: 'leads_per_item',
  direction: 'higher',
  scope: { format: 'reel_script', channel: null, hookType: null, audience: null, goal: null },
  evidence: {
    itemIds: ['i1'],
    metricDeltas: [{ label: 'leads', from: 1, to: 2 }],
    reviewerComments: 1,
  },
  evidenceFrom: '2026-11-01',
  evidenceTo: '2026-11-30',
  evaluation,
  status: 'stale',
  pendingAction: 'retire',
  openApprovalId: 'approval-1',
  lastConfirmedAt: AT,
  lastCheckedAt: AT,
  lastCheck: { ...evaluation, outcome: 'does_not_hold' },
  staleReason: 'effect_gone',
  staleSince: AT,
  decidedBy: MEMBER_ID,
  decidedAt: AT,
  createdBy: { type: 'agent', id: 'chat' },
  createdAt: AT,
  updatedAt: AT,
};

describe('growth DTOs', () => {
  it('leaves absent values out and writes times as ISO', () => {
    const dto = toTrendSignalDto(signal);
    expect(dto).toMatchObject({ relatedAudience: 'HR teams', stateChangedAt: AT.toISOString() });
    expect(dto).not.toHaveProperty('sourceUrl');
    expect(dto).not.toHaveProperty('relatedOffer');
    const lessonView = toLessonDto(lesson);
    expect(lessonView).toMatchObject({
      scope: { format: 'reel_script' },
      evaluation: { outcome: 'holds', scopeValue: 7 },
      lastCheck: { outcome: 'does_not_hold' },
      staleReason: 'effect_gone',
      staleSince: AT.toISOString(),
      pendingAction: 'retire',
    });
    expect(lessonView.evaluation).not.toHaveProperty('otherValue');
    expect(lessonView.scope).not.toHaveProperty('channel');
    const fresh = toLessonDto({
      ...lesson,
      status: 'proposed',
      pendingAction: 'adopt',
      lastConfirmedAt: null,
      lastCheckedAt: null,
      lastCheck: null,
      staleReason: null,
      staleSince: null,
      decidedBy: null,
      decidedAt: null,
    });
    for (const key of ['lastConfirmedAt', 'lastCheck', 'staleReason', 'decidedBy', 'decidedAt']) {
      expect(fresh).not.toHaveProperty(key);
    }
  });

  it('maps the scorecard', () => {
    const card: GrowthScorecard = {
      generatedAt: AT,
      today: '2026-12-02',
      halfLifeWeeks: 6,
      attributionDays: 30,
      weeks: [
        {
          week: '2026-11-30',
          published: 0,
          sessions: 0,
          leads: 0,
          leadsPerPublished: null,
          firstDecisions: 0,
          firstPassRate: null,
          firstApprovals: 0,
          revisionsPerItem: null,
          medianHoursToApprove: null,
          submissions: 0,
          findingsPerSubmission: null,
        },
      ],
      topItems: [
        {
          itemId: 'i1',
          title: 't',
          format: 'caption',
          channel: 'instagram',
          hookType: null,
          goal: 'line_add',
          variantGroup: null,
          variantLabel: null,
          publishedOn: '2026-11-20',
          sessions: 10,
          keyEvents: 1,
          metaLeads: 0,
          leads: 1,
          revenue: [{ currency: 'THB', minor: 100 }],
          score: 0.8,
        },
      ],
      workingNow: [],
      stoppedWorking: {
        fatigued: [],
        fadingTrends: [
          { signalId: 's', topic: 't', state: 'faded', since: AT, lastObservedOn: '2026-11-01' },
        ],
      },
      abTests: [
        {
          variantGroup: 'g',
          window: null,
          variants: [],
          status: 'insufficient',
          winner: null,
          reason: 'single_variant',
        },
        {
          variantGroup: 'h',
          window: { from: 'a', to: 'b' },
          variants: [],
          status: 'winner',
          winner: 'a',
          reason: 'clear_winner',
        },
      ],
      itemsOnFadingTrends: [
        {
          itemId: 'i2',
          title: 'x',
          status: 'draft',
          trends: [
            { signalId: 's', topic: 't', state: 'faded', since: AT, lastObservedOn: '2026-11-01' },
          ],
        },
      ],
      quality: {
        firstDecisions: 2,
        firstPassRate: 0.5,
        firstApprovals: 1,
        revisionsPerItem: 1,
        medianHoursToApprove: 24,
        submissions: 3,
        findingsPerSubmission: 0.33,
      },
    };
    const dto = toScorecardDto(card);
    expect(dto.weeks[0]).toEqual({
      week: '2026-11-30',
      published: 0,
      sessions: 0,
      leads: 0,
      firstDecisions: 0,
      firstApprovals: 0,
      submissions: 0,
    });
    expect(dto.topItems[0]).toMatchObject({ goal: 'line_add' });
    expect(dto.topItems[0]).not.toHaveProperty('hookType');
    expect(dto.abTests[0]).not.toHaveProperty('window');
    expect(dto.abTests[1]).toMatchObject({ winner: 'a', window: { from: 'a', to: 'b' } });
    expect(dto.stoppedWorking.fadingTrends[0]?.since).toBe(AT.toISOString());
    expect(dto.itemsOnFadingTrends[0]?.trends[0]?.since).toBe(AT.toISOString());
    expect(dto.quality).toMatchObject({ firstPassRate: 0.5, medianHoursToApprove: 24 });
  });
});

describe('createGrowthAdapter', () => {
  const examples: WinningExamples = {
    status: 'ok',
    rankedBy: 'similarity_and_leads',
    note: 'n',
    generatedAt: AT,
    halfLifeWeeks: 6,
    includeComebacks: true,
    sample: {
      publishedItems: 20,
      embeddedItems: 18,
      attributedItems: 12,
      minAttributedItems: 10,
      candidates: 18,
      excludedAsStale: 0,
    },
    examples: [
      {
        itemId: '01938f3e-0000-7000-8000-0000000000e1',
        title: 't',
        hook: null,
        hookType: null,
        format: 'caption',
        channel: 'instagram',
        audience: 'b2c',
        goal: null,
        bodyExcerpt: 'b',
        bodyTruncated: true,
        publishedOn: '2026-11-20',
        similarity: 0.9,
        leads: 3,
        sessions: 40,
        decayedLeads: 2.5,
        score: 0.8,
        comeback: true,
        fatigued: [{ dimension: 'hookType', value: 'myth' }],
        fadedTrends: [{ signalId: signal.id, topic: 'rain' }],
      },
    ],
  };
  const arm = {
    value: 'question',
    items: 3,
    leadItems: 1,
    effectiveTrials: 2.5,
    alpha: 2,
    beta: 2.5,
    posteriorMean: 0.44,
    lowData: true,
    fatigued: false,
    probabilityBest: 1,
  };
  const nextTests: NextTests = {
    status: 'not_enough_data',
    note: 'n',
    generatedAt: AT,
    week: '2026-11-30',
    halfLifeWeeks: 6,
    channel: null,
    rule: { explorationShare: 0.2, lowDataTrials: 3, minTrials: 10, maturityDays: 7 },
    trials: 3,
    slots: [
      {
        slot: 1,
        format: { value: 'caption', mode: 'explore' },
        hookType: { value: 'question', mode: 'explore' },
      },
    ],
    families: {
      format: { trials: 3, effectiveTrials: 2.5, arms: [{ ...arm, value: 'caption' }] },
      hookType: { trials: 3, effectiveTrials: 2.5, arms: [arm] },
    },
  };

  it('maps winning examples and next tests, leaving absent values out', () => {
    const dto = toWinningExamplesDto(examples);
    expect(dto).toMatchObject({ generatedAt: AT.toISOString(), sample: { candidates: 18 } });
    expect(dto.examples[0]).not.toHaveProperty('hook');
    expect(dto.examples[0]).not.toHaveProperty('goal');
    expect(dto.examples[0]).toMatchObject({ comeback: true, fadedTrends: [{ topic: 'rain' }] });
    const withHook = toWinningExamplesDto({
      ...examples,
      examples: examples.examples.map((example) => ({
        ...example,
        hook: 'h',
        hookType: 'question',
        goal: 'line_add',
      })),
    });
    expect(withHook.examples[0]).toMatchObject({
      hook: 'h',
      hookType: 'question',
      goal: 'line_add',
    });
    const next = toNextTestsDto(nextTests);
    expect(next).not.toHaveProperty('channel');
    expect(next).toMatchObject({ generatedAt: AT.toISOString(), slots: [{ slot: 1 }] });
    expect(toNextTestsDto({ ...nextTests, channel: 'tiktok' }).channel).toBe('tiktok');
  });

  function service() {
    const mocks = {
      listTrends: vi.fn().mockResolvedValue(ok([signal])),
      recordSignal: vi.fn().mockResolvedValue(ok({ signal, created: true })),
      setSignalStatus: vi.fn().mockResolvedValue(ok(signal)),
      scorecard: vi.fn().mockResolvedValue(err(new AppError('NOT_FOUND', 'Brand not found'))),
      listLessons: vi.fn().mockResolvedValue(ok([lesson])),
      proposeLesson: vi.fn().mockResolvedValue(ok(lesson)),
      decideLesson: vi.fn().mockResolvedValue(ok(lesson)),
      proposeRetirement: vi.fn().mockResolvedValue(ok(lesson)),
      getSettings: vi.fn().mockResolvedValue(
        ok({
          landingPages: {
            default: null,
            line_add: null,
            booking_request: null,
            quote_request: null,
            b2b_quote: null,
            phone_call: null,
            form_lead: null,
            purchase: null,
          },
          halfLifeWeeks: 6,
          staleAfterWeeks: 8,
        }),
      ),
      updateSettings: vi.fn().mockResolvedValue(
        ok({
          landingPages: {
            default: 'https://b.example/',
            line_add: null,
            booking_request: null,
            quote_request: 'https://b.example/survey',
            b2b_quote: null,
            phone_call: null,
            form_lead: null,
            purchase: null,
          },
          halfLifeWeeks: 4,
          staleAfterWeeks: 8,
        }),
      ),
      unknownSignals: vi.fn().mockResolvedValue(['x']),
      findWinningExamples: vi.fn().mockResolvedValue(ok(examples)),
      recommendNextTests: vi.fn().mockResolvedValue(ok(nextTests)),
    };
    return { mocks, fake: mocks as unknown as GrowthService };
  }
  const ref = { tenantId: TENANT, brandId: BRAND };
  const user = { type: 'user', id: MEMBER_ID };

  it('acts as the signed-in user on every call', async () => {
    const { mocks, fake } = service();
    const job = {
      id: 'job-1',
      status: 'working',
      note: 'กำลังอ่านลิงก์ที่ชอบ',
      requestedAt: AT,
      finishedAt: null,
    };
    const learning = {
      request: vi.fn(() => Promise.resolve(ok({ ...job, note: null, status: 'queued' }))),
      state: vi
        .fn()
        .mockResolvedValueOnce(ok(null))
        .mockResolvedValue(ok({ ...job, finishedAt: AT })),
    };
    const adapter = createGrowthAdapter(fake, learning as never);
    expect(await adapter.inspirationReading(SCOPE, BRAND)).toEqual(ok(null));
    expect(await adapter.inspirationReading(SCOPE, BRAND)).toEqual(
      ok({
        jobId: 'job-1',
        status: 'working',
        note: 'กำลังอ่านลิงก์ที่ชอบ',
        requestedAt: AT.toISOString(),
        finishedAt: AT.toISOString(),
      }),
    );
    expect(await adapter.requestInspirationReading(SCOPE, BRAND)).toEqual(
      ok({ jobId: 'job-1', status: 'queued', requestedAt: AT.toISOString() }),
    );
    expect(learning.request).toHaveBeenCalledWith({ ...ref, actor: user });
    expect(await adapter.listTrends(SCOPE, BRAND, { limit: 5 })).toMatchObject({
      ok: true,
      value: [{ id: signal.id }],
    });
    expect(
      await adapter.recordSignal(SCOPE, BRAND, {
        topic: 't',
        summary: 's',
        sourceType: 'news',
        sourceUrl: 'https://n.example/',
        metricText: 'm',
        observedOn: '2026-12-01',
      }),
    ).toMatchObject({
      ok: true,
      value: { created: true, signal: { id: signal.id } },
    });
    expect(mocks.recordSignal).toHaveBeenCalledWith(
      ref,
      expect.objectContaining({ topic: 't' }),
      user,
    );
    await adapter.setSignalStatus(SCOPE, BRAND, signal.id, 'used');
    expect(mocks.setSignalStatus).toHaveBeenCalledWith(ref, signal.id, 'used', user);
    expect(await adapter.scorecard(SCOPE, BRAND, 12)).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(await adapter.listLessons(SCOPE, BRAND, { limit: 5 })).toMatchObject({
      ok: true,
      value: [{ id: lesson.id }],
    });
    await adapter.proposeLesson(SCOPE, BRAND, {
      statement: 's',
      area: 'hook',
      metric: 'leads_per_item',
      direction: 'higher',
      scope: {},
      evidence: {},
      evidenceFrom: 'a',
      evidenceTo: 'b',
    });
    expect(mocks.proposeLesson).toHaveBeenCalledWith(
      ref,
      expect.objectContaining({ statement: 's' }),
      user,
    );
    await adapter.decideLesson(SCOPE, BRAND, lesson.id, 'reject', 'note');
    expect(mocks.decideLesson).toHaveBeenCalledWith(ref, lesson.id, 'reject', MEMBER_ID, 'note');
    await adapter.proposeRetirement(SCOPE, BRAND, lesson.id);
    expect(mocks.proposeRetirement).toHaveBeenCalledWith(ref, lesson.id, user);
    expect(await adapter.getSettings(SCOPE, BRAND)).toMatchObject({
      ok: true,
      value: { halfLifeWeeks: 6 },
    });
    expect(await adapter.updateSettings(SCOPE, BRAND, { halfLifeWeeks: 4 })).toMatchObject({
      ok: true,
      value: { halfLifeWeeks: 4, landingPages: { default: 'https://b.example/' } },
    });
    expect(mocks.updateSettings).toHaveBeenCalledWith(ref, { halfLifeWeeks: 4 }, user);
    expect(await adapter.findWinningExamples(SCOPE, BRAND, { topic: 'นอน' })).toMatchObject({
      ok: true,
      value: { status: 'ok' },
    });
    expect(mocks.findWinningExamples).toHaveBeenCalledWith(ref, { topic: 'นอน' });
    expect(await adapter.recommendNextTests(SCOPE, BRAND, { slots: 5 })).toMatchObject({
      ok: true,
      value: { status: 'not_enough_data' },
    });
    expect(mocks.recommendNextTests).toHaveBeenCalledWith(ref, { slots: 5 });
  });

  it('answers the content brief check and the landing pages for tracking links', async () => {
    const { mocks, fake } = service();
    expect(await createTrendSignalCheck(fake).unknownSignals(ref, ['x'])).toEqual(['x']);
    const pages = createLandingPageSource(fake);
    expect(await pages.landingPages(ref)).toMatchObject({ default: null });
    mocks.getSettings.mockResolvedValueOnce(err(new AppError('NOT_FOUND', 'Brand not found')));
    expect(await pages.landingPages(ref)).toBeNull();
    mocks.getSettings.mockResolvedValueOnce(err(new AppError('INTERNAL', 'db down')));
    await expect(pages.landingPages(ref)).rejects.toThrow('db down');
  });
});
