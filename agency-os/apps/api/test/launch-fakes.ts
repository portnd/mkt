import { AppError, ok } from '@agency-os/kernel';
import type { LaunchPort, ResearchPort } from '../src/ports.js';
import type { ProjectViewDto } from '../src/routes/launch-schemas.js';
import type {
  CompetitorBoardDto,
  CompetitorDto,
  DossierDto,
  GapDto,
  GeoBaselineDto,
  GeoBoardDto,
  GeoRecordedDto,
  KeywordDto,
  OpportunityDto,
  PerformanceBoardDto,
  ProgramViewDto,
  RunDto,
  UniverseDto,
} from '../src/routes/research-schemas.js';

export const PROJECT_1 = '0190b000-0000-7000-8000-000000000a01';
export const PROGRAM_1 = '0190b000-0000-7000-8000-000000000a10';
export const KEYWORD_1 = '0190b000-0000-7000-8000-000000000a02';
export const COMPETITOR_1 = '0190b000-0000-7000-8000-000000000a03';
export const GAP_1 = '0190b000-0000-7000-8000-000000000a04';
export const OPPORTUNITY_1 = '0190b000-0000-7000-8000-000000000a05';
export const QUESTION_1 = '0190b000-0000-7000-8000-000000000a06';
export const OBSERVATION_1 = '0190b000-0000-7000-8000-000000000a07';
export const RUN_1 = '0190b000-0000-7000-8000-000000000a08';
export const EVIDENCE_A = '0190b000-0000-7000-8000-000000000a09';
const BRAND = '0190b000-0000-7000-8000-000000000b01';
const AT = '2026-12-03T03:00:00.000Z';
const CHAT = { type: 'agent' as const, id: 'claude-chat:u-1' };

const kpis = {
  sessions: 400,
  engagedSessions: 250,
  keyEvents: 20,
  keyEventRate: 0.05,
  searchClicks: 90,
  searchImpressions: 3000,
  searchCtr: 0.03,
  queriesInTop10: 4,
  metaLeads: 7,
};

const baseline = {
  capturedAt: AT,
  through: '2026-12-02',
  searchConsoleSyncedThrough: '2026-11-30',
  windows: [{ days: 28, from: '2026-11-05', to: '2026-12-02', kpis }],
};

function scope() {
  return {
    version: 1,
    goals: ['เพิ่มการจอง'],
    audiences: [
      {
        audience: 'b2c' as const,
        primaryConversion: 'booking_request' as const,
        description: 'คนทำงาน',
      },
    ],
    currentSiteUrl: 'https://brand.example/',
    constraints: [],
    baseline,
    createdBy: CHAT,
    createdAt: AT,
  };
}

export const projectViewDto = (
  overrides: Partial<ProjectViewDto['project']> = {},
): ProjectViewDto => ({
  project: {
    id: PROJECT_1,
    brandId: BRAND,
    stage: 'research',
    briefVersion: 1,
    approvedBriefVersion: 1,
    researchProgramId: null,
    researchDossierVersion: null,
    createdBy: CHAT,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  },
  brief: scope(),
  history: [
    {
      id: '0190b000-0000-7000-8000-000000000c01',
      from: null,
      to: 'intake',
      action: 'created',
      gate: null,
      approvalId: null,
      reason: null,
      note: null,
      actor: CHAT,
      occurredAt: AT,
    },
  ],
  research: {
    programId: PROGRAM_1,
    stage: 'collecting',
    approvedDossierVersion: null,
    approved: false,
  },
  next: {
    stage: 'strategy',
    locked: false,
    prompt: 'research_market_and_audience',
    waitingOn: null,
  },
});

export const programViewDto = (
  overrides: Partial<NonNullable<ProgramViewDto['program']>> = {},
): ProgramViewDto => ({
  program: {
    id: PROGRAM_1,
    brandId: BRAND,
    stage: 'collecting',
    openGate: null,
    openApprovalId: null,
    scopeVersion: 1,
    submittedDossierVersion: null,
    approvedDossierVersion: null,
    performanceWaiver: null,
    createdBy: CHAT,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  },
  scope: scope(),
  next: { prompt: 'research_market_and_audience', waitingOn: null },
  progress: [{ check: 'keyword_universe', done: false, have: 12, need: 150 }],
  collectors: [
    { name: 'keyword_planner', state: 'not_configured', reason: 'keyword_planner_not_configured' },
    { name: 'pagespeed', state: 'ready' },
  ],
});

export const keywordDto = (): KeywordDto => ({
  id: KEYWORD_1,
  query: 'ซาวด์บาธ ราคา',
  language: 'th',
  intent: 'commercial',
  cluster: 'price',
  source: 'search_console',
  volume: null,
  evidenceId: null,
  mentionsHealth: false,
  ranking: { position: 12.3, clicks: 4, impressions: 300 },
  plannerExport: null,
  recordedBy: CHAT,
  createdAt: AT,
  updatedAt: AT,
});

export const universeDto = (): UniverseDto => ({
  range: { from: '2026-11-03', to: '2026-11-30' },
  stats: {
    total: 1,
    clusters: 1,
    byIntent: { informational: 0, commercial: 1, transactional: 0, navigational: 0, local: 0 },
    withVolume: 0,
    withPlannerVolume: 0,
    ranking: 1,
    rankingTop10: 0,
    mentionsHealth: 0,
  },
  keywords: [keywordDto()],
});

export const competitorDto = (): CompetitorDto => ({
  id: COMPETITOR_1,
  name: 'Rival',
  siteUrl: 'https://rival.example/',
  host: 'rival.example',
  evidenceId: null,
  recordedBy: CHAT,
  createdAt: AT,
});

export const gapDto = (): GapDto => ({
  id: GAP_1,
  competitorId: COMPETITOR_1,
  topic: 'ราคาแพ็กเกจองค์กร',
  cluster: 'corporate',
  pageUrl: 'https://rival.example/corporate',
  evidenceId: EVIDENCE_A,
  note: null,
  recordedBy: CHAT,
  createdAt: AT,
});

export const competitorBoardDto = (): CompetitorBoardDto => ({
  competitors: [competitorDto()],
  gaps: [gapDto()],
  rows: [
    {
      key: 'corporate',
      topic: 'ราคาแพ็กเกจองค์กร',
      cluster: 'corporate',
      competitors: [{ id: COMPETITOR_1, name: 'Rival' }],
      pages: 1,
      coverage: 'absent',
      bestPosition: null,
      brandKeywords: 0,
      isGap: true,
    },
  ],
});

const scoring = {
  demand: 2,
  gap: 3,
  intentFit: 2,
  personaFit: 3,
  score: 36,
  demandSignal: 300,
  bestPosition: 12.3,
  competitorsCover: true,
};

export const opportunityDto = (overrides: Partial<OpportunityDto> = {}): OpportunityDto => ({
  id: OPPORTUNITY_1,
  title: 'ซาวด์บาธที่บ้าน ราคาเท่าไหร่',
  cluster: 'price',
  intent: 'commercial',
  audience: 'b2c',
  format: 'article',
  angle: null,
  status: 'active',
  exclusionReason: null,
  alternativeAngle: null,
  keywordIds: [KEYWORD_1],
  personaIds: [],
  evidenceIds: [EVIDENCE_A],
  contentItemId: null,
  scoring,
  sentAt: null,
  recordedBy: CHAT,
  createdAt: AT,
  ...overrides,
});

const summary = {
  questions: 1,
  answeredQuestions: 1,
  assistantsCovered: 1,
  answers: 1,
  brandMentions: 1,
  mentionRate: 1,
  averagePosition: 2,
  brandCitations: 0,
  competitorMentions: [{ name: 'Rival', mentions: 1 }],
  shareOfVoice: 0.5,
  latestObservedOn: '2026-12-02',
  byAssistant: [
    {
      assistant: 'chatgpt' as const,
      answered: 1,
      mentions: 1,
      mentionRate: 1,
      averagePosition: 2,
      citations: 0,
    },
  ],
};

const question = {
  id: QUESTION_1,
  question: 'ซาวด์บาธ กรุงเทพ ที่ไหนดี',
  language: 'th' as const,
  recordedBy: CHAT,
  createdAt: AT,
};

const observation = {
  id: OBSERVATION_1,
  questionId: QUESTION_1,
  assistant: 'chatgpt' as const,
  observedOn: '2026-12-02',
  brandMentioned: true,
  position: 2,
  citedUrls: [],
  competitorsMentioned: ['Rival'],
  summary: null,
  recordedBy: CHAT,
  createdAt: AT,
};

export const geoBaselineDto = (): GeoBaselineDto => ({
  id: '0190b000-0000-7000-8000-000000000d01',
  capturedOn: '2026-12-03',
  summary,
  recordedBy: CHAT,
  createdAt: AT,
});

export const geoBoardDto = (): GeoBoardDto => ({
  questions: [question],
  summary,
  baseline: null,
  comparison: null,
  observations: [observation],
});

export const geoRecordedDto = (): GeoRecordedDto => ({ question, observation });

export const runDto = (): RunDto => ({
  id: RUN_1,
  url: 'https://brand.example/',
  strategy: 'mobile',
  status: 'requested',
  requestedBy: CHAT,
  requestedAt: AT,
  completedAt: null,
  measurement: null,
  failureCode: null,
});

export const performanceBoardDto = (): PerformanceBoardDto => ({
  currentSiteUrl: 'https://brand.example/',
  waiver: null,
  runs: [runDto()],
});

export const dossierDto = (): DossierDto => ({
  programId: PROGRAM_1,
  brandId: BRAND,
  stage: 'collecting',
  generatedAt: AT,
  scope: null,
  evidence: { total: 0, bySourceType: [] },
  findings: [],
  personas: [],
  keywords: [],
  competitors: [],
  gaps: [],
  opportunities: [],
  geo: { summary, baseline: null, comparison: null },
  performance: { run: null, waiver: null },
  checks: [
    { id: 'scope_complete', pass: false, reason: 'No research scope has been saved', detail: {} },
  ],
  passed: false,
});

interface Call<P> {
  method: keyof P;
  args: unknown[];
}

export type Scripted<P> = P & {
  calls: Call<P>[];
  next: { ok: false; error: AppError } | undefined;
};

/** Records each call and answers `value`, or the scripted failure once. */
export function scripted<P>() {
  const port = {
    calls: [] as Call<P>[],
    next: undefined as { ok: false; error: AppError } | undefined,
  };
  const answer = <T>(method: keyof P, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  return { port, answer };
}

/** A scripted launch port that records its calls; `next` fails the next call once. */
export function fakeLaunch(): Scripted<LaunchPort> {
  const { port, answer } = scripted<LaunchPort>();
  const methods: LaunchPort = {
    getProject: (...args) => answer('getProject', args, projectViewDto()),
    saveIntake: (...args) => answer('saveIntake', args, projectViewDto({ stage: 'intake' })),
    approveIntake: (...args) => answer('approveIntake', args, projectViewDto()),
    reopen: (...args) => answer('reopen', args, projectViewDto({ stage: 'intake' })),
    startStrategy: (...args) =>
      answer('startStrategy', args, projectViewDto({ stage: 'strategy' })),
  };
  return Object.assign(port, methods);
}

/** A scripted research port that records its calls; `next` fails the next call once. */
export function fakeResearch(): Scripted<ResearchPort> {
  const { port, answer } = scripted<ResearchPort>();
  const methods: ResearchPort = {
    getProgram: (...args) => answer('getProgram', args, programViewDto()),
    saveScope: (...args) => answer('saveScope', args, programViewDto()),
    setPerformanceWaiver: (...args) => answer('setPerformanceWaiver', args, programViewDto()),
    dossier: (...args) => answer('dossier', args, dossierDto()),
    submit: (...args) => answer('submit', args, programViewDto({ stage: 'submitted' })),
    decide: (...args) => answer('decide', args, programViewDto({ stage: 'approved' })),
    reopen: (...args) => answer('reopen', args, programViewDto()),
    listKeywords: (...args) => answer('listKeywords', args, universeDto()),
    recordKeyword: (...args) => answer('recordKeyword', args, keywordDto()),
    requestKeywordMetrics: (...args) => {
      port.calls.push({ method: 'requestKeywordMetrics', args });
      const failure = port.next;
      port.next = undefined;
      return Promise.resolve(failure ?? { ok: false as const, error: notConfigured() });
    },
    listCompetitors: (...args) => answer('listCompetitors', args, competitorBoardDto()),
    recordCompetitor: (...args) => answer('recordCompetitor', args, competitorDto()),
    recordGap: (...args) => answer('recordGap', args, gapDto()),
    listOpportunities: (...args) => answer('listOpportunities', args, [opportunityDto()]),
    recordOpportunity: (...args) => answer('recordOpportunity', args, opportunityDto()),
    sendToContent: (...args) =>
      answer(
        'sendToContent',
        args,
        opportunityDto({ contentItemId: '0190b000-0000-7000-8000-000000000e01', sentAt: AT }),
      ),
    geo: (...args) => answer('geo', args, geoBoardDto()),
    recordGeoObservation: (...args) => answer('recordGeoObservation', args, geoRecordedDto()),
    captureGeoBaseline: (...args) => answer('captureGeoBaseline', args, geoBaselineDto()),
    performance: (...args) => answer('performance', args, performanceBoardDto()),
    requestPerformanceRun: (...args) => answer('requestPerformanceRun', args, runDto()),
  };
  return Object.assign(port, methods);
}

function notConfigured(): AppError {
  return new AppError('DEPENDENCY_UNAVAILABLE', 'Keyword Planner is not configured', {
    details: { reason: 'keyword_planner_not_configured' },
  });
}
