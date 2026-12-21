import { appendAuditEvent } from '@agency-os/audit';
import { withAccessScope, type Database, type ScopedTransaction } from '@agency-os/db';
import { AppError, err, ok, type IdGenerator, type Result } from '@agency-os/kernel';
import { enqueueOutboxEvent } from '@agency-os/outbox';
import { sql } from 'kysely';
import type {
  ApprovalGateway,
  LocalSearchScope,
  LocalSearchStore,
  LocalSearchUnitOfWork,
  PageOf,
} from '../application/ports.js';
import type { AreaPage } from '../domain/area-page.js';
import {
  FACT_CHECK_STATUSES,
  FACT_TOPICS,
  FIX_TARGETS,
  GEO_ASSISTANTS,
  VERDICTS,
  type GeoFactCheck,
} from '../domain/geo-fact-check.js';
import type {
  ActorRef,
  AreaPageId,
  BrandId,
  GeoFactCheckId,
  LocationId,
  PerformancePeriodId,
  RatingSnapshotId,
  ReviewId,
  ReviewReplyId,
  ReviewRequestId,
  SearchTermId,
} from '../domain/ids.js';
import { DAYS, type Location, type OpeningHours } from '../domain/location.js';
import {
  COUNT_KEYS,
  PERFORMANCE_SOURCES,
  type PerformanceCounts,
  type PerformancePeriod,
} from '../domain/performance.js';
import { RATING_SOURCES, type RatingSnapshot } from '../domain/rating.js';
import { REPLY_STATUSES, type ReviewReply } from '../domain/reply.js';
import { ESCALATIONS, type Review } from '../domain/review.js';
import type { SearchTerm } from '../domain/search-term.js';
import {
  CONTACT_KINDS,
  REQUEST_CHANNELS,
  REQUEST_STATUSES,
  REQUEST_TRIGGERS,
  SKIP_REASONS,
  type ReviewRequest,
} from '../domain/review-request.js';

/** Values the CHECK constraints guarantee; anything else is a bug worth failing loudly on. */
function narrow<T extends string>(allowed: readonly T[], value: string, what: string): T {
  /* v8 ignore next 3 -- the column's CHECK lists exactly these values. */
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`Unexpected ${what} value from database`);
  }
  return value as T;
}

const ACTOR_TYPES = ['user', 'agent', 'system'] as const;
const actor = (type: string, id: string): ActorRef => ({
  type: narrow(ACTOR_TYPES, type, 'actor type'),
  id,
});

/** int8 arrives as a string; every int8 here is bounded far inside safe integers by a CHECK. */
const int = (value: string | number): number => Number(value);

function pgError(error: unknown): { code?: string; constraint?: string } {
  /* v8 ignore next -- node-postgres always rejects with an Error object. */
  if (typeof error !== 'object' || error === null) return {};
  const fields = error as { code?: unknown; constraint?: unknown };
  return {
    ...(typeof fields.code === 'string' && { code: fields.code }),
    ...(typeof fields.constraint === 'string' && { constraint: fields.constraint }),
  };
}

const DUPLICATE_REASONS: Readonly<Record<string, string>> = {
  locations_brand_place_key: 'location_exists',
  locations_brand_store_code_key: 'store_code_exists',
  search_terms_one_per_term: 'term_exists',
  rating_snapshots_one_per_day: 'snapshot_exists',
  review_replies_one_live_per_review: 'reply_exists',
  area_pages_one_per_area: 'area_page_exists',
  review_requests_trigger_key: 'request_exists',
};

/**
 * Maps the database refusals a caller can cause to typed errors; anything else is a bug and
 * propagates. Missing parents are NOT_FOUND; duplicates are CONFLICT with the reason.
 */
async function guarded<T>(
  trx: ScopedTransaction,
  write: () => Promise<T>,
): Promise<Result<T, AppError>> {
  // A failed statement aborts a PostgreSQL transaction; the savepoint keeps it usable, so the
  // use case can return the refusal and the transaction still ends cleanly.
  await sql`SAVEPOINT local_search_write`.execute(trx);
  try {
    const written = await write();
    await sql`RELEASE SAVEPOINT local_search_write`.execute(trx);
    return ok(written);
  } catch (error) {
    await sql`ROLLBACK TO SAVEPOINT local_search_write`.execute(trx);
    const { code, constraint } = pgError(error);
    if (code === '23503') {
      return err(new AppError('NOT_FOUND', 'A referenced record was not found'));
    }
    /* v8 ignore start -- every unique index a write can hit is in DUPLICATE_REASONS, and the
       domain checks the CHECKs first; anything else is a bug and propagates. */
    if (code === '23P01') {
      // The exclusion on performance_periods: another period of the listing shares a day.
      return err(
        new AppError(
          'CONFLICT',
          'Another period of this listing already covers some of these days',
          {
            details: { reason: 'period_overlap' },
          },
        ),
      );
    }
    if (code === '23505') {
      return err(
        new AppError('CONFLICT', 'The record already exists', {
          details: { reason: DUPLICATE_REASONS[constraint ?? ''] ?? 'duplicate' },
        }),
      );
    }
    throw error;
    /* v8 ignore stop */
  }
}

function page<T extends { readonly id: string }>(rows: readonly T[], limit: number): PageOf<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return rows.length > limit && last !== undefined ? { items, nextAfter: last.id } : { items };
}

// ---- locations -------------------------------------------------------------------------------

const LOCATION_COLUMNS = [
  'id',
  'brand_id',
  'place_id',
  'store_code',
  'maps_url',
  'review_url',
  'name',
  'address',
  'categories',
  'hours',
  'verified',
  'manager_access',
  'created_by_type',
  'created_by_id',
  'created_at',
  'updated_at',
] as const;

interface LocationRow {
  id: string;
  brand_id: string;
  place_id: string | null;
  store_code: string | null;
  maps_url: string | null;
  review_url: string | null;
  name: string;
  address: string | null;
  categories: string[];
  hours: unknown;
  verified: boolean;
  manager_access: boolean;
  created_by_type: string;
  created_by_id: string;
  created_at: Date;
  updated_at: Date;
}

/** Opening hours as the module wrote them (validated on the way in). */
function hoursOf(value: unknown): OpeningHours[] {
  /* v8 ignore start -- the module writes validated hours and the CHECK keeps an array. */
  if (!Array.isArray(value)) throw new Error('Unexpected hours value from database');
  return (value as readonly unknown[]).map((entry) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('Unexpected hours entry from database');
    }
    const { day, opens, closes } = entry as Record<string, unknown>;
    if (typeof day !== 'string' || typeof opens !== 'string' || typeof closes !== 'string') {
      throw new Error('Unexpected hours entry from database');
    }
    /* v8 ignore stop */
    return { day: narrow(DAYS, day, 'day'), opens, closes };
  });
}

function toLocation(row: LocationRow): Location {
  return {
    id: row.id as LocationId,
    brandId: row.brand_id as BrandId,
    placeId: row.place_id,
    storeCode: row.store_code,
    mapsUrl: row.maps_url,
    reviewUrl: row.review_url,
    name: row.name,
    address: row.address,
    categories: row.categories,
    hours: hoursOf(row.hours),
    verified: row.verified,
    managerAccess: row.manager_access,
    createdBy: actor(row.created_by_type, row.created_by_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ---- rating snapshots ------------------------------------------------------------------------

const SNAPSHOT_COLUMNS = [
  'id',
  'brand_id',
  'location_id',
  'rating_x100',
  'review_count',
  'source',
  'recorded_by_type',
  'recorded_by_id',
  'created_at',
] as const;
const capturedOnText = sql<string>`captured_on::text`.as('captured_on');

interface SnapshotRow {
  id: string;
  brand_id: string;
  location_id: string;
  captured_on: string;
  rating_x100: string;
  review_count: string;
  source: string;
  recorded_by_type: string;
  recorded_by_id: string;
  created_at: Date;
}

function toSnapshot(row: SnapshotRow): RatingSnapshot {
  return {
    id: row.id as RatingSnapshotId,
    brandId: row.brand_id as BrandId,
    locationId: row.location_id as LocationId,
    capturedOn: row.captured_on,
    ratingX100: int(row.rating_x100),
    reviewCount: int(row.review_count),
    source: narrow(RATING_SOURCES, row.source, 'rating source'),
    recordedBy: actor(row.recorded_by_type, row.recorded_by_id),
    createdAt: row.created_at,
  };
}

// ---- performance periods and search terms ------------------------------------------------------

const PERIOD_COLUMNS = [
  'id',
  'brand_id',
  'location_id',
  'search_mobile',
  'search_desktop',
  'maps_mobile',
  'maps_desktop',
  'calls',
  'messages',
  'bookings',
  'directions',
  'website_clicks',
  'source',
  'file_sha256',
  'recorded_by_type',
  'recorded_by_id',
  'created_at',
  'updated_at',
] as const;
const periodStartText = sql<string>`period_start::text`.as('period_start');
const periodEndText = sql<string>`period_end::text`.as('period_end');

interface PeriodRow {
  id: string;
  brand_id: string;
  location_id: string;
  period_start: string;
  period_end: string;
  search_mobile: string;
  search_desktop: string;
  maps_mobile: string;
  maps_desktop: string;
  calls: string;
  messages: string;
  bookings: string;
  directions: string;
  website_clicks: string;
  source: string;
  file_sha256: string | null;
  recorded_by_type: string;
  recorded_by_id: string;
  created_at: Date;
  updated_at: Date;
}

function toCounts(row: PeriodRow): PerformanceCounts {
  const columns: Readonly<Record<(typeof COUNT_KEYS)[number], string>> = {
    searchMobile: row.search_mobile,
    searchDesktop: row.search_desktop,
    mapsMobile: row.maps_mobile,
    mapsDesktop: row.maps_desktop,
    calls: row.calls,
    messages: row.messages,
    bookings: row.bookings,
    directions: row.directions,
    websiteClicks: row.website_clicks,
  };
  return Object.fromEntries(COUNT_KEYS.map((key) => [key, int(columns[key])])) as Record<
    (typeof COUNT_KEYS)[number],
    number
  >;
}

function toPeriod(row: PeriodRow): PerformancePeriod {
  return {
    id: row.id as PerformancePeriodId,
    brandId: row.brand_id as BrandId,
    locationId: row.location_id as LocationId,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    counts: toCounts(row),
    source: narrow(PERFORMANCE_SOURCES, row.source, 'performance source'),
    fileSha256: row.file_sha256,
    recordedBy: actor(row.recorded_by_type, row.recorded_by_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const countColumns = (counts: PerformanceCounts) => ({
  search_mobile: counts.searchMobile,
  search_desktop: counts.searchDesktop,
  maps_mobile: counts.mapsMobile,
  maps_desktop: counts.mapsDesktop,
  calls: counts.calls,
  messages: counts.messages,
  bookings: counts.bookings,
  directions: counts.directions,
  website_clicks: counts.websiteClicks,
});

const TERM_COLUMNS = [
  'id',
  'brand_id',
  'location_id',
  'term',
  'impressions',
  'impressions_is_upper_bound',
  'recorded_by_type',
  'recorded_by_id',
  'created_at',
  'updated_at',
] as const;

interface TermRow {
  id: string;
  brand_id: string;
  location_id: string;
  period_start: string;
  period_end: string;
  term: string;
  impressions: string;
  impressions_is_upper_bound: boolean;
  recorded_by_type: string;
  recorded_by_id: string;
  created_at: Date;
  updated_at: Date;
}

function toTerm(row: TermRow): SearchTerm {
  return {
    id: row.id as SearchTermId,
    brandId: row.brand_id as BrandId,
    locationId: row.location_id as LocationId,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    term: row.term,
    impressions: int(row.impressions),
    isUpperBound: row.impressions_is_upper_bound,
    recordedBy: actor(row.recorded_by_type, row.recorded_by_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ---- reviews ---------------------------------------------------------------------------------

const REVIEW_COLUMNS = [
  'id',
  'brand_id',
  'location_id',
  'external_hash',
  'rating',
  'body',
  'redacted_items',
  'owner_replied',
  'escalation',
  'escalated_at',
  'resolved_by',
  'resolved_at',
  'resolution_note',
  'imported_by_type',
  'imported_by_id',
  'created_at',
] as const;
const reviewedOnText = sql<string>`reviewed_on::text`.as('reviewed_on');

interface ReviewRow {
  id: string;
  brand_id: string;
  location_id: string;
  external_hash: string;
  rating: string;
  reviewed_on: string;
  body: string | null;
  redacted_items: string;
  owner_replied: boolean;
  escalation: string;
  escalated_at: Date | null;
  resolved_by: string | null;
  resolved_at: Date | null;
  resolution_note: string | null;
  imported_by_type: string;
  imported_by_id: string;
  created_at: Date;
}

function toReview(row: ReviewRow): Review {
  return {
    id: row.id as ReviewId,
    brandId: row.brand_id as BrandId,
    locationId: row.location_id as LocationId,
    externalHash: row.external_hash,
    rating: int(row.rating),
    reviewedOn: row.reviewed_on,
    body: row.body,
    redactedItems: int(row.redacted_items),
    ownerReplied: row.owner_replied,
    escalation: narrow(ESCALATIONS, row.escalation, 'escalation'),
    escalatedAt: row.escalated_at,
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at,
    resolutionNote: row.resolution_note,
    importedBy: actor(row.imported_by_type, row.imported_by_id),
    createdAt: row.created_at,
  };
}

// ---- replies ---------------------------------------------------------------------------------

const REPLY_COLUMNS = [
  'id',
  'brand_id',
  'review_id',
  'body',
  'status',
  'approval_id',
  'decided_by',
  'decided_at',
  'decision_note',
  'posted_by',
  'posted_at',
  'created_by_type',
  'created_by_id',
  'created_at',
  'updated_at',
] as const;

interface ReplyRow {
  id: string;
  brand_id: string;
  review_id: string;
  body: string;
  status: string;
  approval_id: string | null;
  decided_by: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  posted_by: string | null;
  posted_at: Date | null;
  created_by_type: string;
  created_by_id: string;
  created_at: Date;
  updated_at: Date;
}

function toReply(row: ReplyRow): ReviewReply {
  return {
    id: row.id as ReviewReplyId,
    brandId: row.brand_id as BrandId,
    reviewId: row.review_id as ReviewId,
    body: row.body,
    status: narrow(REPLY_STATUSES, row.status, 'reply status'),
    approvalId: row.approval_id,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    decisionNote: row.decision_note,
    doneBy: row.posted_by,
    doneAt: row.posted_at,
    createdBy: actor(row.created_by_type, row.created_by_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ---- requests --------------------------------------------------------------------------------

const REQUEST_COLUMNS = [
  'id',
  'brand_id',
  'location_id',
  'contact_kind',
  'contact_ref',
  'trigger_kind',
  'trigger_ref',
  'channel',
  'message',
  'status',
  'skip_reason',
  'approval_id',
  'decided_by',
  'decided_at',
  'decision_note',
  'sent_by',
  'sent_at',
  'created_by_type',
  'created_by_id',
  'created_at',
  'updated_at',
] as const;

interface RequestRow {
  id: string;
  brand_id: string;
  location_id: string | null;
  contact_kind: string;
  contact_ref: string;
  trigger_kind: string;
  trigger_ref: string | null;
  channel: string;
  message: string | null;
  status: string;
  skip_reason: string | null;
  approval_id: string | null;
  decided_by: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  sent_by: string | null;
  sent_at: Date | null;
  created_by_type: string;
  created_by_id: string;
  created_at: Date;
  updated_at: Date;
}

function toRequest(row: RequestRow): ReviewRequest {
  return {
    id: row.id as ReviewRequestId,
    brandId: row.brand_id as BrandId,
    locationId: row.location_id as LocationId | null,
    contact: {
      kind: narrow(CONTACT_KINDS, row.contact_kind, 'contact kind'),
      ref: row.contact_ref,
    },
    trigger: narrow(REQUEST_TRIGGERS, row.trigger_kind, 'trigger'),
    triggerRef: row.trigger_ref,
    channel: narrow(REQUEST_CHANNELS, row.channel, 'channel'),
    message: row.message,
    status: narrow(REQUEST_STATUSES, row.status, 'request status'),
    skipReason:
      row.skip_reason === null ? null : narrow(SKIP_REASONS, row.skip_reason, 'skip reason'),
    approvalId: row.approval_id,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    decisionNote: row.decision_note,
    doneBy: row.sent_by,
    doneAt: row.sent_at,
    createdBy: actor(row.created_by_type, row.created_by_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ---- area pages and fact checks --------------------------------------------------------------

const AREA_COLUMNS = [
  'id',
  'brand_id',
  'area',
  'area_key',
  'keywords',
  'content_item_id',
  'created_by_type',
  'created_by_id',
  'created_at',
] as const;

interface AreaRow {
  id: string;
  brand_id: string;
  area: string;
  area_key: string;
  keywords: string[];
  content_item_id: string;
  created_by_type: string;
  created_by_id: string;
  created_at: Date;
}

function toAreaPage(row: AreaRow): AreaPage {
  return {
    id: row.id as AreaPageId,
    brandId: row.brand_id as BrandId,
    area: row.area,
    areaKey: row.area_key,
    keywords: row.keywords,
    contentItemId: row.content_item_id,
    createdBy: actor(row.created_by_type, row.created_by_id),
    createdAt: row.created_at,
  };
}

const FACT_COLUMNS = [
  'id',
  'brand_id',
  'observation_id',
  'assistant',
  'question',
  'answer_excerpt',
  'topic',
  'profile_fact',
  'verdict',
  'proposed_fix',
  'fix_target',
  'status',
  'resolved_by',
  'resolved_at',
  'resolution_note',
  'created_by_type',
  'created_by_id',
  'created_at',
  'updated_at',
] as const;
const observedOnText = sql<string>`observed_on::text`.as('observed_on');

interface FactRow {
  id: string;
  brand_id: string;
  observation_id: string | null;
  assistant: string;
  observed_on: string;
  question: string;
  answer_excerpt: string;
  topic: string;
  profile_fact: string;
  verdict: string;
  proposed_fix: string | null;
  fix_target: string | null;
  status: string;
  resolved_by: string | null;
  resolved_at: Date | null;
  resolution_note: string | null;
  created_by_type: string;
  created_by_id: string;
  created_at: Date;
  updated_at: Date;
}

function toFactCheck(row: FactRow): GeoFactCheck {
  return {
    id: row.id as GeoFactCheckId,
    brandId: row.brand_id as BrandId,
    observationId: row.observation_id,
    assistant: narrow(GEO_ASSISTANTS, row.assistant, 'assistant'),
    observedOn: row.observed_on,
    question: row.question,
    answerExcerpt: row.answer_excerpt,
    topic: narrow(FACT_TOPICS, row.topic, 'topic'),
    profileFact: row.profile_fact,
    verdict: narrow(VERDICTS, row.verdict, 'verdict'),
    proposedFix: row.proposed_fix,
    fixTarget: row.fix_target === null ? null : narrow(FIX_TARGETS, row.fix_target, 'fix target'),
    status: narrow(FACT_CHECK_STATUSES, row.status, 'fact check status'),
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at,
    resolutionNote: row.resolution_note,
    createdBy: actor(row.created_by_type, row.created_by_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function store(trx: ScopedTransaction, scope: LocalSearchScope): LocalSearchStore {
  const tenantId = scope.tenantId;

  const approvalValues = (item: ReviewReply | ReviewRequest) => ({
    status: item.status,
    approval_id: item.approvalId,
    decided_by: item.decidedBy,
    decided_at: item.decidedAt,
    decision_note: item.decisionNote,
  });

  return {
    insertLocation: (location) =>
      guarded(trx, async () =>
        toLocation(
          await trx
            .insertInto('local_search.locations')
            .values({
              id: location.id,
              tenant_id: tenantId,
              brand_id: location.brandId,
              place_id: location.placeId,
              store_code: location.storeCode,
              maps_url: location.mapsUrl,
              review_url: location.reviewUrl,
              name: location.name,
              address: location.address,
              categories: [...location.categories],
              hours: JSON.stringify(location.hours),
              verified: location.verified,
              manager_access: location.managerAccess,
              created_by_type: location.createdBy.type,
              created_by_id: location.createdBy.id,
            })
            .returning(LOCATION_COLUMNS)
            .executeTakeFirstOrThrow(),
        ),
      ),

    async findLocation(brandId, id, lock) {
      let query = trx
        .selectFrom('local_search.locations')
        .select(LOCATION_COLUMNS)
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('id', '=', id);
      if (lock === 'update') query = query.forUpdate();
      const row = await query.executeTakeFirst();
      return row === undefined ? undefined : toLocation(row);
    },

    updateLocation: (location) =>
      guarded(trx, async () =>
        toLocation(
          await trx
            .updateTable('local_search.locations')
            .set({
              place_id: location.placeId,
              store_code: location.storeCode,
              maps_url: location.mapsUrl,
              review_url: location.reviewUrl,
              name: location.name,
              address: location.address,
              categories: [...location.categories],
              hours: JSON.stringify(location.hours),
              verified: location.verified,
              manager_access: location.managerAccess,
            })
            .where('tenant_id', '=', tenantId)
            .where('id', '=', location.id)
            .returning(LOCATION_COLUMNS)
            .executeTakeFirstOrThrow(),
        ),
      ),

    async listLocations(brandId) {
      const rows = await trx
        .selectFrom('local_search.locations')
        .select(LOCATION_COLUMNS)
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .orderBy('id')
        // A brand has a handful of listings; the cap keeps a bug from reading thousands.
        .limit(200)
        .execute();
      return rows.map(toLocation);
    },

    async listingFacts(brandId) {
      const row = await trx
        .selectFrom('local_search.locations')
        .select([
          sql<string>`count(*)`.as('locations'),
          sql<string>`count(*) FILTER (WHERE manager_access)`.as('manager_access'),
          sql<string>`count(*) FILTER (WHERE verified)`.as('verified'),
        ])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .executeTakeFirstOrThrow();
      return {
        locations: int(row.locations),
        managerAccess: int(row.manager_access),
        verified: int(row.verified),
      };
    },

    insertSnapshot: (snapshot) =>
      guarded(trx, async () =>
        toSnapshot(
          await trx
            .insertInto('local_search.rating_snapshots')
            .values({
              id: snapshot.id,
              tenant_id: tenantId,
              brand_id: snapshot.brandId,
              location_id: snapshot.locationId,
              captured_on: snapshot.capturedOn,
              rating_x100: snapshot.ratingX100,
              review_count: snapshot.reviewCount,
              source: snapshot.source,
              recorded_by_type: snapshot.recordedBy.type,
              recorded_by_id: snapshot.recordedBy.id,
            })
            .returning([...SNAPSHOT_COLUMNS, capturedOnText])
            .executeTakeFirstOrThrow(),
        ),
      ),

    async listSnapshots(brandId, locationId, limit) {
      const rows = await trx
        .selectFrom('local_search.rating_snapshots')
        .select([...SNAPSHOT_COLUMNS, capturedOnText])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('location_id', '=', locationId)
        .orderBy('captured_on', 'desc')
        .limit(limit)
        .execute();
      return rows.map(toSnapshot);
    },

    async latestSnapshots(brandId) {
      const rows = await trx
        .selectFrom('local_search.rating_snapshots')
        .distinctOn('location_id')
        .select([...SNAPSHOT_COLUMNS, capturedOnText])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .orderBy('location_id')
        .orderBy('captured_on', 'desc')
        .execute();
      return rows.map(toSnapshot);
    },

    async lockLocationsByStoreCode(brandId, storeCodes) {
      /* v8 ignore next -- an import always has at least one store code. */
      if (storeCodes.length === 0) return [];
      const rows = await trx
        .selectFrom('local_search.locations')
        .select(LOCATION_COLUMNS)
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('store_code', 'in', [...storeCodes])
        .orderBy('id')
        .forUpdate()
        .execute();
      return rows.map(toLocation);
    },

    async periodsOverlapping(brandId, locationIds, periodStart, periodEnd) {
      /* v8 ignore next -- callers pass at least one listing. */
      if (locationIds.length === 0) return [];
      const rows = await trx
        .selectFrom('local_search.performance_periods')
        .select([...PERIOD_COLUMNS, periodStartText, periodEndText])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('location_id', 'in', [...locationIds])
        .where(
          sql<boolean>`daterange(period_start, period_end, '[]') && daterange(${periodStart}::date, ${periodEnd}::date, '[]')`,
        )
        .execute();
      return rows.map(toPeriod);
    },

    insertPeriod: (period) =>
      guarded(trx, async () =>
        toPeriod(
          await trx
            .insertInto('local_search.performance_periods')
            .values({
              id: period.id,
              tenant_id: tenantId,
              brand_id: period.brandId,
              location_id: period.locationId,
              period_start: period.periodStart,
              period_end: period.periodEnd,
              ...countColumns(period.counts),
              source: period.source,
              file_sha256: period.fileSha256,
              recorded_by_type: period.recordedBy.type,
              recorded_by_id: period.recordedBy.id,
            })
            .returning([...PERIOD_COLUMNS, periodStartText, periodEndText])
            .executeTakeFirstOrThrow(),
        ),
      ),

    async updatePeriod(id, change) {
      const row = await trx
        .updateTable('local_search.performance_periods')
        .set({
          ...countColumns(change.counts),
          source: change.source,
          file_sha256: change.fileSha256,
          recorded_by_type: change.recordedBy.type,
          recorded_by_id: change.recordedBy.id,
        })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', id)
        .returning([...PERIOD_COLUMNS, periodStartText, periodEndText])
        .executeTakeFirstOrThrow();
      return toPeriod(row);
    },

    async listPeriods(brandId, limit) {
      const rows = await trx
        .selectFrom('local_search.performance_periods')
        .select([...PERIOD_COLUMNS, periodStartText, periodEndText])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .orderBy('period_end', 'desc')
        .orderBy('id', 'desc')
        .limit(limit)
        .execute();
      return rows.map(toPeriod);
    },

    async listTerms(brandId, locationId, periodStart, periodEnd) {
      const rows = await trx
        .selectFrom('local_search.search_terms')
        .select([...TERM_COLUMNS, periodStartText, periodEndText])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('location_id', '=', locationId)
        .where('period_start', '=', sql<Date>`${periodStart}::date`)
        .where('period_end', '=', sql<Date>`${periodEnd}::date`)
        .orderBy('impressions', 'desc')
        .orderBy('term')
        .execute();
      return rows.map(toTerm);
    },

    upsertTerms: (terms) =>
      guarded(trx, async () => {
        /* v8 ignore next -- callers send at least one term. */
        if (terms.length === 0) return [];
        const rows = await trx
          .insertInto('local_search.search_terms')
          .values(
            terms.map((term) => ({
              id: term.id,
              tenant_id: tenantId,
              brand_id: term.brandId,
              location_id: term.locationId,
              period_start: term.periodStart,
              period_end: term.periodEnd,
              term: term.term,
              impressions: term.impressions,
              impressions_is_upper_bound: term.isUpperBound,
              recorded_by_type: term.recordedBy.type,
              recorded_by_id: term.recordedBy.id,
            })),
          )
          .onConflict((conflict) =>
            conflict
              .columns([
                'tenant_id',
                'brand_id',
                'location_id',
                'period_start',
                'period_end',
                'term',
              ])
              .doUpdateSet((eb) => ({
                impressions: eb.ref('excluded.impressions'),
                impressions_is_upper_bound: eb.ref('excluded.impressions_is_upper_bound'),
                recorded_by_type: eb.ref('excluded.recorded_by_type'),
                recorded_by_id: eb.ref('excluded.recorded_by_id'),
              })),
          )
          .returning([...TERM_COLUMNS, periodStartText, periodEndText])
          .execute();
        return rows.map(toTerm);
      }),

    async topTermsOfLatestPeriods(brandId, perPeriod) {
      const { rows } = await sql<TermRow>`
        WITH latest AS (
          SELECT DISTINCT ON (location_id) location_id, period_start, period_end
            FROM local_search.performance_periods
           WHERE tenant_id = ${tenantId} AND brand_id = ${brandId}
           ORDER BY location_id, period_end DESC
        ), ranked AS (
          SELECT t.id, t.brand_id, t.location_id, t.period_start::text AS period_start,
                 t.period_end::text AS period_end, t.term, t.impressions,
                 t.impressions_is_upper_bound, t.recorded_by_type, t.recorded_by_id,
                 t.created_at, t.updated_at,
                 row_number() OVER (PARTITION BY t.location_id ORDER BY t.impressions DESC, t.term) AS rank
            FROM local_search.search_terms t
            JOIN latest l ON l.location_id = t.location_id
                         AND l.period_start = t.period_start AND l.period_end = t.period_end
           WHERE t.tenant_id = ${tenantId} AND t.brand_id = ${brandId}
        )
        SELECT id, brand_id, location_id, period_start, period_end, term, impressions,
               impressions_is_upper_bound, recorded_by_type, recorded_by_id, created_at, updated_at
          FROM ranked
         WHERE rank <= ${perPeriod}
         ORDER BY location_id, impressions DESC, term
      `.execute(trx);
      return rows.map(toTerm);
    },

    async insertReviews(rows) {
      /* v8 ignore next -- an export always has a data row; kept so an empty batch is no query. */
      if (rows.length === 0) return [];
      const inserted = await trx
        .insertInto('local_search.reviews')
        .values(
          rows.map((review) => ({
            id: review.id,
            tenant_id: tenantId,
            brand_id: review.brandId,
            location_id: review.locationId,
            external_hash: review.externalHash,
            rating: review.rating,
            reviewed_on: review.reviewedOn,
            body: review.body,
            redacted_items: review.redactedItems,
            owner_replied: review.ownerReplied,
            escalation: review.escalation,
            escalated_at: review.escalatedAt,
            imported_by_type: review.importedBy.type,
            imported_by_id: review.importedBy.id,
          })),
        )
        .onConflict((conflict) =>
          conflict.columns(['tenant_id', 'brand_id', 'location_id', 'external_hash']).doNothing(),
        )
        .returning([...REVIEW_COLUMNS, reviewedOnText])
        .execute();
      // RETURNING follows no particular order; ids are UUIDv7, so sorting restores the file order.
      return inserted.map(toReview).sort((a, b) => a.id.localeCompare(b.id));
    },

    async findReview(brandId, id, lock) {
      let query = trx
        .selectFrom('local_search.reviews')
        .select([...REVIEW_COLUMNS, reviewedOnText])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('id', '=', id);
      if (lock === 'update') query = query.forUpdate();
      const row = await query.executeTakeFirst();
      return row === undefined ? undefined : toReview(row);
    },

    async updateReviewEscalation(review) {
      const row = await trx
        .updateTable('local_search.reviews')
        .set({
          escalation: review.escalation,
          resolved_by: review.resolvedBy,
          resolved_at: review.resolvedAt,
          resolution_note: review.resolutionNote,
        })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', review.id)
        .returning([...REVIEW_COLUMNS, reviewedOnText])
        .executeTakeFirstOrThrow();
      return toReview(row);
    },

    async listReviews(brandId, filter, request) {
      let query = trx
        .selectFrom('local_search.reviews')
        .select([...REVIEW_COLUMNS, reviewedOnText])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId);
      if (filter.escalation !== undefined)
        query = query.where('escalation', '=', filter.escalation);
      if (filter.maxRating !== undefined)
        query = query.where('rating', '<=', String(filter.maxRating));
      if (filter.locationId !== undefined)
        query = query.where('location_id', '=', filter.locationId);
      if (request.after !== undefined) query = query.where('id', '>', request.after);
      const rows = await query
        .orderBy('id')
        .limit(request.limit + 1)
        .execute();
      return page(rows.map(toReview), request.limit);
    },

    async reviewStats(brandId) {
      const row = await trx
        .selectFrom('local_search.reviews')
        .select([
          sql<string>`count(*)`.as('total'),
          sql<string | null>`round(avg(rating) * 100)`.as('average_x100'),
          sql<string>`count(*) FILTER (WHERE rating <= 3)`.as('negative'),
          sql<string>`count(*) FILTER (WHERE escalation = 'open')`.as('open_escalations'),
        ])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .executeTakeFirstOrThrow();
      return {
        total: int(row.total),
        averageX100: row.average_x100 === null ? null : int(row.average_x100),
        negative: int(row.negative),
        openEscalations: int(row.open_escalations),
      };
    },

    async pendingApprovals(brandId) {
      const count = (table: 'local_search.review_replies' | 'local_search.review_requests') =>
        trx
          .selectFrom(table)
          .select(sql<string>`count(*)`.as('count'))
          .where('tenant_id', '=', tenantId)
          .where('brand_id', '=', brandId)
          .where('status', '=', 'pending_approval')
          .executeTakeFirstOrThrow();
      const replies = await count('local_search.review_replies');
      const requests = await count('local_search.review_requests');
      return { replies: int(replies.count), requests: int(requests.count) };
    },

    insertReply: (reply) =>
      guarded(trx, async () =>
        toReply(
          await trx
            .insertInto('local_search.review_replies')
            .values({
              id: reply.id,
              tenant_id: tenantId,
              brand_id: reply.brandId,
              review_id: reply.reviewId,
              body: reply.body,
              status: reply.status,
              created_by_type: reply.createdBy.type,
              created_by_id: reply.createdBy.id,
            })
            .returning(REPLY_COLUMNS)
            .executeTakeFirstOrThrow(),
        ),
      ),

    async findReply(brandId, id, lock) {
      let query = trx
        .selectFrom('local_search.review_replies')
        .select(REPLY_COLUMNS)
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('id', '=', id);
      if (lock === 'update') query = query.forUpdate();
      const row = await query.executeTakeFirst();
      return row === undefined ? undefined : toReply(row);
    },

    async updateReply(reply) {
      const row = await trx
        .updateTable('local_search.review_replies')
        .set({
          ...approvalValues(reply),
          body: reply.body,
          posted_by: reply.doneBy,
          posted_at: reply.doneAt,
        })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', reply.id)
        .returning(REPLY_COLUMNS)
        .executeTakeFirstOrThrow();
      return toReply(row);
    },

    async listReplies(brandId, filter, request) {
      let query = trx
        .selectFrom('local_search.review_replies')
        .select(REPLY_COLUMNS)
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId);
      if (filter.status !== undefined) query = query.where('status', '=', filter.status);
      if (filter.reviewId !== undefined) query = query.where('review_id', '=', filter.reviewId);
      if (request.after !== undefined) query = query.where('id', '>', request.after);
      const rows = await query
        .orderBy('id')
        .limit(request.limit + 1)
        .execute();
      return page(rows.map(toReply), request.limit);
    },

    async lockContact(brandId, contact) {
      // Transaction-scoped: released at commit or rollback, so nothing can leak to the pool.
      const key = `local_search.review_request:${tenantId}:${brandId}:${contact.kind}:${contact.ref}`;
      await sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`.execute(trx);
    },

    async contactHistory(brandId, contact) {
      const rows = await trx
        .selectFrom('local_search.review_requests')
        .select(['status', 'created_at'])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('contact_kind', '=', contact.kind)
        .where('contact_ref', '=', contact.ref)
        .orderBy('created_at', 'desc')
        .limit(20)
        .execute();
      return rows.map((row) => ({
        status: narrow(REQUEST_STATUSES, row.status, 'request status'),
        createdAt: row.created_at,
      }));
    },

    async findTriggered(brandId, trigger, triggerRef) {
      const row = await trx
        .selectFrom('local_search.review_requests')
        .select(REQUEST_COLUMNS)
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('trigger_kind', '=', trigger)
        .where('trigger_ref', '=', triggerRef)
        .executeTakeFirst();
      return row === undefined ? undefined : toRequest(row);
    },

    insertRequest: (request, createdAt) =>
      guarded(trx, async () =>
        toRequest(
          await trx
            .insertInto('local_search.review_requests')
            .values({
              id: request.id,
              tenant_id: tenantId,
              brand_id: request.brandId,
              location_id: request.locationId,
              contact_kind: request.contact.kind,
              contact_ref: request.contact.ref,
              trigger_kind: request.trigger,
              trigger_ref: request.triggerRef,
              channel: request.channel,
              message: request.message,
              status: request.status,
              skip_reason: request.skipReason,
              created_by_type: request.createdBy.type,
              created_by_id: request.createdBy.id,
              created_at: createdAt,
              updated_at: createdAt,
            })
            .returning(REQUEST_COLUMNS)
            .executeTakeFirstOrThrow(),
        ),
      ),

    async findRequest(brandId, id, lock) {
      let query = trx
        .selectFrom('local_search.review_requests')
        .select(REQUEST_COLUMNS)
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('id', '=', id);
      if (lock === 'update') query = query.forUpdate();
      const row = await query.executeTakeFirst();
      return row === undefined ? undefined : toRequest(row);
    },

    async updateRequest(request) {
      const row = await trx
        .updateTable('local_search.review_requests')
        .set({
          ...approvalValues(request),
          channel: request.channel,
          message: request.message,
          sent_by: request.doneBy,
          sent_at: request.doneAt,
        })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', request.id)
        .returning(REQUEST_COLUMNS)
        .executeTakeFirstOrThrow();
      return toRequest(row);
    },

    async listRequests(brandId, filter, request) {
      let query = trx
        .selectFrom('local_search.review_requests')
        .select(REQUEST_COLUMNS)
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId);
      if (filter.status !== undefined) query = query.where('status', '=', filter.status);
      if (request.after !== undefined) query = query.where('id', '>', request.after);
      const rows = await query
        .orderBy('id')
        .limit(request.limit + 1)
        .execute();
      return page(rows.map(toRequest), request.limit);
    },

    async listAreaPages(brandId) {
      const rows = await trx
        .selectFrom('local_search.area_pages')
        .select(AREA_COLUMNS)
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .orderBy('id')
        // Service areas are capped at 100 by the Brand Profile.
        .limit(500)
        .execute();
      return rows.map(toAreaPage);
    },

    insertAreaPage: (areaPage) =>
      guarded(trx, async () =>
        toAreaPage(
          await trx
            .insertInto('local_search.area_pages')
            .values({
              id: areaPage.id,
              tenant_id: tenantId,
              brand_id: areaPage.brandId,
              area: areaPage.area,
              area_key: areaPage.areaKey,
              keywords: [...areaPage.keywords],
              content_item_id: areaPage.contentItemId,
              created_by_type: areaPage.createdBy.type,
              created_by_id: areaPage.createdBy.id,
            })
            .returning(AREA_COLUMNS)
            .executeTakeFirstOrThrow(),
        ),
      ),

    insertFactCheck: (check) =>
      guarded(trx, async () =>
        toFactCheck(
          await trx
            .insertInto('local_search.geo_fact_checks')
            .values({
              id: check.id,
              tenant_id: tenantId,
              brand_id: check.brandId,
              observation_id: check.observationId,
              assistant: check.assistant,
              observed_on: check.observedOn,
              question: check.question,
              answer_excerpt: check.answerExcerpt,
              topic: check.topic,
              profile_fact: check.profileFact,
              verdict: check.verdict,
              proposed_fix: check.proposedFix,
              fix_target: check.fixTarget,
              status: check.status,
              created_by_type: check.createdBy.type,
              created_by_id: check.createdBy.id,
            })
            .returning([...FACT_COLUMNS, observedOnText])
            .executeTakeFirstOrThrow(),
        ),
      ),

    async findFactCheck(brandId, id, lock) {
      let query = trx
        .selectFrom('local_search.geo_fact_checks')
        .select([...FACT_COLUMNS, observedOnText])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('id', '=', id);
      /* v8 ignore next -- the service only reads a fact check to resolve it, locked. */
      if (lock === 'update') query = query.forUpdate();
      const row = await query.executeTakeFirst();
      return row === undefined ? undefined : toFactCheck(row);
    },

    async updateFactCheck(check) {
      const row = await trx
        .updateTable('local_search.geo_fact_checks')
        .set({
          status: check.status,
          resolved_by: check.resolvedBy,
          resolved_at: check.resolvedAt,
          resolution_note: check.resolutionNote,
        })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', check.id)
        .returning([...FACT_COLUMNS, observedOnText])
        .executeTakeFirstOrThrow();
      return toFactCheck(row);
    },

    async listFactChecks(brandId, filter, request) {
      let query = trx
        .selectFrom('local_search.geo_fact_checks')
        .select([...FACT_COLUMNS, observedOnText])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId);
      if (filter.status !== undefined) query = query.where('status', '=', filter.status);
      if (request.after !== undefined) query = query.where('id', '>', request.after);
      const rows = await query
        .orderBy('id')
        .limit(request.limit + 1)
        .execute();
      return page(rows.map(toFactCheck), request.limit);
    },

    async recentFactChecks(brandId, limit) {
      const rows = await trx
        .selectFrom('local_search.geo_fact_checks')
        .select([...FACT_COLUMNS, observedOnText])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .orderBy('id', 'desc')
        .limit(limit)
        .execute();
      const open = await trx
        .selectFrom('local_search.geo_fact_checks')
        .select(sql<string>`count(*)`.as('count'))
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('status', '=', 'open')
        .executeTakeFirstOrThrow();
      return { recent: rows.map(toFactCheck), open: int(open.count) };
    },
  };
}

/**
 * One transaction per unit of work: the module's rows, the approval request (through
 * `approvalsIn`, bound to the same transaction by the composition root), the audit events and
 * the outbox events commit together.
 */
export function createKyselyLocalSearchUnitOfWork(deps: {
  readonly db: Database;
  readonly ids: IdGenerator;
  readonly approvalsIn: (trx: ScopedTransaction, scope: LocalSearchScope) => ApprovalGateway;
}): LocalSearchUnitOfWork {
  return {
    run: (scope, work) =>
      withAccessScope(deps.db, scope, (trx) =>
        work({
          store: store(trx, scope),
          approvals: deps.approvalsIn(trx, scope),
          effects: {
            audit: (event) =>
              appendAuditEvent(trx, { ...event, tenantId: scope.tenantId }, deps.ids),
            publish: (event) =>
              enqueueOutboxEvent(trx, { ...event, tenantId: scope.tenantId }, deps.ids),
          },
        }),
      ),
  };
}
