import type {
  Actor,
  BrandBrainService,
  BrandDocumentId,
  BrandId,
  BrandProfileVersion,
  BrandRecord,
  DocumentRecord,
  DocumentTextPage,
  Page,
  ProfileExtraction,
  ProfileExtractionId,
  PromotionView as PromotionRecordView,
  SearchHit,
} from '@agency-os/brand-brain';
import { map } from '@agency-os/kernel';
import type {
  BrandBrainPort,
  BrandDocumentView,
  BrandView,
  DocumentTextView,
  IdPage,
  ProfileExtractionView,
  ProfileSummaryView,
  ProfileView,
  PromotionView,
  SearchHitView,
  TenantAccessScope,
} from '../ports.js';

export function toPromotionView(promotion: PromotionRecordView): PromotionView {
  return {
    id: promotion.id,
    name: promotion.name,
    offer: promotion.offer,
    startsOn: promotion.startsOn,
    ...(promotion.endsOn !== undefined && { endsOn: promotion.endsOn }),
    active: promotion.active,
    state: promotion.state,
    origin: promotion.origin,
    ...(promotion.sourceUrl !== undefined && { sourceUrl: promotion.sourceUrl }),
    createdAt: promotion.createdAt.toISOString(),
    updatedAt: promotion.updatedAt.toISOString(),
  };
}

export function toBrandView(brand: BrandRecord): BrandView {
  return {
    id: brand.id,
    name: brand.name,
    businessModel: brand.businessModel,
    claimPacks: [...brand.claimPacks],
    tools: [...brand.tools],
    reportChannels: [...brand.reportChannels],
    createdAt: brand.createdAt.toISOString(),
  };
}

export function toDocumentView(document: DocumentRecord): BrandDocumentView {
  return {
    id: document.id,
    kind: document.kind,
    title: document.title,
    ...(document.sourceUri !== undefined && { sourceUri: document.sourceUri }),
    charCount: document.charCount,
    chunkCount: document.chunkCount,
    status: document.status,
    ...(document.embeddingModel !== undefined && { embeddingModel: document.embeddingModel }),
    ...(document.embeddedAt !== undefined && { embeddedAt: document.embeddedAt.toISOString() }),
    ...(document.failureReason !== undefined && { failureReason: document.failureReason }),
    createdAt: document.createdAt.toISOString(),
  };
}

export function toDocumentTextView(page: DocumentTextPage): DocumentTextView {
  return {
    documentId: page.documentId,
    kind: page.kind,
    title: page.title,
    ...(page.sourceUri !== undefined && { sourceUri: page.sourceUri }),
    totalChunks: page.totalChunks,
    chunks: page.chunks.map((chunk) => ({ ordinal: chunk.ordinal, content: chunk.content })),
    ...(page.nextChunk !== undefined && { nextChunk: page.nextChunk }),
  };
}

export function toSearchHitView(hit: SearchHit): SearchHitView {
  return {
    documentId: hit.documentId,
    documentTitle: hit.documentTitle,
    documentKind: hit.documentKind,
    content: hit.content,
    score: hit.score,
  };
}

export function toProfileSummaryView(version: BrandProfileVersion): ProfileSummaryView {
  return {
    version: version.version,
    status: version.status,
    createdBy: version.createdBy,
    ...(version.approval && {
      approval: { by: version.approval.by, at: version.approval.at.toISOString() },
    }),
    createdAt: version.createdAt.toISOString(),
  };
}

export function toProfileView(version: BrandProfileVersion): ProfileView {
  return { ...toProfileSummaryView(version), profile: version.profile };
}

export function toExtractionView(extraction: ProfileExtraction): ProfileExtractionView {
  return {
    id: extraction.id,
    status: extraction.status,
    requestedBy: extraction.requestedBy,
    ...(extraction.profileVersion !== undefined && { profileVersion: extraction.profileVersion }),
    ...(extraction.failureReason !== undefined && { failureReason: extraction.failureReason }),
    ...(extraction.completedAt !== undefined && {
      completedAt: extraction.completedAt.toISOString(),
    }),
    createdAt: extraction.createdAt.toISOString(),
  };
}

function toPage<T, V>(page: Page<T>, view: (item: T) => V): IdPage<V> {
  return {
    items: page.items.map(view),
    ...(page.nextAfter !== undefined && { nextAfter: page.nextAfter }),
  };
}

/** Route params are validated UUIDs; the database compares them case-insensitively anyway. */
const brandId = (id: string) => id.toLowerCase() as BrandId;
const documentId = (id: string) => id.toLowerCase() as BrandDocumentId;
const extractionId = (id: string) => id.toLowerCase() as ProfileExtractionId;
const actorOf = (scope: TenantAccessScope): Actor => ({ type: 'user', id: scope.userId });

/** Adapts the Brand Brain module to the HTTP layer's port. */
export function createBrandBrainAdapter(service: BrandBrainService): BrandBrainPort {
  return {
    async listBrands(scope, page) {
      const result = await service.listBrands({ tenantId: scope.tenantId, ...page });
      return map(result, (value) => toPage(value, toBrandView));
    },

    async createBrand(scope, name) {
      const result = await service.createBrand({
        tenantId: scope.tenantId,
        actor: actorOf(scope),
        name,
      });
      return map(result, toBrandView);
    },

    async getBrand(scope, id) {
      return map(
        await service.getBrand({ tenantId: scope.tenantId, brandId: brandId(id) }),
        toBrandView,
      );
    },

    async setBusinessModel(scope, id, setting) {
      const result = await service.setBusinessModel({
        tenantId: scope.tenantId,
        brandId: brandId(id),
        actor: actorOf(scope),
        businessModel: setting.businessModel,
        claimPacks: setting.claimPacks,
      });
      return map(result, toBrandView);
    },

    async setTools(scope, id, tools) {
      const result = await service.setTools({
        tenantId: scope.tenantId,
        brandId: brandId(id),
        actor: actorOf(scope),
        tools,
      });
      return map(result, toBrandView);
    },

    async setReportChannels(scope, id, channels) {
      const result = await service.setReportChannels({
        tenantId: scope.tenantId,
        brandId: brandId(id),
        actor: actorOf(scope),
        channels,
      });
      return map(result, toBrandView);
    },

    async listPromotions(scope, id) {
      const result = await service.listPromotions({
        tenantId: scope.tenantId,
        brandId: brandId(id),
      });
      return map(result, (promotions) => promotions.map(toPromotionView));
    },

    async addPromotion(scope, id, input) {
      const result = await service.addPromotion({
        tenantId: scope.tenantId,
        brandId: brandId(id),
        actor: actorOf(scope),
        input,
      });
      return map(result, toPromotionView);
    },

    async updatePromotion(scope, id, promotionId, patch) {
      const result = await service.updatePromotion({
        tenantId: scope.tenantId,
        brandId: brandId(id),
        promotionId,
        actor: actorOf(scope),
        patch,
      });
      return map(result, toPromotionView);
    },

    async listDocuments(scope, id, page) {
      const result = await service.listDocuments({
        tenantId: scope.tenantId,
        brandId: brandId(id),
        ...page,
      });
      return map(result, (value) => toPage(value, toDocumentView));
    },

    async addDocument(scope, id, document) {
      const result = await service.addDocument({
        tenantId: scope.tenantId,
        brandId: brandId(id),
        actor: actorOf(scope),
        document,
      });
      return map(result, (value) => ({
        document: toDocumentView(value.document),
        created: value.created,
      }));
    },

    async eraseDocument(scope, brand, document, reason) {
      const result = await service.eraseDocument({
        tenantId: scope.tenantId,
        brandId: brandId(brand),
        documentId: documentId(document),
        actor: actorOf(scope),
        reason,
      });
      return map(result, () => undefined);
    },

    async readDocumentText(scope, brand, document, window) {
      const result = await service.readDocumentText({
        tenantId: scope.tenantId,
        brandId: brandId(brand),
        documentId: documentId(document),
        actor: actorOf(scope),
        fromChunk: window.fromChunk,
        maxChunks: window.maxChunks,
      });
      return map(result, toDocumentTextView);
    },

    async search(scope, id, query) {
      // nosemgrep: ajinabraham.njsscan.dos.regex_injection.regex_injection_dos -- BrandBrainService.search (vector search), not String.prototype.search; the text never becomes a RegExp
      const result = await service.search({
        tenantId: scope.tenantId,
        brandId: brandId(id),
        query: query.text,
        limit: query.limit,
      });
      return map(result, (hits) => hits.map(toSearchHitView));
    },

    async listProfiles(scope, id) {
      const result = await service.listProfiles({ tenantId: scope.tenantId, brandId: brandId(id) });
      return map(result, (versions) => versions.map(toProfileSummaryView));
    },

    async saveProfileDraft(scope, id, profile) {
      const result = await service.saveProfileDraft({
        tenantId: scope.tenantId,
        brandId: brandId(id),
        actor: actorOf(scope),
        profile,
      });
      return map(result, toProfileView);
    },

    async getProfile(scope, id, version) {
      const result = await service.getProfile({
        tenantId: scope.tenantId,
        brandId: brandId(id),
        version,
      });
      return map(result, toProfileView);
    },

    async getApprovedProfile(scope, id) {
      const result = await service.getApprovedProfile({
        tenantId: scope.tenantId,
        brandId: brandId(id),
      });
      return map(result, toProfileView);
    },

    async requestProfileExtraction(scope, id) {
      const result = await service.requestProfileExtraction({
        tenantId: scope.tenantId,
        brandId: brandId(id),
        actor: actorOf(scope),
      });
      return map(result, (value) => ({
        extraction: toExtractionView(value.extraction),
        created: value.created,
      }));
    },

    async getProfileExtraction(scope, brand, extraction) {
      const result = await service.getProfileExtraction({
        tenantId: scope.tenantId,
        brandId: brandId(brand),
        extractionId: extractionId(extraction),
      });
      return map(result, toExtractionView);
    },

    async approveProfile(scope, id, version) {
      const result = await service.approveProfile({
        tenantId: scope.tenantId,
        brandId: brandId(id),
        version,
        approvedBy: scope.userId,
      });
      return map(result, toProfileView);
    },
  };
}
