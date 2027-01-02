import {
  brandProfileSchema,
  PROMOTION_ORIGINS,
  PROMOTION_STATES,
  type BrandProfile,
} from '@agency-os/brand-brain/contract';
import { BUSINESS_MODELS, CLAIM_PACKS } from '@agency-os/onboarding/contract';
import { z } from 'zod';
import { authorizationHeader } from './auth.js';
import { createFeedbackApi, type FeedbackApi } from './feedback-api.js';
import { createBotApi, type BotApi } from './bot-api.js';
import { createInstagramPostApi, type InstagramPostApi } from './instagram-post-api.js';
import { createGrowthApi, type GrowthApi } from './growth-api.js';
import { createInsightApi, type InsightApi } from './insight-api.js';
import { createClientReadApi, type ClientReadApi } from './client-read-api.js';
import { createLaunchApi, type LaunchApi } from './launch-api.js';
import { createResearchApi, type ResearchApi } from './research-api.js';
import { createLocalSearchApi, type LocalSearchApi } from './local-search-api.js';
import { createMediaApi, type MediaApi } from './media-api.js';
import { createContentMediaApi, type ContentMediaApi } from './content-media-api.js';
import { createContentProductionApi, type ContentProductionApi } from './content-production-api.js';
import { createReportingApi, type ReportingApi } from './reporting-api.js';
import { createPipelineApi, type PipelineApi } from './pipeline-api.js';

/**
 * The Agency OS API, called with the MCP caller's own bearer token (ADR 0029 §1): the API does
 * all authorization, tenant isolation, audit and rate limiting. Responses are validated, so a
 * contract change fails loudly here instead of reaching a model half-understood.
 */

const uuid = z.uuid();
const REQUIREMENT_KEY = /^[a-z][a-z_]{1,30}\.[a-z][a-z0-9_]{1,60}$/;
const isoDate = z.iso.date();

const meSchema = z.object({
  memberships: z.array(z.object({ tenantId: uuid, tenantName: z.string(), role: z.string() })),
});
const brandSchema = z.object({
  id: uuid,
  name: z.string(),
  businessModel: z.enum(BUSINESS_MODELS).nullable(),
  claimPacks: z.array(z.enum(CLAIM_PACKS)),
  /** Channels its report is about (ADR 0081); empty means all of them. */
  reportChannels: z.array(z.enum(['web', 'instagram', 'facebook'])).default([]),
});
const brandsSchema = z.object({
  items: z.array(brandSchema),
  nextCursor: z.string().optional(),
});
const connectionsSchema = z.object({
  items: z.array(
    z.object({
      id: uuid,
      provider: z.string(),
      externalAccount: z.string(),
      status: z.string(),
      historyStart: isoDate,
      syncedThrough: isoDate.optional(),
      lastSyncedAt: z.string().optional(),
      lastError: z.string().optional(),
    }),
  ),
});
const marketingDailySchema = z.object({
  items: z.array(
    z.object({
      date: isoDate,
      searchClicks: z.number(),
      searchImpressions: z.number(),
      sessions: z.number(),
      engagedSessions: z.number(),
      keyEvents: z.number(),
      revenueMinor: z.number(),
      currency: z.string().optional(),
    }),
  ),
});
const count = z.int().nonnegative();
const metaAdsDailySchema = z.object({
  items: z.array(
    z.object({
      date: isoDate,
      adAccount: z.string(),
      campaignId: z.string(),
      campaignName: z.string(),
      impressions: count,
      clicks: count,
      spendMinor: count,
      currency: z.string().regex(/^[A-Z]{3}$/),
      leads: count,
      purchases: count,
      purchaseValueMinor: count,
    }),
  ),
});
const window = z.object({ start: isoDate, end: isoDate });
const weekPair = z.object({
  thisWeek: z.int(),
  lastWeek: z.int(),
  changePct: z.number().optional(),
});
const channelFigures = z.object({
  followers: z.int().optional(),
  reach: z.int().optional(),
  views: z.int().optional(),
  engagements: z.int().optional(),
  profileViews: z.int().optional(),
  linkClicks: z.int().optional(),
});
const channelResultsSchema = z.object({
  week: window,
  previousWeek: window,
  postDays: z.int(),
  channels: z.array(
    z.object({
      channel: z.string(),
      name: z.string(),
      status: z.string(),
      readAt: z.string().optional(),
      error: z.string().optional(),
      thisWeek: channelFigures.optional(),
      lastWeek: channelFigures.optional(),
      postCount: z.int(),
      topPosts: z.array(
        z.object({
          kind: z.string(),
          excerpt: z.string().optional(),
          permalink: z.string().optional(),
          postedAt: z.string(),
          metrics: z
            .object({
              reach: z.int().optional(),
              engagements: z.int().optional(),
              saves: z.int().optional(),
              shares: z.int().optional(),
            })
            .optional(),
        }),
      ),
    }),
  ),
});
const weeklySummarySchema = z.object({
  week: window,
  previousWeek: window,
  averageWeeks: window,
  complete: z.boolean(),
  metrics: z.array(
    z.object({
      metric: z.string(),
      currency: z.string().optional(),
      thisWeek: z.int(),
      lastWeek: z.int(),
      fourWeekAverage: z.int(),
      changeVsLastWeekPct: z.number().optional(),
      changeVsAveragePct: z.number().optional(),
    }),
  ),
  channels: z.array(
    z.object({
      channel: z.string(),
      currency: z.string(),
      sessions: weekPair,
      keyEvents: weekPair,
      revenueMinor: weekPair,
    }),
  ),
  campaigns: z.array(
    z.object({
      adAccount: z.string(),
      campaignId: z.string(),
      campaignName: z.string(),
      currency: z.string(),
      spendMinor: weekPair,
      leads: weekPair,
      purchases: weekPair,
    }),
  ),
  freshness: z.array(
    z.object({
      provider: z.string(),
      account: z.string(),
      status: z.string(),
      syncedThrough: isoDate.optional(),
      lastSyncedAt: z.string().optional(),
      lagging: z.boolean(),
    }),
  ),
});
const anomaliesSchema = z.object({
  items: z.array(
    z.object({
      id: uuid,
      metric: z.string(),
      date: isoDate,
      value: z.int(),
      expected: z.int(),
      deviationPct: z.number().optional(),
      zScore: z.number().optional(),
      baselineSize: z.int(),
      direction: z.enum(['up', 'down']),
      severity: z.enum(['info', 'warning', 'critical']),
      currency: z.string().optional(),
      status: z.enum(['open', 'acknowledged']),
      acknowledgedAt: z.string().optional(),
      detectedAt: z.string(),
    }),
  ),
  nextCursor: z.string().optional(),
});
const pageTwoSchema = z.object({
  window: z.object({ start: isoDate, end: isoDate }).optional(),
  targetPosition: z.number(),
  items: z.array(
    z.object({
      query: z.string(),
      page: z.string(),
      clicks: z.number(),
      impressions: z.number(),
      ctr: z.number(),
      position: z.number(),
      potentialClicks: z.number(),
    }),
  ),
});
const documentsSchema = z.object({
  items: z.array(
    z.object({
      id: uuid,
      kind: z.string(),
      title: z.string(),
      sourceUri: z.string().optional(),
      charCount: z.number(),
      chunkCount: z.number(),
      status: z.string(),
      createdAt: z.string(),
    }),
  ),
  nextCursor: z.string().optional(),
});
const documentTextSchema = z.object({
  documentId: uuid,
  kind: z.string(),
  title: z.string(),
  sourceUri: z.string().optional(),
  totalChunks: z.number(),
  chunks: z.array(z.object({ ordinal: z.number(), content: z.string() })),
  nextChunk: z.number().optional(),
});
const searchSchema = z.object({
  hits: z.array(
    z.object({
      documentId: uuid,
      documentTitle: z.string(),
      documentKind: z.string(),
      content: z.string(),
      score: z.number(),
    }),
  ),
});
const author = z.object({ type: z.string(), id: z.string() });
const profileSummary = z.object({
  version: z.number(),
  status: z.string(),
  createdBy: author,
  approval: z.object({ by: z.string(), at: z.string() }).optional(),
  createdAt: z.string(),
});
const profilesSchema = z.object({ items: z.array(profileSummary) });
const profileSchema = profileSummary.extend({ profile: brandProfileSchema });
const addedDocumentSchema = z.object({
  id: uuid,
  kind: z.string(),
  title: z.string(),
  sourceUri: z.string().optional(),
  status: z.string(),
});
const requirementSchema = z.object({
  key: z.string(),
  engine: z.string(),
  label: z.string(),
  howToObtain: z.string(),
  level: z.string(),
  source: z.string(),
  status: z.string(),
  owner: z.string(),
  note: z.string().optional(),
  evidenceUrl: z.string().optional(),
  updatedAt: z.string().optional(),
});
const readinessSchema = z.object({
  score: z.number(),
  engines: z.array(
    z.object({
      engine: z.string(),
      label: z.string(),
      ready: z.boolean(),
      score: z.number(),
      openBlockers: z.array(z.string()),
    }),
  ),
  requirements: z.array(requirementSchema),
});
const bookingServicesSchema = z.object({
  items: z.array(
    z.object({
      id: uuid,
      name: z.string(),
      durationMinutes: z.int(),
      bufferMinutes: z.int(),
      priceMinor: z.int().nonnegative(),
      currency: z.string().regex(/^[A-Z]{3}$/),
      audience: z.enum(['b2c', 'b2b']),
      active: z.boolean(),
    }),
  ),
});
const bookingAreasSchema = z.object({
  items: z.array(
    z.object({ id: uuid, name: z.string(), travelMinutes: z.int(), active: z.boolean() }),
  ),
});
const bookingProvidersSchema = z.object({
  items: z.array(
    z.object({
      id: uuid,
      displayName: z.string(),
      active: z.boolean(),
      serviceIds: z.array(uuid),
    }),
  ),
});
const freeSlotsSchema = z.object({
  items: z.array(z.object({ providerId: uuid, startsAt: z.string(), endsAt: z.string() })),
});
const BOOKING_STATUSES = ['requested', 'confirmed', 'completed', 'cancelled', 'no_show'] as const;
/** A booking as AI clients see it: the customer as an id only, never personal data (ADR 0032). */
const bookingSchema = z.object({
  id: uuid,
  serviceId: uuid,
  providerId: uuid,
  areaId: uuid,
  customerId: uuid.optional(),
  startsAt: z.string(),
  endsAt: z.string(),
  status: z.enum(BOOKING_STATUSES),
  channel: z.string(),
  notes: z.string().optional(),
  priceMinor: z.int().nonnegative(),
  currency: z.string(),
  cancellation: z.object({ reason: z.string(), late: z.boolean() }).loose().optional(),
});
const bookingsSchema = z.object({
  items: z.array(bookingSchema),
  nextCursor: z.string().optional(),
});
const actorSchema = z.object({ type: z.string(), id: z.string() });
const guardrailCheckSchema = z.object({
  profileVersion: z.number(),
  checkedAt: z.string(),
  findings: z.array(
    z.object({
      kind: z.string(),
      term: z.string(),
      field: z.string(),
      index: z.number().optional(),
      start: z.number(),
      end: z.number(),
    }),
  ),
  missingDisclaimers: z.array(z.string()),
  truncated: z.boolean(),
});
const contentItemSchema = z.object({
  id: uuid,
  brandId: uuid,
  format: z.string(),
  channel: z.string(),
  audience: z.string(),
  language: z.string(),
  title: z.string(),
  body: z.string(),
  hashtags: z.array(z.string()),
  mediaNotes: z.string().optional(),
  mediaLinks: z.array(z.string()),
  status: z.string(),
  plannedAt: z.string().optional(),
  liveUrl: z.string().optional(),
  publishedAt: z.string().optional(),
  guardrailCheck: guardrailCheckSchema.optional(),
  review: z
    .object({ approvalId: uuid, submittedAt: z.string(), submittedBy: actorSchema })
    .optional(),
  decision: z
    .object({
      outcome: z.string(),
      by: z.string(),
      side: z.string().optional(),
      at: z.string(),
      comment: z.string().optional(),
    })
    .optional(),
  allowedActions: z.array(z.string()),
  // The creator brief and the tracking link (ADR 0040).
  goal: z.string().optional(),
  hook: z.string().optional(),
  hookType: z.string().optional(),
  trendSignalIds: z.array(z.string()).default([]),
  variantGroup: z.string().optional(),
  variantLabel: z.string().optional(),
  personaId: z.string().optional(),
  campaign: z.string().optional(),
  trackingLink: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
const contentPageSchema = z.object({
  items: z.array(contentItemSchema),
  nextCursor: z.string().optional(),
});
const contentCalendarSchema = z.object({
  period: z.string(),
  from: isoDate,
  to: isoDate,
  items: z.array(contentItemSchema),
});
const contentMetricsSchema = z.object({
  reach: count,
  engagements: count,
  linkClicks: count,
  bookings: count,
  saves: count,
  shares: count,
  recordedAt: z.string(),
});
const contentSummarySchema = z.object({
  items: z.array(
    z.object({
      format: z.string(),
      channel: z.string(),
      published: count,
      measured: count,
      reach: count,
      engagements: count,
      linkClicks: count,
      bookings: count,
      saves: count,
      shares: count,
    }),
  ),
});
const problemSchema = z
  .object({
    code: z.string(),
    title: z.string().optional(),
    issues: z.array(z.object({ path: z.string() }).loose()).optional(),
    details: z
      .object({ reason: z.string().max(100).optional() })
      .loose()
      .optional(),
  })
  .loose();

export type Workspaces = z.output<typeof meSchema>['memberships'];
export type Brands = z.output<typeof brandsSchema>['items'];
export type Brand = z.output<typeof brandSchema>;
export type DataConnections = z.output<typeof connectionsSchema>['items'];
export type MarketingDays = z.output<typeof marketingDailySchema>['items'];
export type MetaAdsCampaignDays = z.output<typeof metaAdsDailySchema>['items'];
export type PageTwoReport = z.output<typeof pageTwoSchema>;
export type ChannelResults = z.output<typeof channelResultsSchema>;
export type WeeklySummary = z.output<typeof weeklySummarySchema>;
export type Anomalies = z.output<typeof anomaliesSchema>['items'];
export type BrandDocuments = z.output<typeof documentsSchema>['items'];

const promotionSchema = z.object({
  id: uuid,
  name: z.string(),
  offer: z.string(),
  startsOn: isoDate,
  endsOn: isoDate.optional(),
  active: z.boolean(),
  state: z.enum(PROMOTION_STATES),
  origin: z.enum(PROMOTION_ORIGINS),
  sourceUrl: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
const promotionsSchema = z.object({ items: z.array(promotionSchema) });
/** An offer the brand runs and what it is today (ADR 0058). */
export type Promotion = z.output<typeof promotionSchema>;
export type DocumentText = z.output<typeof documentTextSchema>;
export type SearchHits = z.output<typeof searchSchema>['hits'];
export type ProfileSummaries = z.output<typeof profilesSchema>['items'];
export type ProfileVersion = z.output<typeof profileSchema>;
export interface BookingCatalogue {
  readonly services: z.output<typeof bookingServicesSchema>['items'];
  readonly areas: z.output<typeof bookingAreasSchema>['items'];
  readonly providers: z.output<typeof bookingProvidersSchema>['items'];
}
export type FreeSlots = z.output<typeof freeSlotsSchema>['items'];
export type Booking = z.output<typeof bookingSchema>;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export type AddedDocument = z.output<typeof addedDocumentSchema>;
export type Readiness = z.output<typeof readinessSchema>;
export type RequirementView = z.output<typeof requirementSchema>;
export type ContentItem = z.output<typeof contentItemSchema>;
export type GuardrailCheck = z.output<typeof guardrailCheckSchema>;
export type ContentCalendar = z.output<typeof contentCalendarSchema>;
export type ContentMetrics = z.output<typeof contentMetricsSchema>;
export type ContentSummary = z.output<typeof contentSummarySchema>['items'];

/** A content item's fields as the API takes them (create needs format, channel, audience, language, title). */
export interface ContentFields {
  readonly format?: string | undefined;
  readonly channel?: string | undefined;
  readonly audience?: string | undefined;
  readonly language?: string | undefined;
  readonly title?: string | undefined;
  readonly body?: string | undefined;
  readonly hashtags?: readonly string[] | undefined;
  readonly mediaNotes?: string | undefined;
  readonly mediaLinks?: readonly string[] | undefined;
  readonly plannedAt?: string | undefined;
  /** The creator brief (ADR 0040); null clears a field on update. */
  readonly goal?: string | null | undefined;
  readonly hook?: string | null | undefined;
  readonly hookType?: string | null | undefined;
  readonly trendSignalIds?: readonly string[] | undefined;
  readonly variantGroup?: string | null | undefined;
  readonly variantLabel?: string | null | undefined;
  /** A confirmed persona of the brand (ADR 0035); null clears it on update. */
  readonly personaId?: string | null | undefined;
}

export interface NewContentMetrics {
  readonly reach: number;
  readonly engagements: number;
  readonly linkClicks: number;
  readonly bookings: number;
}

/** A document to add to Brand Brain, as the API takes it. */
export interface NewPromotion {
  readonly name: string;
  readonly offer: string;
  readonly startsOn?: string | undefined;
  readonly endsOn?: string | undefined;
  readonly origin?: (typeof PROMOTION_ORIGINS)[number] | undefined;
  readonly sourceUrl?: string | undefined;
}

/** What changes; absent fields stay. `null` clears the last day or the link. */
export interface PromotionChange {
  readonly name?: string | undefined;
  readonly offer?: string | undefined;
  readonly startsOn?: string | undefined;
  readonly endsOn?: string | null | undefined;
  readonly sourceUrl?: string | null | undefined;
  readonly active?: boolean | undefined;
}

export interface NewBrandDocument {
  readonly kind: string;
  readonly title: string;
  readonly text: string;
  readonly sourceUri?: string | undefined;
}

/** A manual requirement's new status, as the API takes it (PUT replaces what was recorded). */
export interface RequirementStatusChange {
  readonly status: string;
  readonly owner?: string | undefined;
  readonly note?: string | undefined;
  readonly evidenceUrl?: string | undefined;
}

/** A failed API call, described without echoing the response body. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** Field paths the API rejected (never the submitted values), at most ten. */
  readonly paths: readonly string[];
  /** A machine reason for a refusal (e.g. `insufficient_evidence`), when the API gives one. */
  readonly reason: string | undefined;

  constructor(status: number, code: string, paths: readonly string[] = [], reason?: string) {
    super(`The Agency OS API answered ${String(status)} (${code})`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.paths = paths;
    this.reason = reason;
  }
}

/**
 * The API as the MCP tools use it; the B2B pipeline part lives in pipeline-api.ts, the Feedback
 * Loop part in feedback-api.ts, the Growth Content Loop part in growth-api.ts, the Media
 * Engine part in media-api.ts, the insight part in insight-api.ts, the website launch part in
 * launch-api.ts, the client read part in client-read-api.ts, the brand research part in research-api.ts, Local Search in
 * local-search-api.ts, the client's bot in bot-api.ts, progress reporting in reporting-api.ts, the media library in
 * content-media-api.ts and the production queue in content-production-api.ts.
 */
export interface AgencyApi
  extends
    PipelineApi,
    FeedbackApi,
    GrowthApi,
    BotApi,
    InstagramPostApi,
    MediaApi,
    InsightApi,
    LaunchApi,
    ClientReadApi,
    ResearchApi,
    LocalSearchApi,
    ReportingApi,
    ContentMediaApi,
    ContentProductionApi {
  workspaces(token: string): Promise<Workspaces>;
  brands(token: string, tenantId: string): Promise<Brands>;
  /** One brand with its business model and claim packs (ADR 0049). */
  brand(token: string, tenantId: string, brandId: string): Promise<Brand>;
  dataConnections(token: string, tenantId: string, brandId: string): Promise<DataConnections>;
  marketingDaily(
    token: string,
    tenantId: string,
    brandId: string,
    range: { readonly from: string; readonly to: string },
  ): Promise<MarketingDays>;
  metaAdsDaily(
    token: string,
    tenantId: string,
    brandId: string,
    range: { readonly from: string; readonly to: string },
  ): Promise<MetaAdsCampaignDays>;
  seoPageTwo(
    token: string,
    tenantId: string,
    brandId: string,
    days: number,
  ): Promise<PageTwoReport>;
  /** What the brand's Page and Instagram account did in a week (ADR 0081). */
  channelResults(
    token: string,
    tenantId: string,
    brandId: string,
    weekStart: string | undefined,
  ): Promise<ChannelResults>;
  /** The week starting on `weekStart` (a Monday), or the last week that has ended. */
  weeklySummary(
    token: string,
    tenantId: string,
    brandId: string,
    weekStart: string | undefined,
  ): Promise<WeeklySummary>;
  /** The newest anomalies (one page), open ones only or all. */
  anomalies(
    token: string,
    tenantId: string,
    brandId: string,
    status: 'open' | 'acknowledged' | undefined,
  ): Promise<Anomalies>;
  brandDocuments(token: string, tenantId: string, brandId: string): Promise<BrandDocuments>;
  documentText(
    token: string,
    tenantId: string,
    brandId: string,
    documentId: string,
    range: { readonly fromChunk: number; readonly maxChunks: number },
  ): Promise<DocumentText>;
  searchBrand(
    token: string,
    tenantId: string,
    brandId: string,
    query: { readonly text: string; readonly limit: number },
  ): Promise<SearchHits>;
  brandProfiles(token: string, tenantId: string, brandId: string): Promise<ProfileSummaries>;
  /** The approved profile, or one version when `version` is given. */
  brandProfile(
    token: string,
    tenantId: string,
    brandId: string,
    version?: number,
  ): Promise<ProfileVersion>;
  saveProfileDraft(
    token: string,
    tenantId: string,
    brandId: string,
    profile: BrandProfile,
  ): Promise<ProfileVersion>;
  /** Services, areas and providers of a brand (three reads). */
  bookingCatalogue(token: string, tenantId: string, brandId: string): Promise<BookingCatalogue>;
  freeSlots(
    token: string,
    tenantId: string,
    brandId: string,
    query: {
      readonly serviceId: string;
      readonly areaId: string;
      readonly from: string;
      readonly to: string;
      readonly providerId?: string | undefined;
    },
  ): Promise<FreeSlots>;
  /** Bookings starting in [from, to): one page of at most `limit`. */
  bookings(
    token: string,
    tenantId: string,
    brandId: string,
    query: {
      readonly from: string;
      readonly to: string;
      readonly statuses?: readonly BookingStatus[] | undefined;
      readonly limit: number;
    },
  ): Promise<{ readonly items: readonly Booking[]; readonly truncated: boolean }>;
  /** Creates a booking request (status `requested`, channel `chat`); a person confirms it. */
  requestBooking(
    token: string,
    tenantId: string,
    brandId: string,
    request: {
      readonly serviceId: string;
      readonly areaId: string;
      readonly providerId: string;
      readonly startsAt: string;
      readonly notes?: string | undefined;
    },
  ): Promise<Booking>;
  /** The brand's offers, running first (ADR 0058). */
  promotions(token: string, tenantId: string, brandId: string): Promise<Promotion[]>;
  addPromotion(
    token: string,
    tenantId: string,
    brandId: string,
    promotion: NewPromotion,
  ): Promise<Promotion>;
  updatePromotion(
    token: string,
    tenantId: string,
    brandId: string,
    promotionId: string,
    change: PromotionChange,
  ): Promise<Promotion>;
  /** Adds a document; `created` is false when the same content was already stored. */
  addBrandDocument(
    token: string,
    tenantId: string,
    brandId: string,
    document: NewBrandDocument,
  ): Promise<{ readonly document: AddedDocument; readonly created: boolean }>;
  dataReadiness(token: string, tenantId: string, brandId: string): Promise<Readiness>;
  setRequirementStatus(
    token: string,
    tenantId: string,
    brandId: string,
    key: string,
    change: RequirementStatusChange,
  ): Promise<RequirementView>;
  /** Content items, newest first; without a status every item except archived ones. */
  contentItems(
    token: string,
    tenantId: string,
    brandId: string,
    query: { readonly status?: string | undefined; readonly limit: number },
  ): Promise<readonly ContentItem[]>;
  contentItem(
    token: string,
    tenantId: string,
    brandId: string,
    itemId: string,
  ): Promise<ContentItem>;
  createContentDraft(
    token: string,
    tenantId: string,
    brandId: string,
    fields: ContentFields,
  ): Promise<ContentItem>;
  updateContent(
    token: string,
    tenantId: string,
    brandId: string,
    itemId: string,
    fields: ContentFields,
  ): Promise<ContentItem>;
  checkContent(
    token: string,
    tenantId: string,
    brandId: string,
    itemId: string,
  ): Promise<GuardrailCheck>;
  submitContent(
    token: string,
    tenantId: string,
    brandId: string,
    itemId: string,
  ): Promise<ContentItem>;
  contentCalendar(
    token: string,
    tenantId: string,
    brandId: string,
    query: { readonly period: 'week' | 'month'; readonly date: string },
  ): Promise<ContentCalendar>;
  recordContentMetrics(
    token: string,
    tenantId: string,
    brandId: string,
    itemId: string,
    metrics: NewContentMetrics,
  ): Promise<ContentMetrics>;
  contentSummary(
    token: string,
    tenantId: string,
    brandId: string,
    range: { readonly from: string; readonly to: string },
  ): Promise<ContentSummary>;
}

interface ApiRequest {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  readonly path: string;
  readonly query?: Record<string, string>;
  readonly body?: unknown;
  /** For the few calls that take longer than TIMEOUT_MS. */
  readonly timeoutMs?: number;
  /** Passed on as X-Forwarded-For, so one caller cannot use up another's rate limit. */
  readonly clientIp?: string | undefined;
}

/** Brands per request; a workspace with more brands than this is not expected in phase 1. */
const BRAND_PAGE = 100;
/** Documents listed at once (the API's page maximum). */
const DOCUMENT_PAGE = 100;
/** Anomalies listed at once (the API's page maximum): a few months of a brand's. */
const ANOMALY_PAGE = 100;
const TIMEOUT_MS = 15_000;

export function createAgencyApi(deps: {
  readonly baseUrl: URL;
  readonly fetch?: typeof fetch;
}): AgencyApi {
  const doFetch = deps.fetch ?? fetch;

  async function send<S extends z.ZodType>(
    token: string,
    request: ApiRequest,
    schema: S,
  ): Promise<{ readonly status: number; readonly data: z.output<S> }> {
    const url = new URL(request.path, deps.baseUrl);
    for (const [key, value] of Object.entries(request.query ?? {})) {
      url.searchParams.set(key, value);
    }
    const headers: Record<string, string> = {
      authorization: authorizationHeader(token),
      accept: 'application/json',
    };
    if (request.body !== undefined) headers['content-type'] = 'application/json';
    if (request.clientIp !== undefined) headers['x-forwarded-for'] = request.clientIp;
    const response = await doFetch(url, {
      method: request.method,
      headers,
      ...(request.body !== undefined && { body: JSON.stringify(request.body) }),
      signal: AbortSignal.timeout(request.timeoutMs ?? TIMEOUT_MS),
    });
    const body: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      const problem = problemSchema.safeParse(body);
      if (!problem.success) throw new ApiError(response.status, 'UNKNOWN');
      const paths = (problem.data.issues ?? []).slice(0, 10).map((issue) => issue.path);
      throw new ApiError(response.status, problem.data.code, paths, problem.data.details?.reason);
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new ApiError(response.status, 'UNEXPECTED_RESPONSE');
    return { status: response.status, data: parsed.data };
  }

  const call = async <S extends z.ZodType>(
    token: string,
    request: ApiRequest,
    schema: S,
  ): Promise<z.output<S>> => (await send(token, request, schema)).data;

  const get = <S extends z.ZodType>(
    token: string,
    path: string,
    query: Record<string, string>,
    schema: S,
  ) => call(token, { method: 'GET', path, query }, schema);

  const id = (value: string) => encodeURIComponent(uuid.parse(value));
  /** `engine.name`, as the API checks it; never a path of the caller's choosing. */
  const requirementKey = (value: string) =>
    encodeURIComponent(z.string().regex(REQUIREMENT_KEY).parse(value));
  const brandPath = (tenantId: string, brandId: string) =>
    `/v1/tenants/${id(tenantId)}/brands/${id(brandId)}`;

  const contentPath = (tenantId: string, brandId: string) =>
    `${brandPath(tenantId, brandId)}/content`;
  const itemPath = (tenantId: string, brandId: string, itemId: string) =>
    `${contentPath(tenantId, brandId)}/items/${id(itemId)}`;
  /** Only the fields given: on update a field left out stays as it is. */
  const contentBody = (fields: ContentFields) =>
    Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

  return {
    ...createPipelineApi(call),
    ...createFeedbackApi(call),
    ...createGrowthApi(call),
    ...createBotApi(call),
    ...createInstagramPostApi(call),
    ...createMediaApi(call),
    ...createInsightApi(call),
    ...createLaunchApi(call),
    ...createClientReadApi(call),
    ...createResearchApi(call),
    ...createLocalSearchApi(call),
    ...createReportingApi(call),
    ...createContentMediaApi(call),
    ...createContentProductionApi(call),

    async workspaces(token) {
      return (await get(token, '/v1/me', {}, meSchema)).memberships;
    },
    async brands(token, tenantId) {
      const page = await get(
        token,
        `/v1/tenants/${id(tenantId)}/brands`,
        { limit: String(BRAND_PAGE) },
        brandsSchema,
      );
      return page.items;
    },
    async dataConnections(token, tenantId, brandId) {
      return (
        await get(token, `${brandPath(tenantId, brandId)}/connections`, {}, connectionsSchema)
      ).items;
    },
    async marketingDaily(token, tenantId, brandId, range) {
      return (
        await get(
          token,
          `${brandPath(tenantId, brandId)}/reports/marketing-daily`,
          { from: range.from, to: range.to },
          marketingDailySchema,
        )
      ).items;
    },
    async metaAdsDaily(token, tenantId, brandId, range) {
      return (
        await get(
          token,
          `${brandPath(tenantId, brandId)}/reports/meta-ads-daily`,
          { from: range.from, to: range.to },
          metaAdsDailySchema,
        )
      ).items;
    },
    async seoPageTwo(token, tenantId, brandId, days) {
      return get(
        token,
        `${brandPath(tenantId, brandId)}/reports/seo-page-two`,
        { days: String(days), limit: '100' },
        pageTwoSchema,
      );
    },
    async channelResults(token, tenantId, brandId, weekStart) {
      return get(
        token,
        `${brandPath(tenantId, brandId)}/reports/channels`,
        weekStart === undefined ? {} : { weekStart },
        channelResultsSchema,
      );
    },
    async weeklySummary(token, tenantId, brandId, weekStart) {
      return get(
        token,
        `${brandPath(tenantId, brandId)}/reports/weekly`,
        weekStart === undefined ? {} : { weekStart },
        weeklySummarySchema,
      );
    },
    async anomalies(token, tenantId, brandId, status) {
      return (
        await get(
          token,
          `${brandPath(tenantId, brandId)}/anomalies`,
          { limit: String(ANOMALY_PAGE), ...(status === undefined ? {} : { status }) },
          anomaliesSchema,
        )
      ).items;
    },
    async brandDocuments(token, tenantId, brandId) {
      return (
        await get(
          token,
          `${brandPath(tenantId, brandId)}/documents`,
          { limit: String(DOCUMENT_PAGE) },
          documentsSchema,
        )
      ).items;
    },
    async documentText(token, tenantId, brandId, documentId, range) {
      return get(
        token,
        `${brandPath(tenantId, brandId)}/documents/${id(documentId)}/text`,
        { fromChunk: String(range.fromChunk), maxChunks: String(range.maxChunks) },
        documentTextSchema,
      );
    },
    async searchBrand(token, tenantId, brandId, query) {
      return (
        await call(
          token,
          {
            method: 'POST',
            path: `${brandPath(tenantId, brandId)}/search`,
            body: { query: query.text, limit: query.limit },
          },
          searchSchema,
        )
      ).hits;
    },
    async brand(token, tenantId, brandId) {
      return get(token, brandPath(tenantId, brandId), {}, brandSchema);
    },
    async brandProfiles(token, tenantId, brandId) {
      return (await get(token, `${brandPath(tenantId, brandId)}/profiles`, {}, profilesSchema))
        .items;
    },
    async brandProfile(token, tenantId, brandId, version) {
      const which = version === undefined ? 'approved' : String(z.int().min(1).parse(version));
      return get(token, `${brandPath(tenantId, brandId)}/profiles/${which}`, {}, profileSchema);
    },
    async bookingCatalogue(token, tenantId, brandId) {
      const base = `${brandPath(tenantId, brandId)}/booking`;
      const [services, areas, providers] = await Promise.all([
        get(token, `${base}/services`, {}, bookingServicesSchema),
        get(token, `${base}/areas`, {}, bookingAreasSchema),
        get(token, `${base}/providers`, {}, bookingProvidersSchema),
      ]);
      return { services: services.items, areas: areas.items, providers: providers.items };
    },
    async freeSlots(token, tenantId, brandId, query) {
      return (
        await get(
          token,
          `${brandPath(tenantId, brandId)}/booking/availability`,
          {
            serviceId: uuid.parse(query.serviceId),
            areaId: uuid.parse(query.areaId),
            from: isoDate.parse(query.from),
            to: isoDate.parse(query.to),
            ...(query.providerId !== undefined && { providerId: uuid.parse(query.providerId) }),
          },
          freeSlotsSchema,
        )
      ).items;
    },
    async bookings(token, tenantId, brandId, query) {
      const page = await get(
        token,
        `${brandPath(tenantId, brandId)}/booking/bookings`,
        {
          from: query.from,
          to: query.to,
          limit: String(query.limit),
          ...(query.statuses !== undefined &&
            query.statuses.length > 0 && { status: query.statuses.join(',') }),
        },
        bookingsSchema,
      );
      return { items: page.items, truncated: page.nextCursor !== undefined };
    },
    async requestBooking(token, tenantId, brandId, request) {
      return call(
        token,
        {
          method: 'POST',
          path: `${brandPath(tenantId, brandId)}/booking/bookings`,
          body: { ...request, channel: 'chat' },
        },
        bookingSchema,
      );
    },
    async saveProfileDraft(token, tenantId, brandId, profile) {
      return call(
        token,
        {
          method: 'POST',
          path: `${brandPath(tenantId, brandId)}/profiles`,
          body: { profile },
        },
        profileSchema,
      );
    },
    async promotions(token, tenantId, brandId) {
      return (await get(token, `${brandPath(tenantId, brandId)}/promotions`, {}, promotionsSchema))
        .items;
    },
    async addPromotion(token, tenantId, brandId, promotion) {
      return call(
        token,
        {
          method: 'POST',
          path: `${brandPath(tenantId, brandId)}/promotions`,
          body: promotion,
        },
        promotionSchema,
      );
    },
    async updatePromotion(token, tenantId, brandId, promotionId, change) {
      return call(
        token,
        {
          method: 'PATCH',
          path: `${brandPath(tenantId, brandId)}/promotions/${uuid.parse(promotionId)}`,
          body: change,
        },
        promotionSchema,
      );
    },
    async addBrandDocument(token, tenantId, brandId, document) {
      const answer = await send(
        token,
        {
          method: 'POST',
          path: `${brandPath(tenantId, brandId)}/documents`,
          body: {
            kind: document.kind,
            title: document.title,
            text: document.text,
            ...(document.sourceUri !== undefined && { sourceUri: document.sourceUri }),
          },
        },
        addedDocumentSchema,
      );
      return { document: answer.data, created: answer.status === 201 };
    },
    async dataReadiness(token, tenantId, brandId) {
      return get(
        token,
        `${brandPath(tenantId, brandId)}/onboarding/readiness`,
        {},
        readinessSchema,
      );
    },
    async setRequirementStatus(token, tenantId, brandId, key, change) {
      return call(
        token,
        {
          method: 'PUT',
          path: `${brandPath(tenantId, brandId)}/onboarding/requirements/${requirementKey(key)}`,
          body: {
            status: change.status,
            ...(change.owner !== undefined && { owner: change.owner }),
            ...(change.note !== undefined && { note: change.note }),
            ...(change.evidenceUrl !== undefined && { evidenceUrl: change.evidenceUrl }),
          },
        },
        requirementSchema,
      );
    },
    async contentItems(token, tenantId, brandId, query) {
      return (
        await get(
          token,
          `${contentPath(tenantId, brandId)}/items`,
          {
            limit: String(query.limit),
            ...(query.status !== undefined && { status: query.status }),
          },
          contentPageSchema,
        )
      ).items;
    },
    async contentItem(token, tenantId, brandId, itemId) {
      return get(token, itemPath(tenantId, brandId, itemId), {}, contentItemSchema);
    },
    async createContentDraft(token, tenantId, brandId, fields) {
      return call(
        token,
        {
          method: 'POST',
          path: `${contentPath(tenantId, brandId)}/items`,
          body: { status: 'draft', ...contentBody(fields) },
        },
        contentItemSchema,
      );
    },
    async updateContent(token, tenantId, brandId, itemId, fields) {
      return call(
        token,
        { method: 'PATCH', path: itemPath(tenantId, brandId, itemId), body: contentBody(fields) },
        contentItemSchema,
      );
    },
    async checkContent(token, tenantId, brandId, itemId) {
      return call(
        token,
        { method: 'POST', path: `${itemPath(tenantId, brandId, itemId)}/guardrail-check` },
        guardrailCheckSchema,
      );
    },
    async submitContent(token, tenantId, brandId, itemId) {
      return call(
        token,
        { method: 'POST', path: `${itemPath(tenantId, brandId, itemId)}/submit` },
        contentItemSchema,
      );
    },
    async contentCalendar(token, tenantId, brandId, query) {
      return get(
        token,
        `${contentPath(tenantId, brandId)}/calendar`,
        { period: query.period, date: isoDate.parse(query.date) },
        contentCalendarSchema,
      );
    },
    async recordContentMetrics(token, tenantId, brandId, itemId, metrics) {
      return call(
        token,
        {
          method: 'PUT',
          path: `${itemPath(tenantId, brandId, itemId)}/metrics`,
          body: {
            reach: metrics.reach,
            engagements: metrics.engagements,
            linkClicks: metrics.linkClicks,
            bookings: metrics.bookings,
          },
        },
        contentMetricsSchema,
      );
    },
    async contentSummary(token, tenantId, brandId, range) {
      return (
        await get(
          token,
          `${contentPath(tenantId, brandId)}/metrics/summary`,
          { from: isoDate.parse(range.from), to: isoDate.parse(range.to) },
          contentSummarySchema,
        )
      ).items;
    },
  };
}
