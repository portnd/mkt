import type { Embedder } from '@agency-os/agent-runtime';
import {
  AppError,
  err,
  expectOk,
  ok,
  type Clock,
  type IdGenerator,
  type JsonObject,
  type Result,
  type TenantId,
  type UserId,
} from '@agency-os/kernel';
import {
  approveProfileVersion,
  parseBrandProfile,
  supersedeProfileVersion,
  type BrandProfile,
  type BrandProfileVersion,
} from '../domain/brand-profile.js';
import { validateBrandTools } from '../domain/brand-tools.js';
import { validateReportChannels } from '../domain/report-channels.js';
import { validateBusinessModel, type BusinessModelSetting } from '../domain/business-model.js';
import {
  bangkokDate,
  changedFields,
  comparePromotions,
  patchPromotion,
  preparePromotion,
  promotionState,
  type PromotionId,
  type PromotionInput,
  type PromotionPatch,
  type PromotionState,
} from '../domain/promotion.js';
import type { BusinessModel, ClaimPack } from '@agency-os/onboarding/contract';
import type { ProfileExtraction, ProfileExtractionId } from '../domain/profile-extraction.js';
import {
  prepareDocument,
  validateBrandName,
  type BrandDocumentId,
  type BrandId,
  type DocumentInput,
  type DocumentKind,
  type DocumentStatus,
} from '../domain/document.js';
import { normalizeText } from '../domain/text.js';
import type {
  Actor,
  BrandBrainTransaction,
  BrandBrainUnitOfWork,
  BrandRecord,
  DocumentChunkText,
  DocumentCount,
  DocumentRecord,
  PromotionRecord,
  SearchHit,
} from './ports.js';

export const MAX_QUERY_CHARS = 1_000;
export const DEFAULT_SEARCH_LIMIT = 8;
export const MAX_SEARCH_LIMIT = 20;
export const MAX_FAILURE_REASON_LENGTH = 500;

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
/** Profile history shown at once; brands rarely pass a handful of versions. */
export const MAX_PROFILE_VERSIONS_LISTED = 50;

/**
 * Why a document is erased. A closed list on purpose: a free-text reason could itself carry
 * personal data into the append-only audit log.
 */
export const ERASURE_REASONS = [
  'data_subject_request',
  'client_request',
  'retention_expired',
  'ingested_in_error',
] as const;
export type ErasureReason = (typeof ERASURE_REASONS)[number];

/** Chunks returned by one document text read; 50 × 4,000 characters keeps a page under ~600 KB. */
export const MAX_TEXT_CHUNKS = 50;
export const DEFAULT_TEXT_CHUNKS = 20;
/** Upper bound for `fromChunk`, far beyond the largest document (≈ 700 chunks). */
export const MAX_TEXT_FROM_CHUNK = 1_000_000;

export const EMBED_PURPOSE = 'brand_brain.document_embed';
export const SEARCH_PURPOSE = 'brand_brain.search';

export interface BrandBrainServiceDependencies {
  readonly uow: BrandBrainUnitOfWork;
  readonly embedder: Embedder;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}

export interface CreateBrandCommand {
  readonly tenantId: TenantId;
  readonly actor: Actor;
  readonly name: string;
  /** Optional at creation; untrusted (ADR 0049). Claim packs only with a business model. */
  readonly businessModel?: string | undefined;
  readonly claimPacks?: readonly string[] | undefined;
}

export interface SetBusinessModelCommand {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly actor: Actor;
  /** Untrusted: validated against the closed lists (ADR 0049). */
  readonly businessModel: string;
  readonly claimPacks: readonly string[];
}

export interface SetToolsCommand {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly actor: Actor;
  /** Untrusted: validated against the closed list (ADR 0056). */
  readonly tools: readonly string[];
}

export interface SetReportChannelsCommand {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly actor: Actor;
  /** Untrusted: validated against the closed list (ADR 0081); empty means all of them. */
  readonly channels: readonly string[];
}

/** Every promotion of a brand is listed at once (ADR 0058); a brand runs a handful a month. */
export const MAX_PROMOTIONS_LISTED = 500;

/** A promotion with what it is today (ADR 0058). */
export interface PromotionView extends PromotionRecord {
  readonly state: PromotionState;
}

export interface AddPromotionCommand {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly actor: Actor;
  /** Untrusted: checked by the domain. */
  readonly input: PromotionInput;
}

export interface UpdatePromotionCommand {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly promotionId: string;
  readonly actor: Actor;
  /** Untrusted: checked by the domain. `active` is the switch. */
  readonly patch: PromotionPatch;
}

export interface AddDocumentCommand {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly actor: Actor;
  readonly document: DocumentInput;
}

export interface DocumentRef {
  readonly tenantId: TenantId;
  readonly documentId: BrandDocumentId;
}

export interface SearchQuery {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly query: string;
  readonly limit?: number;
}

export interface SaveProfileDraftCommand {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly actor: Actor;
  /** Untrusted: validated against the BrandProfile schema. */
  readonly profile: unknown;
}

export interface ApproveProfileCommand {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly version: number;
  readonly approvedBy: UserId;
}

export interface BrandRef {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
}

export interface PageQuery {
  /** 1–MAX_PAGE_SIZE, default DEFAULT_PAGE_SIZE. */
  readonly limit?: number;
  /** The `nextAfter` of the previous page. */
  readonly after?: string;
}

export interface Page<T> {
  readonly items: readonly T[];
  /** Present when more items follow; pass it back as `after`. */
  readonly nextAfter?: string;
}

export interface EraseDocumentCommand {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly documentId: BrandDocumentId;
  readonly actor: Actor;
  readonly reason: ErasureReason;
}

export interface ReadDocumentTextQuery {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly documentId: BrandDocumentId;
  readonly actor: Actor;
  /** First chunk ordinal to return, 0–MAX_TEXT_FROM_CHUNK, default 0. */
  readonly fromChunk?: number;
  /** 1–MAX_TEXT_CHUNKS, default DEFAULT_TEXT_CHUNKS. */
  readonly maxChunks?: number;
}

export interface DocumentTextPage {
  readonly documentId: BrandDocumentId;
  readonly kind: DocumentKind;
  readonly title: string;
  readonly sourceUri?: string;
  readonly totalChunks: number;
  readonly chunks: readonly DocumentChunkText[];
  /** Present when more chunks follow; pass it back as `fromChunk`. */
  readonly nextChunk?: number;
}

export interface ExtractionRef {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly extractionId: ProfileExtractionId;
}

export interface BrandSummary {
  readonly documents: readonly DocumentCount[];
  readonly approvedProfileVersion: number | null;
  /** How the brand sells (ADR 0049), for onboarding's playbook. */
  readonly businessModel: BusinessModel | null;
  readonly claimPacks: readonly ClaimPack[];
}

export interface BrandBrainService {
  createBrand(command: CreateBrandCommand): Promise<Result<BrandRecord, AppError>>;
  /**
   * Stores a document and its chunks, then publishes `brand_document.added` so the worker
   * embeds it. Idempotent: the same content for the same brand returns the existing document.
   */
  addDocument(
    command: AddDocumentCommand,
  ): Promise<Result<{ readonly document: DocumentRecord; readonly created: boolean }, AppError>>;
  /** Called by the worker. Idempotent: an already embedded or failed document is left as is. */
  embedDocument(ref: DocumentRef): Promise<Result<DocumentStatus, AppError>>;
  /** Called by the worker when embedding cannot succeed. Idempotent. */
  failDocument(
    ref: DocumentRef & { readonly reason: string },
  ): Promise<Result<DocumentStatus, AppError>>;
  search(query: SearchQuery): Promise<Result<readonly SearchHit[], AppError>>;
  saveProfileDraft(
    command: SaveProfileDraftCommand,
  ): Promise<Result<BrandProfileVersion, AppError>>;
  /** A human approves a draft; the previously approved version becomes superseded. */
  approveProfile(command: ApproveProfileCommand): Promise<Result<BrandProfileVersion, AppError>>;
  getApprovedProfile(ref: BrandRef): Promise<Result<BrandProfileVersion, AppError>>;
  listBrands(
    query: { readonly tenantId: TenantId } & PageQuery,
  ): Promise<Result<Page<BrandRecord>, AppError>>;
  getBrand(ref: BrandRef): Promise<Result<BrandRecord, AppError>>;
  /**
   * Sets how the brand sells (business model and claim packs, ADR 0049), audited as
   * `brand.business_model_set` in the same transaction. Every engine reads its playbook from it.
   * `NOT_FOUND` for an unknown brand, `VALIDATION_FAILED` for a value off the closed lists.
   */
  setBusinessModel(command: SetBusinessModelCommand): Promise<Result<BrandRecord, AppError>>;
  /**
   * Switches the brand's extra tools on and off (ADR 0056), audited as `brand.tools_set` in the
   * same transaction. It changes menus only; the data of a tool that is off stays.
   */
  setTools(command: SetToolsCommand): Promise<Result<BrandRecord, AppError>>;
  /**
   * Chooses the channels the brand's report is about (ADR 0081), audited as
   * `brand.report_channels_set` in the same transaction. Collects and deletes nothing.
   */
  setReportChannels(command: SetReportChannelsCommand): Promise<Result<BrandRecord, AppError>>;
  /**
   * The brand's promotions with what each is today on the Bangkok calendar (ADR 0058): running,
   * upcoming, ended, then off. `NOT_FOUND` for an unknown brand.
   */
  listPromotions(ref: BrandRef): Promise<Result<readonly PromotionView[], AppError>>;
  /**
   * Records an offer the brand runs, switched on, audited as `promotion.added` and published as
   * `brand.promotion_changed` in the same transaction.
   */
  addPromotion(command: AddPromotionCommand): Promise<Result<PromotionView, AppError>>;
  /**
   * Edits a promotion or switches it on or off; nothing is ever deleted. Audited as
   * `promotion.edited`, `promotion.switched_on` or `promotion.switched_off` (only what changed),
   * and published as `brand.promotion_changed`. `NOT_FOUND` for a promotion of another brand.
   */
  updatePromotion(command: UpdatePromotionCommand): Promise<Result<PromotionView, AppError>>;
  listDocuments(query: BrandRef & PageQuery): Promise<Result<Page<DocumentRecord>, AppError>>;
  /**
   * What the brand holds, without any text: documents per kind and status, the approved
   * profile version (null if none) and its business model and claim packs. For onboarding's
   * readiness check. `NOT_FOUND` for an
   * unknown brand.
   */
  summarizeBrand(ref: BrandRef): Promise<Result<BrandSummary, AppError>>;
  /**
   * PDPA erasure: deletes the document with its chunks and embeddings, audited in the same
   * transaction. Derived data is not touched: re-extract the profile if it relied on the text.
   */
  eraseDocument(
    command: EraseDocumentCommand,
  ): Promise<Result<{ readonly documentId: BrandDocumentId }, AppError>>;
  /**
   * Reads a page of a document's stored text, in chunk order, so an AI client can work from it.
   * Every read is audited in the same transaction (PDPA): client text leaving for an AI tool
   * must leave a trail.
   */
  readDocumentText(query: ReadDocumentTextQuery): Promise<Result<DocumentTextPage, AppError>>;
  listProfiles(ref: BrandRef): Promise<Result<readonly BrandProfileVersion[], AppError>>;
  getProfile(
    ref: BrandRef & { readonly version: number },
  ): Promise<Result<BrandProfileVersion, AppError>>;
  /**
   * Asks the worker to draft a profile from the brand's documents. Idempotent: while a job is
   * pending for the brand, the same job is returned (`created: false`).
   */
  requestProfileExtraction(
    command: BrandRef & { readonly actor: Actor },
  ): Promise<
    Result<{ readonly extraction: ProfileExtraction; readonly created: boolean }, AppError>
  >;
  getProfileExtraction(ref: ExtractionRef): Promise<Result<ProfileExtraction, AppError>>;
}

const notFound = (what: string) => new AppError('NOT_FOUND', `${what} not found`);

/** The business model given at creation, if any; packs without a model are refused. */
function initialBusinessModel(
  command: CreateBrandCommand,
): Result<BusinessModelSetting | undefined, AppError> {
  if (command.businessModel === undefined) {
    return command.claimPacks === undefined || command.claimPacks.length === 0
      ? ok(undefined)
      : err(
          new AppError('VALIDATION_FAILED', 'Invalid business model: claim packs need a model', {
            details: { field: 'businessModel' },
          }),
        );
  }
  return validateBusinessModel({
    businessModel: command.businessModel,
    claimPacks: command.claimPacks ?? [],
  });
}

/** Audits a new extraction job and hands it to the worker through the outbox. */
async function announceExtraction(
  tx: BrandBrainTransaction,
  extraction: ProfileExtraction,
  actor: Actor,
  now: Date,
): Promise<void> {
  expectOk(
    await tx.effects.audit({
      occurredAt: now,
      actor,
      action: 'brand_profile.extraction_requested',
      target: { type: 'profile_extraction', id: extraction.id },
      metadata: { brandId: extraction.brandId },
    }),
  );
  expectOk(
    await tx.effects.publish({
      aggregateType: 'profile_extraction',
      aggregateId: extraction.id,
      eventType: 'brand_profile.extraction_requested',
      payload: { extractionId: extraction.id, brandId: extraction.brandId },
      occurredAt: now,
    }),
  );
}

/**
 * Stores the next draft version of a brand's profile and audits it, inside the caller's
 * transaction. Locking the brand serialises version numbering. Undefined if the brand is gone.
 * Shared by people saving drafts and by the AI extraction job.
 */
export async function insertProfileDraft(
  tx: BrandBrainTransaction,
  deps: { readonly ids: IdGenerator; readonly clock: Clock },
  draft: {
    readonly tenantId: TenantId;
    readonly brandId: BrandId;
    readonly actor: Actor;
    readonly profile: BrandProfile;
    readonly auditMetadata?: Readonly<Record<string, string | number | null>>;
  },
): Promise<BrandProfileVersion | undefined> {
  if (!(await tx.store.lockBrand(draft.brandId))) return undefined;
  const now = deps.clock.now();
  const version: BrandProfileVersion = {
    id: deps.ids.next<'BrandProfileId'>(),
    tenantId: draft.tenantId,
    brandId: draft.brandId,
    version: (await tx.store.latestProfileVersion(draft.brandId)) + 1,
    status: 'draft',
    profile: draft.profile,
    createdBy: draft.actor,
    createdAt: now,
  };
  await tx.store.insertProfile(version);
  expectOk(
    await tx.effects.audit({
      occurredAt: now,
      actor: draft.actor,
      action: 'brand_profile.drafted',
      target: { type: 'brand_profile', id: version.id },
      metadata: { brandId: version.brandId, version: version.version, ...draft.auditMetadata },
    }),
  );
  return version;
}

function pageLimit(query: PageQuery): Result<number, AppError> {
  const limit = query.limit ?? DEFAULT_PAGE_SIZE;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    return err(invalid('limit', `limit must be 1–${String(MAX_PAGE_SIZE)}`));
  }
  return ok(limit);
}

/** Reads one row past the page to learn whether another page follows. */
async function readPage<T extends { readonly id: string }>(
  limit: number,
  after: string | undefined,
  read: (page: { readonly limit: number; readonly afterId?: string }) => Promise<T[]>,
): Promise<Page<T>> {
  const rows = await read({ limit: limit + 1, ...(after !== undefined && { afterId: after }) });
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return rows.length > limit && last !== undefined ? { items, nextAfter: last.id } : { items };
}

function textWindow(
  query: ReadDocumentTextQuery,
): Result<{ readonly fromChunk: number; readonly maxChunks: number }, AppError> {
  const fromChunk = query.fromChunk ?? 0;
  if (!Number.isInteger(fromChunk) || fromChunk < 0 || fromChunk > MAX_TEXT_FROM_CHUNK) {
    return err(invalid('fromChunk', `fromChunk must be 0–${String(MAX_TEXT_FROM_CHUNK)}`));
  }
  const maxChunks = query.maxChunks ?? DEFAULT_TEXT_CHUNKS;
  if (!Number.isInteger(maxChunks) || maxChunks < 1 || maxChunks > MAX_TEXT_CHUNKS) {
    return err(invalid('maxChunks', `maxChunks must be 1–${String(MAX_TEXT_CHUNKS)}`));
  }
  return ok({ fromChunk, maxChunks });
}

function invalid(field: string, message: string): AppError {
  return new AppError('VALIDATION_FAILED', message, { details: { field } });
}

/** Audit metadata never includes titles or text: testimonials can name real people. */
const documentTarget = (document: DocumentRecord) => ({ type: 'brand_document', id: document.id });

type PromotionAction =
  'promotion.added' | 'promotion.edited' | 'promotion.switched_on' | 'promotion.switched_off';

const promotionView = (promotion: PromotionRecord, today: string): PromotionView => ({
  ...promotion,
  state: promotionState(promotion, today),
});

export function createBrandBrainService(deps: BrandBrainServiceDependencies): BrandBrainService {
  async function recordDocumentChange(
    tx: BrandBrainTransaction,
    document: DocumentRecord,
    action: 'brand_document.embedded' | 'brand_document.failed',
    actor: Actor,
    now: Date,
  ): Promise<void> {
    expectOk(
      await tx.effects.audit({
        occurredAt: now,
        actor,
        action,
        target: documentTarget(document),
        metadata: { brandId: document.brandId, chunkCount: document.chunkCount },
      }),
    );
    expectOk(
      await tx.effects.publish({
        aggregateType: 'brand_document',
        aggregateId: document.id,
        eventType: action,
        payload: { documentId: document.id, brandId: document.brandId },
        occurredAt: now,
      }),
    );
  }

  /** Audit (one entry per kind of change) and one event, in the caller's transaction. */
  async function recordPromotionChange(
    tx: BrandBrainTransaction,
    promotion: PromotionRecord,
    actor: Actor,
    now: Date,
    actions: readonly PromotionAction[],
    detail: JsonObject,
  ): Promise<void> {
    for (const action of actions) {
      expectOk(
        await tx.effects.audit({
          occurredAt: now,
          actor,
          action,
          target: { type: 'promotion', id: promotion.id },
          metadata: {
            brandId: promotion.brandId,
            active: promotion.active,
            ...(action === 'promotion.edited' || action === 'promotion.added' ? detail : {}),
          },
        }),
      );
    }
    expectOk(
      await tx.effects.publish({
        aggregateType: 'promotion',
        aggregateId: promotion.id,
        eventType: 'brand.promotion_changed',
        payload: {
          promotionId: promotion.id,
          brandId: promotion.brandId,
          active: promotion.active,
          changes: actions.map((action) => action.replace('promotion.', '')),
        },
        occurredAt: now,
      }),
    );
  }

  const worker: Actor = { type: 'system', id: 'brand_brain.worker' };

  return {
    createBrand: (command) =>
      deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const name = validateBrandName(command.name);
        if (!name.ok) return name;
        const setting = initialBusinessModel(command);
        if (!setting.ok) return setting;
        const now = deps.clock.now();
        const brand: BrandRecord = {
          id: deps.ids.next<'BrandId'>(),
          tenantId: command.tenantId,
          name: name.value,
          businessModel: setting.value?.businessModel ?? null,
          claimPacks: setting.value?.claimPacks ?? [],
          tools: [],
          reportChannels: [],
          createdAt: now,
        };
        if ((await tx.store.insertBrand(brand)) === 'duplicate_name') {
          return err(new AppError('CONFLICT', 'A brand with this name already exists'));
        }
        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor: command.actor,
            action: 'brand.created',
            target: { type: 'brand', id: brand.id },
            ...(setting.value !== undefined && {
              metadata: {
                businessModel: setting.value.businessModel,
                claimPacks: [...setting.value.claimPacks],
              },
            }),
          }),
        );
        return ok(brand);
      }),

    async setBusinessModel(command) {
      const setting = validateBusinessModel(command);
      if (!setting.ok) return setting;
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const brand = await tx.store.findBrand(command.brandId, { forUpdate: true });
        if (!brand) return err(notFound('Brand'));
        await tx.store.updateBusinessModel(brand.id, setting.value);
        expectOk(
          await tx.effects.audit({
            occurredAt: deps.clock.now(),
            actor: command.actor,
            action: 'brand.business_model_set',
            target: { type: 'brand', id: brand.id },
            metadata: {
              businessModel: setting.value.businessModel,
              claimPacks: [...setting.value.claimPacks],
              previousBusinessModel: brand.businessModel,
              previousClaimPacks: [...brand.claimPacks],
            },
          }),
        );
        return ok({ ...brand, ...setting.value });
      });
    },

    async setTools(command) {
      const tools = validateBrandTools(command.tools);
      if (!tools.ok) return tools;
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const brand = await tx.store.findBrand(command.brandId, { forUpdate: true });
        if (!brand) return err(notFound('Brand'));
        await tx.store.updateTools(brand.id, tools.value);
        expectOk(
          await tx.effects.audit({
            occurredAt: deps.clock.now(),
            actor: command.actor,
            action: 'brand.tools_set',
            target: { type: 'brand', id: brand.id },
            metadata: { tools: [...tools.value], previousTools: [...brand.tools] },
          }),
        );
        return ok({ ...brand, tools: tools.value });
      });
    },

    async setReportChannels(command) {
      const channels = validateReportChannels(command.channels);
      if (!channels.ok) return channels;
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const brand = await tx.store.findBrand(command.brandId, { forUpdate: true });
        if (!brand) return err(notFound('Brand'));
        await tx.store.updateReportChannels(brand.id, channels.value);
        expectOk(
          await tx.effects.audit({
            occurredAt: deps.clock.now(),
            actor: command.actor,
            action: 'brand.report_channels_set',
            target: { type: 'brand', id: brand.id },
            metadata: {
              reportChannels: [...channels.value],
              previousReportChannels: [...brand.reportChannels],
            },
          }),
        );
        return ok({ ...brand, reportChannels: channels.value });
      });
    },

    listPromotions: (ref) =>
      deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        if (!(await tx.store.brandExists(ref.brandId))) return err(notFound('Brand'));
        const today = bangkokDate(deps.clock.now());
        const rows = await tx.store.listPromotions(ref.brandId, MAX_PROMOTIONS_LISTED);
        return ok(rows.map((row) => promotionView(row, today)).sort(comparePromotions));
      }),

    async addPromotion(command) {
      const now = deps.clock.now();
      const today = bangkokDate(now);
      const fields = preparePromotion(command.input, today);
      if (!fields.ok) return fields;
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        if (!(await tx.store.brandExists(command.brandId))) return err(notFound('Brand'));
        const promotion: PromotionRecord = {
          ...fields.value,
          id: deps.ids.next<'PromotionId'>(),
          tenantId: command.tenantId,
          brandId: command.brandId,
          active: true,
          createdBy: command.actor,
          createdAt: now,
          updatedAt: now,
        };
        await tx.store.insertPromotion(promotion);
        await recordPromotionChange(tx, promotion, command.actor, now, ['promotion.added'], {
          origin: promotion.origin,
          startsOn: promotion.startsOn,
          endsOn: promotion.endsOn ?? null,
        });
        return ok(promotionView(promotion, today));
      });
    },

    async updatePromotion(command) {
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const current = await tx.store.findPromotion(command.promotionId as PromotionId, {
          forUpdate: true,
        });
        if (current?.brandId !== command.brandId) return err(notFound('Promotion'));
        const fields = patchPromotion(current, command.patch);
        if (!fields.ok) return fields;
        const now = deps.clock.now();
        const today = bangkokDate(now);
        const edited = changedFields(current, fields.value);
        const active = command.patch.active ?? current.active;
        const actions: PromotionAction[] = [
          ...(edited.length > 0 ? (['promotion.edited'] as const) : []),
          ...(active === current.active
            ? []
            : ([active ? 'promotion.switched_on' : 'promotion.switched_off'] as const)),
        ];
        if (actions.length === 0) return ok(promotionView(current, today));
        const { endsOn: _endsOn, sourceUrl: _sourceUrl, ...kept } = current;
        const updated: PromotionRecord = {
          ...kept,
          ...fields.value,
          active,
          updatedAt: now < current.createdAt ? current.createdAt : now,
        };
        await tx.store.updatePromotion(updated);
        await recordPromotionChange(tx, updated, command.actor, now, actions, {
          fields: [...edited],
        });
        return ok(promotionView(updated, today));
      });
    },

    async addDocument(command) {
      // CPU-bound preparation (normalise, hash, chunk) happens before the transaction opens.
      const prepared = prepareDocument(command.document);
      if (!prepared.ok) return prepared;

      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        if (!(await tx.store.brandExists(command.brandId))) return err(notFound('Brand'));
        const existing = await tx.store.findDocumentByHash(
          command.brandId,
          prepared.value.contentSha256,
        );
        if (existing) return ok({ document: existing, created: false });

        const now = deps.clock.now();
        const { chunks, redactedItems, ...fields } = prepared.value;
        const document: DocumentRecord = {
          ...fields,
          id: deps.ids.next<'BrandDocumentId'>(),
          tenantId: command.tenantId,
          brandId: command.brandId,
          chunkCount: chunks.length,
          status: 'pending',
          createdAt: now,
        };
        await tx.store.insertDocument(
          document,
          chunks.map((content, ordinal) => ({ id: deps.ids.next<'ChunkId'>(), ordinal, content })),
        );
        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor: command.actor,
            action: 'brand_document.added',
            target: documentTarget(document),
            metadata: {
              brandId: document.brandId,
              kind: document.kind,
              charCount: document.charCount,
              chunkCount: document.chunkCount,
              redactedItems,
            },
          }),
        );
        expectOk(
          await tx.effects.publish({
            aggregateType: 'brand_document',
            aggregateId: document.id,
            eventType: 'brand_document.added',
            payload: { documentId: document.id, brandId: document.brandId },
            occurredAt: now,
          }),
        );
        return ok({ document, created: true });
      });
    },

    async embedDocument(ref) {
      // 1. Read what needs embedding (short transaction).
      const pending = await deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        const document = await tx.store.findDocument(ref.documentId);
        if (!document) return err(notFound('Document'));
        if (document.status !== 'pending') return ok({ document, chunks: [] });
        return ok({ document, chunks: await tx.store.listChunksToEmbed(ref.documentId) });
      });
      if (!pending.ok) return pending;
      if (pending.value.document.status !== 'pending') return ok(pending.value.document.status);

      // 2. Call the provider with no transaction open (ENGINEERING_STANDARDS §4.4).
      const { chunks } = pending.value;
      if (chunks.length === 0) {
        // Chunks are written with their document in one transaction, so this is a bug.
        return err(new AppError('INTERNAL', 'Pending document has no chunks to embed'));
      }
      const embedded = await deps.embedder.embed({
        tenantId: ref.tenantId,
        purpose: EMBED_PURPOSE,
        inputType: 'document',
        texts: chunks.map((chunk) => chunk.content),
      });
      if (!embedded.ok) return embedded;
      const { model, vectors } = embedded.value;
      const embeddings = chunks.flatMap((chunk, index) => {
        const vector = vectors[index];
        return vector === undefined ? [] : [{ chunkId: chunk.id, vector }];
      });
      if (embeddings.length !== chunks.length || vectors.length !== chunks.length) {
        return err(
          new AppError('INTERNAL', 'Embedder returned a vector count that does not match'),
        );
      }

      // 3. Store the vectors, unless another run got there first.
      return deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        const document = await tx.store.findDocument(ref.documentId, { forUpdate: true });
        if (!document) return err(notFound('Document'));
        if (document.status !== 'pending') return ok(document.status);
        const now = deps.clock.now();
        await tx.store.saveEmbeddings(ref.documentId, model, embeddings, now);
        await recordDocumentChange(tx, document, 'brand_document.embedded', worker, now);
        return ok('embedded' as const);
      });
    },

    failDocument: (ref) =>
      deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        const reason = ref.reason.trim().slice(0, MAX_FAILURE_REASON_LENGTH);
        if (reason.length === 0) return err(invalid('reason', 'A failure reason is required'));
        const document = await tx.store.findDocument(ref.documentId, { forUpdate: true });
        if (!document) return err(notFound('Document'));
        if (document.status !== 'pending') return ok(document.status);
        await tx.store.markDocumentFailed(ref.documentId, reason);
        await recordDocumentChange(tx, document, 'brand_document.failed', worker, deps.clock.now());
        return ok('failed' as const);
      }),

    async search(query) {
      const text = normalizeText(query.query);
      if (text.length === 0 || text.length > MAX_QUERY_CHARS) {
        return err(invalid('query', `query must be 1–${String(MAX_QUERY_CHARS)} characters`));
      }
      const limit = query.limit ?? DEFAULT_SEARCH_LIMIT;
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SEARCH_LIMIT) {
        return err(invalid('limit', `limit must be 1–${String(MAX_SEARCH_LIMIT)}`));
      }
      // Check the brand before spending on an embedding.
      const exists = await deps.uow.run({ tenantId: query.tenantId }, (tx) =>
        tx.store.brandExists(query.brandId),
      );
      if (!exists) return err(notFound('Brand'));

      const embedded = await deps.embedder.embed({
        tenantId: query.tenantId,
        purpose: SEARCH_PURPOSE,
        inputType: 'query',
        texts: [text],
      });
      if (!embedded.ok) return embedded;
      const [vector] = embedded.value.vectors;
      if (vector === undefined) {
        return err(new AppError('INTERNAL', 'Embedder returned no vector for the query'));
      }

      const hits = await deps.uow.run({ tenantId: query.tenantId }, (tx) =>
        tx.store.searchChunks(query.brandId, vector, limit),
      );
      return ok(hits);
    },

    saveProfileDraft: (command) =>
      deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const profile = parseBrandProfile(command.profile);
        if (!profile.ok) return profile;
        const draft = await insertProfileDraft(tx, deps, { ...command, profile: profile.value });
        return draft ? ok(draft) : err(notFound('Brand'));
      }),

    approveProfile: (command) =>
      deps.uow.run({ tenantId: command.tenantId, userId: command.approvedBy }, async (tx) => {
        if (!(await tx.store.lockBrand(command.brandId))) return err(notFound('Brand'));
        const draft = await tx.store.findProfile(
          command.brandId,
          { version: command.version },
          { forUpdate: true },
        );
        if (!draft) return err(notFound('Brand profile version'));
        const now = deps.clock.now();
        const approved = approveProfileVersion(draft, command.approvedBy, now);
        if (!approved.ok) return approved;

        const previous = await tx.store.findProfile(
          command.brandId,
          { status: 'approved' },
          { forUpdate: true },
        );
        if (previous) await tx.store.updateProfileStatus(supersedeProfileVersion(previous));
        await tx.store.updateProfileStatus(approved.value);

        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor: { type: 'user', id: command.approvedBy },
            action: 'brand_profile.approved',
            target: { type: 'brand_profile', id: approved.value.id },
            metadata: {
              brandId: command.brandId,
              version: command.version,
              supersededVersion: previous?.version ?? null,
            },
          }),
        );
        expectOk(
          await tx.effects.publish({
            aggregateType: 'brand',
            aggregateId: command.brandId,
            eventType: 'brand_profile.approved',
            payload: { brandId: command.brandId, version: command.version },
            occurredAt: now,
          }),
        );
        return ok(approved.value);
      }),

    getApprovedProfile: (ref) =>
      deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        const approved = await tx.store.findProfile(ref.brandId, { status: 'approved' });
        return approved ? ok(approved) : err(notFound('Approved brand profile'));
      }),

    async listBrands(query) {
      const limit = pageLimit(query);
      if (!limit.ok) return limit;
      return ok(
        await deps.uow.run({ tenantId: query.tenantId }, (tx) =>
          readPage(limit.value, query.after, (page) => tx.store.listBrands(page)),
        ),
      );
    },

    getBrand: (ref) =>
      deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        const brand = await tx.store.findBrand(ref.brandId);
        return brand ? ok(brand) : err(notFound('Brand'));
      }),

    async listDocuments(query) {
      const limit = pageLimit(query);
      if (!limit.ok) return limit;
      return deps.uow.run({ tenantId: query.tenantId }, async (tx) => {
        if (!(await tx.store.brandExists(query.brandId))) return err(notFound('Brand'));
        return ok(
          await readPage(limit.value, query.after, (page) =>
            tx.store.listDocuments(query.brandId, page),
          ),
        );
      });
    },

    summarizeBrand: (ref) =>
      deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        const brand = await tx.store.findBrand(ref.brandId);
        if (!brand) return err(notFound('Brand'));
        const documents = await tx.store.countDocuments(ref.brandId);
        const approved = await tx.store.findProfile(ref.brandId, { status: 'approved' });
        return ok({
          documents,
          approvedProfileVersion: approved?.version ?? null,
          businessModel: brand.businessModel,
          claimPacks: brand.claimPacks,
        });
      }),

    eraseDocument: (command) =>
      deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        if (!ERASURE_REASONS.includes(command.reason)) {
          return err(invalid('reason', 'Unknown erasure reason'));
        }
        // The row lock waits for an embedding run that is storing vectors right now.
        const document = await tx.store.findDocument(command.documentId, { forUpdate: true });
        if (document?.brandId !== command.brandId) return err(notFound('Document'));
        await tx.store.deleteDocument(document.id);
        const now = deps.clock.now();
        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor: command.actor,
            action: 'brand_document.erased',
            target: documentTarget(document),
            metadata: {
              brandId: document.brandId,
              reason: command.reason,
              chunkCount: document.chunkCount,
            },
          }),
        );
        expectOk(
          await tx.effects.publish({
            aggregateType: 'brand_document',
            aggregateId: document.id,
            eventType: 'brand_document.erased',
            payload: { documentId: document.id, brandId: document.brandId },
            occurredAt: now,
          }),
        );
        return ok({ documentId: document.id });
      }),

    async readDocumentText(query) {
      const window = textWindow(query);
      if (!window.ok) return window;
      const { fromChunk, maxChunks } = window.value;
      return deps.uow.run({ tenantId: query.tenantId }, async (tx) => {
        const document = await tx.store.findDocument(query.documentId);
        if (document?.brandId !== query.brandId) return err(notFound('Document'));
        // One chunk past the page tells whether another page follows.
        const rows = await tx.store.listDocumentChunks(document.id, fromChunk, maxChunks + 1);
        const chunks = rows.slice(0, maxChunks);
        const last = chunks.at(-1);
        expectOk(
          await tx.effects.audit({
            occurredAt: deps.clock.now(),
            actor: query.actor,
            action: 'brand_document.text_read',
            target: documentTarget(document),
            metadata: { brandId: document.brandId, fromChunk, chunks: chunks.length },
          }),
        );
        return ok({
          documentId: document.id,
          kind: document.kind,
          title: document.title,
          ...(document.sourceUri !== undefined && { sourceUri: document.sourceUri }),
          totalChunks: document.chunkCount,
          chunks,
          ...(rows.length > maxChunks && last !== undefined && { nextChunk: last.ordinal + 1 }),
        });
      });
    },

    listProfiles: (ref) =>
      deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        if (!(await tx.store.brandExists(ref.brandId))) return err(notFound('Brand'));
        return ok(await tx.store.listProfiles(ref.brandId, MAX_PROFILE_VERSIONS_LISTED));
      }),

    requestProfileExtraction: (command) =>
      deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        if (!(await tx.store.brandExists(command.brandId))) return err(notFound('Brand'));
        const now = deps.clock.now();
        const extraction: ProfileExtraction = {
          id: deps.ids.next<'ProfileExtractionId'>(),
          tenantId: command.tenantId,
          brandId: command.brandId,
          status: 'pending',
          requestedBy: command.actor,
          createdAt: now,
        };
        // A conflicting pending job can complete between our insert and our read; the next
        // insert then succeeds. Two rounds always settle it; needing a third would be a bug.
        for (let round = 1; round <= 2; round += 1) {
          if ((await tx.store.insertExtraction(extraction)) === 'inserted') {
            await announceExtraction(tx, extraction, command.actor, now);
            return ok({ extraction, created: true });
          }
          const pending = await tx.store.findPendingExtraction(command.brandId);
          if (pending) return ok({ extraction: pending, created: false });
        }
        throw new Error('Could not record or find a pending profile extraction');
      }),

    getProfileExtraction: (ref) =>
      deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        const extraction = await tx.store.findExtraction(ref.extractionId);
        return extraction?.brandId === ref.brandId
          ? ok(extraction)
          : err(notFound('Profile extraction'));
      }),

    getProfile: (ref) =>
      deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        if (!Number.isInteger(ref.version) || ref.version < 1) {
          return err(invalid('version', 'version must be a positive integer'));
        }
        const profile = await tx.store.findProfile(ref.brandId, { version: ref.version });
        return profile ? ok(profile) : err(notFound('Brand profile version'));
      }),
  };
}
