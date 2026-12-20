/**
 * The Content Engine contract for AI clients (ADR 0037): formats, channels, statuses and the
 * limits the API enforces, with no database code behind them. The MCP server imports this
 * subpath so a chat's draft is refused before the call when it would be refused after it.
 */
export {
  BODY_LIMITS,
  CONTENT_AUDIENCES,
  CONTENT_CHANNELS,
  CONTENT_FORMATS,
  CONTENT_GOALS,
  CONTENT_LANGUAGES,
  CONTENT_STATUSES,
  EDITABLE_STATUSES,
  FORMAT_CHANNELS,
  HOOK_TYPES,
  MAX_HASHTAG_CHARS,
  MAX_HOOK_CHARS,
  MAX_TREND_SIGNALS,
  MAX_HASHTAGS,
  MAX_MEDIA_LINKS,
  MAX_MEDIA_NOTES_CHARS,
  MAX_TITLE_CHARS,
  MAX_URL_LENGTH,
  type ContentChannel,
  type ContentFormat,
  type ContentGoal,
  READY_STATUSES,
  type ContentStatus,
  type HookType,
} from './domain/content-item.js';
export { MAX_METRIC_VALUE } from './domain/metrics.js';
/**
 * The deterministic guardrail matcher (pure, no I/O): Thai and English normalisation and literal
 * term matching. Other modules reuse it for their own word lists (the insight module's
 * health-condition guard, ADR 0035).
 */
export {
  checkGuardrails,
  normalizeForMatching,
  type GuardrailCheck,
  type GuardrailFinding,
  type GuardrailRules,
} from './domain/guardrails.js';
/** The quality review of a post's files (ADR 0054). */
export {
  MAX_REVIEW_FIX_CHARS,
  MAX_REVIEW_FIXES,
  MAX_REVIEW_NOTE_CHARS,
  MAX_SCORE,
  MEDIA_CRITERIA,
  MEDIA_REVIEW_STATUSES,
  MEDIA_REVIEWERS,
  MEDIA_SOUNDS,
  PASSING_SCORE,
  STILL_CRITERIA,
  type MediaCriterion,
  type MediaReviewer,
  type MediaReviewStatus,
  type MediaSound,
} from './domain/media-review.js';
/** Media library limits (ADR 0053). */
export {
  IMPORT_HOSTS,
  importUrl,
  MAX_ALT_TEXT_CHARS,
  MAX_ITEM_MEDIA,
  MAX_MEDIA_BYTES,
  MAX_POST_MEDIA,
  MAX_RIGHTS_NOTE_CHARS,
  MAX_SET_CLIPS,
  MAX_SET_MEDIA,
  MEDIA_ORIGINS,
  MEDIA_SOURCES,
  type MediaOrigin,
  type MediaSource,
} from './domain/media.js';
export { MAX_WORKSHOP_PATH_CHARS } from './domain/workshop.js';
/** The production queue and the ideas people pick from (ADR 0062). */
export {
  MAX_BATCH_IDEAS,
  MAX_BRIEF_CHARS,
  MAX_GROUP_IDEAS,
  MAX_IDEA_GROUPS,
  MAX_IDEA_SOURCES,
  MAX_LEARNED,
  MAX_LEARNED_CHARS,
  MAX_REASON_CHARS,
  MIN_GROUP_IDEAS,
  type IdeaGroupInput,
  type Learned,
} from './domain/ideas.js';
export {
  LOOK_PARTS,
  MAX_PLAN_FORMAT_CHARS,
  MAX_PLAN_IDEA_CHARS,
  MAX_PLAN_LINE_CHARS,
  MAX_PLAN_LINES,
  MAX_PLAN_MESSAGE_CHARS,
  MIN_PLAN_REJECTED,
  type PieceLook,
  type ProductionPlan,
} from './domain/production-plan.js';
export {
  DEFAULT_BASIS,
  PRODUCTION_BASES,
  PRODUCTION_BASIS_IDS,
  type ProductionBasis,
} from './domain/production-basis.js';
export {
  DEFAULT_STYLE,
  PRODUCTION_STYLE_IDS,
  PRODUCTION_STYLES,
  READY_PRODUCTION_STYLES,
  STYLE_WORLDS,
  styleWorld,
  type ProductionStyle,
  type ProductionStyleId,
} from './domain/production-style.js';
export {
  MAX_TEMPLATE_NAME_CHARS,
  MAX_TEMPLATE_TITLE_CHARS,
  MAX_TEMPLATE_USE_CHARS,
  TEMPLATE_GROUP_IDS,
  TEMPLATE_GROUPS,
  checkTemplateName,
  type TemplateGroup,
  type TemplateOrder,
} from './domain/production-template.js';
export {
  MAX_INSTRUCTION_CHARS,
  MAX_PRODUCTION_NOTE_CHARS,
  PRODUCTION_KINDS,
  PRODUCTION_STATUSES,
  type ProductionKind,
  type ProductionReport,
  type ProductionStatus,
} from './domain/production.js';
