import { appendAuditEvent } from '@agency-os/audit';
import { withAccessScope, type Database, type ScopedTransaction } from '@agency-os/db';
import type { IdGenerator, TenantId, UserId } from '@agency-os/kernel';
import {
  BUSINESS_MODELS,
  CLAIM_PACKS,
  type BusinessModel,
  type ClaimPack,
} from '@agency-os/onboarding/contract';
import { enqueueOutboxEvent } from '@agency-os/outbox';
import { sql } from 'kysely';
import type {
  BrandBrainEffects,
  BrandBrainScope,
  BrandBrainStore,
  BrandBrainUnitOfWork,
  BrandRecord,
  DocumentCount,
  DocumentRecord,
  DocumentSource,
  PromotionRecord,
  SearchHit,
} from '../application/ports.js';
import { BRAND_TOOLS, type BrandTool } from '../domain/brand-tools.js';
import { REPORT_CHANNELS } from '../domain/report-channels.js';
import { PROMOTION_ORIGINS, type PromotionId, type PromotionOrigin } from '../domain/promotion.js';
import {
  EXTRACTION_STATUSES,
  type ExtractionStatus,
  type ProfileExtraction,
  type ProfileExtractionId,
} from '../domain/profile-extraction.js';
import {
  parseBrandProfile,
  PROFILE_STATUSES,
  type BrandProfileId,
  type BrandProfileVersion,
  type ProfileAuthorType,
  type ProfileStatus,
} from '../domain/brand-profile.js';
import {
  DOCUMENT_KINDS,
  DOCUMENT_STATUSES,
  type BrandDocumentId,
  type BrandId,
  type ChunkId,
  type DocumentKind,
  type DocumentStatus,
} from '../domain/document.js';

/** HNSW candidates examined per query; higher trades latency for recall (pgvector default 40). */
export const HNSW_EF_SEARCH = 100;

const AUTHOR_TYPES: readonly ProfileAuthorType[] = ['user', 'agent', 'system'];

function narrow<T extends string>(allowed: readonly T[], value: string, what: string): T {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`Unexpected ${what} value from database`);
  }
  return value as T;
}

/** pgvector text form: `[0.1,0.2,…]`. Non-finite values are rejected by pgvector itself. */
export function toVectorLiteral(vector: readonly number[]): string {
  return `[${vector.join(',')}]`;
}

const DOCUMENT_COLUMNS = [
  'id',
  'tenant_id',
  'brand_id',
  'kind',
  'title',
  'source_uri',
  'content_sha256',
  'char_count',
  'chunk_count',
  'status',
  'embedding_model',
  'embedded_at',
  'failure_reason',
  'created_at',
] as const;

export interface DocumentRow {
  id: string;
  tenant_id: string;
  brand_id: string;
  kind: string;
  title: string;
  source_uri: string | null;
  content_sha256: string;
  char_count: string;
  chunk_count: string;
  status: string;
  embedding_model: string | null;
  embedded_at: Date | null;
  failure_reason: string | null;
  created_at: Date;
}

export function toDocument(row: DocumentRow): DocumentRecord {
  return {
    id: row.id as BrandDocumentId,
    tenantId: row.tenant_id as TenantId,
    brandId: row.brand_id as BrandId,
    kind: narrow<DocumentKind>(DOCUMENT_KINDS, row.kind, 'document kind'),
    title: row.title,
    ...(row.source_uri !== null && { sourceUri: row.source_uri }),
    contentSha256: row.content_sha256,
    charCount: Number(row.char_count),
    chunkCount: Number(row.chunk_count),
    status: narrow<DocumentStatus>(DOCUMENT_STATUSES, row.status, 'document status'),
    ...(row.embedding_model !== null && { embeddingModel: row.embedding_model }),
    ...(row.embedded_at !== null && { embeddedAt: row.embedded_at }),
    ...(row.failure_reason !== null && { failureReason: row.failure_reason }),
    createdAt: row.created_at,
  };
}

const BRAND_COLUMNS = [
  'id',
  'tenant_id',
  'name',
  'business_model',
  'claim_packs',
  'tools',
  'report_channels',
  'created_at',
] as const;

export interface BrandRow {
  id: string;
  tenant_id: string;
  name: string;
  business_model: string | null;
  claim_packs: string[];
  tools: string[];
  report_channels: string[];
  created_at: Date;
}

export function toBrand(row: BrandRow): BrandRecord {
  return {
    id: row.id as BrandId,
    tenantId: row.tenant_id as TenantId,
    name: row.name,
    businessModel:
      row.business_model === null
        ? null
        : narrow<BusinessModel>(BUSINESS_MODELS, row.business_model, 'business model'),
    claimPacks: row.claim_packs.map((pack) => narrow<ClaimPack>(CLAIM_PACKS, pack, 'claim pack')),
    tools: row.tools.map((tool) => narrow<BrandTool>(BRAND_TOOLS, tool, 'brand tool')),
    reportChannels: row.report_channels.map((channel) =>
      narrow(REPORT_CHANNELS, channel, 'report channel'),
    ),
    createdAt: row.created_at,
  };
}

/** Dates are read as `YYYY-MM-DD` text: a JavaScript Date would shift them by the time zone. */
const PROMOTION_COLUMNS = [
  'id',
  'tenant_id',
  'brand_id',
  'name',
  'offer',
  sql<string>`starts_on::text`.as('starts_on'),
  sql<string | null>`ends_on::text`.as('ends_on'),
  'active',
  'origin',
  'source_url',
  'created_by_type',
  'created_by_id',
  'created_at',
  'updated_at',
] as const;

export interface PromotionRow {
  id: string;
  tenant_id: string;
  brand_id: string;
  name: string;
  offer: string;
  starts_on: string;
  ends_on: string | null;
  active: boolean;
  origin: string;
  source_url: string | null;
  created_by_type: string;
  created_by_id: string;
  created_at: Date;
  updated_at: Date;
}

export function toPromotion(row: PromotionRow): PromotionRecord {
  return {
    id: row.id as PromotionId,
    tenantId: row.tenant_id as TenantId,
    brandId: row.brand_id as BrandId,
    name: row.name,
    offer: row.offer,
    startsOn: row.starts_on,
    ...(row.ends_on !== null && { endsOn: row.ends_on }),
    active: row.active,
    origin: narrow<PromotionOrigin>(PROMOTION_ORIGINS, row.origin, 'promotion origin'),
    ...(row.source_url !== null && { sourceUrl: row.source_url }),
    createdBy: {
      type: narrow(AUTHOR_TYPES, row.created_by_type, 'actor type'),
      id: row.created_by_id,
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const PROFILE_COLUMNS = [
  'id',
  'tenant_id',
  'brand_id',
  'version',
  'status',
  'profile',
  'created_by_type',
  'created_by_id',
  'approved_by',
  'approved_at',
  'created_at',
] as const;

export interface ProfileRow {
  id: string;
  tenant_id: string;
  brand_id: string;
  version: string;
  status: string;
  profile: unknown;
  created_by_type: string;
  created_by_id: string;
  approved_by: string | null;
  approved_at: Date | null;
  created_at: Date;
}

export function toProfile(row: ProfileRow): BrandProfileVersion {
  const profile = parseBrandProfile(row.profile);
  if (!profile.ok) throw new Error('Stored brand profile no longer matches the schema');
  return {
    id: row.id as BrandProfileId,
    tenantId: row.tenant_id as TenantId,
    brandId: row.brand_id as BrandId,
    version: Number(row.version),
    status: narrow<ProfileStatus>(PROFILE_STATUSES, row.status, 'profile status'),
    profile: profile.value,
    createdBy: {
      type: narrow(AUTHOR_TYPES, row.created_by_type, 'profile author type'),
      id: row.created_by_id,
    },
    ...(row.approved_by !== null &&
      row.approved_at !== null && {
        approval: { by: row.approved_by as UserId, at: row.approved_at },
      }),
    createdAt: row.created_at,
  };
}

const EXTRACTION_COLUMNS = [
  'id',
  'tenant_id',
  'brand_id',
  'status',
  'requested_by_type',
  'requested_by_id',
  'profile_version',
  'failure_reason',
  'completed_at',
  'created_at',
] as const;

export interface ExtractionRow {
  id: string;
  tenant_id: string;
  brand_id: string;
  status: string;
  requested_by_type: string;
  requested_by_id: string;
  profile_version: string | null;
  failure_reason: string | null;
  completed_at: Date | null;
  created_at: Date;
}

export function toExtraction(row: ExtractionRow): ProfileExtraction {
  return {
    id: row.id as ProfileExtractionId,
    tenantId: row.tenant_id as TenantId,
    brandId: row.brand_id as BrandId,
    status: narrow<ExtractionStatus>(EXTRACTION_STATUSES, row.status, 'extraction status'),
    requestedBy: {
      type: narrow(AUTHOR_TYPES, row.requested_by_type, 'extraction requester type'),
      id: row.requested_by_id,
    },
    ...(row.profile_version !== null && { profileVersion: Number(row.profile_version) }),
    ...(row.failure_reason !== null && { failureReason: row.failure_reason }),
    ...(row.completed_at !== null && { completedAt: row.completed_at }),
    createdAt: row.created_at,
  };
}

function store(trx: ScopedTransaction): BrandBrainStore {
  return {
    async insertBrand(brand) {
      // ON CONFLICT instead of catching the error: a failed statement would abort the transaction.
      const result = await sql`
        INSERT INTO brand_brain.brands
          (id, tenant_id, name, business_model, claim_packs, created_at, updated_at)
        VALUES (${brand.id}, ${brand.tenantId}, ${brand.name}, ${brand.businessModel},
          ${[...brand.claimPacks]}::text[], ${brand.createdAt}, ${brand.createdAt})
        ON CONFLICT (tenant_id, lower(name)) DO NOTHING`.execute(trx);
      return result.numAffectedRows === 1n ? 'inserted' : 'duplicate_name';
    },

    async lockBrand(brandId) {
      const row = await trx
        .selectFrom('brand_brain.brands')
        .select('id')
        .where('id', '=', brandId)
        .forUpdate()
        .executeTakeFirst();
      return row !== undefined;
    },

    async brandExists(brandId) {
      const row = await trx
        .selectFrom('brand_brain.brands')
        .select('id')
        .where('id', '=', brandId)
        .executeTakeFirst();
      return row !== undefined;
    },

    async findBrand(brandId, options) {
      let query = trx
        .selectFrom('brand_brain.brands')
        .select(BRAND_COLUMNS)
        .where('id', '=', brandId);
      if (options?.forUpdate === true) query = query.forUpdate();
      const row = await query.executeTakeFirst();
      return row ? toBrand(row) : undefined;
    },

    async updateBusinessModel(brandId, setting) {
      await trx
        .updateTable('brand_brain.brands')
        .set({ business_model: setting.businessModel, claim_packs: [...setting.claimPacks] })
        .where('id', '=', brandId)
        .execute();
    },

    async updateTools(brandId, tools) {
      await trx
        .updateTable('brand_brain.brands')
        .set({ tools: [...tools] })
        .where('id', '=', brandId)
        .execute();
    },

    async updateReportChannels(brandId, channels) {
      await trx
        .updateTable('brand_brain.brands')
        .set({ report_channels: [...channels] })
        .where('id', '=', brandId)
        .execute();
    },

    async listPromotions(brandId, limit) {
      const rows = await trx
        .selectFrom('brand_brain.promotions')
        .select(PROMOTION_COLUMNS)
        .where('brand_id', '=', brandId)
        .orderBy('starts_on', 'desc')
        .orderBy('id', 'desc')
        .limit(limit)
        .execute();
      return rows.map(toPromotion);
    },

    async insertPromotion(promotion) {
      await trx
        .insertInto('brand_brain.promotions')
        .values({
          id: promotion.id,
          tenant_id: promotion.tenantId,
          brand_id: promotion.brandId,
          name: promotion.name,
          offer: promotion.offer,
          starts_on: promotion.startsOn,
          ends_on: promotion.endsOn ?? null,
          active: promotion.active,
          origin: promotion.origin,
          source_url: promotion.sourceUrl ?? null,
          created_by_type: promotion.createdBy.type,
          created_by_id: promotion.createdBy.id,
          created_at: promotion.createdAt,
          updated_at: promotion.updatedAt,
        })
        .execute();
    },

    async findPromotion(promotionId, options) {
      let query = trx
        .selectFrom('brand_brain.promotions')
        .select(PROMOTION_COLUMNS)
        .where('id', '=', promotionId);
      if (options?.forUpdate === true) query = query.forUpdate();
      const row = await query.executeTakeFirst();
      return row ? toPromotion(row) : undefined;
    },

    async updatePromotion(promotion) {
      await trx
        .updateTable('brand_brain.promotions')
        .set({
          name: promotion.name,
          offer: promotion.offer,
          starts_on: promotion.startsOn,
          ends_on: promotion.endsOn ?? null,
          active: promotion.active,
          source_url: promotion.sourceUrl ?? null,
          updated_at: promotion.updatedAt,
        })
        .where('id', '=', promotion.id)
        .execute();
    },

    async listBrands(page) {
      let query = trx.selectFrom('brand_brain.brands').select(BRAND_COLUMNS);
      if (page.afterId !== undefined) query = query.where('id', '>', page.afterId);
      const rows = await query.orderBy('id').limit(page.limit).execute();
      return rows.map(toBrand);
    },

    async findDocumentByHash(brandId, contentSha256) {
      const row = await trx
        .selectFrom('brand_brain.documents')
        .select(DOCUMENT_COLUMNS)
        .where('brand_id', '=', brandId)
        .where('content_sha256', '=', contentSha256)
        .executeTakeFirst();
      return row ? toDocument(row) : undefined;
    },

    async insertDocument(document, chunks) {
      await trx
        .insertInto('brand_brain.documents')
        .values({
          id: document.id,
          tenant_id: document.tenantId,
          brand_id: document.brandId,
          kind: document.kind,
          title: document.title,
          source_uri: document.sourceUri ?? null,
          content_sha256: document.contentSha256,
          char_count: document.charCount,
          chunk_count: document.chunkCount,
          status: document.status,
          created_at: document.createdAt,
          updated_at: document.createdAt,
        })
        .execute();
      // One multi-row INSERT (≤ ~700 rows for the largest document), not one per chunk.
      await trx
        .insertInto('brand_brain.document_chunks')
        .values(
          chunks.map((chunk) => ({
            id: chunk.id,
            tenant_id: document.tenantId,
            brand_id: document.brandId,
            document_id: document.id,
            ordinal: chunk.ordinal,
            content: chunk.content,
            created_at: document.createdAt,
            updated_at: document.createdAt,
          })),
        )
        .execute();
    },

    async findDocument(documentId, options) {
      let query = trx
        .selectFrom('brand_brain.documents')
        .select(DOCUMENT_COLUMNS)
        .where('id', '=', documentId);
      if (options?.forUpdate === true) query = query.forUpdate();
      const row = await query.executeTakeFirst();
      return row ? toDocument(row) : undefined;
    },

    async listDocumentChunks(documentId, fromOrdinal, limit) {
      const rows = await trx
        .selectFrom('brand_brain.document_chunks')
        .select(['ordinal', 'content'])
        .where('document_id', '=', documentId)
        .where('ordinal', '>=', String(fromOrdinal))
        .orderBy('ordinal')
        .limit(limit)
        .execute();
      return rows.map((row) => ({ ordinal: Number(row.ordinal), content: row.content }));
    },

    async listChunksToEmbed(documentId) {
      const rows = await trx
        .selectFrom('brand_brain.document_chunks')
        .select(['id', 'content'])
        .where('document_id', '=', documentId)
        .where('embedding', 'is', null)
        .orderBy('ordinal')
        .execute();
      return rows.map((row) => ({ id: row.id as ChunkId, content: row.content }));
    },

    async saveEmbeddings(documentId, model, embeddings, at) {
      await sql`
        UPDATE brand_brain.document_chunks AS c
           SET embedding = v.embedding::extensions.vector, embedding_model = ${model}
          FROM unnest(
                 ${embeddings.map((e) => e.chunkId)}::uuid[],
                 ${embeddings.map((e) => toVectorLiteral(e.vector))}::text[]
               ) AS v(id, embedding)
         WHERE c.id = v.id AND c.document_id = ${documentId}`.execute(trx);
      await trx
        .updateTable('brand_brain.documents')
        .set({ status: 'embedded', embedding_model: model, embedded_at: at })
        .where('id', '=', documentId)
        .execute();
    },

    async markDocumentFailed(documentId, reason) {
      await trx
        .updateTable('brand_brain.documents')
        .set({ status: 'failed', failure_reason: reason })
        .where('id', '=', documentId)
        .execute();
    },

    async searchChunks(brandId, vector, limit) {
      // Filtered HNSW search: iterative scans keep returning candidates until `limit` rows pass
      // the brand filter (pgvector ≥ 0.8), in exact distance order.
      await sql`SET LOCAL hnsw.iterative_scan = strict_order`.execute(trx);
      await sql`SELECT set_config('hnsw.ef_search', ${String(HNSW_EF_SEARCH)}, true)`.execute(trx);
      const query = toVectorLiteral(vector);
      const result = await sql<{
        chunk_id: string;
        document_id: string;
        title: string;
        kind: string;
        content: string;
        distance: number;
      }>`
        SELECT c.id AS chunk_id, c.document_id, d.title, d.kind, c.content,
               c.embedding OPERATOR(extensions.<=>) ${query}::extensions.vector AS distance
          FROM brand_brain.document_chunks AS c
          JOIN brand_brain.documents AS d
            ON d.tenant_id = c.tenant_id AND d.brand_id = c.brand_id AND d.id = c.document_id
         WHERE c.brand_id = ${brandId}
           AND c.embedding IS NOT NULL
           AND d.status = 'embedded'
         ORDER BY c.embedding OPERATOR(extensions.<=>) ${query}::extensions.vector
         LIMIT ${limit}`.execute(trx);
      return result.rows.map((row): SearchHit => ({
        chunkId: row.chunk_id as ChunkId,
        documentId: row.document_id as BrandDocumentId,
        documentTitle: row.title,
        documentKind: narrow<DocumentKind>(DOCUMENT_KINDS, row.kind, 'document kind'),
        content: row.content,
        score: 1 - row.distance,
      }));
    },

    async listDocuments(brandId, page) {
      let query = trx
        .selectFrom('brand_brain.documents')
        .select(DOCUMENT_COLUMNS)
        .where('brand_id', '=', brandId);
      if (page.afterId !== undefined) query = query.where('id', '>', page.afterId);
      const rows = await query.orderBy('id').limit(page.limit).execute();
      return rows.map(toDocument);
    },

    async deleteDocument(documentId) {
      const result = await trx
        .deleteFrom('brand_brain.documents')
        .where('id', '=', documentId)
        .executeTakeFirst();
      return result.numDeletedRows === 1n;
    },

    async latestProfileVersion(brandId) {
      const row = await trx
        .selectFrom('brand_brain.profiles')
        .select((eb) => eb.fn.max('version').as('latest'))
        .where('brand_id', '=', brandId)
        .executeTakeFirst();
      const latest = row?.latest ?? null;
      return latest === null ? 0 : Number(latest);
    },

    async insertProfile(profile) {
      await trx
        .insertInto('brand_brain.profiles')
        .values({
          id: profile.id,
          tenant_id: profile.tenantId,
          brand_id: profile.brandId,
          version: profile.version,
          status: profile.status,
          profile: JSON.stringify(profile.profile),
          created_by_type: profile.createdBy.type,
          created_by_id: profile.createdBy.id,
          approved_by: profile.approval?.by ?? null,
          approved_at: profile.approval?.at ?? null,
          created_at: profile.createdAt,
          updated_at: profile.createdAt,
        })
        .execute();
    },

    async findProfile(brandId, query, options) {
      let select = trx
        .selectFrom('brand_brain.profiles')
        .select(PROFILE_COLUMNS)
        .where('brand_id', '=', brandId);
      select =
        'version' in query
          ? select.where('version', '=', String(query.version))
          : select.where('status', '=', query.status);
      if (options?.forUpdate === true) select = select.forUpdate();
      const row = await select.executeTakeFirst();
      return row ? toProfile(row) : undefined;
    },

    async listProfiles(brandId, limit) {
      const rows = await trx
        .selectFrom('brand_brain.profiles')
        .select(PROFILE_COLUMNS)
        .where('brand_id', '=', brandId)
        .orderBy('version', 'desc')
        .limit(limit)
        .execute();
      return rows.map(toProfile);
    },

    async insertExtraction(extraction) {
      // ON CONFLICT on the one-pending-per-brand index: a failed statement would abort the
      // transaction, and two concurrent requests must both end with the same pending job.
      const result = await sql`
        INSERT INTO brand_brain.profile_extractions
          (id, tenant_id, brand_id, status, requested_by_type, requested_by_id, created_at, updated_at)
        VALUES (${extraction.id}, ${extraction.tenantId}, ${extraction.brandId}, 'pending',
                ${extraction.requestedBy.type}, ${extraction.requestedBy.id},
                ${extraction.createdAt}, ${extraction.createdAt})
        ON CONFLICT (tenant_id, brand_id) WHERE status = 'pending' DO NOTHING`.execute(trx);
      return result.numAffectedRows === 1n ? 'inserted' : 'pending_exists';
    },

    async findPendingExtraction(brandId) {
      const row = await trx
        .selectFrom('brand_brain.profile_extractions')
        .select(EXTRACTION_COLUMNS)
        .where('brand_id', '=', brandId)
        .where('status', '=', 'pending')
        .executeTakeFirst();
      return row ? toExtraction(row) : undefined;
    },

    async findExtraction(extractionId, options) {
      let query = trx
        .selectFrom('brand_brain.profile_extractions')
        .select(EXTRACTION_COLUMNS)
        .where('id', '=', extractionId);
      if (options?.forUpdate === true) query = query.forUpdate();
      const row = await query.executeTakeFirst();
      return row ? toExtraction(row) : undefined;
    },

    async completeExtraction(extractionId, version, at) {
      await trx
        .updateTable('brand_brain.profile_extractions')
        .set({ status: 'succeeded', profile_version: String(version), completed_at: at })
        .where('id', '=', extractionId)
        .execute();
    },

    async failExtraction(extractionId, reason, at) {
      await trx
        .updateTable('brand_brain.profile_extractions')
        .set({ status: 'failed', failure_reason: reason, completed_at: at })
        .where('id', '=', extractionId)
        .execute();
    },

    async countDocuments(brandId) {
      const rows = await trx
        .selectFrom('brand_brain.documents')
        .select((eb) => ['kind', 'status', eb.fn.countAll<string>().as('count')])
        .where('brand_id', '=', brandId)
        .groupBy(['kind', 'status'])
        .orderBy('kind')
        .orderBy('status')
        .execute();
      return rows.map((row): DocumentCount => ({
        kind: narrow(DOCUMENT_KINDS, row.kind, 'document kind'),
        status: narrow(DOCUMENT_STATUSES, row.status, 'document status'),
        count: Number(row.count),
      }));
    },

    async documentTotals(brandId) {
      const row = await trx
        .selectFrom('brand_brain.documents')
        .select((eb) => [
          eb.fn.countAll<string>().as('documents'),
          eb.fn.coalesce(eb.fn.sum<string>('char_count'), sql<string>`0`).as('chars'),
        ])
        .where('brand_id', '=', brandId)
        .executeTakeFirstOrThrow();
      return { documents: Number(row.documents), chars: Number(row.chars) };
    },

    async listDocumentSources(brandId) {
      const documents = await trx
        .selectFrom('brand_brain.documents')
        .select(['id', 'kind', 'title'])
        .where('brand_id', '=', brandId)
        .orderBy('id')
        .execute();
      if (documents.length === 0) return [];
      // One query for every chunk, not one per document.
      const chunks = await trx
        .selectFrom('brand_brain.document_chunks')
        .select(['document_id', 'content'])
        .where('brand_id', '=', brandId)
        .orderBy('document_id')
        .orderBy('ordinal')
        .execute();
      const byDocument = new Map<string, string[]>();
      for (const chunk of chunks) {
        const list = byDocument.get(chunk.document_id) ?? [];
        list.push(chunk.content);
        byDocument.set(chunk.document_id, list);
      }
      return documents.map((document): DocumentSource => ({
        kind: narrow(DOCUMENT_KINDS, document.kind, 'document kind'),
        title: document.title,
        chunks: byDocument.get(document.id) ?? [],
      }));
    },

    async updateProfileStatus(profile) {
      await trx
        .updateTable('brand_brain.profiles')
        .set({
          status: profile.status,
          approved_by: profile.approval?.by ?? null,
          approved_at: profile.approval?.at ?? null,
        })
        .where('id', '=', profile.id)
        .execute();
    },
  };
}

/** One transaction per unit of work: Brand Brain rows, audit event and outbox event commit together. */
function transaction(trx: ScopedTransaction, tenantId: TenantId, ids: IdGenerator) {
  return {
    store: store(trx),
    effects: {
      audit: (event: Parameters<BrandBrainEffects['audit']>[0]) =>
        appendAuditEvent(trx, { ...event, tenantId }, ids),
      publish: (event: Parameters<BrandBrainEffects['publish']>[0]) =>
        enqueueOutboxEvent(trx, { ...event, tenantId }, ids),
    },
  };
}

export function createKyselyBrandBrainUnitOfWork(
  db: Database,
  ids: IdGenerator,
): BrandBrainUnitOfWork {
  return {
    run: (scope, work) =>
      withAccessScope(db, scope, (trx) => work(transaction(trx, scope.tenantId, ids))),
  };
}

/**
 * Brand Brain bound to another module's open transaction (mirrors approvals'
 * `createScopedApprovalsUnitOfWork`): a document a person approved elsewhere (a Feedback Loop gap
 * document, ADR 0038) is added through this module's own rules, audit and outbox, and commits or
 * rolls back with the approval that let it in. Only the bound tenant (and user) may run in it.
 */
export function createScopedBrandBrainUnitOfWork(
  trx: ScopedTransaction,
  bound: BrandBrainScope,
  ids: IdGenerator,
): BrandBrainUnitOfWork {
  return {
    run: (scope, work) => {
      if (
        scope.tenantId !== bound.tenantId ||
        (scope.userId !== undefined && scope.userId !== bound.userId)
      ) {
        throw new Error('Brand Brain scope differs from the enclosing transaction');
      }
      return work(transaction(trx, bound.tenantId, ids));
    },
  };
}
