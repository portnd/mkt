export * from './contract.js';
export {
  createClientReadService,
  type ClientReadDependencies,
  type ClientReadService,
  type ClientReadView,
} from './application/client-read-service.js';
export type { ClientReadUnitOfWork } from './application/client-read-ports.js';
export type {
  ClientRead,
  ClientReadInput,
  ClientStatement,
  DesignCheck,
  DesignCheckInput,
  ShownDesign,
  ShownDesignInput,
  StatementInput,
} from './domain/client-read.js';
export { createKyselyClientReadUnitOfWork } from './infrastructure/kysely-client-read.js';
export {
  createLaunchService,
  MAX_HISTORY,
  type LaunchProjectView,
  type LaunchResearch,
  type LaunchService,
} from './application/launch-service.js';
export {
  createResearchProgramService,
  type CollectorView,
  type ProgressItem,
  type ResearchProgramView,
  type ResearchProgramService,
} from './application/program-service.js';
export {
  createResearchService,
  type CompetitorBoard,
  type GeoBoard,
  type KeywordUniverse,
  type PerformanceBoard,
  type ResearchService,
} from './application/research-service.js';
export {
  createPerformanceMeasurer,
  type PerformanceMeasurer,
} from './application/performance-measurer.js';
export type { WebDependencies } from './application/context.js';
export type {
  BrandFacts,
  BrandRef,
  CollectorStatus,
  ContentIdea,
  ContentIdeas,
  KeywordMetricsProvider,
  LaunchAnalytics,
  LaunchScope,
  LaunchUnitOfWork,
  ResearchFinding,
  ResearchPersona,
  ResearchSource,
  SitePerformanceProbe,
  StageChangeRecord,
  TopicVideoSource,
} from './application/ports.js';
export type { Actor, BrandId, ResearchProgramId } from './domain/common.js';
export type {
  Baseline,
  BaselineKpis,
  BaselineWindow,
  BriefAudience,
  LaunchBrief,
  LaunchBriefInput,
} from './domain/brief.js';
export type {
  Competitor,
  CompetitorGap,
  CompetitorInput,
  GapInput,
  GapRow,
} from './domain/competitor.js';
export type {
  AssistantSummary,
  GeoBaseline,
  GeoComparison,
  GeoObservation,
  GeoObservationInput,
  GeoQuestion,
  GeoSummary,
} from './domain/geo.js';
export type { KeywordInput, KeywordRanking, KeywordView, UniverseStats } from './domain/keyword.js';
export type { OpportunityInput, RankedOpportunity, ScoreBreakdown } from './domain/opportunity.js';
export type {
  CategoryScores,
  FieldMetrics,
  LabMetrics,
  Measurement,
  PerformanceRun,
} from './domain/performance.js';
export type { DossierCheck, ResearchDossier } from './domain/dossier.js';
export type { LaunchProject } from './domain/stage.js';
export type { ResearchProgram } from './domain/program.js';
export type { ResearchScope, ResearchScopeInput, ScopeAudience } from './domain/scope.js';
export {
  checkResearch,
  type ResearchOutput,
  type ResearchExpectations,
} from './domain/research-check.js';
export {
  createBrandFacts,
  createUnconfiguredKeywordPlanner,
  createUnconfiguredYouTubeSource,
  type BrandBrainReader,
} from './infrastructure/collectors.js';
export { createKyselyLaunchUnitOfWork } from './infrastructure/kysely-web.js';
export { createPageSpeedProbe, CRUX_URL, PAGESPEED_URL } from './infrastructure/pagespeed-probe.js';
