export * from './contract.js';
export {
  createGrowthService,
  GROWTH_TENANT_PAGE,
  mergeTenantPages,
  type GrowthService,
  type GrowthServiceDependencies,
  type TenantPage,
} from './application/growth-service.js';
export {
  MAX_LIVE_SIGNALS,
  MAX_QUERY_CANDIDATES,
  MAX_RISING_PER_DAY,
  MAX_TREND_PAGE,
  type RecordedSignal,
  type TrendScanOutcome,
} from './application/trends.js';
export {
  BANDIT_HOOK_TYPES,
  EXAMPLE_SEARCH_PURPOSE,
  type ExampleBrief,
  type ExamplesStatus,
  type FamilyView,
  type NextTests,
  type RecommendationQuery,
  type WinningExample,
  type WinningExamples,
} from './application/learning.js';
export type { ArmPosterior, SlotMode, SlotPick } from './domain/bandit.js';
export { seededRandom, seedFrom, type Random } from './domain/random.js';
export {
  MAX_LESSON_PAGE,
  MAX_RECHECK_LESSONS,
  SCOPE_VOCABULARY,
  type RecheckOutcome,
} from './application/playbook.js';
export {
  scorecardWeeks,
  TOP_ITEMS,
  type FlaggedItem,
  type GrowthScorecard,
  type ScoredItem,
  type TrendRef,
} from './application/scorecard.js';
export type {
  BrandFacts,
  BrandRef,
  ContentFacts,
  GrowthScope,
  GrowthTenantDirectory,
  GrowthTransaction,
  GrowthUnitOfWork,
  LessonGate,
  LessonStore,
  OwnedData,
  SettingsStore,
  SignalListQuery,
  SimilarItemFacts,
  StoredObservation,
  TrendSignalStore,
  TrendStateChange,
} from './application/ports.js';
export type { AbTestOutcome, VariantResult } from './domain/ab-test.js';
export type { ItemPerformance, Revenue } from './domain/attribution.js';
export {
  LESSON_APPROVAL_KIND,
  type Evaluation,
  type Lesson,
  type LessonId,
  type LessonInput,
  type LessonStatus,
} from './domain/lesson.js';
export type { FatigueFlag, QualitySignals, RankedValue, WeekRow } from './domain/scorecard.js';
export type { GrowthSettings, SettingsInput } from './domain/settings.js';
export {
  campaignCode,
  LANDING_GOALS,
  LANDING_PAGE_KEYS,
  trackingLink,
  type LandingPages,
  type LinkedItem,
} from './domain/tracking-link.js';
export type {
  Actor,
  BrandId,
  SignalInput,
  SourceType,
  TrendSignal,
  TrendSignalId,
  TrendState,
  TrendStatus,
} from './domain/trend-signal.js';
export { createKyselyGrowthUnitOfWork } from './infrastructure/kysely-growth.js';
export {
  createBrandFacts,
  createContentFacts,
  createGrowthTenantDirectory,
  createOwnedData,
  type BrandBrainReader,
} from './infrastructure/sources.js';
export {
  MAX_INSPIRATION_PAGE,
  type AddLinksInput,
  type AddLinksOutcome,
  type Inspiration,
  type RejectedReason,
} from './application/inspiration.js';
export type { InspirationListQuery } from './application/ports.js';
export type { InspirationLink, InspirationLinkId } from './domain/inspiration.js';
export { MAX_LISTED_KEYS, type Inbox } from './application/inbox.js';
export { MAX_QUESTION_PAGE, type InboxQuestions } from './application/inbox-questions.js';
export type {
  FoundInspirationKey,
  InspirationKeyLookup,
  SecureRandom,
} from './application/ports.js';
export type { InboxQuestion, InboxQuestionId } from './domain/inbox-question.js';
export {
  INSPIRATION_KEY_BYTES,
  MAX_ACTIVE_KEYS,
  MAX_KEY_LABEL_CHARS,
  type InspirationKey,
  type InspirationKeyId,
} from './domain/inbox-key.js';
export { createKyselyInspirationKeyLookup } from './infrastructure/kysely-growth.js';
