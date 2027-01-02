import {
  createApprovalsService,
  createScopedApprovalsUnitOfWork,
  type ApprovalId,
  type ApprovalScope,
} from '@agency-os/approvals';
import { appendAuditEvent } from '@agency-os/audit';
import {
  withAccessScope,
  type ContentItems,
  type Database,
  type ScopedTransaction,
} from '@agency-os/db';
import { ok, type Clock, type IdGenerator, type TenantId, type UserId } from '@agency-os/kernel';
import { enqueueOutboxEvent } from '@agency-os/outbox';
import type { VaultPublicKey } from '@agency-os/vault';
import { sql, type Selectable } from 'kysely';
import { itemEmbeddingStore } from './kysely-item-embeddings.js';
import { mediaReviewStore } from './kysely-media-reviews.js';
import { mediaAssetStore } from './kysely-media.js';
import { workshopFileStore } from './kysely-workshop.js';
import { productionJobStore } from './kysely-production.js';
import { productionHelperStore } from './kysely-production-helpers.js';
import { ideaStore } from './kysely-ideas.js';
import { instagramPostReadStore } from './kysely-instagram-posts.js';
import { weeklyIdeasStore } from './kysely-weekly-ideas.js';
import { channelResultsStore } from './kysely-channel-results.js';
import { channelCredentials, publishingStore } from './kysely-publishing.js';
import { narrow } from './narrow.js';
import type {
  ContentItemStore,
  ContentTransaction,
  ContentUnitOfWork,
  MetricsStore,
  RecordedMetrics,
  ReviewGate,
  ReviewRoundStore,
} from '../application/ports.js';
import {
  CONTENT_AUDIENCES,
  CONTENT_CHANNELS,
  CONTENT_FORMATS,
  CONTENT_GOALS,
  CONTENT_LANGUAGES,
  CONTENT_REVIEW_KIND,
  HOOK_TYPES,
  REVIEW_SIDES,
  CLIENT_VISIBLE_STATUSES,
  CONTENT_STATUSES,
  type Actor,
  type ActorType,
  type BrandId,
  type ContentItem,
  type ContentItemId,
} from '../domain/content-item.js';
import {
  CHECKED_FIELDS,
  FINDING_KINDS,
  type GuardrailCheck,
  type GuardrailFinding,
} from '../domain/guardrails.js';
import type { MediaAssetId } from '../domain/media.js';
import { METRIC_SOURCES } from '../domain/post-insights.js';

type Row = Selectable<ContentItems>;

const COLUMNS = [
  'id',
  'tenant_id',
  'brand_id',
  'format',
  'channel',
  'audience',
  'language',
  'title',
  'body',
  'hashtags',
  'media_notes',
  'media_links',
  'status',
  'planned_at',
  'live_url',
  'published_at',
  'guardrail_check',
  'review_approval_id',
  'submitted_at',
  'submitted_by_type',
  'submitted_by_id',
  'team_passed_by',
  'team_passed_at',
  'decision',
  'decision_side',
  'decided_by',
  'decided_at',
  'decision_comment',
  'goal',
  'hook',
  'hook_type',
  'trend_signal_ids',
  'variant_group',
  'variant_label',
  'persona_id',
  'created_by_type',
  'created_by_id',
  'created_at',
  'updated_at',
] as const;

const ACTOR_TYPES: readonly ActorType[] = ['user', 'agent', 'system'];

export { narrow } from './narrow.js';

export const actor = (type: string, id: string): Actor => ({
  type: narrow(ACTOR_TYPES, type, 'actor type'),
  id,
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const integer = (value: unknown, what: string): number => {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`Unexpected ${what} in a stored guardrail check`);
  }
  return value;
};

function toFinding(value: unknown): GuardrailFinding {
  if (!isRecord(value) || typeof value['term'] !== 'string') {
    throw new Error('Unexpected finding in a stored guardrail check');
  }
  return {
    kind: narrow(FINDING_KINDS, value['kind'], 'finding kind'),
    term: value['term'],
    field: narrow(CHECKED_FIELDS, value['field'], 'finding field'),
    index: value['index'] === null ? null : integer(value['index'], 'finding index'),
    start: integer(value['start'], 'finding start'),
    end: integer(value['end'], 'finding end'),
  };
}

/** Stored as written by {@link toStoredCheck}; read back defensively all the same. */
export function toGuardrailCheck(value: unknown): GuardrailCheck {
  if (
    !isRecord(value) ||
    typeof value['checkedAt'] !== 'string' ||
    !Array.isArray(value['findings']) ||
    !Array.isArray(value['missingDisclaimers']) ||
    typeof value['truncated'] !== 'boolean'
  ) {
    throw new Error('Unexpected guardrail check shape from database');
  }
  const disclaimers = value['missingDisclaimers'];
  if (!disclaimers.every((item): item is string => typeof item === 'string')) {
    throw new Error('Unexpected disclaimer in a stored guardrail check');
  }
  return {
    profileVersion: integer(value['profileVersion'], 'profile version'),
    checkedAt: new Date(value['checkedAt']),
    findings: value['findings'].map(toFinding),
    missingDisclaimers: disclaimers,
    truncated: value['truncated'],
  };
}

function toStoredCheck(check: GuardrailCheck): string {
  return JSON.stringify({ ...check, checkedAt: check.checkedAt.toISOString() });
}

export function toContentItem(row: Row): ContentItem {
  const review =
    row.review_approval_id !== null &&
    row.submitted_at !== null &&
    row.submitted_by_type !== null &&
    row.submitted_by_id !== null
      ? {
          approvalId: row.review_approval_id,
          submittedAt: row.submitted_at,
          submittedBy: actor(row.submitted_by_type, row.submitted_by_id),
        }
      : null;
  const decision =
    row.decision !== null && row.decided_by !== null && row.decided_at !== null
      ? {
          outcome: narrow(['approved', 'changes_requested'] as const, row.decision, 'decision'),
          by: row.decided_by as UserId,
          side:
            row.decision_side === null
              ? null
              : narrow(REVIEW_SIDES, row.decision_side, 'decision side'),
          at: row.decided_at,
          comment: row.decision_comment,
        }
      : null;
  return {
    id: row.id as ContentItemId,
    tenantId: row.tenant_id as TenantId,
    brandId: row.brand_id as BrandId,
    format: narrow(CONTENT_FORMATS, row.format, 'format'),
    channel: narrow(CONTENT_CHANNELS, row.channel, 'channel'),
    audience: narrow(CONTENT_AUDIENCES, row.audience, 'audience'),
    language: narrow(CONTENT_LANGUAGES, row.language, 'language'),
    title: row.title,
    body: row.body,
    hashtags: row.hashtags,
    mediaNotes: row.media_notes,
    mediaLinks: row.media_links,
    status: narrow(CONTENT_STATUSES, row.status, 'status'),
    plannedAt: row.planned_at,
    goal: row.goal === null ? null : narrow(CONTENT_GOALS, row.goal, 'goal'),
    hook: row.hook,
    hookType: row.hook_type === null ? null : narrow(HOOK_TYPES, row.hook_type, 'hook type'),
    trendSignalIds: row.trend_signal_ids,
    variantGroup: row.variant_group,
    variantLabel: row.variant_label,
    personaId: row.persona_id,
    liveUrl: row.live_url,
    publishedAt: row.published_at,
    guardrailCheck: row.guardrail_check === null ? null : toGuardrailCheck(row.guardrail_check),
    review,
    teamPass:
      row.team_passed_by === null || row.team_passed_at === null
        ? null
        : { by: row.team_passed_by as UserId, at: row.team_passed_at },
    decision,
    createdBy: actor(row.created_by_type, row.created_by_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Every column a writer changes (the id, tenant, brand and author never change). */
function mutableColumns(item: ContentItem) {
  return {
    format: item.format,
    channel: item.channel,
    audience: item.audience,
    language: item.language,
    title: item.title,
    body: item.body,
    hashtags: [...item.hashtags],
    media_notes: item.mediaNotes,
    media_links: [...item.mediaLinks],
    status: item.status,
    planned_at: item.plannedAt,
    goal: item.goal,
    hook: item.hook,
    hook_type: item.hookType,
    trend_signal_ids: [...item.trendSignalIds],
    variant_group: item.variantGroup,
    variant_label: item.variantLabel,
    persona_id: item.personaId,
    live_url: item.liveUrl,
    published_at: item.publishedAt,
    guardrail_check: item.guardrailCheck === null ? null : toStoredCheck(item.guardrailCheck),
    review_approval_id: item.review?.approvalId ?? null,
    submitted_at: item.review?.submittedAt ?? null,
    submitted_by_type: item.review?.submittedBy.type ?? null,
    submitted_by_id: item.review?.submittedBy.id ?? null,
    team_passed_by: item.teamPass?.by ?? null,
    team_passed_at: item.teamPass?.at ?? null,
    decision: item.decision?.outcome ?? null,
    decision_side: item.decision?.side ?? null,
    decided_by: item.decision?.by ?? null,
    decided_at: item.decision?.at ?? null,
    decision_comment: item.decision?.comment ?? null,
  };
}

function itemStore(trx: ScopedTransaction, tenantId: TenantId): ContentItemStore {
  const scoped = (brandId: BrandId) =>
    trx
      .selectFrom('content.items')
      .select(COLUMNS)
      .where('tenant_id', '=', tenantId)
      .where('brand_id', '=', brandId);

  return {
    async insert(item) {
      await trx
        .insertInto('content.items')
        .values({
          id: item.id,
          tenant_id: item.tenantId,
          brand_id: item.brandId,
          ...mutableColumns(item),
          created_by_type: item.createdBy.type,
          created_by_id: item.createdBy.id,
          created_at: item.createdAt,
          updated_at: item.updatedAt,
        })
        .execute();
    },

    async find(brandId, id) {
      const row = await scoped(brandId).where('id', '=', id).executeTakeFirst();
      return row === undefined ? undefined : toContentItem(row);
    },

    async findForUpdate(brandId, id) {
      const row = await scoped(brandId).where('id', '=', id).forUpdate().executeTakeFirst();
      return row === undefined ? undefined : toContentItem(row);
    },

    async update(item) {
      const row = await trx
        .updateTable('content.items')
        .set(mutableColumns(item))
        .where('tenant_id', '=', tenantId)
        .where('id', '=', item.id)
        .returning(COLUMNS)
        .executeTakeFirstOrThrow();
      return toContentItem(row);
    },

    async list(brandId, query) {
      if (query.statuses?.length === 0) return [];
      let select = scoped(brandId);
      select =
        query.statuses === undefined
          ? select.where('status', '<>', 'archived')
          : select.where('status', 'in', [...query.statuses]);
      if (query.before !== undefined) select = select.where('id', '<', query.before);
      const rows = await select.orderBy('id', 'desc').limit(query.limit).execute();
      return rows.map(toContentItem);
    },

    async plannedBetween(brandId, window, limit, statuses) {
      const planned = scoped(brandId)
        .where('planned_at', '>=', window.start)
        .where('planned_at', '<', window.end);
      const rows = await (
        statuses === undefined
          ? planned.where('status', '<>', 'archived')
          : planned.where('status', 'in', [...statuses])
      )
        .orderBy('planned_at')
        .orderBy('id')
        .limit(limit)
        .execute();
      return rows.map(toContentItem);
    },
  };
}

const METRIC_COLUMNS = [
  'reach',
  'engagements',
  'link_clicks',
  'bookings',
  'saves',
  'shares',
  'source',
  'collected_at',
  'recorded_by_type',
  'recorded_by_id',
  'updated_at',
] as const;

/** `bigint` arrives as a string; the CHECK keeps every value within 0–1,000,000,000. */
const count = (value: string | number | bigint): number => Number(value);

function toRecordedMetrics(row: {
  reach: string;
  engagements: string;
  link_clicks: string;
  bookings: string;
  saves: string;
  shares: string;
  source: string;
  collected_at: Date | null;
  recorded_by_type: string;
  recorded_by_id: string;
  updated_at: Date;
}): RecordedMetrics {
  return {
    reach: count(row.reach),
    engagements: count(row.engagements),
    linkClicks: count(row.link_clicks),
    bookings: count(row.bookings),
    saves: count(row.saves),
    shares: count(row.shares),
    source: narrow(METRIC_SOURCES, row.source, 'metric source'),
    collectedAt: row.collected_at,
    recordedAt: row.updated_at,
    recordedBy: actor(row.recorded_by_type, row.recorded_by_id),
  };
}

function metricsStore(trx: ScopedTransaction, tenantId: TenantId): MetricsStore {
  return {
    async record(_brandId, itemId, metrics, by) {
      const values = {
        reach: metrics.reach,
        engagements: metrics.engagements,
        link_clicks: metrics.linkClicks,
        bookings: metrics.bookings,
        source: 'manual',
        recorded_by_type: by.type,
        recorded_by_id: by.id,
      };
      const row = await trx
        .insertInto('content.item_metrics')
        .values({ tenant_id: tenantId, item_id: itemId, ...values })
        .onConflict((conflict) => conflict.columns(['tenant_id', 'item_id']).doUpdateSet(values))
        .returning(METRIC_COLUMNS)
        .executeTakeFirstOrThrow();
      return toRecordedMetrics(row);
    },

    async recordPlatform(_brandId, itemId, metrics, collectedAt, by) {
      const values = {
        reach: metrics.reach,
        engagements: metrics.engagements,
        saves: metrics.saves,
        shares: metrics.shares,
        source: 'platform',
        collected_at: collectedAt,
        recorded_by_type: by.type,
        recorded_by_id: by.id,
      };
      const row = await trx
        .insertInto('content.item_metrics')
        .values({
          tenant_id: tenantId,
          item_id: itemId,
          link_clicks: 0,
          bookings: 0,
          ...values,
        })
        .onConflict((conflict) => conflict.columns(['tenant_id', 'item_id']).doUpdateSet(values))
        .returning(METRIC_COLUMNS)
        .executeTakeFirstOrThrow();
      return toRecordedMetrics(row);
    },

    async find(brandId, itemId) {
      const row = await trx
        .selectFrom('content.item_metrics as m')
        .innerJoin('content.items as i', (join) =>
          join.onRef('i.tenant_id', '=', 'm.tenant_id').onRef('i.id', '=', 'm.item_id'),
        )
        .select(METRIC_COLUMNS.map((column) => `m.${column}` as const))
        .where('m.tenant_id', '=', tenantId)
        .where('m.item_id', '=', itemId)
        .where('i.brand_id', '=', brandId)
        .executeTakeFirst();
      return row === undefined ? undefined : toRecordedMetrics(row);
    },

    async summary(brandId, window) {
      const rows = await trx
        .selectFrom('content.items as i')
        .leftJoin('content.item_metrics as m', (join) =>
          join.onRef('m.tenant_id', '=', 'i.tenant_id').onRef('m.item_id', '=', 'i.id'),
        )
        .select([
          'i.format',
          'i.channel',
          sql<number>`count(*)::int`.as('published'),
          sql<number>`count(m.item_id)::int`.as('measured'),
          sql<string>`coalesce(sum(m.reach), 0)`.as('reach'),
          sql<string>`coalesce(sum(m.engagements), 0)`.as('engagements'),
          sql<string>`coalesce(sum(m.link_clicks), 0)`.as('link_clicks'),
          sql<string>`coalesce(sum(m.bookings), 0)`.as('bookings'),
          sql<string>`coalesce(sum(m.saves), 0)`.as('saves'),
          sql<string>`coalesce(sum(m.shares), 0)`.as('shares'),
        ])
        .where('i.tenant_id', '=', tenantId)
        .where('i.brand_id', '=', brandId)
        .where('i.published_at', '>=', window.start)
        .where('i.published_at', '<', window.end)
        .groupBy(['i.format', 'i.channel'])
        .orderBy('i.format')
        .orderBy('i.channel')
        .execute();
      return rows.map((row) => ({
        format: narrow(CONTENT_FORMATS, row.format, 'format'),
        channel: narrow(CONTENT_CHANNELS, row.channel, 'channel'),
        published: row.published,
        measured: row.measured,
        reach: count(row.reach),
        engagements: count(row.engagements),
        linkClicks: count(row.link_clicks),
        bookings: count(row.bookings),
        saves: count(row.saves),
        shares: count(row.shares),
      }));
    },
  };
}

function roundStore(trx: ScopedTransaction, tenantId: TenantId): ReviewRoundStore {
  return {
    async count(itemId) {
      const row = await trx
        .selectFrom('content.item_reviews')
        .select(sql<number>`count(*)::int`.as('rounds'))
        .where('tenant_id', '=', tenantId)
        .where('item_id', '=', itemId)
        .executeTakeFirstOrThrow();
      return row.rounds;
    },

    async insert(round, shown) {
      await trx
        .insertInto('content.item_reviews')
        .values({
          id: round.approvalId,
          tenant_id: tenantId,
          brand_id: round.brandId,
          item_id: round.itemId,
          round: round.round,
          submitted_at: round.submittedAt,
          findings: round.findings,
          missing_disclaimers: round.missingDisclaimers,
          outcome: round.outcome,
          decided_at: round.decidedAt,
          body: shown.body,
          hashtags: [...shown.hashtags],
          media_ids: [...shown.mediaIds],
        })
        .execute();
    },

    async decide(approvalId, decision) {
      await trx
        .updateTable('content.item_reviews')
        .set({
          outcome: decision.outcome,
          decided_at: decision.decidedAt,
          decision_side: decision.side,
          comment: decision.comment,
        })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', approvalId)
        .execute();
    },

    async decided(itemId, side) {
      let query = trx
        .selectFrom('content.item_reviews')
        .select([
          'round',
          'outcome',
          'decided_at',
          'decision_side',
          'comment',
          'body',
          'hashtags',
          'media_ids',
        ])
        .where('tenant_id', '=', tenantId)
        .where('item_id', '=', itemId)
        .where('outcome', 'is not', null);
      if (side !== undefined) query = query.where('decision_side', '=', side);
      const rows = await query.orderBy('round', 'desc').execute();
      return rows.map((row) => ({
        round: Number(row.round),
        outcome: narrow(ROUND_OUTCOMES, row.outcome, 'review outcome'),
        /* v8 ignore next -- the decision pair CHECK: a round with an outcome has its time. */
        decidedAt: row.decided_at ?? new Date(0),
        side: row.decision_side === null ? null : narrow(REVIEW_SIDES, row.decision_side, 'side'),
        comment: row.comment,
        shown:
          row.body === null
            ? null
            : {
                body: row.body,
                hashtags: row.hashtags ?? [],
                mediaIds: (row.media_ids ?? []) as MediaAssetId[],
              },
      }));
    },

    async shownToClient(brandId, assetId) {
      const row = await trx
        .selectFrom('content.item_reviews as r')
        .innerJoin('content.items as i', (join) =>
          join.onRef('i.tenant_id', '=', 'r.tenant_id').onRef('i.id', '=', 'r.item_id'),
        )
        .select('r.id')
        .where('r.tenant_id', '=', tenantId)
        .where('r.brand_id', '=', brandId)
        .where('r.decision_side', '=', 'client')
        .where(sql<boolean>`r.media_ids @> ARRAY[${assetId}]::uuid[]`)
        .where('i.status', 'in', [...CLIENT_VISIBLE_STATUSES])
        .limit(1)
        .executeTakeFirst();
      return row !== undefined;
    },
  };
}

const ROUND_OUTCOMES = ['approved', 'changes_requested'] as const;

/**
 * Content reviews as `content.review` approvals, through the approvals service bound to the
 * item's own transaction. The kind is decided only here (the generic decision route refuses it),
 * so the item and its approval can never disagree.
 */
function reviewGate(
  trx: ScopedTransaction,
  scope: ApprovalScope,
  ids: IdGenerator,
  clock: Clock,
): ReviewGate {
  const approvals = createApprovalsService({
    uow: createScopedApprovalsUnitOfWork(trx, scope, ids),
    ids,
    clock,
    moduleDecidedKinds: [CONTENT_REVIEW_KIND],
  });
  return {
    async open(request) {
      const opened = await approvals.request({
        id: request.approvalId as ApprovalId,
        tenantId: scope.tenantId,
        kind: CONTENT_REVIEW_KIND,
        subject: { type: 'content_item', id: request.item.id },
        requestedBy: request.requestedBy,
        payload: request.summary,
      });
      return opened.ok ? ok(undefined) : opened;
    },

    async decide(decision) {
      const decided = await approvals.decide({
        tenantId: scope.tenantId,
        approvalId: decision.approvalId as ApprovalId,
        kind: CONTENT_REVIEW_KIND,
        decision: decision.decision,
        decidedBy: decision.by,
        ...(decision.note !== undefined && { note: decision.note }),
      });
      return decided.ok ? ok(undefined) : decided;
    },
  };
}

/** One transaction per unit of work: item, approval, audit and outbox commit together. */
export function createKyselyContentUnitOfWork(deps: {
  readonly db: Database;
  readonly ids: IdGenerator;
  readonly clock: Clock;
  /** Seals channel tokens; needed only where channels are connected (the API). */
  readonly vaultKey?: VaultPublicKey | undefined;
}): ContentUnitOfWork {
  return {
    run: (scope, work) =>
      withAccessScope(deps.db, scope, (trx) => {
        const tx: ContentTransaction = {
          items: itemStore(trx, scope.tenantId),
          metrics: metricsStore(trx, scope.tenantId),
          reviews: reviewGate(trx, scope, deps.ids, deps.clock),
          rounds: roundStore(trx, scope.tenantId),
          embeddings: itemEmbeddingStore(trx, scope.tenantId),
          media: mediaAssetStore(trx, scope.tenantId),
          mediaReviews: mediaReviewStore(trx, scope.tenantId),
          production: productionJobStore(trx, scope.tenantId),
          helpers: productionHelperStore(trx, scope.tenantId),
          workshop: workshopFileStore(trx, scope.tenantId),
          ideas: ideaStore(trx, scope.tenantId),
          publishing: publishingStore(trx, scope.tenantId),
          channels: channelResultsStore(trx, scope.tenantId, deps.ids),
          weeklyIdeas: weeklyIdeasStore(trx, scope.tenantId),
          instagramPosts: instagramPostReadStore(trx, scope.tenantId),
          credentials: channelCredentials(trx, scope.tenantId, deps),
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
