import type { AuditEventInput, RecordedAuditEvent } from '@agency-os/audit';
import type { AppError, Result, TenantId, UserId } from '@agency-os/kernel';
import type { BusinessModel, ClaimPack } from '@agency-os/onboarding/contract';
import type { OutboxEventId, OutboxEventInput } from '@agency-os/outbox';
import type { BrandProfileVersion } from '../domain/brand-profile.js';
import type { BrandTool } from '../domain/brand-tools.js';
import type { ReportChannel } from '../domain/report-channels.js';
import type { PromotionFields, PromotionId, PromotionOrigin } from '../domain/promotion.js';
import type { ProfileExtraction, ProfileExtractionId } from '../domain/profile-extraction.js';
import type {
  BrandDocumentId,
  BrandId,
  ChunkId,
  DocumentKind,
  DocumentStatus,
} from '../domain/document.js';

export interface Actor {
  readonly type: 'user' | 'agent' | 'system';
  readonly id: string;
}

export interface BrandRecord {
  readonly id: BrandId;
  readonly tenantId: TenantId;
  readonly name: string;
  /** How the brand sells (ADR 0049); null until a person sets it (the legacy playbook). */
  readonly businessModel: BusinessModel | null;
  /** Regulated claim families its copy can touch, in catalogue order; empty = none. */
  readonly claimPacks: readonly ClaimPack[];
  /** Extra tools in this brand's menus (ADR 0056). */
  readonly tools: readonly BrandTool[];
  /** Channels the brand's report is about (ADR 0080); empty = all of them. */
  readonly reportChannels: readonly ReportChannel[];
  readonly createdAt: Date;
}

/** A promotion as stored (ADR 0058); its state is worked out on read, from today's date. */
export interface PromotionRecord extends PromotionFields {
  readonly id: PromotionId;
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly active: boolean;
  readonly origin: PromotionOrigin;
  readonly createdBy: Actor;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface DocumentRecord {
  readonly id: BrandDocumentId;
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly kind: DocumentKind;
  readonly title: string;
  readonly sourceUri?: string;
  readonly contentSha256: string;
  readonly charCount: number;
  readonly chunkCount: number;
  readonly status: DocumentStatus;
  readonly embeddingModel?: string;
  readonly embeddedAt?: Date;
  readonly failureReason?: string;
  readonly createdAt: Date;
}

export interface NewChunk {
  readonly id: ChunkId;
  readonly ordinal: number;
  readonly content: string;
}

/** One chunk of a document's stored (already redacted) text, by its position in the document. */
export interface DocumentChunkText {
  readonly ordinal: number;
  readonly content: string;
}

export interface ChunkToEmbed {
  readonly id: ChunkId;
  readonly content: string;
}

export interface ChunkEmbedding {
  readonly chunkId: ChunkId;
  readonly vector: readonly number[];
}

export interface SearchHit {
  readonly chunkId: ChunkId;
  readonly documentId: BrandDocumentId;
  readonly documentTitle: string;
  readonly documentKind: DocumentKind;
  readonly content: string;
  /** Cosine similarity in [-1, 1]; higher is closer. */
  readonly score: number;
}

/**
 * Keyset page over UUIDv7 ids, which sort by creation time: `limit` rows with an id greater
 * than `afterId`, in id order. No OFFSET, so every page costs the same.
 */
export interface IdPage {
  readonly limit: number;
  readonly afterId?: string;
}

/** Persistence for Brand Brain, always inside one tenant-scoped transaction (RLS). */
export interface BrandBrainStore {
  /** `duplicate_name` when the tenant already has a brand with this name (any case). */
  insertBrand(brand: BrandRecord): Promise<'inserted' | 'duplicate_name'>;
  /** Locks the brand row (SELECT … FOR UPDATE) to serialise profile changes; false if absent. */
  lockBrand(brandId: BrandId): Promise<boolean>;
  brandExists(brandId: BrandId): Promise<boolean>;
  findBrand(
    brandId: BrandId,
    options?: { readonly forUpdate: boolean },
  ): Promise<BrandRecord | undefined>;
  /** Stores the brand's business model and claim packs; the brand must exist (locked). */
  updateBusinessModel(
    brandId: BrandId,
    setting: {
      readonly businessModel: BusinessModel;
      readonly claimPacks: readonly ClaimPack[];
    },
  ): Promise<void>;
  /** Stores the brand's extra tools; the brand must exist (locked). */
  updateTools(brandId: BrandId, tools: readonly BrandTool[]): Promise<void>;
  /** Stores the channels the brand's report is about; the brand must exist (locked). */
  updateReportChannels(brandId: BrandId, channels: readonly ReportChannel[]): Promise<void>;
  listBrands(page: IdPage): Promise<BrandRecord[]>;

  listPromotions(brandId: BrandId, limit: number): Promise<PromotionRecord[]>;
  insertPromotion(promotion: PromotionRecord): Promise<void>;
  findPromotion(
    promotionId: PromotionId,
    options?: { readonly forUpdate: boolean },
  ): Promise<PromotionRecord | undefined>;
  updatePromotion(promotion: PromotionRecord): Promise<void>;

  findDocumentByHash(brandId: BrandId, contentSha256: string): Promise<DocumentRecord | undefined>;
  insertDocument(document: DocumentRecord, chunks: readonly NewChunk[]): Promise<void>;
  findDocument(
    documentId: BrandDocumentId,
    options?: { readonly forUpdate: boolean },
  ): Promise<DocumentRecord | undefined>;
  /**
   * Up to `limit` chunks of one document with an ordinal of at least `fromOrdinal`, in reading
   * order. Keyset on the (tenant_id, document_id, ordinal) unique index: no OFFSET.
   */
  listDocumentChunks(
    documentId: BrandDocumentId,
    fromOrdinal: number,
    limit: number,
  ): Promise<DocumentChunkText[]>;
  /** Chunks still without an embedding, in reading order. */
  listChunksToEmbed(documentId: BrandDocumentId): Promise<ChunkToEmbed[]>;
  /** Stores every vector and marks the document embedded, in one statement each. */
  saveEmbeddings(
    documentId: BrandDocumentId,
    model: string,
    embeddings: readonly ChunkEmbedding[],
    at: Date,
  ): Promise<void>;
  markDocumentFailed(documentId: BrandDocumentId, reason: string): Promise<void>;
  /** One brand's documents (metadata only, never text). */
  listDocuments(brandId: BrandId, page: IdPage): Promise<DocumentRecord[]>;
  /** Deletes the document; its chunks and embeddings cascade. False if it was already gone. */
  deleteDocument(documentId: BrandDocumentId): Promise<boolean>;
  /** Nearest chunks of one brand's embedded documents, closest first. */
  searchChunks(brandId: BrandId, vector: readonly number[], limit: number): Promise<SearchHit[]>;

  /** Highest stored profile version for the brand, or 0. */
  latestProfileVersion(brandId: BrandId): Promise<number>;
  insertProfile(profile: BrandProfileVersion): Promise<void>;
  findProfile(
    brandId: BrandId,
    query: { readonly version: number } | { readonly status: 'approved' },
    options?: { readonly forUpdate: boolean },
  ): Promise<BrandProfileVersion | undefined>;
  updateProfileStatus(profile: BrandProfileVersion): Promise<void>;
  /** The brand's newest profile versions first, at most `limit`. */
  listProfiles(brandId: BrandId, limit: number): Promise<BrandProfileVersion[]>;

  /** `pending_exists` when the brand already has a job in flight (one pending per brand). */
  insertExtraction(extraction: ProfileExtraction): Promise<'inserted' | 'pending_exists'>;
  findPendingExtraction(brandId: BrandId): Promise<ProfileExtraction | undefined>;
  findExtraction(
    extractionId: ProfileExtractionId,
    options?: { readonly forUpdate: boolean },
  ): Promise<ProfileExtraction | undefined>;
  completeExtraction(extractionId: ProfileExtractionId, version: number, at: Date): Promise<void>;
  failExtraction(extractionId: ProfileExtractionId, reason: string, at: Date): Promise<void>;
  /** How many of the brand's documents there are per kind and status (one grouped query). */
  countDocuments(brandId: BrandId): Promise<DocumentCount[]>;
  /** Size of a brand's corpus, read before any text is loaded. */
  documentTotals(brandId: BrandId): Promise<{ readonly documents: number; readonly chars: number }>;
  /** Every document of the brand with its chunks in reading order, oldest document first. */
  listDocumentSources(brandId: BrandId): Promise<DocumentSource[]>;
}

export interface DocumentCount {
  readonly kind: DocumentKind;
  readonly status: DocumentStatus;
  readonly count: number;
}

export interface DocumentSource {
  readonly kind: DocumentKind;
  readonly title: string;
  readonly chunks: readonly string[];
}

/** Side effects that must commit atomically with the Brand Brain change. */
export interface BrandBrainEffects {
  audit(event: Omit<AuditEventInput, 'tenantId'>): Promise<Result<RecordedAuditEvent, AppError>>;
  publish(event: Omit<OutboxEventInput, 'tenantId'>): Promise<Result<OutboxEventId, AppError>>;
}

export interface BrandBrainTransaction {
  readonly store: BrandBrainStore;
  readonly effects: BrandBrainEffects;
}

export interface BrandBrainScope {
  readonly tenantId: TenantId;
  readonly userId?: UserId;
}

/** Runs `work` in one database transaction under the tenant's RLS scope. */
export interface BrandBrainUnitOfWork {
  run<T>(scope: BrandBrainScope, work: (tx: BrandBrainTransaction) => Promise<T>): Promise<T>;
}
