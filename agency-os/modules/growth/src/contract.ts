/**
 * The Growth Content Loop contract for AI clients (ADR 0040): closed lists, limits and the
 * documented rules, with no database code behind them. The MCP server imports this subpath so
 * what a chat records or proposes is refused before the call when it would be refused after it.
 */
export {
  IDENTITY_AREA,
  LESSON_AREAS,
  LESSON_DIRECTIONS,
  LESSON_METRICS,
  LESSON_RULE,
  LESSON_STATUSES,
  MAX_DELTA_LABEL_CHARS,
  MAX_EVIDENCE_DAYS,
  MAX_EVIDENCE_ITEMS,
  MAX_METRIC_DELTAS,
  MAX_REVIEWER_COMMENTS,
  MAX_STATEMENT_CHARS,
  STALE_REASONS,
  type LessonArea,
  type LessonDirection,
  type LessonMetric,
  type LessonStatus,
} from './domain/lesson.js';
export {
  MAX_GROWTH_PCT,
  MAX_METRIC_TEXT_CHARS,
  MAX_OBSERVATION_AGE_DAYS,
  MAX_RELATION_CHARS,
  MAX_SUMMARY_CHARS,
  MAX_TOPIC_CHARS,
  MAX_URL_LENGTH,
  MIN_GROWTH_PCT,
  RECORDABLE_SOURCE_TYPES,
  SOURCE_TYPES,
  TREND_STATES,
  TREND_STATUSES,
  type SourceType,
  type TrendState,
  type TrendStatus,
} from './domain/trend-signal.js';
export { MOMENTUM_RULE, TREND_STATE_RULE } from './domain/lifecycle.js';
export { RISING_RULE } from './domain/rising-queries.js';
export { AB_RULE } from './domain/ab-test.js';
export {
  DEFAULT_SCORECARD_WEEKS,
  FATIGUE_RULE,
  MAX_SCORECARD_WEEKS,
  MIN_SCORECARD_WEEKS,
} from './domain/scorecard.js';
export { ATTRIBUTION_DAYS } from './domain/attribution.js';
export { LANDING_GOALS, LANDING_PAGE_KEYS, type LandingPageKey } from './domain/tracking-link.js';
export { DEFAULT_HALF_LIFE_WEEKS } from './domain/decay.js';
export { DEFAULT_STALE_AFTER_WEEKS } from './domain/settings.js';
export { BANDIT_RULE, BANDIT_FAMILIES } from './domain/bandit.js';
export { EXAMPLE_RULE, BRIEF_FACETS } from './domain/examples.js';
export {
  INSPIRATION_PLATFORMS,
  INSPIRATION_SOURCES,
  INSPIRATION_STATUSES,
  MAX_LEARNED_SUMMARY_CHARS,
  MAX_LEARNED_TAKEAWAY_CHARS,
  MAX_LINKS_PER_ADD,
  MAX_NOTE_CHARS,
  MAX_WAITING_LINKS,
  mayOpen,
  withInstagramAccount,
  WORDS_ONLY_PLATFORMS,
  type InspirationPlatform,
  type InspirationSource,
  type InspirationStatus,
} from './domain/inspiration.js';
export { MAX_ACTIVE_KEYS, MAX_KEY_LABEL_CHARS } from './domain/inbox-key.js';
export {
  INBOX_QUESTION_STATUSES,
  MAX_ANSWER_CHARS,
  MAX_OPEN_QUESTIONS,
  MAX_QUESTION_CHARS,
  type InboxQuestionStatus,
} from './domain/inbox-question.js';
