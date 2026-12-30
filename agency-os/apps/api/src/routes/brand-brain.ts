import {
  BRAND_TOOLS,
  REPORT_CHANNELS,
  brandProfileSchema,
  DEFAULT_PAGE_SIZE,
  DEFAULT_SEARCH_LIMIT,
  DEFAULT_TEXT_CHUNKS,
  DOCUMENT_KINDS,
  ERASURE_REASONS,
  EXTRACTION_STATUSES,
  MAX_BRAND_NAME_LENGTH,
  MAX_DOCUMENT_CHARS,
  MAX_PAGE_SIZE,
  MAX_PROMOTION_NAME_LENGTH,
  MAX_PROMOTION_OFFER_LENGTH,
  MAX_PROMOTION_SOURCE_URL_LENGTH,
  MAX_QUERY_CHARS,
  MAX_SEARCH_LIMIT,
  MAX_SOURCE_URI_LENGTH,
  MAX_TEXT_CHUNKS,
  MAX_TEXT_FROM_CHUNK,
  MAX_TITLE_LENGTH,
  PROFILE_STATUSES,
  PROMOTION_ORIGINS,
  PROMOTION_STATES,
} from '@agency-os/brand-brain';
import { BUSINESS_MODELS, CLAIM_PACKS } from '@agency-os/onboarding';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { access, requireTenantScope } from '../http/access.js';
import { decodeIdCursor, encodeIdCursor } from '../http/cursor.js';
import type { BrandBrainPort, IdPage, PageRequest } from '../ports.js';

const brandView = z.object({
  id: z.uuid(),
  name: z.string(),
  businessModel: z
    .enum(BUSINESS_MODELS)
    .nullable()
    .describe('How the brand sells (ADR 0049); null = the legacy playbook until it is set'),
  claimPacks: z
    .array(z.enum(CLAIM_PACKS))
    .describe('Regulated claim families its copy can touch; empty = none applies'),
  tools: z.array(z.enum(BRAND_TOOLS)).describe('Extra tools in its menus (ADR 0056)'),
  reportChannels: z
    .array(z.enum(REPORT_CHANNELS))
    .describe('Channels its report is about (ADR 0081); empty means all of them'),
  createdAt: z.iso.datetime(),
});

const businessModelBody = z.strictObject({
  businessModel: z.enum(BUSINESS_MODELS),
  claimPacks: z.array(z.enum(CLAIM_PACKS)).max(CLAIM_PACKS.length),
});

const calendarDay = z.iso.date().describe('YYYY-MM-DD, Bangkok calendar');

const promotionView = z.object({
  id: z.uuid(),
  name: z.string(),
  offer: z
    .string()
    .describe("The offer in the shop's words: what the customer gets, prices, terms"),
  startsOn: calendarDay,
  endsOn: calendarDay.optional().describe('The last day it runs; absent while it has no end'),
  active: z.boolean().describe('The shop still runs it (the switch)'),
  state: z
    .enum(PROMOTION_STATES)
    .describe(
      'What it is today: off when switched off, else upcoming, running or ended by the dates',
    ),
  origin: z.enum(PROMOTION_ORIGINS).describe('client, team, or found in the brand’s own old posts'),
  sourceUrl: z.string().optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

const promotionName = z.string().min(1).max(MAX_PROMOTION_NAME_LENGTH);
const promotionOffer = z.string().min(1).max(MAX_PROMOTION_OFFER_LENGTH);
const promotionSource = z.string().max(MAX_PROMOTION_SOURCE_URL_LENGTH);

const addPromotionBody = z.strictObject({
  name: promotionName,
  offer: promotionOffer,
  startsOn: calendarDay.optional().describe('Defaults to today'),
  endsOn: calendarDay.nullable().optional(),
  origin: z.enum(PROMOTION_ORIGINS).optional().describe('Defaults to team'),
  sourceUrl: promotionSource.nullable().optional().describe('https link to where it was published'),
});

const updatePromotionBody = z
  .strictObject({
    name: promotionName.optional(),
    offer: promotionOffer.optional(),
    startsOn: calendarDay.optional(),
    endsOn: calendarDay.nullable().optional().describe('null: no end'),
    sourceUrl: promotionSource.nullable().optional().describe('null: no link'),
    active: z.boolean().optional().describe('Switch it on or off; nothing is deleted'),
  })
  .refine((body) => Object.keys(body).length > 0, { error: 'Nothing to change' });

const reportChannelsBody = z.strictObject({
  channels: z.array(z.enum(REPORT_CHANNELS)).max(REPORT_CHANNELS.length),
});
const toolsBody = z.strictObject({
  tools: z.array(z.enum(BRAND_TOOLS)).max(BRAND_TOOLS.length),
});

const documentView = z.object({
  id: z.uuid(),
  kind: z.enum(DOCUMENT_KINDS),
  title: z.string(),
  sourceUri: z.string().optional(),
  charCount: z.number().int(),
  chunkCount: z.number().int(),
  status: z.enum(['pending', 'embedded', 'failed']),
  embeddingModel: z.string().optional(),
  embeddedAt: z.iso.datetime().optional(),
  failureReason: z.string().optional(),
  createdAt: z.iso.datetime(),
});

const documentTextView = z.object({
  documentId: z.uuid(),
  kind: z.enum(DOCUMENT_KINDS),
  title: z.string(),
  sourceUri: z.string().optional(),
  totalChunks: z.number().int(),
  chunks: z.array(z.object({ ordinal: z.number().int(), content: z.string() })),
  nextChunk: z.number().int().optional(),
});

const searchHitView = z.object({
  documentId: z.uuid(),
  documentTitle: z.string(),
  documentKind: z.enum(DOCUMENT_KINDS),
  content: z.string(),
  score: z.number(),
});

const profileSummaryView = z.object({
  version: z.number().int(),
  status: z.enum(PROFILE_STATUSES),
  createdBy: z.object({ type: z.enum(['user', 'agent', 'system']), id: z.string() }),
  approval: z.object({ by: z.uuid(), at: z.iso.datetime() }).optional(),
  createdAt: z.iso.datetime(),
});

const profileView = profileSummaryView.extend({ profile: brandProfileSchema });

const extractionView = z.object({
  id: z.uuid(),
  status: z.enum(EXTRACTION_STATUSES),
  requestedBy: z.object({ type: z.enum(['user', 'agent', 'system']), id: z.string() }),
  profileVersion: z.number().int().optional(),
  failureReason: z.string().optional(),
  completedAt: z.iso.datetime().optional(),
  createdAt: z.iso.datetime(),
});

const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().optional() });

const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().max(256).optional(),
});

const textQuery = z.strictObject({
  fromChunk: z.coerce.number().int().min(0).max(MAX_TEXT_FROM_CHUNK).default(0),
  maxChunks: z.coerce.number().int().min(1).max(MAX_TEXT_CHUNKS).default(DEFAULT_TEXT_CHUNKS),
});

const tenantParams = z.object({ tenantId: z.uuid() });
const brandParams = tenantParams.extend({ brandId: z.uuid() });
const documentParams = brandParams.extend({ documentId: z.uuid() });
const promotionParams = brandParams.extend({ promotionId: z.uuid() });
const versionParams = brandParams.extend({
  version: z.coerce.number().int().min(1).max(1_000_000),
});

/** Per-route request limits under the global one, per client and minute. */
export interface BrandBrainRouteLimits {
  readonly documentsPerMinute: number;
  readonly searchesPerMinute: number;
  readonly extractionsPerMinute: number;
}

/**
 * Each search pays for a query embedding and each extraction for a long reasoning call; the
 * tenant budget is the hard stop, these keep one client from draining it in a burst.
 */
export const DEFAULT_BRAND_BRAIN_LIMITS: BrandBrainRouteLimits = {
  documentsPerMinute: 60,
  searchesPerMinute: 120,
  extractionsPerMinute: 10,
};

/** Room for the largest document (1M characters, up to 3 UTF-8 bytes each) plus JSON. */
const DOCUMENT_BODY_LIMIT = 4 * 1_048_576;

function pageRequest(query: { limit: number; cursor?: string | undefined }): PageRequest {
  if (query.cursor === undefined) return { limit: query.limit };
  const after = decodeIdCursor(query.cursor);
  if (!after.ok) throw after.error;
  return { limit: query.limit, after: after.value };
}

function pageResponse<T>(result: IdPage<T>) {
  return {
    items: [...result.items],
    ...(result.nextAfter !== undefined && { nextCursor: encodeIdCursor(result.nextAfter) }),
  };
}

/**
 * Brand Brain over HTTP (ADR 0024). Every route is tenant-scoped and declares the permission
 * it needs; row-level security still isolates tenants underneath. Document text and search
 * queries travel only in request bodies, never in URLs, so they stay out of access logs.
 */
export const brandBrainRoutes: FastifyPluginCallbackZod<{
  brandBrain: BrandBrainPort;
  limits: BrandBrainRouteLimits;
}> = (app, options, done) => {
  const brandBrain = options.brandBrain;
  const unwrap = <T>(result: { ok: true; value: T } | { ok: false; error: Error }): T => {
    if (!result.ok) throw result.error;
    return result.value;
  };

  app.get(
    '/v1/tenants/:tenantId/brands',
    {
      config: { access: access.tenant('brand.read') },
      schema: {
        summary: 'Brands of the tenant, oldest first',
        tags: ['brand-brain'],
        params: tenantParams,
        querystring: pageQuery,
        response: { 200: page(brandView) },
      },
    },
    async (request) => {
      const scope = requireTenantScope(request.principal);
      return pageResponse(unwrap(await brandBrain.listBrands(scope, pageRequest(request.query))));
    },
  );

  app.post(
    '/v1/tenants/:tenantId/brands',
    {
      config: { access: access.tenant('brand.write') },
      schema: {
        summary: 'Create a brand (names are unique per tenant, ignoring case)',
        tags: ['brand-brain'],
        params: tenantParams,
        body: z.strictObject({ name: z.string().min(1).max(MAX_BRAND_NAME_LENGTH) }),
        response: { 201: brandView },
      },
    },
    async (request, reply) => {
      const scope = requireTenantScope(request.principal);
      const brand = unwrap(await brandBrain.createBrand(scope, request.body.name));
      return reply.code(201).send(brand);
    },
  );

  app.get(
    '/v1/tenants/:tenantId/brands/:brandId',
    {
      config: { access: access.tenant('brand.read') },
      schema: {
        summary: 'One brand',
        tags: ['brand-brain'],
        params: brandParams,
        response: { 200: brandView },
      },
    },
    async (request) =>
      unwrap(
        await brandBrain.getBrand(requireTenantScope(request.principal), request.params.brandId),
      ),
  );

  app.put(
    '/v1/tenants/:tenantId/brands/:brandId/business-model',
    {
      config: { access: access.tenant('brand.profile.approve') },
      schema: {
        summary: 'Set how the brand sells: its business model and claim packs (ADR 0049)',
        description:
          'Every engine reads its playbook from these: conversions, guards, engine order and ' +
          'wording. Claim packs can switch guards off (no health_wellness: no health guard), so ' +
          'setting them is a sign-off like approving the profile. Audited.',
        tags: ['brand-brain'],
        params: brandParams,
        body: businessModelBody,
        response: { 200: brandView },
      },
    },
    async (request) =>
      unwrap(
        await brandBrain.setBusinessModel(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body,
        ),
      ),
  );

  app.put(
    '/v1/tenants/:tenantId/brands/:brandId/tools',
    {
      config: { access: access.tenant('brand.profile.approve') },
      schema: {
        summary: "Switch the brand's extra tools on and off (ADR 0056)",
        description:
          'Booking, the B2B pipeline and ads appear in the menus only when on. It grants no ' +
          'permission and deletes nothing. Audited.',
        tags: ['brand-brain'],
        params: brandParams,
        body: toolsBody,
        response: { 200: brandView },
      },
    },
    async (request) =>
      unwrap(
        await brandBrain.setTools(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body.tools,
        ),
      ),
  );

  app.put(
    '/v1/tenants/:tenantId/brands/:brandId/report-channels',
    {
      config: { access: access.tenant('brand.profile.approve') },
      schema: {
        summary: "Choose the channels the brand's report is about (ADR 0081)",
        description:
          'Its website (`web`), Instagram, Facebook, or several; an empty list means all of them. ' +
          'It changes what the report shows, not what is collected. Audited.',
        tags: ['brand-brain'],
        params: brandParams,
        body: reportChannelsBody,
        response: { 200: brandView },
      },
    },
    async (request) =>
      unwrap(
        await brandBrain.setReportChannels(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body.channels,
        ),
      ),
  );

  app.get(
    '/v1/tenants/:tenantId/brands/:brandId/promotions',
    {
      config: { access: access.tenant('brand.read') },
      schema: {
        summary: "The brand's promotions and what each is today (ADR 0058)",
        description:
          'Every promotion, running first, then upcoming, ended and switched off; the latest start ' +
          'first within each. Content should quote only running ones.',
        tags: ['brand-brain'],
        params: brandParams,
        response: { 200: z.object({ items: z.array(promotionView) }) },
      },
    },
    async (request) => ({
      items: unwrap(
        await brandBrain.listPromotions(
          requireTenantScope(request.principal),
          request.params.brandId,
        ),
      ),
    }),
  );

  app.post(
    '/v1/tenants/:tenantId/brands/:brandId/promotions',
    {
      config: { access: access.tenant('brand.promotion.write') },
      schema: {
        summary: 'Record an offer the brand runs (ADR 0058)',
        description:
          'Switched on. The words are kept as the shop says them; dates are YYYY-MM-DD on the ' +
          'Bangkok calendar. Audited and published as `brand.promotion_changed`.',
        tags: ['brand-brain'],
        params: brandParams,
        body: addPromotionBody,
        response: { 201: promotionView },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(
          unwrap(
            await brandBrain.addPromotion(
              requireTenantScope(request.principal),
              request.params.brandId,
              request.body,
            ),
          ),
        ),
  );

  app.patch(
    '/v1/tenants/:tenantId/brands/:brandId/promotions/:promotionId',
    {
      config: { access: access.tenant('brand.promotion.write') },
      schema: {
        summary: 'Edit a promotion or switch it on or off (ADR 0058)',
        description:
          'Only the fields sent change; `null` clears the last day or the link. Nothing is ever ' +
          'deleted: switch a promotion off instead. Each change is audited.',
        tags: ['brand-brain'],
        params: promotionParams,
        body: updatePromotionBody,
        response: { 200: promotionView },
      },
    },
    async (request) =>
      unwrap(
        await brandBrain.updatePromotion(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.promotionId,
          request.body,
        ),
      ),
  );

  app.get(
    '/v1/tenants/:tenantId/brands/:brandId/documents',
    {
      config: { access: access.tenant('brand.read') },
      schema: {
        summary: 'Documents of a brand with their embedding status (metadata only)',
        tags: ['brand-brain'],
        params: brandParams,
        querystring: pageQuery,
        response: { 200: page(documentView) },
      },
    },
    async (request) => {
      const scope = requireTenantScope(request.principal);
      const result = await brandBrain.listDocuments(
        scope,
        request.params.brandId,
        pageRequest(request.query),
      );
      return pageResponse(unwrap(result));
    },
  );

  app.post(
    '/v1/tenants/:tenantId/brands/:brandId/documents',
    {
      bodyLimit: DOCUMENT_BODY_LIMIT,
      config: {
        access: access.tenant('brand.write'),
        rateLimit: { max: options.limits.documentsPerMinute, timeWindow: 60_000 },
      },
      schema: {
        summary:
          'Add a document; it is embedded in the background. The same content returns the existing document (200).',
        tags: ['brand-brain'],
        params: brandParams,
        body: z.strictObject({
          kind: z.enum(DOCUMENT_KINDS),
          title: z.string().min(1).max(MAX_TITLE_LENGTH),
          sourceUri: z
            .url({ protocol: /^https$/ })
            .max(MAX_SOURCE_URI_LENGTH)
            .optional(),
          text: z.string().min(1).max(MAX_DOCUMENT_CHARS),
        }),
        response: { 200: documentView, 201: documentView },
      },
    },
    async (request, reply) => {
      const scope = requireTenantScope(request.principal);
      const { sourceUri, ...fields } = request.body;
      const { document, created } = unwrap(
        await brandBrain.addDocument(scope, request.params.brandId, {
          ...fields,
          ...(sourceUri !== undefined && { sourceUri }),
        }),
      );
      return reply.code(created ? 201 : 200).send(document);
    },
  );

  app.delete(
    '/v1/tenants/:tenantId/brands/:brandId/documents/:documentId',
    {
      config: { access: access.tenant('brand.erase') },
      schema: {
        summary: 'Erase a document with its chunks and embeddings (PDPA); audited',
        tags: ['brand-brain'],
        params: documentParams,
        querystring: z.strictObject({ reason: z.enum(ERASURE_REASONS) }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const scope = requireTenantScope(request.principal);
      unwrap(
        await brandBrain.eraseDocument(
          scope,
          request.params.brandId,
          request.params.documentId,
          request.query.reason,
        ),
      );
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/v1/tenants/:tenantId/brands/:brandId/documents/:documentId/text',
    {
      config: {
        access: access.tenant('brand.read'),
        rateLimit: { max: options.limits.documentsPerMinute, timeWindow: 60_000 },
      },
      schema: {
        summary:
          "A page of a document's stored text in chunk order, for AI clients (untrusted client content); every read is audited",
        tags: ['brand-brain'],
        params: documentParams,
        querystring: textQuery,
        response: { 200: documentTextView },
      },
    },
    async (request) => {
      const scope = requireTenantScope(request.principal);
      const text = unwrap(
        await brandBrain.readDocumentText(
          scope,
          request.params.brandId,
          request.params.documentId,
          request.query,
        ),
      );
      return { ...text, chunks: [...text.chunks] };
    },
  );

  app.post(
    '/v1/tenants/:tenantId/brands/:brandId/search',
    {
      config: {
        access: access.tenant('brand.read'),
        rateLimit: { max: options.limits.searchesPerMinute, timeWindow: 60_000 },
      },
      schema: {
        summary: "Semantic search over one brand's embedded documents, closest first",
        tags: ['brand-brain'],
        params: brandParams,
        body: z.strictObject({
          query: z.string().min(1).max(MAX_QUERY_CHARS),
          limit: z.number().int().min(1).max(MAX_SEARCH_LIMIT).default(DEFAULT_SEARCH_LIMIT),
        }),
        response: { 200: z.object({ hits: z.array(searchHitView) }) },
      },
    },
    async (request) => {
      const scope = requireTenantScope(request.principal);
      const hits = unwrap(
        await brandBrain.search(scope, request.params.brandId, {
          text: request.body.query,
          limit: request.body.limit,
        }),
      );
      return { hits: [...hits] };
    },
  );

  app.get(
    '/v1/tenants/:tenantId/brands/:brandId/profiles',
    {
      config: { access: access.tenant('brand.read') },
      schema: {
        summary: 'Profile versions of a brand, newest first (without bodies)',
        tags: ['brand-brain'],
        params: brandParams,
        response: { 200: z.object({ items: z.array(profileSummaryView) }) },
      },
    },
    async (request) => {
      const scope = requireTenantScope(request.principal);
      const versions = unwrap(await brandBrain.listProfiles(scope, request.params.brandId));
      return { items: [...versions] };
    },
  );

  app.post(
    '/v1/tenants/:tenantId/brands/:brandId/profiles',
    {
      config: { access: access.tenant('brand.write') },
      schema: {
        summary: 'Save a profile draft as the next version; a human approves it separately',
        tags: ['brand-brain'],
        params: brandParams,
        body: z.strictObject({ profile: brandProfileSchema }),
        response: { 201: profileView },
      },
    },
    async (request, reply) => {
      const scope = requireTenantScope(request.principal);
      const draft = unwrap(
        await brandBrain.saveProfileDraft(scope, request.params.brandId, request.body.profile),
      );
      return reply.code(201).send(draft);
    },
  );

  app.get(
    '/v1/tenants/:tenantId/brands/:brandId/profiles/approved',
    {
      config: { access: access.tenant('brand.read') },
      schema: {
        summary: 'The approved profile agents work from',
        tags: ['brand-brain'],
        params: brandParams,
        response: { 200: profileView },
      },
    },
    async (request) =>
      unwrap(
        await brandBrain.getApprovedProfile(
          requireTenantScope(request.principal),
          request.params.brandId,
        ),
      ),
  );

  app.get(
    '/v1/tenants/:tenantId/brands/:brandId/profiles/:version',
    {
      config: { access: access.tenant('brand.read') },
      schema: {
        summary: 'One profile version, with its body',
        tags: ['brand-brain'],
        params: versionParams,
        response: { 200: profileView },
      },
    },
    async (request) =>
      unwrap(
        await brandBrain.getProfile(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.version,
        ),
      ),
  );

  app.post(
    '/v1/tenants/:tenantId/brands/:brandId/profiles/:version/approval',
    {
      config: { access: access.tenant('brand.profile.approve') },
      schema: {
        summary: 'Approve a draft; the previously approved version becomes superseded',
        tags: ['brand-brain'],
        params: versionParams,
        response: { 200: profileView },
      },
    },
    async (request) =>
      unwrap(
        await brandBrain.approveProfile(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.version,
        ),
      ),
  );

  app.post(
    '/v1/tenants/:tenantId/brands/:brandId/profile-extractions',
    {
      config: {
        access: access.tenant('brand.write'),
        rateLimit: { max: options.limits.extractionsPerMinute, timeWindow: 60_000 },
      },
      schema: {
        summary:
          'Ask the AI to draft a profile from the brand documents (runs in the background). While a job is pending, the same job is returned (200).',
        tags: ['brand-brain'],
        params: brandParams,
        response: { 200: extractionView, 202: extractionView },
      },
    },
    async (request, reply) => {
      const scope = requireTenantScope(request.principal);
      const { extraction, created } = unwrap(
        await brandBrain.requestProfileExtraction(scope, request.params.brandId),
      );
      return reply.code(created ? 202 : 200).send(extraction);
    },
  );

  app.get(
    '/v1/tenants/:tenantId/brands/:brandId/profile-extractions/:extractionId',
    {
      config: { access: access.tenant('brand.read') },
      schema: {
        summary: 'Status of a profile extraction job, and the draft version it produced',
        tags: ['brand-brain'],
        params: brandParams.extend({ extractionId: z.uuid() }),
        response: { 200: extractionView },
      },
    },
    async (request) =>
      unwrap(
        await brandBrain.getProfileExtraction(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.extractionId,
        ),
      ),
  );

  done();
};
