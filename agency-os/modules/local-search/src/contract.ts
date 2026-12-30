/**
 * The Local Search contract for clients (ADR 0050): the closed lists, limits and the reply and
 * request rules the API enforces, with no database code behind them. The API route schemas, the
 * Ops Console and the MCP server use these, so what a person types or a chat drafts is checked
 * against the same rules.
 */
export {
  APPROVAL_KINDS,
  MAX_DECISION_NOTE_CHARS,
  type LocalSearchApprovalKind,
} from './domain/approval.js';
export {
  MAX_AREA_CHARS,
  MAX_AREA_KEYWORDS,
  MAX_AREAS_PER_RUN,
  type AreaSkipReason,
} from './domain/area-page.js';
export { MAX_CSV_BYTES, MAX_CSV_COLUMNS, MAX_CSV_FIELD_CHARS, MAX_CSV_ROWS } from './domain/csv.js';
export {
  FACT_CHECK_STATUSES,
  FACT_TOPICS,
  FIX_TARGETS,
  GEO_ASSISTANTS,
  MAX_ANSWER_AGE_DAYS,
  MAX_ANSWER_EXCERPT_CHARS,
  MAX_FACT_NOTE_CHARS,
  MAX_FIX_CHARS,
  MAX_GEO_QUESTION_CHARS,
  MAX_PROFILE_FACT_CHARS,
  VERDICTS,
  type FactCheckStatus,
  type FactTopic,
  type FixTarget,
  type GeoAssistant,
  type Verdict,
} from './domain/geo-fact-check.js';
export {
  DAYS,
  MAX_ADDRESS_CHARS,
  MAX_CATEGORIES,
  MAX_CATEGORY_CHARS,
  MAX_HOURS_ENTRIES,
  MAX_LOCATION_NAME_CHARS,
  MAX_STORE_CODE_CHARS,
  type Day,
} from './domain/location.js';
export { MAX_INSIGHTS_ROWS, type IgnoredFigure } from './domain/insights-report.js';
export {
  COUNT_KEYS,
  HEADLINE_FIGURES,
  MAX_PERFORMANCE_AGE_DAYS,
  MAX_PERFORMANCE_COUNT,
  MAX_PERIOD_DAYS,
  PERFORMANCE_SOURCES,
  RECORDABLE_PERFORMANCE_SOURCES,
  DEFAULT_STALE_AFTER_DAYS,
  MIN_STALE_AFTER_DAYS,
  staleAfterDays,
  type CountKey,
  type FigureChange,
  type HeadlineFigure,
  type PerformanceSource,
} from './domain/performance.js';
export { MAX_TERM_CHARS, MAX_TERMS_PER_PERIOD } from './domain/search-term.js';
export {
  MAX_REVIEW_COUNT,
  MAX_SNAPSHOT_AGE_DAYS,
  RATING_SOURCES,
  RECORDABLE_RATING_SOURCES,
  type RatingSource,
} from './domain/rating.js';
export {
  APOLOGY_MARKERS,
  checkReviewReply,
  OFFLINE_MARKERS,
  PROMISE_PHRASES,
  REPLY_RULES,
  type ReplyFinding,
  type ReplyRule,
} from './domain/reply-check.js';
export { MAX_REPLY_CHARS, REPLY_STATUSES, type ReplyStatus } from './domain/reply.js';
export {
  CONTACT_KINDS,
  FREQUENCY_CAP_DAYS,
  GATING_PHRASES,
  INCENTIVE_PHRASES,
  MAX_EXTERNAL_REF_CHARS,
  MAX_REQUEST_MESSAGE_CHARS,
  REQUEST_CHANNELS,
  REQUEST_RULES,
  REQUEST_STATUSES,
  REQUEST_TRIGGERS,
  SKIP_REASONS,
  type ContactKind,
  type RequestChannel,
  type RequestRule,
  type RequestStatus,
  type RequestTrigger,
  type SkipReason,
} from './domain/review-request.js';
export {
  CSV_COLUMNS,
  ESCALATIONS,
  MAX_RESOLUTION_NOTE_CHARS,
  MAX_REVIEW_CHARS,
  NEGATIVE_MAX_RATING,
  type Escalation,
} from './domain/review.js';
