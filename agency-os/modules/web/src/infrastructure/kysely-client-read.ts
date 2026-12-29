import { appendAuditEvent } from '@agency-os/audit';
import { withAccessScope, type Database, type ScopedTransaction } from '@agency-os/db';
import type { IdGenerator, TenantId } from '@agency-os/kernel';
import { enqueueOutboxEvent } from '@agency-os/outbox';
import { sql } from 'kysely';
import type {
  ClientReadStore,
  ClientReadUnitOfWork,
  DesignCheckStore,
  ShownDesignStore,
  StatementStore,
} from '../application/client-read-ports.js';
import {
  CHECK_OUTCOMES,
  VERDICTS,
  VOICES,
  type ClientRead,
  type ClientStatement,
  type DesignCheck,
  type DesignCheckId,
  type ShownDesign,
  type ShownDesignId,
  type StatementId,
} from '../domain/client-read.js';
import type { Actor, BrandId } from '../domain/common.js';
import {
  checkAnswersSchema,
  differencesSchema,
  groundedLinesSchema,
  meaningsSchema,
  setAsideSchema,
  stored,
} from './json-schemas.js';
import { narrow } from './kysely-web.js';

const ACTOR_TYPES = ['user', 'agent', 'system'] as const;
const actor = (type: string, id: string): Actor => ({
  type: narrow(ACTOR_TYPES, type, 'actor type'),
  id,
});

/** A date column as `YYYY-MM-DD`, whatever the connection's time zone. */
const day = (column: string) => sql<string>`to_char(${sql.ref(column)}, 'YYYY-MM-DD')`;

function statementStore(trx: ScopedTransaction, tenantId: TenantId): StatementStore {
  return {
    async list(brandId) {
      const rows = await trx
        .selectFrom('web.client_statements')
        .select([
          'id',
          'voice',
          'quote',
          'about',
          'reference_url',
          'reference_look',
          'shown_design_id',
          'verdict',
          'replaces_id',
          'redacted_items',
          'erased_at',
          'recorded_by_type',
          'recorded_by_id',
          'created_at',
        ])
        .select(day('said_on').as('said_on'))
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .orderBy('web.client_statements.said_on')
        .orderBy('id')
        .execute();
      return rows.map((row): ClientStatement => ({
        id: row.id as StatementId,
        tenantId,
        brandId,
        voice: narrow(VOICES, row.voice, 'voice'),
        quote: row.quote,
        saidOn: row.said_on,
        about: row.about,
        referenceUrl: row.reference_url,
        referenceLook: row.reference_look,
        shownDesignId: row.shown_design_id as ShownDesignId | null,
        verdict: row.verdict === null ? null : narrow(VERDICTS, row.verdict, 'verdict'),
        replacesId: row.replaces_id as StatementId | null,
        redactedItems: Number(row.redacted_items),
        erasedAt: row.erased_at,
        recordedBy: actor(row.recorded_by_type, row.recorded_by_id),
        createdAt: row.created_at,
      }));
    },
    async insert(statements) {
      await trx
        .insertInto('web.client_statements')
        .values(
          statements.map((statement) => ({
            id: statement.id,
            tenant_id: tenantId,
            brand_id: statement.brandId,
            voice: statement.voice,
            quote: statement.quote,
            said_on: statement.saidOn,
            about: statement.about,
            reference_url: statement.referenceUrl,
            reference_look: statement.referenceLook,
            shown_design_id: statement.shownDesignId,
            verdict: statement.verdict,
            replaces_id: statement.replacesId,
            redacted_items: statement.redactedItems,
            recorded_by_type: statement.recordedBy.type,
            recorded_by_id: statement.recordedBy.id,
            created_at: statement.createdAt,
          })),
        )
        .execute();
    },
    async erase(brandId, id, at) {
      const row = await trx
        .updateTable('web.client_statements')
        .set({ quote: null, about: null, reference_url: null, reference_look: null, erased_at: at })
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('id', '=', id)
        .where('erased_at', 'is', null)
        .returning('id')
        .executeTakeFirst();
      return row !== undefined;
    },
  };
}

function shownDesignStore(trx: ScopedTransaction, tenantId: TenantId): ShownDesignStore {
  return {
    async list(brandId) {
      const rows = await trx
        .selectFrom('web.shown_designs')
        .select([
          'id',
          'round',
          'name',
          'url',
          'look',
          'check_id',
          'shown_reason',
          'recorded_by_type',
          'recorded_by_id',
          'created_at',
        ])
        .select(day('shown_on').as('shown_on'))
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .orderBy('web.shown_designs.shown_on')
        .orderBy('id')
        .execute();
      return rows.map((row): ShownDesign => ({
        id: row.id as ShownDesignId,
        tenantId,
        brandId,
        round: row.round,
        name: row.name,
        url: row.url,
        look: row.look,
        shownOn: row.shown_on,
        checkId: row.check_id as DesignCheckId | null,
        shownReason: row.shown_reason,
        recordedBy: actor(row.recorded_by_type, row.recorded_by_id),
        createdAt: row.created_at,
      }));
    },
    async insert(design) {
      await trx
        .insertInto('web.shown_designs')
        .values({
          id: design.id,
          tenant_id: tenantId,
          brand_id: design.brandId,
          round: design.round,
          name: design.name,
          url: design.url,
          look: design.look,
          shown_on: design.shownOn,
          check_id: design.checkId,
          shown_reason: design.shownReason,
          recorded_by_type: design.recordedBy.type,
          recorded_by_id: design.recordedBy.id,
          created_at: design.createdAt,
        })
        .execute();
    },
  };
}

function clientReadStore(trx: ScopedTransaction, tenantId: TenantId): ClientReadStore {
  return {
    async latest(brandId) {
      const row = await trx
        .selectFrom('web.client_reads')
        .select([
          'id',
          'version',
          'summary',
          'priorities',
          'meanings',
          'set_aside',
          'tensions',
          'rules',
          'open_questions',
          'created_by_type',
          'created_by_id',
          'created_at',
        ])
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .orderBy('version', 'desc')
        .limit(1)
        .executeTakeFirst();
      if (row === undefined) return undefined;
      return {
        id: row.id,
        tenantId,
        brandId,
        version: Number(row.version),
        summary: row.summary,
        priorities: row.priorities,
        meanings: stored(meaningsSchema, row.meanings, 'client read meanings'),
        setAside: stored(setAsideSchema, row.set_aside, 'client read set aside'),
        tensions: stored(groundedLinesSchema, row.tensions, 'client read tensions'),
        rules: stored(groundedLinesSchema, row.rules, 'client read rules'),
        openQuestions: row.open_questions,
        createdBy: actor(row.created_by_type, row.created_by_id),
        createdAt: row.created_at,
      } satisfies ClientRead;
    },
    async firstSavedAt(brandId) {
      const row = await trx
        .selectFrom('web.client_reads')
        .select('created_at')
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .where('version', '=', '1')
        .executeTakeFirst();
      return row?.created_at;
    },
    async insert(read) {
      await trx
        .insertInto('web.client_reads')
        .values({
          id: read.id,
          tenant_id: tenantId,
          brand_id: read.brandId,
          version: read.version,
          summary: read.summary,
          priorities: [...read.priorities],
          meanings: JSON.stringify(read.meanings),
          set_aside: JSON.stringify(read.setAside),
          tensions: JSON.stringify(read.tensions),
          rules: JSON.stringify(read.rules),
          open_questions: [...read.openQuestions],
          created_by_type: read.createdBy.type,
          created_by_id: read.createdBy.id,
          created_at: read.createdAt,
        })
        .execute();
    },
  };
}

const CHECK_COLUMNS = [
  'id',
  'brand_id',
  'read_version',
  'design_name',
  'design_url',
  'design_look',
  'outcome',
  'answers',
  'differences',
  'created_by_type',
  'created_by_id',
  'created_at',
] as const;

function designCheckStore(trx: ScopedTransaction, tenantId: TenantId): DesignCheckStore {
  const of = (brandId: BrandId) =>
    trx
      .selectFrom('web.design_checks')
      .where('tenant_id', '=', tenantId)
      .where('brand_id', '=', brandId);
  const select = (brandId: BrandId) => of(brandId).select(CHECK_COLUMNS);
  type Row = Awaited<ReturnType<ReturnType<typeof select>['executeTakeFirstOrThrow']>>;
  const toCheck = (row: Row): DesignCheck => ({
    id: row.id as DesignCheckId,
    tenantId,
    brandId: row.brand_id as BrandId,
    readVersion: Number(row.read_version),
    designName: row.design_name,
    designUrl: row.design_url,
    designLook: row.design_look,
    outcome: narrow(CHECK_OUTCOMES, row.outcome, 'check outcome'),
    answers: stored(checkAnswersSchema, row.answers, 'design check answers'),
    differences: stored(differencesSchema, row.differences, 'design check differences'),
    createdBy: actor(row.created_by_type, row.created_by_id),
    createdAt: row.created_at,
  });
  return {
    async find(brandId, id) {
      const row = await select(brandId).where('id', '=', id).executeTakeFirst();
      return row === undefined ? undefined : toCheck(row);
    },
    async list(brandId, limit) {
      const rows = await select(brandId)
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit)
        .execute();
      return rows.map(toCheck);
    },
    async outcomes(brandId, ids) {
      if (ids.length === 0) return new Map();
      const rows = await of(brandId).select(['id', 'outcome']).where('id', 'in', ids).execute();
      return new Map(
        rows.map((row) => [row.id, narrow(CHECK_OUTCOMES, row.outcome, 'check outcome')]),
      );
    },
    async insert(check) {
      await trx
        .insertInto('web.design_checks')
        .values({
          id: check.id,
          tenant_id: tenantId,
          brand_id: check.brandId,
          read_version: check.readVersion,
          design_name: check.designName,
          design_url: check.designUrl,
          design_look: check.designLook,
          outcome: check.outcome,
          answers: JSON.stringify(check.answers),
          differences: JSON.stringify(check.differences),
          created_by_type: check.createdBy.type,
          created_by_id: check.createdBy.id,
          created_at: check.createdAt,
        })
        .execute();
    },
  };
}

/** One transaction per unit of work: the client read's tables, audit and outbox. */
export function createKyselyClientReadUnitOfWork(deps: {
  readonly db: Database;
  readonly ids: IdGenerator;
}): ClientReadUnitOfWork {
  return {
    run: (scope, work) =>
      withAccessScope(deps.db, scope, (trx) =>
        work({
          statements: statementStore(trx, scope.tenantId),
          designs: shownDesignStore(trx, scope.tenantId),
          reads: clientReadStore(trx, scope.tenantId),
          checks: designCheckStore(trx, scope.tenantId),
          effects: {
            audit: (event) =>
              appendAuditEvent(trx, { ...event, tenantId: scope.tenantId }, deps.ids),
            publish: (event) =>
              enqueueOutboxEvent(trx, { ...event, tenantId: scope.tenantId }, deps.ids),
          },
          async lockBrand(brandId) {
            const key = `web.client_read:${brandId}`;
            await sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`.execute(trx);
          },
        }),
      ),
  };
}
