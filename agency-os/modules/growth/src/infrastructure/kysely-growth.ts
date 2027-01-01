import {
  createApprovalsService,
  createScopedApprovalsUnitOfWork,
  type ApprovalId,
  type ApprovalScope,
} from '@agency-os/approvals';
import { appendAuditEvent } from '@agency-os/audit';
import {
  withAccessScope,
  type Database,
  type GrowthInboxQuestions,
  type GrowthInspirationKeys,
  type GrowthInspirationLinks,
  type GrowthLessons,
  type GrowthTrendSignals,
  type ScopedTransaction,
} from '@agency-os/db';
import { ok, type Clock, type IdGenerator, type TenantId, type UserId } from '@agency-os/kernel';
import { enqueueOutboxEvent } from '@agency-os/outbox';
import { sql, type Selectable } from 'kysely';
import type {
  GrowthTransaction,
  GrowthUnitOfWork,
  InboxQuestionStore,
  InspirationKeyLookup,
  InspirationKeyStore,
  InspirationStore,
  LessonGate,
  LessonStore,
  SettingsStore,
  StoredObservation,
  TrendSignalStore,
} from '../application/ports.js';
import type { InspirationKey, InspirationKeyId } from '../domain/inbox-key.js';
import {
  INBOX_QUESTION_STATUSES,
  MAX_OPEN_QUESTIONS,
  type InboxQuestion,
  type InboxQuestionId,
} from '../domain/inbox-question.js';
import {
  INSPIRATION_PLATFORMS,
  INSPIRATION_SOURCES,
  INSPIRATION_STATUSES,
  type InspirationLink,
  type InspirationLinkId,
} from '../domain/inspiration.js';
import {
  LESSON_APPROVAL_KIND,
  LESSON_AREAS,
  LESSON_DIRECTIONS,
  LESSON_METRICS,
  LESSON_STATUSES,
  STALE_REASONS,
  type Evaluation,
  type Lesson,
  type LessonEvidence,
  type LessonId,
} from '../domain/lesson.js';
import type { GrowthSettings } from '../domain/settings.js';
import {
  SOURCE_TYPES,
  TREND_STATES,
  TREND_STATUSES,
  type Actor,
  type BrandId,
  type TrendSignal,
  type TrendSignalId,
} from '../domain/trend-signal.js';

/** The database constrains these values with CHECKs; a mismatch is a bug, so it throws. */
export function narrow<T extends string>(allowed: readonly T[], value: unknown, what: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new Error(`Unexpected ${what} value from database`);
  }
  return value as T;
}

const ACTOR_TYPES = ['user', 'agent', 'system'] as const;
const actor = (type: string, id: string): Actor => ({
  type: narrow(ACTOR_TYPES, type, 'actor type'),
  id,
});

const SIGNAL_COLUMNS = [
  'id',
  'tenant_id',
  'brand_id',
  'source_type',
  'topic',
  'topic_key',
  'summary',
  'source_url',
  'related_offer',
  'related_audience',
  'status',
  'state',
  'momentum',
  'peak_momentum',
  'state_changed_at',
  'created_by_type',
  'created_by_id',
  'created_at',
  'updated_at',
] as const;

type SignalRow = Pick<Selectable<GrowthTrendSignals>, (typeof SIGNAL_COLUMNS)[number]> & {
  first_observed_on: string;
  last_observed_on: string;
  observation_count: string | number;
};

const signalSelection = [
  ...SIGNAL_COLUMNS,
  sql<string>`first_observed_on::text`.as('first_observed_on'),
  sql<string>`last_observed_on::text`.as('last_observed_on'),
  'observation_count',
] as const;

export function toTrendSignal(row: SignalRow): TrendSignal {
  return {
    id: row.id as TrendSignalId,
    tenantId: row.tenant_id as TenantId,
    brandId: row.brand_id as BrandId,
    sourceType: narrow(SOURCE_TYPES, row.source_type, 'source type'),
    topic: row.topic,
    topicKey: row.topic_key,
    summary: row.summary,
    sourceUrl: row.source_url,
    relatedOffer: row.related_offer,
    relatedAudience: row.related_audience,
    status: narrow(TREND_STATUSES, row.status, 'trend status'),
    state: narrow(TREND_STATES, row.state, 'trend state'),
    momentum: Number(row.momentum),
    peakMomentum: Number(row.peak_momentum),
    stateChangedAt: row.state_changed_at,
    firstObservedOn: row.first_observed_on,
    lastObservedOn: row.last_observed_on,
    observationCount: Number(row.observation_count),
    createdBy: actor(row.created_by_type, row.created_by_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function signalStore(
  trx: ScopedTransaction,
  tenantId: TenantId,
  ids: IdGenerator,
): TrendSignalStore {
  const scoped = (brandId: BrandId) =>
    trx
      .selectFrom('growth.trend_signals')
      .select(signalSelection)
      .where('tenant_id', '=', tenantId)
      .where('brand_id', '=', brandId);
  const mutable = (signal: TrendSignal) => ({
    topic: signal.topic,
    summary: signal.summary,
    source_url: signal.sourceUrl,
    related_offer: signal.relatedOffer,
    related_audience: signal.relatedAudience,
    status: signal.status,
    state: signal.state,
    momentum: signal.momentum,
    peak_momentum: signal.peakMomentum,
    state_changed_at: signal.stateChangedAt,
    first_observed_on: signal.firstObservedOn,
    last_observed_on: signal.lastObservedOn,
    observation_count: signal.observationCount,
  });
  return {
    async insert(signal) {
      await trx
        .insertInto('growth.trend_signals')
        .values({
          id: signal.id,
          tenant_id: tenantId,
          brand_id: signal.brandId,
          source_type: signal.sourceType,
          topic_key: signal.topicKey,
          ...mutable(signal),
          created_by_type: signal.createdBy.type,
          created_by_id: signal.createdBy.id,
          created_at: signal.createdAt,
          updated_at: signal.updatedAt,
        })
        .execute();
    },

    async update(signal) {
      const row = await trx
        .updateTable('growth.trend_signals')
        .set(mutable(signal))
        .where('tenant_id', '=', tenantId)
        .where('id', '=', signal.id)
        .returning(signalSelection)
        .executeTakeFirstOrThrow();
      return toTrendSignal(row);
    },

    async find(brandId, id) {
      const row = await scoped(brandId).where('id', '=', id).executeTakeFirst();
      return row === undefined ? undefined : toTrendSignal(row);
    },

    async findByTopic(brandId, sourceType, topicKey, forUpdate) {
      let select = scoped(brandId)
        .where('source_type', '=', sourceType)
        .where('topic_key', '=', topicKey);
      if (forUpdate) select = select.forUpdate();
      const row = await select.executeTakeFirst();
      return row === undefined ? undefined : toTrendSignal(row);
    },

    async list(brandId, query) {
      let select = scoped(brandId);
      select =
        query.status === undefined
          ? select.where('status', '<>', 'dismissed')
          : select.where('status', '=', query.status);
      if (query.state !== undefined) select = select.where('state', '=', query.state);
      const rows = await select
        .orderBy('momentum', 'desc')
        .orderBy('id', 'desc')
        .limit(query.limit)
        .execute();
      return rows.map(toTrendSignal);
    },

    async live(brandId, limit) {
      const rows = await scoped(brandId)
        .where('state', '<>', 'faded')
        .orderBy('id')
        .limit(limit)
        .execute();
      return rows.map(toTrendSignal);
    },

    async existing(brandId, wanted) {
      if (wanted.length === 0) return [];
      const rows = await trx
        .selectFrom('growth.trend_signals')
        .select('id')
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where(sql<boolean>`id::text = ANY(${[...wanted]}::text[])`)
        .execute();
      return rows.map((row) => row.id);
    },

    async byIds(brandId, wanted) {
      if (wanted.length === 0) return [];
      const rows = await scoped(brandId)
        .where(sql<boolean>`id::text = ANY(${[...wanted]}::text[])`)
        .execute();
      return rows.map(toTrendSignal);
    },

    async brandsWithLiveSignals() {
      const rows = await trx
        .selectFrom('growth.trend_signals')
        .select('brand_id')
        .distinct()
        .where('tenant_id', '=', tenantId)
        .where('state', '<>', 'faded')
        .orderBy('brand_id')
        .execute();
      return rows.map((row) => row.brand_id as BrandId);
    },

    async observe(signal, observation) {
      const values = {
        metric_text: observation.metricText,
        recent_impressions: observation.recentImpressions,
        baseline_impressions: observation.baselineImpressions,
        growth_pct: observation.growthPct,
        source_url: observation.sourceUrl,
        recorded_by_type: observation.recordedBy.type,
        recorded_by_id: observation.recordedBy.id,
      };
      await trx
        .insertInto('growth.trend_observations')
        .values({
          id: ids.next(),
          tenant_id: tenantId,
          signal_id: signal.id,
          observed_on: observation.observedOn,
          ...values,
        })
        .onConflict((conflict) =>
          conflict.columns(['tenant_id', 'signal_id', 'observed_on']).doUpdateSet(values),
        )
        .execute();
    },

    async observations(signalId, from) {
      const rows = await trx
        .selectFrom('growth.trend_observations')
        .select([
          sql<string>`observed_on::text`.as('observed_on'),
          'metric_text',
          'recent_impressions',
          'baseline_impressions',
          'growth_pct',
          'source_url',
          'recorded_by_type',
          'recorded_by_id',
        ])
        .where('tenant_id', '=', tenantId)
        .where('signal_id', '=', signalId)
        .where(sql<boolean>`observed_on >= ${from}::date`)
        .orderBy('observed_on')
        .execute();
      return rows.map((row): StoredObservation => ({
        observedOn: row.observed_on,
        metricText: row.metric_text,
        recentImpressions: row.recent_impressions === null ? null : Number(row.recent_impressions),
        baselineImpressions:
          row.baseline_impressions === null ? null : Number(row.baseline_impressions),
        growthPct: row.growth_pct === null ? null : Number(row.growth_pct),
        sourceUrl: row.source_url,
        recordedBy: actor(row.recorded_by_type, row.recorded_by_id),
      }));
    },

    async recordStateChange(change) {
      await trx
        .insertInto('growth.trend_state_changes')
        .values({
          id: ids.next(),
          tenant_id: tenantId,
          signal_id: change.signalId,
          from_state: change.fromState,
          to_state: change.toState,
          momentum: change.momentum,
          changed_at: change.changedAt,
        })
        .execute();
    },

    async stateChanges(signalId, limit) {
      const rows = await trx
        .selectFrom('growth.trend_state_changes')
        .select(['signal_id', 'from_state', 'to_state', 'momentum', 'changed_at'])
        .where('tenant_id', '=', tenantId)
        .where('signal_id', '=', signalId)
        .orderBy('changed_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        signalId: row.signal_id as TrendSignalId,
        fromState:
          row.from_state === null ? null : narrow(TREND_STATES, row.from_state, 'trend state'),
        toState: narrow(TREND_STATES, row.to_state, 'trend state'),
        momentum: Number(row.momentum),
        changedAt: row.changed_at,
      }));
    },
  };
}

const LESSON_COLUMNS = [
  'id',
  'tenant_id',
  'brand_id',
  'statement',
  'area',
  'metric',
  'direction',
  'scope_format',
  'scope_channel',
  'scope_hook_type',
  'scope_audience',
  'scope_goal',
  'evidence',
  'evaluation',
  'status',
  'pending_action',
  'open_approval_id',
  'last_confirmed_at',
  'last_checked_at',
  'last_check',
  'stale_reason',
  'stale_since',
  'decided_by',
  'decided_at',
  'created_by_type',
  'created_by_id',
  'created_at',
  'updated_at',
] as const;

type LessonRow = Pick<Selectable<GrowthLessons>, (typeof LESSON_COLUMNS)[number]> & {
  evidence_from: string;
  evidence_to: string;
};

const lessonSelection = [
  ...LESSON_COLUMNS,
  sql<string>`evidence_from::text`.as('evidence_from'),
  sql<string>`evidence_to::text`.as('evidence_to'),
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const numberOrNull = (value: unknown): number | null => (typeof value === 'number' ? value : null);

/** Stored as written; read back defensively all the same. */
export function toEvaluation(value: unknown): Evaluation {
  if (
    !isRecord(value) ||
    typeof value['from'] !== 'string' ||
    typeof value['to'] !== 'string' ||
    typeof value['scopeItems'] !== 'number' ||
    typeof value['otherItems'] !== 'number'
  ) {
    throw new Error('Unexpected lesson evaluation shape from database');
  }
  return {
    outcome: narrow(
      ['holds', 'does_not_hold', 'insufficient'] as const,
      value['outcome'],
      'outcome',
    ),
    from: value['from'],
    to: value['to'],
    scopeItems: value['scopeItems'],
    otherItems: value['otherItems'],
    scopeValue: numberOrNull(value['scopeValue']),
    otherValue: numberOrNull(value['otherValue']),
  };
}

export function toEvidence(value: unknown): LessonEvidence {
  if (
    !isRecord(value) ||
    !Array.isArray(value['itemIds']) ||
    !Array.isArray(value['metricDeltas']) ||
    typeof value['reviewerComments'] !== 'number'
  ) {
    throw new Error('Unexpected lesson evidence shape from database');
  }
  return {
    itemIds: value['itemIds'].filter((id): id is string => typeof id === 'string'),
    metricDeltas: value['metricDeltas'].flatMap((delta) =>
      isRecord(delta) &&
      typeof delta['label'] === 'string' &&
      typeof delta['from'] === 'number' &&
      typeof delta['to'] === 'number'
        ? [{ label: delta['label'], from: delta['from'], to: delta['to'] }]
        : [],
    ),
    reviewerComments: value['reviewerComments'],
  };
}

export function toLesson(row: LessonRow): Lesson {
  return {
    id: row.id as LessonId,
    tenantId: row.tenant_id as TenantId,
    brandId: row.brand_id as BrandId,
    statement: row.statement,
    area: narrow(LESSON_AREAS, row.area, 'lesson area'),
    metric: narrow(LESSON_METRICS, row.metric, 'lesson metric'),
    direction: narrow(LESSON_DIRECTIONS, row.direction, 'lesson direction'),
    scope: {
      format: row.scope_format,
      channel: row.scope_channel,
      hookType: row.scope_hook_type,
      audience: row.scope_audience,
      goal: row.scope_goal,
    },
    evidence: toEvidence(row.evidence),
    evidenceFrom: row.evidence_from,
    evidenceTo: row.evidence_to,
    evaluation: toEvaluation(row.evaluation),
    status: narrow(LESSON_STATUSES, row.status, 'lesson status'),
    pendingAction:
      row.pending_action === null
        ? null
        : narrow(['adopt', 'retire'] as const, row.pending_action, 'pending action'),
    openApprovalId: row.open_approval_id,
    lastConfirmedAt: row.last_confirmed_at,
    lastCheckedAt: row.last_checked_at,
    lastCheck: row.last_check === null ? null : toEvaluation(row.last_check),
    staleReason:
      row.stale_reason === null ? null : narrow(STALE_REASONS, row.stale_reason, 'stale reason'),
    staleSince: row.stale_since,
    decidedBy: row.decided_by as UserId | null,
    decidedAt: row.decided_at,
    createdBy: actor(row.created_by_type, row.created_by_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function lessonStore(trx: ScopedTransaction, tenantId: TenantId): LessonStore {
  const mutable = (lesson: Lesson) => ({
    status: lesson.status,
    pending_action: lesson.pendingAction,
    open_approval_id: lesson.openApprovalId,
    last_confirmed_at: lesson.lastConfirmedAt,
    last_checked_at: lesson.lastCheckedAt,
    last_check: lesson.lastCheck === null ? null : JSON.stringify(lesson.lastCheck),
    stale_reason: lesson.staleReason,
    stale_since: lesson.staleSince,
    decided_by: lesson.decidedBy,
    decided_at: lesson.decidedAt,
  });
  const select = () =>
    trx.selectFrom('growth.lessons').select(lessonSelection).where('tenant_id', '=', tenantId);
  return {
    async insert(lesson) {
      await trx
        .insertInto('growth.lessons')
        .values({
          id: lesson.id,
          tenant_id: tenantId,
          brand_id: lesson.brandId,
          statement: lesson.statement,
          area: lesson.area,
          metric: lesson.metric,
          direction: lesson.direction,
          scope_format: lesson.scope.format,
          scope_channel: lesson.scope.channel,
          scope_hook_type: lesson.scope.hookType,
          scope_audience: lesson.scope.audience,
          scope_goal: lesson.scope.goal,
          evidence: JSON.stringify(lesson.evidence),
          evidence_from: lesson.evidenceFrom,
          evidence_to: lesson.evidenceTo,
          evaluation: JSON.stringify(lesson.evaluation),
          ...mutable(lesson),
          created_by_type: lesson.createdBy.type,
          created_by_id: lesson.createdBy.id,
          created_at: lesson.createdAt,
          updated_at: lesson.updatedAt,
        })
        .execute();
    },

    async update(lesson) {
      const row = await trx
        .updateTable('growth.lessons')
        .set(mutable(lesson))
        .where('tenant_id', '=', tenantId)
        .where('id', '=', lesson.id)
        .returning(lessonSelection)
        .executeTakeFirstOrThrow();
      return toLesson(row);
    },

    async find(brandId, id, forUpdate) {
      let query = select().where('brand_id', '=', brandId).where('id', '=', id);
      if (forUpdate) query = query.forUpdate();
      const row = await query.executeTakeFirst();
      return row === undefined ? undefined : toLesson(row);
    },

    async list(brandId, query) {
      let rows = select().where('brand_id', '=', brandId);
      if (query.status !== undefined) rows = rows.where('status', '=', query.status);
      return (await rows.orderBy('id', 'desc').limit(query.limit).execute()).map(toLesson);
    },

    async approvedForRecheck(limit) {
      const rows = await select()
        .where('status', '=', 'approved')
        .where('pending_action', 'is', null)
        .orderBy('brand_id')
        .orderBy('id')
        .limit(limit)
        .execute();
      return rows.map(toLesson);
    },
  };
}

function settingsStore(trx: ScopedTransaction, tenantId: TenantId): SettingsStore {
  return {
    async find(brandId) {
      const row = await trx
        .selectFrom('growth.settings')
        .select([
          'default_landing_url',
          'line_add_landing_url',
          'booking_landing_url',
          'b2b_quote_landing_url',
          'quote_request_landing_url',
          'phone_call_landing_url',
          'form_lead_landing_url',
          'purchase_landing_url',
          'half_life_weeks',
          'stale_after_weeks',
        ])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .executeTakeFirst();
      if (row === undefined) return undefined;
      return {
        landingPages: {
          default: row.default_landing_url,
          line_add: row.line_add_landing_url,
          booking_request: row.booking_landing_url,
          quote_request: row.quote_request_landing_url,
          b2b_quote: row.b2b_quote_landing_url,
          phone_call: row.phone_call_landing_url,
          form_lead: row.form_lead_landing_url,
          purchase: row.purchase_landing_url,
        },
        halfLifeWeeks: Number(row.half_life_weeks),
        staleAfterWeeks: Number(row.stale_after_weeks),
      } satisfies GrowthSettings;
    },

    async save(brandId, settings, by) {
      const values = {
        default_landing_url: settings.landingPages.default,
        line_add_landing_url: settings.landingPages.line_add,
        booking_landing_url: settings.landingPages.booking_request,
        b2b_quote_landing_url: settings.landingPages.b2b_quote,
        quote_request_landing_url: settings.landingPages.quote_request,
        phone_call_landing_url: settings.landingPages.phone_call,
        form_lead_landing_url: settings.landingPages.form_lead,
        purchase_landing_url: settings.landingPages.purchase,
        half_life_weeks: settings.halfLifeWeeks,
        stale_after_weeks: settings.staleAfterWeeks,
        updated_by_type: by.type,
        updated_by_id: by.id,
      };
      await trx
        .insertInto('growth.settings')
        .values({ tenant_id: tenantId, brand_id: brandId, ...values })
        .onConflict((conflict) => conflict.columns(['tenant_id', 'brand_id']).doUpdateSet(values))
        .execute();
    },
  };
}

/**
 * Playbook lessons as `growth.lesson` approvals, through the approvals service bound to the
 * lesson's own transaction (as content reviews are). The kind is decided only here.
 */
function lessonGate(
  trx: ScopedTransaction,
  scope: ApprovalScope,
  ids: IdGenerator,
  clock: Clock,
): LessonGate {
  const approvals = createApprovalsService({
    uow: createScopedApprovalsUnitOfWork(trx, scope, ids),
    ids,
    clock,
    moduleDecidedKinds: [LESSON_APPROVAL_KIND],
  });
  return {
    async open(request) {
      const opened = await approvals.request({
        id: request.approvalId as ApprovalId,
        tenantId: scope.tenantId,
        kind: LESSON_APPROVAL_KIND,
        subject: { type: 'lesson', id: request.lesson.id },
        requestedBy: request.requestedBy,
        payload: request.summary,
      });
      return opened.ok ? ok(undefined) : opened;
    },

    async decide(decision) {
      const decided = await approvals.decide({
        tenantId: scope.tenantId,
        approvalId: decision.approvalId as ApprovalId,
        kind: LESSON_APPROVAL_KIND,
        decision: decision.decision,
        decidedBy: decision.by,
        ...(decision.note !== undefined && { note: decision.note }),
      });
      return decided.ok ? ok(undefined) : decided;
    },
  };
}

const inspirationColumns = [
  'id',
  'tenant_id',
  'brand_id',
  'url',
  'url_key',
  'host',
  'platform',
  'note',
  'status',
  'learned_summary',
  'learned_takeaway',
  'learned_at',
  'learned_by_type',
  'learned_by_id',
  'added_via',
  'added_by_type',
  'added_by_id',
  'created_at',
  'updated_at',
] as const;

function toInspirationLink(row: Selectable<GrowthInspirationLinks>): InspirationLink {
  return {
    id: row.id as InspirationLinkId,
    tenantId: row.tenant_id as TenantId,
    brandId: row.brand_id as BrandId,
    url: row.url,
    urlKey: row.url_key,
    host: row.host,
    platform: narrow(INSPIRATION_PLATFORMS, row.platform, 'inspiration platform'),
    note: row.note,
    status: narrow(INSPIRATION_STATUSES, row.status, 'inspiration status'),
    learnedSummary: row.learned_summary,
    learnedTakeaway: row.learned_takeaway,
    learnedAt: row.learned_at,
    learnedBy:
      row.learned_by_type === null || row.learned_by_id === null
        ? null
        : actor(row.learned_by_type, row.learned_by_id),
    addedVia: narrow(INSPIRATION_SOURCES, row.added_via, 'inspiration source'),
    addedBy: actor(row.added_by_type, row.added_by_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function inspirationStore(trx: ScopedTransaction, tenantId: TenantId): InspirationStore {
  const scoped = (brandId: BrandId) =>
    trx
      .selectFrom('growth.inspiration_links')
      .select(inspirationColumns)
      .where('tenant_id', '=', tenantId)
      .where('brand_id', '=', brandId);
  return {
    async insert(link) {
      await trx
        .insertInto('growth.inspiration_links')
        .values({
          id: link.id,
          tenant_id: tenantId,
          brand_id: link.brandId,
          url: link.url,
          url_key: link.urlKey,
          host: link.host,
          platform: link.platform,
          note: link.note,
          status: link.status,
          added_via: link.addedVia,
          added_by_type: link.addedBy.type,
          added_by_id: link.addedBy.id,
          created_at: link.createdAt,
          updated_at: link.updatedAt,
        })
        .execute();
    },

    async update(link) {
      const row = await trx
        .updateTable('growth.inspiration_links')
        .set({
          status: link.status,
          note: link.note,
          learned_summary: link.learnedSummary,
          learned_takeaway: link.learnedTakeaway,
          learned_at: link.learnedAt,
          learned_by_type: link.learnedBy?.type ?? null,
          learned_by_id: link.learnedBy?.id ?? null,
        })
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', link.brandId)
        .where('id', '=', link.id)
        .returning(inspirationColumns)
        .executeTakeFirstOrThrow();
      return toInspirationLink(row);
    },

    async find(brandId, id, forUpdate) {
      const query = scoped(brandId).where('id', '=', id);
      const row = await (forUpdate ? query.forUpdate() : query).executeTakeFirst();
      return row === undefined ? undefined : toInspirationLink(row);
    },

    async findByKey(brandId, urlKey, forUpdate) {
      const query = scoped(brandId).where('url_key', '=', urlKey);
      const row = await (forUpdate ? query.forUpdate() : query).executeTakeFirst();
      return row === undefined ? undefined : toInspirationLink(row);
    },

    async list(brandId, query) {
      const base = scoped(brandId);
      const rows = await (
        query.status === undefined
          ? base.where('status', '<>', 'dismissed')
          : base.where('status', '=', query.status)
      )
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(query.limit)
        .execute();
      return rows.map(toInspirationLink);
    },

    async countWaiting(brandId) {
      const row = await trx
        .selectFrom('growth.inspiration_links')
        .select(sql<number>`count(*)::int`.as('waiting'))
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('status', '=', 'new')
        .executeTakeFirstOrThrow();
      return row.waiting;
    },
  };
}

const keyColumns = [
  'id',
  'tenant_id',
  'brand_id',
  'label',
  'answers_questions',
  'created_by',
  'created_at',
  'last_used_at',
  'revoked_at',
] as const;

function toInspirationKey(
  row: Pick<Selectable<GrowthInspirationKeys>, (typeof keyColumns)[number]>,
): InspirationKey {
  return {
    id: row.id as InspirationKeyId,
    tenantId: row.tenant_id as TenantId,
    brandId: row.brand_id as BrandId,
    label: row.label,
    answersQuestions: row.answers_questions,
    createdBy: row.created_by,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
  };
}

function inspirationKeyStore(trx: ScopedTransaction, tenantId: TenantId): InspirationKeyStore {
  const scoped = (brandId: BrandId) =>
    trx
      .selectFrom('growth.inspiration_keys')
      .select(keyColumns)
      .where('tenant_id', '=', tenantId)
      .where('brand_id', '=', brandId);
  return {
    async insert(key, tokenSha256) {
      await trx
        .insertInto('growth.inspiration_keys')
        .values({
          id: key.id,
          tenant_id: tenantId,
          brand_id: key.brandId,
          label: key.label,
          answers_questions: key.answersQuestions,
          token_sha256: Buffer.from(tokenSha256, 'hex'),
          created_by: key.createdBy,
          created_at: key.createdAt,
          updated_at: key.createdAt,
        })
        .execute();
    },
    async find(brandId, id, forUpdate) {
      const query = scoped(brandId).where('id', '=', id);
      const row = await (forUpdate ? query.forUpdate() : query).executeTakeFirst();
      return row === undefined ? undefined : toInspirationKey(row);
    },
    async list(brandId, limit) {
      const rows = await scoped(brandId)
        .where('revoked_at', 'is', null)
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit)
        .execute();
      return rows.map(toInspirationKey);
    },
    async countActive(brandId) {
      const row = await trx
        .selectFrom('growth.inspiration_keys')
        .select(sql<number>`count(*)::int`.as('active'))
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('revoked_at', 'is', null)
        .executeTakeFirstOrThrow();
      return row.active;
    },
    async revoke(id, at) {
      await trx
        .updateTable('growth.inspiration_keys')
        .set({ revoked_at: at, updated_at: at })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', id)
        .where('revoked_at', 'is', null)
        .execute();
    },
    async touch(id, at) {
      await trx
        .updateTable('growth.inspiration_keys')
        .set({ last_used_at: at, updated_at: at })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', id)
        .execute();
    },
  };
}

const questionColumns = [
  'id',
  'tenant_id',
  'brand_id',
  'question',
  'status',
  'asked_by_type',
  'asked_by_id',
  'asked_at',
  'fetched_at',
  'answer',
  'answered_at',
  'answered_key_id',
] as const;

function toInboxQuestion(
  row: Pick<Selectable<GrowthInboxQuestions>, (typeof questionColumns)[number]>,
): InboxQuestion {
  return {
    id: row.id as InboxQuestionId,
    tenantId: row.tenant_id as TenantId,
    brandId: row.brand_id as BrandId,
    question: row.question,
    status: narrow(INBOX_QUESTION_STATUSES, row.status, 'inbox question status'),
    askedBy: actor(row.asked_by_type, row.asked_by_id),
    askedAt: row.asked_at,
    fetchedAt: row.fetched_at,
    answer: row.answer,
    answeredAt: row.answered_at,
    answeredKeyId: row.answered_key_id as InspirationKeyId | null,
  };
}

function inboxQuestionStore(trx: ScopedTransaction, tenantId: TenantId): InboxQuestionStore {
  const scoped = (brandId: BrandId) =>
    trx
      .selectFrom('growth.inbox_questions')
      .select(questionColumns)
      .where('tenant_id', '=', tenantId)
      .where('brand_id', '=', brandId);
  return {
    async insert(question) {
      await trx
        .insertInto('growth.inbox_questions')
        .values({
          id: question.id,
          tenant_id: tenantId,
          brand_id: question.brandId,
          question: question.question,
          status: question.status,
          asked_by_type: question.askedBy.type,
          asked_by_id: question.askedBy.id,
          asked_at: question.askedAt,
        })
        .execute();
    },
    async findForUpdate(brandId, id) {
      const row = await scoped(brandId).where('id', '=', id).forUpdate().executeTakeFirst();
      return row === undefined ? undefined : toInboxQuestion(row);
    },
    async list(brandId, limit) {
      const rows = await scoped(brandId)
        .orderBy('asked_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit)
        .execute();
      return rows.map(toInboxQuestion);
    },
    async countOpen(brandId) {
      const row = await trx
        .selectFrom('growth.inbox_questions')
        .select(sql<number>`count(*)::int`.as('open'))
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('status', '=', 'open')
        .executeTakeFirstOrThrow();
      return row.open;
    },
    async fetchOpen(brandId, at) {
      await trx
        .updateTable('growth.inbox_questions')
        .set({ fetched_at: at })
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('status', '=', 'open')
        .where('fetched_at', 'is', null)
        .execute();
      const rows = await scoped(brandId)
        .where('status', '=', 'open')
        .orderBy('asked_at')
        .orderBy('id')
        .limit(MAX_OPEN_QUESTIONS)
        .execute();
      return rows.map(toInboxQuestion);
    },
    async close(question) {
      await trx
        .updateTable('growth.inbox_questions')
        .set({
          status: question.status,
          fetched_at: question.fetchedAt,
          answer: question.answer,
          answered_at: question.answeredAt,
          answered_key_id: question.answeredKeyId,
        })
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', question.brandId)
        .where('id', '=', question.id)
        .where('status', '=', 'open')
        .executeTakeFirstOrThrow();
    },
  };
}

/**
 * Finds a key outside any tenant: the transaction presents the key's hash and RLS
 * (inspiration_keys_token_lookup, 0088) shows exactly that row, nothing else.
 */
export function createKyselyInspirationKeyLookup(db: Database): InspirationKeyLookup {
  return {
    find: (tokenSha256) =>
      withAccessScope(db, {}, async (trx) => {
        await sql`SELECT set_config('app.inspiration_key_sha256', ${tokenSha256}, true)`.execute(
          trx,
        );
        const row = await trx
          .selectFrom('growth.inspiration_keys')
          .select(['id', 'tenant_id', 'brand_id', 'revoked_at', 'answers_questions'])
          .where('token_sha256', '=', Buffer.from(tokenSha256, 'hex'))
          .executeTakeFirst();
        return row === undefined
          ? undefined
          : {
              id: row.id as InspirationKeyId,
              tenantId: row.tenant_id as TenantId,
              brandId: row.brand_id as BrandId,
              revoked: row.revoked_at !== null,
              answersQuestions: row.answers_questions,
            };
      }),
  };
}

/** One transaction per unit of work: signals, lessons, approvals, audit and outbox together. */
export function createKyselyGrowthUnitOfWork(deps: {
  readonly db: Database;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}): GrowthUnitOfWork {
  return {
    run: (scope, work) =>
      withAccessScope(deps.db, scope, (trx) => {
        const tx: GrowthTransaction = {
          signals: signalStore(trx, scope.tenantId, deps.ids),
          inspiration: inspirationStore(trx, scope.tenantId),
          inspirationKeys: inspirationKeyStore(trx, scope.tenantId),
          inboxQuestions: inboxQuestionStore(trx, scope.tenantId),
          lessons: lessonStore(trx, scope.tenantId),
          settings: settingsStore(trx, scope.tenantId),
          gate: lessonGate(trx, scope, deps.ids, deps.clock),
          effects: {
            audit: (event) =>
              appendAuditEvent(trx, { ...event, tenantId: scope.tenantId }, deps.ids),
            publish: (event) =>
              enqueueOutboxEvent(trx, { ...event, tenantId: scope.tenantId }, deps.ids),
          },
        };
        return work(tx);
      }),
  };
}
