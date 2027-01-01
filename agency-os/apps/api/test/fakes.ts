import { createLogger, type Logger } from '@agency-os/observability';
import { SequentialIdGenerator } from '@agency-os/testing';
import { AppError, err, ok, type TenantId, type UserId } from '@agency-os/kernel';
import { Writable } from 'node:stream';
import type { Role } from '../src/auth/permissions.js';
import { createJwtVerifier } from '../src/auth/token-verifier.js';
import { buildApp, type ApiDependencies, type ApiServer } from '../src/http/app.js';
import type {
  AccountDto,
  AnalyticsPort,
  AnomalyDto,
  ApprovalsPort,
  ApprovalView,
  AuditChainStatus,
  BrandBrainPort,
  BrandDocumentView,
  BrandView,
  ConnectionViewDto,
  ContactDto,
  ContentItemDto,
  ContentPort,
  DealDto,
  DocumentTextView,
  EvidenceDto,
  FindingDto,
  ForecastDto,
  GrowthPort,
  GrowthScorecardDto,
  GuardrailCheckDto,
  InsightPort,
  LessonDto,
  MarketingDayDto,
  MembershipView,
  MetaAdsCampaignDayDto,
  NextTestsDto,
  OnboardingPort,
  OutreachDto,
  OwnedAudienceDto,
  PageTwoReportDto,
  PersonaDto,
  PersonaLeadsDto,
  PipelinePort,
  PipelineSettingsDto,
  PlannerExportDetailDto,
  ProfileExtractionView,
  ProfileView,
  PromotionView,
  ProposalDto,
  ReadinessDto,
  ReadinessRequirementDto,
  TenantView,
  InboxQuestionDto,
  InspirationKeyDto,
  InspirationReadingDto,
  InspirationLinkDto,
  TrendSignalDto,
  UserRecord,
  WeeklySummaryDto,
  WinningExamplesDto,
} from '../src/ports.js';
import { fakeClientRead } from './client-read-fakes.js';
import { fakeLaunch, fakeResearch } from './launch-fakes.js';
import { fakeProvisioning } from './provisioning-fakes.js';
import type { BudgetStatusDto } from '../src/provisioning-port.js';
import { fakeBooking } from './booking-fakes.js';
import { fakeLocalSearch } from './local-search-fakes.js';
import { fakeReporting } from './reporting-fakes.js';
import { fakeContentMedia } from './content-media-fakes.js';
import {
  fakeContentIdeas,
  fakeContentProduction,
  fakeContentProductionHelpers,
  fakeContentWorkshop,
} from './content-production-fakes.js';
import { fakeContentPublishing } from './content-publishing-fakes.js';
import { fakeMedia } from './media-fakes.js';
import { fakeFeedback } from './feedback-fakes.js';
import { AUDIENCE, createTestIssuer, ISSUER, NOW, type TestIssuer } from './tokens.js';

export const TENANT_A = '00000000-0000-7000-8000-00000000000a' as TenantId;
export const TENANT_B = '00000000-0000-7000-8000-00000000000b' as TenantId;
export const ALICE = '00000000-0000-7000-8000-0000000000a1' as UserId;
export const DISABLED_USER = '00000000-0000-7000-8000-0000000000d1' as UserId;
export const APPROVAL_1 = '00000000-0000-7000-8000-0000000000e1';

export function pendingApproval(id = APPROVAL_1): ApprovalView {
  return {
    id,
    kind: 'content.publish',
    subject: { type: 'content_item', id: 'post-42' },
    status: 'pending',
    requestedBy: { type: 'agent', id: 'content-agent' },
    payload: { caption: 'Sound bath for your team' },
    createdAt: '2026-12-01T03:00:00.000Z',
  };
}

/** In-memory approvals: decide() works once per id, like the real module. */
export function fakeApprovals(world: { approvals: Map<string, ApprovalView> }): ApprovalsPort & {
  lastPage?: { limit: number; after?: { createdAt: Date; id: string } };
} {
  const port: ApprovalsPort & {
    lastPage?: {
      limit: number;
      after?: { createdAt: Date; id: string };
      hiddenKinds?: readonly string[];
    };
  } = {
    listPending(_scope, page) {
      port.lastPage = page;
      const items = [...world.approvals.values()].filter((a) => a.status === 'pending');
      const firstPage = items.slice(0, page.limit);
      const last = firstPage.at(-1);
      return Promise.resolve(
        items.length > page.limit && last
          ? { items: firstPage, next: { createdAt: new Date(last.createdAt), id: last.id } }
          : { items: firstPage },
      );
    },
    decide(scope, command) {
      const current = world.approvals.get(command.approvalId);
      if (!current) return Promise.resolve(err(new AppError('NOT_FOUND', 'missing')));
      if (current.status !== 'pending') {
        return Promise.resolve(err(new AppError('CONFLICT', `already ${current.status}`)));
      }
      const decided: ApprovalView = {
        ...current,
        status: command.decision === 'approve' ? 'approved' : 'rejected',
        decision: {
          by: scope.userId,
          at: '2026-12-01T04:00:00.000Z',
          ...(command.note !== undefined && { note: command.note }),
        },
      };
      world.approvals.set(command.approvalId, decided);
      return Promise.resolve(ok(decided));
    },
  };
  return port;
}

export const BRAND_1 = '00000000-0000-7000-8000-0000000000b1';
export const DOCUMENT_1 = '00000000-0000-7000-8000-0000000000c1';

export const PROMOTION_1 = '01a2b3c4-0000-7000-8000-00000000f001';

export function promotionView(): PromotionView {
  return {
    id: PROMOTION_1,
    name: 'บัตรของขวัญ',
    offer: 'บัตร 1,000 บาท ใช้ได้ทุกบริการ',
    startsOn: '2026-12-06',
    active: true,
    state: 'running',
    origin: 'found',
    sourceUrl: 'https://www.facebook.com/facultynails/posts/1',
    createdAt: '2026-12-01T03:00:00.000Z',
    updatedAt: '2026-12-01T03:00:00.000Z',
  };
}

export const brandView = (id = BRAND_1): BrandView => ({
  id,
  name: 'Sonora Sound Studio',
  businessModel: null,
  claimPacks: [],
  tools: [],
  reportChannels: [],
  createdAt: '2026-12-01T03:00:00.000Z',
});

export const documentView = (id = DOCUMENT_1): BrandDocumentView => ({
  id,
  kind: 'service_doc',
  title: 'Private Session ที่บ้าน',
  charCount: 295,
  chunkCount: 1,
  status: 'embedded',
  embeddingModel: 'voyage-4',
  embeddedAt: '2026-12-01T03:01:00.000Z',
  createdAt: '2026-12-01T03:00:00.000Z',
});

export const documentTextView = (): DocumentTextView => ({
  documentId: DOCUMENT_1,
  kind: 'service_doc',
  title: 'Private Session ที่บ้าน',
  totalChunks: 3,
  chunks: [
    { ordinal: 0, content: 'session ส่วนตัว 90 นาที' },
    { ordinal: 1, content: 'ราคา 3,500 บาท' },
  ],
  nextChunk: 2,
});

export const profileView = (version = 1): ProfileView => ({
  version,
  status: 'draft',
  createdBy: { type: 'agent', id: 'brand_brain.profile_extract' },
  createdAt: '2026-12-01T03:00:00.000Z',
  profile: {
    identity: { name: 'Sonora', positioning: 'Sound baths in Bangkok' },
    voice: {
      traits: ['อบอุ่น'],
      formality: 'friendly',
      preferredTerms: [],
      avoidTerms: ['รักษา'],
      languages: ['th'],
    },
    offers: [],
    audiences: [],
    serviceAreas: ['กรุงเทพมหานคร'],
    guardrails: { prohibitedClaims: ['รักษาโรค'], requiredDisclaimers: [] },
  },
});

export const EXTRACTION_1 = '00000000-0000-7000-8000-0000000000f1';

export const extractionView = (): ProfileExtractionView => ({
  id: EXTRACTION_1,
  status: 'pending',
  requestedBy: { type: 'user', id: ALICE },
  createdAt: '2026-12-01T03:00:00.000Z',
});

export interface BrandBrainCall {
  method: keyof BrandBrainPort;
  args: unknown[];
}

/**
 * Records every call and answers with canned data; `next` replaces the answer of the next
 * call, so a test can make the module report NOT_FOUND, CONFLICT and so on.
 */
export function fakeBrandBrain(): BrandBrainPort & {
  calls: BrandBrainCall[];
  next: { ok: false; error: AppError } | undefined;
} {
  const port = {
    calls: [] as BrandBrainCall[],
    next: undefined as { ok: false; error: AppError } | undefined,
  };
  const answer = <T>(method: keyof BrandBrainPort, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  const methods: BrandBrainPort = {
    listBrands: (...args) =>
      answer('listBrands', args, { items: [brandView()], nextAfter: BRAND_1 }),
    createBrand: (...args) => answer('createBrand', args, brandView()),
    getBrand: (...args) => answer('getBrand', args, brandView()),
    setBusinessModel: (...args) =>
      answer('setBusinessModel', args, {
        ...brandView(),
        businessModel: 'quote_project',
        claimPacks: ['financial_return'],
      }),
    setTools: (...args) => answer('setTools', args, { ...brandView(), tools: ['booking'] }),
    setReportChannels: (...args) =>
      answer('setReportChannels', args, { ...brandView(), reportChannels: ['instagram'] }),
    listPromotions: (...args) => answer('listPromotions', args, [promotionView()]),
    addPromotion: (...args) => answer('addPromotion', args, promotionView()),
    updatePromotion: (...args) =>
      answer('updatePromotion', args, { ...promotionView(), active: false, state: 'off' }),
    listDocuments: (...args) => answer('listDocuments', args, { items: [documentView()] }),
    addDocument: (...args) =>
      answer('addDocument', args, { document: documentView(), created: true }),
    eraseDocument: (...args) => answer('eraseDocument', args, undefined),
    readDocumentText: (...args) => answer('readDocumentText', args, documentTextView()),
    search: (...args) =>
      answer('search', args, [
        {
          documentId: DOCUMENT_1,
          documentTitle: 'Private Session ที่บ้าน',
          documentKind: 'service_doc',
          content: 'ราคา 3,500 บาท',
          score: 0.81,
        },
      ]),
    listProfiles: (...args) => {
      const { profile: _profile, ...summary } = profileView();
      return answer('listProfiles', args, [summary]);
    },
    saveProfileDraft: (...args) => answer('saveProfileDraft', args, profileView(2)),
    getProfile: (...args) => answer('getProfile', args, profileView()),
    getApprovedProfile: (...args) =>
      answer('getApprovedProfile', args, {
        ...profileView(),
        status: 'approved' as const,
        approval: { by: ALICE, at: '2026-12-01T04:00:00.000Z' },
      }),
    requestProfileExtraction: (...args) =>
      answer('requestProfileExtraction', args, { extraction: extractionView(), created: true }),
    getProfileExtraction: (...args) =>
      answer('getProfileExtraction', args, {
        ...extractionView(),
        status: 'succeeded' as const,
        profileVersion: 2,
        completedAt: '2026-12-01T03:02:00.000Z',
      }),
    approveProfile: (...args) =>
      answer('approveProfile', args, {
        ...profileView(),
        status: 'approved' as const,
        approval: { by: ALICE, at: '2026-12-01T04:00:00.000Z' },
      }),
  };
  return Object.assign(port, methods);
}

export interface FakeWorld {
  users: Map<string, UserRecord>;
  roles: Map<string, Role>;
  tenants: Map<string, TenantView>;
  memberships: MembershipView[];
  audit: AuditChainStatus;
  ready: boolean;
  failIdentity: boolean;
  failRoleLookup: boolean;
  approvals: Map<string, ApprovalView>;
  /** Users who are platform operators (ADR 0048). */
  operators: Set<string>;
  budgetStatus: BudgetStatusDto;
}

export function defaultWorld(): FakeWorld {
  return {
    users: new Map([
      ['idp|alice', { userId: ALICE, status: 'active' }],
      ['idp|disabled', { userId: DISABLED_USER, status: 'disabled' }],
    ]),
    roles: new Map([[`${ALICE}:${TENANT_A}`, 'strategist']]),
    tenants: new Map([
      [TENANT_A, { id: TENANT_A, slug: 'sound-healing', name: 'Sound Healing', status: 'active' }],
    ]),
    memberships: [{ tenantId: TENANT_A, tenantName: 'Sound Healing', role: 'strategist' }],
    audit: { verified: true, lastVerifiedSeq: '42' },
    ready: true,
    failIdentity: false,
    failRoleLookup: false,
    approvals: new Map([[APPROVAL_1, pendingApproval()]]),
    operators: new Set(),
    budgetStatus: {
      kind: 'budgeted',
      month: '2026-12',
      state: 'ok',
      capMicros: '20000000',
      spentMicros: '1500000',
      currency: 'USD',
      utilisation: 0.075,
    },
  };
}

interface AnalyticsCall {
  method: keyof AnalyticsPort;
  args: unknown[];
}

export const CONNECTION_1 = '01938f3e-0000-7000-8000-0000000000c1';

export function connectionDto(overrides: Partial<ConnectionViewDto> = {}): ConnectionViewDto {
  return {
    id: CONNECTION_1,
    brandId: BRAND_1,
    provider: 'search_console',
    externalAccount: 'sc-domain:example.com',
    status: 'active',
    historyStart: '2025-08-08',
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

export function marketingDayDto(): MarketingDayDto {
  return {
    date: '2026-11-01',
    searchClicks: 31,
    searchImpressions: 1200,
    sessions: 107,
    engagedSessions: 55,
    keyEvents: 2,
    revenueMinor: 350000,
    currency: 'THB',
  };
}

export function metaAdsCampaignDayDto(): MetaAdsCampaignDayDto {
  return {
    date: '2026-11-01',
    adAccount: 'act_42',
    campaignId: '120200000000001',
    campaignName: 'Sound bath — Bangkok',
    impressions: 12000,
    clicks: 340,
    spendMinor: 125050,
    currency: 'THB',
    leads: 9,
    purchases: 2,
    purchaseValueMinor: 500000,
  };
}

export const ANOMALY_1 = '01938f3e-0000-7000-8000-0000000000e1';

export function anomalyDto(overrides: Partial<AnomalyDto> = {}): AnomalyDto {
  return {
    id: ANOMALY_1,
    brandId: BRAND_1,
    metric: 'sessions',
    date: '2026-11-30',
    value: 0,
    expected: 100,
    deviationPct: -100,
    zScore: -20,
    baselineSize: 8,
    direction: 'down',
    severity: 'critical',
    status: 'open',
    detectedAt: '2026-12-01T02:00:00.000Z',
    ...overrides,
  };
}

export function weeklySummaryDto(): WeeklySummaryDto {
  return {
    week: { start: '2026-11-23', end: '2026-11-29' },
    previousWeek: { start: '2026-11-16', end: '2026-11-22' },
    averageWeeks: { start: '2026-10-26', end: '2026-11-22' },
    complete: false,
    metrics: [
      {
        metric: 'sessions',
        thisWeek: 120,
        lastWeek: 100,
        fourWeekAverage: 90,
        changeVsLastWeekPct: 20,
        changeVsAveragePct: 33.3,
      },
      { metric: 'revenue', currency: 'THB', thisWeek: 0, lastWeek: 0, fourWeekAverage: 0 },
    ],
    channels: [
      {
        channel: 'Organic Search',
        currency: 'THB',
        sessions: { thisWeek: 80, lastWeek: 60, changePct: 33.3 },
        keyEvents: { thisWeek: 2, lastWeek: 0 },
        revenueMinor: { thisWeek: 0, lastWeek: 0 },
      },
    ],
    campaigns: [
      {
        adAccount: 'act_42',
        campaignId: '120200000000001',
        campaignName: 'Sound bath — Bangkok',
        currency: 'THB',
        spendMinor: { thisWeek: 0, lastWeek: 125050, changePct: -100 },
        leads: { thisWeek: 0, lastWeek: 9, changePct: -100 },
        purchases: { thisWeek: 0, lastWeek: 2, changePct: -100 },
      },
    ],
    freshness: [
      {
        provider: 'meta_ads',
        account: 'act_42',
        status: 'active',
        syncedThrough: '2026-11-27',
        lastSyncedAt: '2026-11-28T00:00:00.000Z',
        lagging: true,
      },
    ],
  };
}

export function pageTwoReportDto(): PageTwoReportDto {
  return {
    window: { start: '2026-11-01', end: '2026-11-28' },
    targetPosition: 5,
    items: [
      {
        query: 'ติดโซล่าเซลล์ ลำปาง',
        page: 'https://je.co.th/areas/lampang/',
        clicks: 2,
        impressions: 400,
        ctr: 0.005,
        position: 13.2,
        potentialClicks: 26,
      },
    ],
  };
}

/** A scripted analytics port that records its calls; `next` fails the next call once. */
export function fakeAnalytics(): AnalyticsPort & {
  calls: AnalyticsCall[];
  next: { ok: false; error: AppError } | undefined;
  /** The page-two report the next call returns once (default: {@link pageTwoReportDto}). */
  nextPageTwo: PageTwoReportDto | undefined;
} {
  const port = {
    calls: [] as AnalyticsCall[],
    next: undefined as { ok: false; error: AppError } | undefined,
    nextPageTwo: undefined as PageTwoReportDto | undefined,
  };
  const answer = <T>(method: keyof AnalyticsPort, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  const methods: AnalyticsPort = {
    listConnections: (...args) => answer('listConnections', args, [connectionDto()]),
    addConnection: (...args) => answer('addConnection', args, connectionDto()),
    setConnectionStatus: (...args) =>
      answer('setConnectionStatus', args, connectionDto({ status: 'paused' })),
    marketingDaily: (...args) => answer('marketingDaily', args, [marketingDayDto()]),
    metaAdsDaily: (...args) => answer('metaAdsDaily', args, [metaAdsCampaignDayDto()]),
    weeklySummary: (...args) => answer('weeklySummary', args, weeklySummaryDto()),
    listAnomalies: (...args) =>
      answer('listAnomalies', args, { items: [anomalyDto()], nextAfter: ANOMALY_1 }),
    acknowledgeAnomaly: (...args) =>
      answer(
        'acknowledgeAnomaly',
        args,
        anomalyDto({
          status: 'acknowledged',
          acknowledgedBy: ALICE,
          acknowledgedAt: '2026-12-01T03:00:00.000Z',
        }),
      ),
    pageTwoKeywords: (...args) => {
      const report = port.nextPageTwo ?? pageTwoReportDto();
      port.nextPageTwo = undefined;
      return answer('pageTwoKeywords', args, report);
    },
  };
  return Object.assign(port, methods);
}

export function requirementDto(
  overrides: Partial<ReadinessRequirementDto> = {},
): ReadinessRequirementDto {
  return {
    key: 'media.approved_budget',
    engine: 'media',
    label: 'งบโฆษณาที่ลูกค้าอนุมัติ',
    howToObtain: 'ลูกค้ายืนยันงบรายเดือนเป็นลายลักษณ์อักษร',
    level: 'blocker',
    source: 'manual',
    status: 'requested',
    owner: 'client',
    note: 'ถามทาง LINE แล้ว',
    updatedAt: '2026-12-02T03:00:00.000Z',
    ...overrides,
  };
}

export function readinessDto(): ReadinessDto {
  return {
    businessModel: 'quote_project',
    claimPacks: ['financial_return'],
    engineOrder: ['media'],
    score: 42,
    engines: [
      {
        engine: 'media',
        label: 'โฆษณา (Media)',
        ready: false,
        score: 0,
        openBlockers: ['media.approved_budget'],
      },
    ],
    requirements: [
      requirementDto(),
      {
        key: 'reporting.ga4',
        engine: 'reporting',
        label: 'Google Analytics 4 (เชื่อมและดึงข้อมูลแล้ว)',
        howToObtain: 'ลูกค้าเพิ่ม service account เป็น Viewer ใน GA4 แล้วเชื่อมในหน้าเชื่อมข้อมูล',
        level: 'blocker',
        source: 'auto',
        status: 'verified',
        owner: 'client',
        note: 'เชื่อมแล้ว มีข้อมูลถึง 2026-11-28',
      },
    ],
  };
}

interface OnboardingCall {
  method: keyof OnboardingPort;
  args: unknown[];
}

/** A scripted onboarding port that records its calls; `next` fails the next call once. */
export function fakeOnboarding(): OnboardingPort & {
  calls: OnboardingCall[];
  next: { ok: false; error: AppError } | undefined;
} {
  const port = {
    calls: [] as OnboardingCall[],
    next: undefined as { ok: false; error: AppError } | undefined,
  };
  const answer = <T>(method: keyof OnboardingPort, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  const methods: OnboardingPort = {
    getReadiness: (...args) => answer('getReadiness', args, readinessDto()),
    setRequirementStatus: (...args) =>
      answer('setRequirementStatus', args, requirementDto({ status: 'verified' })),
  };
  return Object.assign(port, methods);
}

export const ACCOUNT_1 = '00000000-0000-7000-8000-0000000000f1';
export const CONTACT_1 = '00000000-0000-7000-8000-0000000000f2';
export const DEAL_1 = '00000000-0000-7000-8000-0000000000f3';
export const DRAFT_1 = '00000000-0000-7000-8000-0000000000f4';
export const PROPOSAL_1 = '00000000-0000-7000-8000-0000000000f5';
const AT = '2026-12-02T03:00:00.000Z';

export const settingsDto = (): PipelineSettingsDto => ({
  configured: true,
  icp: {
    industries: ['Technology'],
    sizeBands: ['201_500'],
    regions: ['Bangkok'],
    roles: ['HR Director'],
    notes: 'มีโปรแกรม wellbeing',
  },
  stageProbabilities: { lead: 10, contacted: 20, proposal_sent: 50, negotiating: 70 },
});

export const accountDto = (): AccountDto => ({
  id: ACCOUNT_1,
  name: 'Siam Tech Co., Ltd.',
  website: 'https://siamtech.example/',
  status: 'prospect',
  source: 'public_website',
  createdAt: AT,
  updatedAt: AT,
});

export const contactDto = (): ContactDto => ({
  id: CONTACT_1,
  accountId: ACCOUNT_1,
  fullName: 'คุณสมหญิง ใจดี',
  role: 'HR Director',
  email: 'somying@siamtech.example',
  source: 'event',
  optedOut: false,
  createdAt: AT,
});

export const dealDto = (): DealDto => ({
  id: DEAL_1,
  accountId: ACCOUNT_1,
  title: 'Wellbeing workshop',
  valueMinor: 12_000_000,
  currency: 'THB',
  stage: 'lead',
  stageChangedAt: AT,
  createdAt: AT,
  updatedAt: AT,
});

export const forecastDto = (): ForecastDto => ({
  asOf: '2026-12-02',
  currencies: [
    {
      currency: 'THB',
      months: [{ month: '2027-01', weightedMinor: 1_200_000, openMinor: 12_000_000, dealCount: 1 }],
      unscheduled: { weightedMinor: 0, openMinor: 0, dealCount: 0 },
      weightedTotalMinor: 1_200_000,
      openTotalMinor: 12_000_000,
      wonToDateMinor: 0,
      wonCount: 0,
    },
  ],
});

export const outreachDto = (): OutreachDto => ({
  id: DRAFT_1,
  accountId: ACCOUNT_1,
  contactId: CONTACT_1,
  channel: 'email',
  subject: 'Sound bath สำหรับทีม',
  body: 'เรียน คุณสมหญิง',
  status: 'draft',
  createdBy: { type: 'user', id: ALICE },
  createdAt: AT,
  updatedAt: AT,
});

export const proposalDto = (): ProposalDto => ({
  id: PROPOSAL_1,
  dealId: DEAL_1,
  title: 'Sound bath workshop',
  currency: 'THB',
  lines: [
    { description: 'Workshop', quantity: 2, unitPriceMinor: 2_500_000, lineTotalMinor: 5_000_000 },
  ],
  subtotalMinor: 5_000_000,
  discountMinor: 0,
  vatRateBp: 700,
  vatMinor: 350_000,
  totalMinor: 5_350_000,
  validUntil: '2026-12-31',
  bodyMarkdown: '# ข้อเสนอ',
  status: 'draft',
  createdBy: { type: 'user', id: ALICE },
  createdAt: AT,
  updatedAt: AT,
});

interface PipelineCall {
  method: keyof PipelinePort;
  args: unknown[];
}

/** A scripted pipeline port that records its calls; `next` fails the next call once. */
export function fakePipeline(): PipelinePort & {
  calls: PipelineCall[];
  next: { ok: false; error: AppError } | undefined;
} {
  const port = {
    calls: [] as PipelineCall[],
    next: undefined as { ok: false; error: AppError } | undefined,
  };
  const answer =
    <T>(method: keyof PipelinePort, value: () => T) =>
    (...args: unknown[]) => {
      port.calls.push({ method, args });
      const failure = port.next;
      port.next = undefined;
      return Promise.resolve(failure ?? ok(value()));
    };
  const page =
    <T>(item: () => T) =>
    () => ({ items: [item()] });
  const methods: PipelinePort = {
    getSettings: answer('getSettings', settingsDto),
    saveSettings: answer('saveSettings', settingsDto),
    listAccounts: answer('listAccounts', page(accountDto)),
    createAccount: answer('createAccount', accountDto),
    getAccount: answer('getAccount', accountDto),
    updateAccount: answer('updateAccount', accountDto),
    listContacts: answer('listContacts', () => [contactDto()]),
    addContact: answer('addContact', contactDto),
    optOutContact: answer('optOutContact', () => ({
      ...contactDto(),
      optedOut: true,
      optedOutAt: AT,
    })),
    listDeals: answer('listDeals', () => ({ items: [dealDto()], nextAfter: DEAL_1 })),
    createDeal: answer('createDeal', dealDto),
    getDeal: answer('getDeal', dealDto),
    updateDeal: answer('updateDeal', dealDto),
    moveDealStage: answer('moveDealStage', () => ({ ...dealDto(), stage: 'contacted' as const })),
    forecast: answer('forecast', forecastDto),
    listOutreach: answer('listOutreach', page(outreachDto)),
    draftOutreach: answer('draftOutreach', outreachDto),
    getOutreach: answer('getOutreach', outreachDto),
    submitOutreach: answer('submitOutreach', outreachDto),
    decideOutreach: answer('decideOutreach', outreachDto),
    markOutreachSent: answer('markOutreachSent', outreachDto),
    listProposals: answer('listProposals', page(proposalDto)),
    draftProposal: answer('draftProposal', proposalDto),
    getProposal: answer('getProposal', proposalDto),
    submitProposal: answer('submitProposal', proposalDto),
    decideProposal: answer('decideProposal', proposalDto),
    markProposalSent: answer('markProposalSent', proposalDto),
    recordProposalOutcome: answer('recordProposalOutcome', proposalDto),
  };
  return Object.assign(port, methods);
}

export const BRAND_ID = '00000000-0000-7000-8000-0000000000b1';
export const ITEM_1 = '00000000-0000-7000-8000-0000000000c1';

export function guardrailCheckDto(): GuardrailCheckDto {
  return {
    profileVersion: 2,
    checkedAt: '2026-12-02T03:00:00.000Z',
    findings: [
      { kind: 'avoid_term', term: 'รักษา', field: 'body', start: 0, end: 5 },
      { kind: 'avoid_term', term: 'รักษา', field: 'hashtags', index: 0, start: 0, end: 5 },
    ],
    missingDisclaimers: ['ไม่ใช่การรักษาทางการแพทย์'],
    truncated: false,
  };
}

/** A content item as the API returns it (in review, with guardrail findings). */
export function contentItemDto(overrides: Partial<ContentItemDto> = {}): ContentItemDto {
  return {
    id: ITEM_1,
    brandId: BRAND_ID,
    format: 'caption',
    channel: 'instagram',
    audience: 'b2c',
    language: 'th',
    title: 'Sound bath วันอาทิตย์',
    body: 'ผ่อนคลายกับเสียงชามร้อง',
    hashtags: ['soundbath'],
    mediaLinks: [],
    status: 'in_review',
    guardrailCheck: guardrailCheckDto(),
    review: {
      approvalId: APPROVAL_1,
      submittedAt: '2026-12-02T03:00:00.000Z',
      submittedBy: { type: 'user', id: ALICE },
    },
    allowedActions: ['approve', 'request_changes'],
    trendSignalIds: [],
    campaign: 'ct-0000000000c1',
    createdBy: { type: 'user', id: ALICE },
    createdAt: '2026-12-02T02:00:00.000Z',
    updatedAt: '2026-12-02T03:00:00.000Z',
    ...overrides,
  };
}

interface ContentCall {
  method: keyof ContentPort;
  args: unknown[];
}

/** A scripted content port that records its calls; `next` fails the next call once. */
export function fakeContent(): ContentPort & {
  calls: ContentCall[];
  next: { ok: false; error: AppError } | undefined;
} {
  const port = {
    calls: [] as ContentCall[],
    next: undefined as { ok: false; error: AppError } | undefined,
  };
  const answer = <T>(method: keyof ContentPort, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  const methods: ContentPort = {
    listItems: (...args) =>
      answer('listItems', args, { items: [contentItemDto()], nextBefore: ITEM_1 }),
    createItem: (...args) =>
      answer('createItem', args, contentItemDto({ status: 'draft', allowedActions: ['submit'] })),
    getItem: (...args) =>
      answer('getItem', args, {
        ...contentItemDto({ status: 'published', liveUrl: 'https://instagram.com/p/1' }),
        metrics: {
          reach: 1200,
          engagements: 80,
          linkClicks: 9,
          bookings: 1,
          saves: 12,
          shares: 3,
          source: 'platform' as const,
          collectedAt: '2026-12-03T02:00:00.000Z',
          recordedAt: '2026-12-03T03:00:00.000Z',
          recordedBy: { type: 'user', id: ALICE },
        },
      }),
    reviewRounds: (...args) =>
      answer('reviewRounds', args, [
        {
          round: 1,
          outcome: 'changes_requested' as const,
          decidedAt: '2026-12-03T03:00:00.000Z',
          side: 'client' as const,
          comment: 'ขอราคา 750 เหมือนเดิม',
          shown: { body: 'เจล 790 บาท', hashtags: ['เล็บเจล'], files: [] },
        },
      ]),
    updateItem: (...args) => answer('updateItem', args, contentItemDto({ status: 'draft' })),
    checkGuardrails: (...args) => answer('checkGuardrails', args, guardrailCheckDto()),
    act: (...args) => answer('act', args, contentItemDto()),
    passToClient: (...args) =>
      answer('passToClient', args, contentItemDto({ status: 'client_review' })),
    decide: (...args) => answer('decide', args, contentItemDto({ status: 'approved' })),
    schedule: (...args) => answer('schedule', args, contentItemDto({ status: 'scheduled' })),
    publish: (...args) => answer('publish', args, contentItemDto({ status: 'published' })),
    calendar: (...args) =>
      answer('calendar', args, {
        period: 'week' as const,
        from: '2026-11-30',
        to: '2026-12-07',
        items: [contentItemDto({ plannedAt: '2026-12-04T12:00:00.000Z' })],
      }),
    recordMetrics: (...args) =>
      answer('recordMetrics', args, {
        reach: 1200,
        engagements: 80,
        linkClicks: 9,
        bookings: 1,
        saves: 0,
        shares: 0,
        source: 'manual' as const,
        collectedAt: null,
        recordedAt: '2026-12-03T03:00:00.000Z',
        recordedBy: { type: 'user' as const, id: ALICE },
      }),
    metricsSummary: (...args) =>
      answer('metricsSummary', args, [
        {
          format: 'caption' as const,
          channel: 'instagram' as const,
          published: 2,
          measured: 1,
          reach: 1200,
          engagements: 80,
          linkClicks: 9,
          bookings: 1,
          saves: 40,
          shares: 5,
        },
      ]),
  };
  return Object.assign(port, methods);
}

export const SIGNAL_1 = '00000000-0000-7000-8000-0000000000d2';
export const LESSON_1 = '00000000-0000-7000-8000-0000000000d3';

export const LINK_1 = '00000000-0000-7000-8000-0000000000d4';
export const KEY_1 = '00000000-0000-7000-8000-0000000000d5';
export const INBOX_KEY = `ik_${'A'.repeat(43)}`;

export function readingDto(overrides: Partial<InspirationReadingDto> = {}): InspirationReadingDto {
  return {
    jobId: '00000000-0000-7000-8000-0000000000d6',
    status: 'queued',
    requestedAt: '2026-12-02T03:00:00.000Z',
    ...overrides,
  };
}

export function inspirationKeyDto(overrides: Partial<InspirationKeyDto> = {}): InspirationKeyDto {
  return {
    id: KEY_1,
    brandId: BRAND_ID,
    label: 'Grok Bot ของแกม',
    answersQuestions: false,
    createdAt: '2026-12-02T03:00:00.000Z',
    ...overrides,
  };
}

export const QUESTION_1 = '00000000-0000-7000-8000-0000000000d7';

export function inboxQuestionDto(overrides: Partial<InboxQuestionDto> = {}): InboxQuestionDto {
  return {
    id: QUESTION_1,
    brandId: BRAND_ID,
    question: 'เดือนนี้อยากเน้นเล็บทรงไหน',
    status: 'open',
    askedBy: { type: 'user', id: ALICE },
    askedAt: '2027-01-02T03:00:00.000Z',
    ...overrides,
  };
}

export function inspirationDto(overrides: Partial<InspirationLinkDto> = {}): InspirationLinkDto {
  return {
    id: LINK_1,
    brandId: BRAND_ID,
    url: 'https://www.instagram.com/p/AAA/',
    host: 'www.instagram.com',
    platform: 'instagram',
    note: 'ชอบโทนสี',
    status: 'new',
    addedVia: 'page',
    addedBy: { type: 'user', id: ALICE },
    createdAt: '2026-12-02T03:00:00.000Z',
    updatedAt: '2026-12-02T03:00:00.000Z',
    ...overrides,
  };
}

export function trendSignalDto(overrides: Partial<TrendSignalDto> = {}): TrendSignalDto {
  return {
    id: SIGNAL_1,
    brandId: BRAND_ID,
    sourceType: 'youtube',
    topic: 'Sound bath ช่วงปีใหม่',
    summary: 'คลิปซาวด์บาธยอดวิวสูงขึ้น',
    sourceUrl: 'https://www.youtube.com/results?search_query=sound+bath',
    relatedOffer: 'Sound bath at home',
    status: 'new',
    state: 'rising',
    momentum: 47,
    peakMomentum: 47,
    stateChangedAt: '2026-12-02T03:00:00.000Z',
    firstObservedOn: '2026-12-02',
    lastObservedOn: '2026-12-02',
    observationCount: 1,
    createdBy: { type: 'user', id: ALICE },
    createdAt: '2026-12-02T03:00:00.000Z',
    updatedAt: '2026-12-02T03:00:00.000Z',
    ...overrides,
  };
}

export function lessonDto(overrides: Partial<LessonDto> = {}): LessonDto {
  return {
    id: LESSON_1,
    brandId: BRAND_ID,
    statement: 'Reels ที่เปิดด้วยคำถามได้ลีดมากกว่า',
    area: 'hook',
    metric: 'leads_per_item',
    direction: 'higher',
    scope: { format: 'reel_script' },
    evidence: { itemIds: [], metricDeltas: [], reviewerComments: 0 },
    evidenceFrom: '2026-11-01',
    evidenceTo: '2026-11-30',
    evaluation: {
      outcome: 'holds',
      from: '2026-11-01',
      to: '2026-11-30',
      scopeItems: 3,
      otherItems: 3,
      scopeValue: 7,
      otherValue: 1.7,
    },
    status: 'proposed',
    pendingAction: 'adopt',
    openApprovalId: APPROVAL_1,
    createdBy: { type: 'user', id: ALICE },
    createdAt: '2026-12-02T03:00:00.000Z',
    updatedAt: '2026-12-02T03:00:00.000Z',
    ...overrides,
  };
}

export function scorecardDto(): GrowthScorecardDto {
  return {
    generatedAt: '2026-12-02T03:00:00.000Z',
    today: '2026-12-02',
    halfLifeWeeks: 6,
    attributionDays: 30,
    weeks: [
      {
        week: '2026-11-30',
        published: 1,
        sessions: 200,
        leads: 7,
        leadsPerPublished: 7,
        firstDecisions: 1,
        firstPassRate: 1,
        firstApprovals: 1,
        submissions: 1,
      },
    ],
    topItems: [],
    workingNow: [],
    stoppedWorking: { fatigued: [], fadingTrends: [] },
    abTests: [],
    itemsOnFadingTrends: [],
    quality: { firstDecisions: 1, firstPassRate: 1, firstApprovals: 1, submissions: 1 },
  };
}

export function winningExamplesDto(): WinningExamplesDto {
  return {
    status: 'ok',
    rankedBy: 'similarity_and_leads',
    note: '3 examples from 12 items closest in topic.',
    generatedAt: '2026-12-02T03:00:00.000Z',
    halfLifeWeeks: 6,
    includeComebacks: false,
    sample: {
      publishedItems: 30,
      embeddedItems: 30,
      attributedItems: 14,
      minAttributedItems: 10,
      candidates: 12,
      excludedAsStale: 1,
    },
    examples: [
      {
        itemId: '0193a000-0000-7000-8000-0000000000e1',
        title: 'นอนไม่หลับ ลองซาวด์บาธ',
        hook: 'คืนนี้นอนหลับได้ไหม?',
        hookType: 'question',
        format: 'reel_script',
        channel: 'tiktok',
        audience: 'b2c',
        goal: 'line_add',
        bodyExcerpt: 'ฉากแรก: ...',
        bodyTruncated: false,
        publishedOn: '2026-11-20',
        similarity: 0.91,
        leads: 7,
        sessions: 120,
        decayedLeads: 6.1,
        score: 0.93,
        comeback: false,
        fatigued: [],
        fadedTrends: [],
      },
    ],
  };
}

export function nextTestsDto(): NextTestsDto {
  const arm = (value: string, probabilityBest: number) => ({
    value,
    items: 4,
    leadItems: 2,
    effectiveTrials: 3.5,
    alpha: 2.9,
    beta: 2.6,
    posteriorMean: 0.53,
    probabilityBest,
    lowData: false,
    fatigued: false,
  });
  return {
    status: 'ok',
    note: 'Suggestions for 5 slots from 16 published items.',
    generatedAt: '2026-12-02T03:00:00.000Z',
    week: '2026-11-30',
    halfLifeWeeks: 6,
    rule: { explorationShare: 0.2, lowDataTrials: 3, minTrials: 10, maturityDays: 7 },
    trials: 16,
    slots: [
      {
        slot: 1,
        format: { value: 'reel_script', mode: 'exploit' },
        hookType: { value: 'question', mode: 'exploit' },
      },
      {
        slot: 2,
        format: { value: 'story', mode: 'explore' },
        hookType: { value: 'myth', mode: 'explore' },
      },
    ],
    families: {
      format: {
        trials: 16,
        effectiveTrials: 12.4,
        arms: [arm('reel_script', 0.7), arm('story', 0.3)],
      },
      hookType: {
        trials: 16,
        effectiveTrials: 12.4,
        arms: [arm('question', 0.8), arm('myth', 0.2)],
      },
    },
  };
}

interface GrowthCall {
  method: keyof GrowthPort;
  args: unknown[];
}

/** A scripted growth port that records its calls; `next` fails the next call once. */
export function fakeGrowth(): GrowthPort & {
  calls: GrowthCall[];
  next: { ok: false; error: AppError } | undefined;
  created: boolean;
} {
  const port = {
    calls: [] as GrowthCall[],
    next: undefined as { ok: false; error: AppError } | undefined,
    created: true,
  };
  const answer = <T>(method: keyof GrowthPort, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  const settings = {
    landingPages: {
      default: 'https://brand.example/',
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
  };
  const methods: GrowthPort = {
    listTrends: (...args) => answer('listTrends', args, [trendSignalDto()]),
    recordSignal: (...args) =>
      answer('recordSignal', args, { signal: trendSignalDto(), created: port.created }),
    setSignalStatus: (...args) =>
      answer('setSignalStatus', args, trendSignalDto({ status: 'dismissed' })),
    listInspiration: (...args) => answer('listInspiration', args, [inspirationDto()]),
    addInspiration: (...args) =>
      answer('addInspiration', args, {
        added: [inspirationDto()],
        duplicates: [],
        restored: [],
        rejected: [],
      }),
    inspirationReading: (...args) => answer('inspirationReading', args, readingDto()),
    requestInspirationReading: (...args) => answer('requestInspirationReading', args, readingDto()),
    listInspirationKeys: (...args) => answer('listInspirationKeys', args, [inspirationKeyDto()]),
    createInspirationKey: (...args) =>
      answer('createInspirationKey', args, { key: inspirationKeyDto(), secret: INBOX_KEY }),
    revokeInspirationKey: (...args) => answer('revokeInspirationKey', args, undefined),
    addFromInspirationKey: (...args) =>
      answer('addFromInspirationKey', args, {
        added: 2,
        duplicates: 1,
        restored: 0,
        rejected: [{ input: 'x', reason: 'invalid' }],
      }),
    listInboxQuestions: (...args) => answer('listInboxQuestions', args, [inboxQuestionDto()]),
    askInboxQuestion: (...args) => answer('askInboxQuestion', args, inboxQuestionDto()),
    withdrawInboxQuestion: (...args) =>
      answer('withdrawInboxQuestion', args, inboxQuestionDto({ status: 'withdrawn' })),
    questionsForKey: (...args) => answer('questionsForKey', args, [inboxQuestionDto()]),
    answerFromKey: (...args) =>
      answer('answerFromKey', args, inboxQuestionDto({ status: 'answered', answer: 'x' })),
    learnInspiration: (...args) =>
      answer(
        'learnInspiration',
        args,
        inspirationDto({
          status: 'learned',
          learnedSummary: 'รีลเล็บมินิมอล',
          learnedTakeaway: 'ใช้โทนนู้ด',
        }),
      ),
    setInspirationStatus: (...args) =>
      answer('setInspirationStatus', args, inspirationDto({ status: 'dismissed' })),
    scorecard: (...args) => answer('scorecard', args, scorecardDto()),
    listLessons: (...args) => answer('listLessons', args, [lessonDto()]),
    proposeLesson: (...args) => answer('proposeLesson', args, lessonDto()),
    decideLesson: (...args) =>
      answer(
        'decideLesson',
        args,
        lessonDto({ status: 'approved', lastConfirmedAt: '2026-12-02T04:00:00.000Z' }),
      ),
    proposeRetirement: (...args) =>
      answer('proposeRetirement', args, lessonDto({ status: 'approved', pendingAction: 'retire' })),
    getSettings: (...args) => answer('getSettings', args, settings),
    updateSettings: (...args) => answer('updateSettings', args, settings),
    findWinningExamples: (...args) => answer('findWinningExamples', args, winningExamplesDto()),
    recommendNextTests: (...args) => answer('recommendNextTests', args, nextTestsDto()),
  };
  return Object.assign(port, methods);
}

export const EVIDENCE_1 = '00000000-0000-7000-8000-0000000000e1';
export const FINDING_1 = '00000000-0000-7000-8000-0000000000e2';
export const PERSONA_1 = '00000000-0000-7000-8000-0000000000e3';

export function plannerExportDto(
  overrides: Partial<PlannerExportDetailDto> = {},
): PlannerExportDetailDto {
  return {
    id: EVIDENCE_1,
    brandId: BRAND_ID,
    label: 'Seed keywords',
    exportedOn: '2026-12-01',
    periodFrom: '2025-12-01',
    periodTo: '2026-11-30',
    locations: 'Thailand',
    language: 'Thai',
    rowCount: 1,
    status: 'pending_approval',
    openApprovalId: EVIDENCE_1,
    requestedBy: { type: 'user', id: 'user-1' },
    createdAt: '2026-12-02T04:00:00.000Z',
    updatedAt: '2026-12-02T04:00:00.000Z',
    rows: [{ query: 'sound bath', shown: '1K – 10K', min: 1_000, max: 10_000 }],
    ...overrides,
  };
}

export function evidenceDto(overrides: Partial<EvidenceDto> = {}): EvidenceDto {
  return {
    id: EVIDENCE_1,
    brandId: BRAND_ID,
    sourceType: 'pantip',
    method: 'chat_web',
    sourceUrl: 'https://pantip.com/topic/42424242',
    excerpt: 'คนถามว่าซาวด์บาธที่บ้านปลอดภัยไหม',
    redactedItems: 0,
    observedOn: '2026-12-01',
    recordedBy: { type: 'user', id: ALICE },
    createdAt: '2026-12-02T03:00:00.000Z',
    ...overrides,
  };
}

export function findingDto(overrides: Partial<FindingDto> = {}): FindingDto {
  return {
    id: FINDING_1,
    brandId: BRAND_ID,
    kind: 'objection',
    audience: 'b2c',
    statement: 'กังวลเรื่องความปลอดภัยเมื่อมีคนมาที่บ้าน',
    evidenceIds: [EVIDENCE_1],
    strength: { evidence: 1, sourceTypes: 1, newestObservedOn: '2026-12-01', label: 'weak' },
    createdBy: { type: 'user', id: ALICE },
    createdAt: '2026-12-02T03:00:00.000Z',
    ...overrides,
  };
}

export function personaDto(overrides: Partial<PersonaDto> = {}): PersonaDto {
  return {
    id: PERSONA_1,
    brandId: BRAND_ID,
    name: 'คนทำงานที่อยากพักผ่อนที่บ้าน',
    audience: 'b2c',
    description: 'ทำงานหนัก อยากพักผ่อนอย่างลึก',
    leadGoal: 'booking_request',
    cta: 'จองเซสชันที่บ้าน',
    findingIds: [FINDING_1],
    status: 'draft',
    strength: { evidence: 1, sourceTypes: 1, newestObservedOn: '2026-12-01', label: 'weak' },
    freshUntil: '2027-01-26',
    findings: [findingDto()],
    createdBy: { type: 'user', id: ALICE },
    createdAt: '2026-12-02T03:00:00.000Z',
    updatedAt: '2026-12-02T03:00:00.000Z',
    ...overrides,
  };
}

export function ownedAudienceDto(): OwnedAudienceDto {
  return {
    from: '2026-09-04',
    to: '2026-12-02',
    searchConsole: {
      totalQueries: 1,
      droppedForPersonalData: 0,
      topQueries: [
        { query: 'sound bath ราคา', impressions: 300, clicks: 20, mentionsHealthCondition: false },
      ],
      intents: [{ theme: 'price', queries: 1, impressions: 300, clicks: 20 }],
      tokens: [],
    },
    ga4: {
      channels: [{ value: 'Organic Search', sessions: 10, keyEvents: 1 }],
      devices: [],
      landingPages: [],
    },
    metaAds: { campaigns: [] },
    booking: {
      available: true,
      total: 5,
      services: [{ label: 'Sound bath at home', count: 5 }],
      areas: [{ label: 'other', count: 5 }],
      repeat: { identifiedCustomers: 4, repeatCustomers: 1, rate: 0.25 },
    },
    b2bIcp: { industries: ['Tech'], sizeBands: ['51_200'], regions: ['Bangkok'], roles: ['HR'] },
  };
}

export function personaLeadsDto(): PersonaLeadsDto {
  return {
    from: '2026-09-04',
    to: '2026-12-02',
    attributionDays: 30,
    personas: [
      {
        personaId: PERSONA_1,
        name: 'คนทำงานที่อยากพักผ่อนที่บ้าน',
        status: 'confirmed',
        items: 2,
        sessions: 40,
        keyEvents: 3,
        metaLeads: 2,
        leads: 5,
      },
    ],
  };
}

interface InsightCall {
  method: keyof InsightPort;
  args: unknown[];
}

/** A scripted insight port that records its calls; `next` fails the next call once. */
export function fakeInsight(): InsightPort & {
  calls: InsightCall[];
  next: { ok: false; error: AppError } | undefined;
} {
  const port = {
    calls: [] as InsightCall[],
    next: undefined as { ok: false; error: AppError } | undefined,
  };
  const answer = <T>(method: keyof InsightPort, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  const methods: InsightPort = {
    listEvidence: (...args) => answer('listEvidence', args, [evidenceDto()]),
    recordEvidence: (...args) => answer('recordEvidence', args, evidenceDto()),
    listFindings: (...args) => answer('listFindings', args, [findingDto()]),
    proposeFinding: (...args) => answer('proposeFinding', args, findingDto()),
    addFindingEvidence: (...args) => answer('addFindingEvidence', args, findingDto()),
    listPersonas: (...args) => answer('listPersonas', args, [personaDto()]),
    getPersona: (...args) => answer('getPersona', args, personaDto()),
    proposePersona: (...args) => answer('proposePersona', args, personaDto()),
    submitPersona: (...args) =>
      answer(
        'submitPersona',
        args,
        personaDto({ status: 'pending_confirmation', openApprovalId: EVIDENCE_1 }),
      ),
    decidePersona: (...args) =>
      answer(
        'decidePersona',
        args,
        personaDto({ status: 'confirmed', lastConfirmedAt: '2026-12-02T04:00:00.000Z' }),
      ),
    retirePersona: (...args) =>
      answer(
        'retirePersona',
        args,
        personaDto({ status: 'retired', retiredAt: '2026-12-02T04:00:00.000Z' }),
      ),
    ownedAudience: (...args) => answer('ownedAudience', args, ownedAudienceDto()),
    personaLeads: (...args) => answer('personaLeads', args, personaLeadsDto()),
    recordPlannerExport: (...args) => answer('recordPlannerExport', args, plannerExportDto()),
    listPlannerExports: (...args) => {
      const { rows: _rows, ...summary } = plannerExportDto();
      return answer('listPlannerExports', args, [summary]);
    },
    getPlannerExport: (...args) => answer('getPlannerExport', args, plannerExportDto()),
    decidePlannerExport: (...args) => {
      const { openApprovalId: _open, ...pending } = plannerExportDto();
      return answer('decidePlannerExport', args, {
        ...pending,
        status: 'approved' as const,
        evidenceId: EVIDENCE_1,
        decidedBy: EVIDENCE_1,
        decidedAt: '2026-12-02T04:00:00.000Z',
      });
    },
  };
  return Object.assign(port, methods);
}

export interface TestApi {
  app: ApiServer;
  analyticsPort: ReturnType<typeof fakeAnalytics>;
  onboardingPort: ReturnType<typeof fakeOnboarding>;
  pipelinePort: ReturnType<typeof fakePipeline>;
  bookingPort: ReturnType<typeof fakeBooking>;
  contentPort: ReturnType<typeof fakeContent>;
  contentMediaPort: ReturnType<typeof fakeContentMedia>;
  contentProductionPort: ReturnType<typeof fakeContentProduction>;
  contentProductionHelpersPort: ReturnType<typeof fakeContentProductionHelpers>;
  contentIdeasPort: ReturnType<typeof fakeContentIdeas>;
  contentWorkshopPort: ReturnType<typeof fakeContentWorkshop>;
  contentPublishingPort: ReturnType<typeof fakeContentPublishing>;
  mediaPort: ReturnType<typeof fakeMedia>;
  feedbackPort: ReturnType<typeof fakeFeedback>;
  growthPort: ReturnType<typeof fakeGrowth>;
  insightPort: ReturnType<typeof fakeInsight>;
  clientReadPort: ReturnType<typeof fakeClientRead>;
  launchPort: ReturnType<typeof fakeLaunch>;
  researchPort: ReturnType<typeof fakeResearch>;
  localSearchPort: ReturnType<typeof fakeLocalSearch>;
  reportingPort: ReturnType<typeof fakeReporting>;
  approvalsPort: ReturnType<typeof fakeApprovals>;
  brandBrainPort: ReturnType<typeof fakeBrandBrain>;
  provisioningPort: ReturnType<typeof fakeProvisioning>;
  issuer: TestIssuer;
  world: FakeWorld;
  logs: Record<string, unknown>[];
  tokenFor(subject: string): Promise<string>;
}

export async function createTestApi(
  overrides: Partial<
    Pick<
      ApiDependencies,
      'rateLimit' | 'tokenVerifier' | 'identity' | 'tenants' | 'audit' | 'provisioning'
    >
  > = {},
): Promise<TestApi> {
  const issuer = await createTestIssuer();
  const world = defaultWorld();
  const logs: Record<string, unknown>[] = [];
  const logger: Logger = createLogger({
    service: 'api-test',
    level: 'info',
    environment: 'test',
    destination: new Writable({
      write(chunk: Buffer, _encoding, callback) {
        logs.push(JSON.parse(chunk.toString()) as Record<string, unknown>);
        callback();
      },
    }),
  });

  const approvalsPort = fakeApprovals(world);
  const brandBrainPort = fakeBrandBrain();
  const analyticsPort = fakeAnalytics();
  const onboardingPort = fakeOnboarding();
  const pipelinePort = fakePipeline();
  const bookingPort = fakeBooking();
  const contentPort = fakeContent();
  const contentMediaPort = fakeContentMedia();
  const contentProductionPort = fakeContentProduction();
  const contentProductionHelpersPort = fakeContentProductionHelpers(TENANT_A);
  const contentIdeasPort = fakeContentIdeas();
  const contentWorkshopPort = fakeContentWorkshop();
  const contentPublishingPort = fakeContentPublishing();
  const mediaPort = fakeMedia();
  const feedbackPort = fakeFeedback();
  const growthPort = fakeGrowth();
  const insightPort = fakeInsight();
  const clientReadPort = fakeClientRead();
  const launchPort = fakeLaunch();
  const researchPort = fakeResearch();
  const localSearchPort = fakeLocalSearch();
  const reportingPort = fakeReporting();
  const provisioningPort = fakeProvisioning();
  const app = await buildApp({
    logger,
    version: '1.0.0-test',
    ids: new SequentialIdGenerator(),
    tokenVerifier:
      overrides.tokenVerifier ??
      createJwtVerifier({
        issuer: ISSUER,
        audience: AUDIENCE,
        keys: issuer.keys,
        clock: { now: () => NOW },
      }),
    identity: overrides.identity ?? {
      findUserBySubject: (subject) =>
        world.failIdentity
          ? Promise.reject(new Error('db exploded: password=hunter2'))
          : Promise.resolve(world.users.get(subject)),
      findRole: (userId, tenantId) =>
        world.failRoleLookup
          ? Promise.reject(new Error('directory down'))
          : Promise.resolve(world.roles.get(`${userId}:${tenantId}`)),
      listMemberships: () => Promise.resolve(world.memberships),
      isPlatformOperator: (userId) => Promise.resolve(world.operators.has(userId)),
    },
    tenants: overrides.tenants ?? {
      getTenant: ({ tenantId }) => Promise.resolve(world.tenants.get(tenantId)),
      getBudgetStatus: () => Promise.resolve(world.budgetStatus),
    },
    provisioning: overrides.provisioning ?? provisioningPort,
    audit: overrides.audit ?? { verify: () => Promise.resolve(world.audit) },
    approvals: approvalsPort,
    brandBrain: brandBrainPort,
    analytics: analyticsPort,
    onboarding: onboardingPort,
    booking: bookingPort,
    pipeline: pipelinePort,
    content: contentPort,
    contentMedia: contentMediaPort,
    contentProduction: contentProductionPort,
    contentProductionHelpers: contentProductionHelpersPort,
    productionHelperWait: { holdMs: 5_000, intervalMs: 1_000 },
    contentIdeas: contentIdeasPort,
    contentWorkshop: contentWorkshopPort,
    contentPublishing: contentPublishingPort,
    media: mediaPort,
    feedback: feedbackPort,
    growth: growthPort,
    insight: insightPort,
    clientRead: clientReadPort,
    launch: launchPort,
    research: researchPort,
    localSearch: localSearchPort,
    reporting: reportingPort,
    readiness: { isReady: () => Promise.resolve(world.ready) },
    rateLimit: overrides.rateLimit ?? {
      max: 1_000,
      timeWindowMs: 60_000,
      brandBrain: {
        documentsPerMinute: 1_000,
        searchesPerMinute: 1_000,
        extractionsPerMinute: 1_000,
      },
      booking: { customerReadsPerMinute: 1_000 },
      invitations: { attemptsPerMinute: 1_000 },
      productionHelpers: { callsPerMinute: 1_000, progressPerMinute: 1_000 },
    },
    trustProxy: false,
  });

  return {
    app,
    analyticsPort,
    onboardingPort,
    pipelinePort,
    bookingPort,
    contentPort,
    contentMediaPort,
    contentProductionPort,
    contentProductionHelpersPort,
    contentIdeasPort,
    contentWorkshopPort,
    contentPublishingPort,
    mediaPort,
    feedbackPort,
    growthPort,
    insightPort,
    clientReadPort,
    launchPort,
    researchPort,
    localSearchPort,
    reportingPort,
    approvalsPort,
    brandBrainPort,
    provisioningPort,
    issuer,
    world,
    logs,
    tokenFor: (subject) => issuer.sign({ sub: subject }),
  };
}
