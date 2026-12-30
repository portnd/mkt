import createClient from 'openapi-fetch';
import { createFeedbackClient, type FeedbackClient } from './feedback-client';
import { createGrowthClient, type GrowthClient } from './growth-client';
import { createInsightClient, type InsightClient } from './insight-client';
import { createLaunchClient, type LaunchClient } from './launch-client';
import { createResearchClient, type ResearchClient } from './research-client';
import { createLocalSearchClient, type LocalSearchClient } from './local-search-client';
import { createContentMediaClient, type ContentMediaClient } from './content-media-client';
import {
  createContentProductionClient,
  type ContentProductionClient,
} from './content-production-client';
import { createContentWorkshopClient, type ContentWorkshopClient } from './content-workshop-client';
import {
  createContentPublishingClient,
  type ContentPublishingClient,
} from './content-publishing-client';
import { createMediaClient, type MediaClient } from './media-client';
import { createPipelineClient, type PipelineClient } from './pipeline-client';
import {
  createMembersClient,
  createPlatformClient,
  type MembersClient,
  type PlatformClient,
} from './provisioning-client';
import { ApiProblem } from './problem';
import type { paths } from './schema';

type Json<P extends keyof paths, M extends keyof paths[P], S extends number> = paths[P][M] extends {
  responses: Record<S, { content: { 'application/json': infer T } }>;
}
  ? T
  : never;

export type Me = Json<'/v1/me', 'get', 200>;
export type Membership = Me['memberships'][number];
export type Brand = Json<'/v1/tenants/{tenantId}/brands/{brandId}', 'get', 200>;
/** How a brand sells and the claim packs that apply (ADR 0049). */
export type BusinessModel = NonNullable<Brand['businessModel']>;
export type ClaimPack = Brand['claimPacks'][number];
export interface BusinessModelSetting {
  readonly businessModel: BusinessModel;
  readonly claimPacks: readonly ClaimPack[];
}
/** An offer the brand runs, with what it is today (ADR 0058). */
export type Promotion = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/promotions/{promotionId}',
  'patch',
  200
>;
export type PromotionState = Promotion['state'];
export interface NewPromotion {
  readonly name: string;
  readonly offer: string;
  readonly startsOn?: string;
  readonly endsOn?: string;
  readonly origin?: Promotion['origin'];
  readonly sourceUrl?: string;
}
export interface PromotionChange {
  readonly name?: string;
  readonly offer?: string;
  readonly startsOn?: string;
  /** null: no last day. */
  readonly endsOn?: string | null;
  readonly active?: boolean;
}
export type BrandDocument = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/documents',
  'get',
  200
>['items'][number];
export type DocumentKind = BrandDocument['kind'];
export type SearchHit = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/search',
  'post',
  200
>['hits'][number];
export type ProfileSummary = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/profiles',
  'get',
  200
>['items'][number];
export type ProfileVersion = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/profiles/{version}',
  'get',
  200
>;
export type ProfileExtraction = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/profile-extractions/{extractionId}',
  'get',
  200
>;
export type Approval = Json<'/v1/tenants/{tenantId}/approvals', 'get', 200>['items'][number];
export type PageTwoReport = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/reports/seo-page-two',
  'get',
  200
>;
export type PageTwoKeyword = PageTwoReport['items'][number];
export type DataConnection = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/connections',
  'get',
  200
>['items'][number];
export type Readiness = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/onboarding/readiness',
  'get',
  200
>;
export type ReadinessEngine = Readiness['engines'][number];
export type ReadinessRequirement = Readiness['requirements'][number];
export type RequirementStatus = ReadinessRequirement['status'];
export type RequirementOwner = ReadinessRequirement['owner'];
export interface RequirementStatusChange {
  readonly status: RequirementStatus;
  readonly owner: RequirementOwner;
  readonly note?: string;
  readonly evidenceUrl?: string;
}
export type WeeklySummary = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/reports/weekly',
  'get',
  200
>;
export type MetricSummary = WeeklySummary['metrics'][number];
export type Metric = MetricSummary['metric'];
export type ChannelMover = WeeklySummary['channels'][number];
export type CampaignMover = WeeklySummary['campaigns'][number];
export type SourceFreshness = WeeklySummary['freshness'][number];
export type WeekPair = ChannelMover['sessions'];
export type Anomaly = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/anomalies',
  'get',
  200
>['items'][number];
export type AnomalyStatus = Anomaly['status'];
/** One day of Search Console and GA4 totals for a brand; money in minor units. */
export type MarketingDay = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/reports/marketing-daily',
  'get',
  200
>['items'][number];
export type Permission = Membership['permissions'][number];
export type ErasureReason = NonNullable<
  paths['/v1/tenants/{tenantId}/brands/{brandId}/documents/{documentId}']['delete']['parameters']['query']
>['reason'];

export type BookableService = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/booking/services',
  'get',
  200
>['items'][number];
export type BookingProvider = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers',
  'get',
  200
>['items'][number];
export type ServiceArea = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/booking/areas',
  'get',
  200
>['items'][number];
export type WeeklyWindow = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers/{providerId}/weekly-hours',
  'get',
  200
>['windows'][number];
export type TimeOff = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers/{providerId}/time-off',
  'get',
  200
>['items'][number];
export type BookingSettings = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/booking/settings',
  'get',
  200
>;
export type FreeSlot = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/booking/availability',
  'get',
  200
>['items'][number];
export type Booking = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings',
  'get',
  200
>['items'][number];
export type BookingStatus = Booking['status'];
export type CancellationReason = NonNullable<Booking['cancellation']>['reason'];
export type Customer = Json<
  '/v1/tenants/{tenantId}/brands/{brandId}/booking/customers/{customerId}',
  'get',
  200
>;
export type ServiceInput = Omit<BookableService, 'id' | 'createdAt'>;
export type ProviderInput = Omit<BookingProvider, 'id' | 'createdAt'>;
export type AreaInput = Omit<ServiceArea, 'id' | 'createdAt'>;

export interface NewBooking {
  readonly serviceId: string;
  readonly areaId: string;
  readonly providerId: string;
  readonly startsAt: string;
  readonly customerId?: string;
  readonly notes?: string;
}

export interface NewCustomer {
  readonly name: string;
  readonly phone?: string;
  readonly lineId?: string;
  readonly address?: string;
}

type ContentBase = '/v1/tenants/{tenantId}/brands/{brandId}/content';
export type ContentItem = Json<`${ContentBase}/items`, 'get', 200>['items'][number];
export type ContentItemDetails = Json<`${ContentBase}/items/{itemId}`, 'get', 200>;
/** A closed review round: who decided, what they wrote, and the caption and files it showed. */
export type ContentRound = Json<
  `${ContentBase}/items/{itemId}/rounds`,
  'get',
  200
>['items'][number];
export type ContentStatus = ContentItem['status'];
export type ContentFormat = ContentItem['format'];
export type ContentChannel = ContentItem['channel'];
export type ContentAction = ContentItem['allowedActions'][number];
export type GuardrailFinding = NonNullable<ContentItem['guardrailCheck']>['findings'][number];
export type ContentCalendar = Json<`${ContentBase}/calendar`, 'get', 200>;
export type ContentSummaryRow = Json<`${ContentBase}/metrics/summary`, 'get', 200>['items'][number];
export type ContentFields = NonNullable<
  paths[`${ContentBase}/items/{itemId}`]['patch']['requestBody']
>['content']['application/json'];
export type NewContentItem = NonNullable<
  paths[`${ContentBase}/items`]['post']['requestBody']
>['content']['application/json'];
export type ContentMetrics = NonNullable<
  paths[`${ContentBase}/items/{itemId}/metrics`]['put']['requestBody']
>['content']['application/json'];
/** Transitions that take no input; the console posts to the path of the same name. */
export type SimpleContentAction = 'draft' | 'submit' | 'unschedule' | 'archive' | 'revise';

export interface NewDocument {
  readonly kind: DocumentKind;
  readonly title: string;
  readonly text: string;
  readonly sourceUri?: string;
}

/** Lists show the first page only; the API caps a page at 100 items. */
const PAGE_SIZE = 100;

interface Outcome<T> {
  readonly data?: T;
  readonly error?: unknown;
  readonly response: Response;
}

function unwrap<T>(outcome: Outcome<T>): T {
  if (outcome.response.ok && outcome.data !== undefined) return outcome.data;
  throw ApiProblem.from(outcome.response, outcome.error);
}

function expectNoContent(outcome: Outcome<unknown>): void {
  if (!outcome.response.ok) throw ApiProblem.from(outcome.response, outcome.error);
}

export interface ApiClientOptions {
  readonly baseUrl: URL;
  readonly accessToken: string;
  /** Test seam. */
  readonly fetch?: (request: Request) => Promise<Response>;
}

export type ReportChannel = Brand['reportChannels'][number];

/** What the console uses from the API. Plain functions: safe to pass around unbound. */
export interface ApiClient {
  readonly me: () => Promise<Me>;
  readonly listBrands: (tenantId: string) => Promise<readonly Brand[]>;
  readonly getBrand: (tenantId: string, brandId: string) => Promise<Brand>;
  readonly createBrand: (tenantId: string, name: string) => Promise<Brand>;
  /** Extra tools in the brand's menus (ADR 0056). */
  readonly setBrandTools: (
    tenantId: string,
    brandId: string,
    tools: readonly Brand['tools'][number][],
  ) => Promise<Brand>;
  /** The channels the brand's report is about (ADR 0080). */
  readonly setReportChannels: (
    tenantId: string,
    brandId: string,
    channels: readonly ReportChannel[],
  ) => Promise<Brand>;
  readonly setBusinessModel: (
    tenantId: string,
    brandId: string,
    setting: BusinessModelSetting,
  ) => Promise<Brand>;
  /** The brand's promotions, running first (ADR 0058). */
  readonly listPromotions: (tenantId: string, brandId: string) => Promise<readonly Promotion[]>;
  readonly addPromotion: (
    tenantId: string,
    brandId: string,
    promotion: NewPromotion,
  ) => Promise<Promotion>;
  /** Edits a promotion or switches it on or off; nothing is deleted. */
  readonly updatePromotion: (
    tenantId: string,
    brandId: string,
    promotionId: string,
    change: PromotionChange,
  ) => Promise<Promotion>;
  readonly listDocuments: (tenantId: string, brandId: string) => Promise<readonly BrandDocument[]>;
  readonly addDocument: (
    tenantId: string,
    brandId: string,
    document: NewDocument,
  ) => Promise<BrandDocument>;
  readonly eraseDocument: (
    tenantId: string,
    brandId: string,
    documentId: string,
    reason: ErasureReason,
  ) => Promise<void>;
  readonly search: (
    tenantId: string,
    brandId: string,
    query: string,
  ) => Promise<readonly SearchHit[]>;
  readonly listProfiles: (tenantId: string, brandId: string) => Promise<readonly ProfileSummary[]>;
  readonly getProfile: (
    tenantId: string,
    brandId: string,
    version: number,
  ) => Promise<ProfileVersion>;
  readonly approveProfile: (tenantId: string, brandId: string, version: number) => Promise<void>;
  readonly requestProfileExtraction: (
    tenantId: string,
    brandId: string,
  ) => Promise<ProfileExtraction>;
  readonly getProfileExtraction: (
    tenantId: string,
    brandId: string,
    extractionId: string,
  ) => Promise<ProfileExtraction>;
  readonly listApprovals: (tenantId: string) => Promise<readonly Approval[]>;
  readonly decideApproval: (
    tenantId: string,
    approvalId: string,
    decision: 'approve' | 'reject',
    note: string | undefined,
  ) => Promise<Approval>;
  readonly listConnections: (
    tenantId: string,
    brandId: string,
  ) => Promise<readonly DataConnection[]>;
  readonly addConnection: (
    tenantId: string,
    brandId: string,
    provider: 'search_console' | 'ga4' | 'meta_ads',
    externalAccount: string,
    /** Meta's System User token; the API seals it into the vault and never returns it. */
    accessToken?: string,
  ) => Promise<DataConnection>;
  readonly setConnectionStatus: (
    tenantId: string,
    brandId: string,
    connectionId: string,
    status: 'active' | 'paused',
  ) => Promise<DataConnection>;
  /** The brand's Data Readiness report (ADR 0031). */
  readonly getReadiness: (tenantId: string, brandId: string) => Promise<Readiness>;
  /** Records the status of a manual data requirement; replaces what was recorded. */
  readonly setRequirementStatus: (
    tenantId: string,
    brandId: string,
    key: string,
    change: RequirementStatusChange,
  ) => Promise<ReadinessRequirement>;
  /** The B2B pipeline (ADR 0036). */
  readonly pipeline: PipelineClient;
  /** The Feedback Loop (ADR 0038). */
  readonly feedback: FeedbackClient;
  /** The Growth Content Loop (ADR 0040): trends, the lead scorecard and the playbook. */
  readonly growth: GrowthClient;
  /** Insight (ADR 0035): evidence, findings, personas and leads per persona. */
  readonly insight: InsightClient;
  /** Website launches (ADR 0044, ADR 0047): the launch project, its intake and stages. */
  readonly launch: LaunchClient;
  /** Brand research (ADR 0047): the research program, its artefacts and the dossier. */
  readonly research: ResearchClient;
  /** Platform operators (ADR 0048): tenants, their status and budgets, first invitations. */
  readonly platform: PlatformClient;
  /** A tenant's members, invite links and budget status (ADR 0048). */
  readonly members: MembersClient;
  /** Media Engine L1: guardrails, kill switch, performance and budget proposals (ADR 0042). */
  readonly media: MediaClient;
  readonly contentMedia: ContentMediaClient;
  readonly contentProduction: ContentProductionClient;
  readonly contentPublishing: ContentPublishingClient;
  /** A brand's workshop (ADR 0063, ADR 0067): the files every order brings along. */
  readonly contentWorkshop: ContentWorkshopClient;
  /** Local Search (ADR 0050): listings, own reviews, replies, requests, area pages, GEO. */
  readonly localSearch: LocalSearchClient;
  /** Content items of a brand, newest first; without a status, everything but archived. */
  readonly listContent: (
    tenantId: string,
    brandId: string,
    status?: ContentStatus,
  ) => Promise<readonly ContentItem[]>;
  readonly getContent: (
    tenantId: string,
    brandId: string,
    itemId: string,
  ) => Promise<ContentItemDetails>;
  /** Closed review rounds, newest first; a client gets only the rounds the client decided. */
  readonly contentRounds: (
    tenantId: string,
    brandId: string,
    itemId: string,
  ) => Promise<readonly ContentRound[]>;
  readonly createContent: (
    tenantId: string,
    brandId: string,
    item: NewContentItem,
  ) => Promise<ContentItem>;
  readonly updateContent: (
    tenantId: string,
    brandId: string,
    itemId: string,
    fields: ContentFields,
  ) => Promise<ContentItem>;
  readonly checkContent: (tenantId: string, brandId: string, itemId: string) => Promise<void>;
  readonly moveContent: (
    tenantId: string,
    brandId: string,
    itemId: string,
    action: SimpleContentAction,
  ) => Promise<ContentItem>;
  /** Approve (comment optional) or send back with what to change (comment required). */
  readonly reviewContent: (
    tenantId: string,
    brandId: string,
    itemId: string,
    decision: 'approve' | 'request_changes',
    comment: string | undefined,
    /** The person listened to a clip nobody had heard yet (ADR 0055). */
    soundHeard?: boolean,
  ) => Promise<ContentItem>;
  /** The team lets the client see the piece and decide (ADR 0055). */
  readonly passContentToClient: (
    tenantId: string,
    brandId: string,
    itemId: string,
    soundHeard: boolean,
  ) => Promise<ContentItem>;
  readonly scheduleContent: (
    tenantId: string,
    brandId: string,
    itemId: string,
    plannedAt: string,
  ) => Promise<ContentItem>;
  readonly publishContent: (
    tenantId: string,
    brandId: string,
    itemId: string,
    liveUrl: string,
    publishedAt: string | undefined,
  ) => Promise<ContentItem>;
  readonly recordContentMetrics: (
    tenantId: string,
    brandId: string,
    itemId: string,
    metrics: ContentMetrics,
  ) => Promise<void>;
  readonly contentCalendar: (
    tenantId: string,
    brandId: string,
    period: 'week' | 'month',
    date: string,
  ) => Promise<ContentCalendar>;
  readonly contentSummary: (
    tenantId: string,
    brandId: string,
    from: string,
    to: string,
  ) => Promise<readonly ContentSummaryRow[]>;
  /** Search terms on Google page two over the last `days` synced days (7–90). */
  readonly pageTwoKeywords: (
    tenantId: string,
    brandId: string,
    days: number,
  ) => Promise<PageTwoReport>;
  readonly listServices: (tenantId: string, brandId: string) => Promise<readonly BookableService[]>;
  readonly saveService: (
    tenantId: string,
    brandId: string,
    service: ServiceInput,
    serviceId?: string,
  ) => Promise<BookableService>;
  readonly listProviders: (
    tenantId: string,
    brandId: string,
  ) => Promise<readonly BookingProvider[]>;
  readonly saveProvider: (
    tenantId: string,
    brandId: string,
    provider: ProviderInput,
    providerId?: string,
  ) => Promise<BookingProvider>;
  readonly listAreas: (tenantId: string, brandId: string) => Promise<readonly ServiceArea[]>;
  readonly saveArea: (
    tenantId: string,
    brandId: string,
    area: AreaInput,
    areaId?: string,
  ) => Promise<ServiceArea>;
  readonly getWeeklyHours: (
    tenantId: string,
    brandId: string,
    providerId: string,
  ) => Promise<readonly WeeklyWindow[]>;
  readonly replaceWeeklyHours: (
    tenantId: string,
    brandId: string,
    providerId: string,
    windows: readonly WeeklyWindow[],
  ) => Promise<void>;
  readonly listTimeOff: (
    tenantId: string,
    brandId: string,
    providerId: string,
  ) => Promise<readonly TimeOff[]>;
  readonly addTimeOff: (
    tenantId: string,
    brandId: string,
    providerId: string,
    timeOff: { readonly startsAt: string; readonly endsAt: string; readonly note?: string },
  ) => Promise<void>;
  readonly removeTimeOff: (
    tenantId: string,
    brandId: string,
    providerId: string,
    timeOffId: string,
  ) => Promise<void>;
  readonly getBookingSettings: (tenantId: string, brandId: string) => Promise<BookingSettings>;
  readonly updateBookingSettings: (
    tenantId: string,
    brandId: string,
    settings: BookingSettings,
  ) => Promise<void>;
  readonly findAvailability: (
    tenantId: string,
    brandId: string,
    query: {
      readonly serviceId: string;
      readonly areaId: string;
      readonly from: string;
      readonly to: string;
    },
  ) => Promise<readonly FreeSlot[]>;
  /** Bookings starting in [from, to) (ISO timestamps), first page of up to 200. */
  readonly listBookings: (
    tenantId: string,
    brandId: string,
    range: { readonly from: string; readonly to: string },
  ) => Promise<readonly Booking[]>;
  readonly requestBooking: (
    tenantId: string,
    brandId: string,
    booking: NewBooking,
  ) => Promise<Booking>;
  readonly confirmBooking: (
    tenantId: string,
    brandId: string,
    bookingId: string,
    customerId?: string,
  ) => Promise<void>;
  readonly completeBooking: (tenantId: string, brandId: string, bookingId: string) => Promise<void>;
  readonly markNoShow: (tenantId: string, brandId: string, bookingId: string) => Promise<void>;
  readonly cancelBooking: (
    tenantId: string,
    brandId: string,
    bookingId: string,
    reason: CancellationReason,
  ) => Promise<void>;
  /** Seals the customer's data in the API; answers with the id only. */
  readonly createCustomer: (
    tenantId: string,
    brandId: string,
    customer: NewCustomer,
  ) => Promise<{ readonly id: string }>;
  /** Decrypted; the API audits every read. */
  readonly getCustomer: (
    tenantId: string,
    brandId: string,
    customerId: string,
  ) => Promise<Customer>;
  /** The week starting on `weekStart` (a Monday); without it, the last week that has ended. */
  readonly weeklySummary: (
    tenantId: string,
    brandId: string,
    weekStart: string | undefined,
  ) => Promise<WeeklySummary>;
  /** The newest anomalies, open ones only or all. */
  readonly listAnomalies: (
    tenantId: string,
    brandId: string,
    status: AnomalyStatus | undefined,
  ) => Promise<readonly Anomaly[]>;
  readonly acknowledgeAnomaly: (
    tenantId: string,
    brandId: string,
    anomalyId: string,
  ) => Promise<Anomaly>;
  /** Days with data in [from, to] (Bangkok dates, at most 366 days), oldest first. */
  readonly marketingDaily: (
    tenantId: string,
    brandId: string,
    from: string,
    to: string,
  ) => Promise<readonly MarketingDay[]>;
}

/**
 * The API as the console uses it, called on the server with the user's access token. The API
 * authorizes every call; this client only shapes requests and turns failures into
 * {@link ApiProblem}s.
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const baseUrl = options.baseUrl.href.replace(/\/$/, '');
  const client = createClient<paths>({
    baseUrl,
    headers: { Authorization: `Bearer ${options.accessToken}` },
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    // Every page shows live data; never serve another user's cached response.
    cache: 'no-store',
  });

  const brandPath = (
    tenantId: string,
    brandId: string,
  ): { path: { tenantId: string; brandId: string } } => ({
    path: { tenantId, brandId },
  });

  return {
    pipeline: createPipelineClient(client),
    feedback: createFeedbackClient(client),
    growth: createGrowthClient(client),
    insight: createInsightClient(client),
    launch: createLaunchClient(client),
    research: createResearchClient(client),
    platform: createPlatformClient(client),
    members: createMembersClient(client),
    media: createMediaClient(client),
    contentMedia: createContentMediaClient(client, {
      baseUrl,
      accessToken: options.accessToken,
      fetch: options.fetch,
    }),
    contentProduction: createContentProductionClient(client),
    contentPublishing: createContentPublishingClient(client),
    contentWorkshop: createContentWorkshopClient(client, {
      baseUrl,
      accessToken: options.accessToken,
      fetch: options.fetch,
    }),
    localSearch: createLocalSearchClient(client),

    async me(): Promise<Me> {
      return unwrap(await client.GET('/v1/me'));
    },

    async listBrands(tenantId: string): Promise<readonly Brand[]> {
      const page = unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands', {
          params: { path: { tenantId }, query: { limit: PAGE_SIZE } },
        }),
      );
      return page.items;
    },

    async getBrand(tenantId: string, brandId: string): Promise<Brand> {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}', {
          params: brandPath(tenantId, brandId),
        }),
      );
    },

    async createBrand(tenantId: string, name: string): Promise<Brand> {
      return unwrap(
        await client.POST('/v1/tenants/{tenantId}/brands', {
          params: { path: { tenantId } },
          body: { name },
        }),
      );
    },

    async setBrandTools(tenantId, brandId, tools): Promise<Brand> {
      return unwrap(
        await client.PUT('/v1/tenants/{tenantId}/brands/{brandId}/tools', {
          params: brandPath(tenantId, brandId),
          body: { tools: [...tools] },
        }),
      );
    },
    async setReportChannels(tenantId, brandId, channels): Promise<Brand> {
      return unwrap(
        await client.PUT('/v1/tenants/{tenantId}/brands/{brandId}/report-channels', {
          params: brandPath(tenantId, brandId),
          body: { channels: [...channels] },
        }),
      );
    },

    async listPromotions(tenantId, brandId): Promise<readonly Promotion[]> {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/promotions', {
          params: brandPath(tenantId, brandId),
        }),
      ).items;
    },

    async addPromotion(tenantId, brandId, promotion): Promise<Promotion> {
      return unwrap(
        await client.POST('/v1/tenants/{tenantId}/brands/{brandId}/promotions', {
          params: brandPath(tenantId, brandId),
          body: { ...promotion },
        }),
      );
    },

    async updatePromotion(tenantId, brandId, promotionId, change): Promise<Promotion> {
      return unwrap(
        await client.PATCH('/v1/tenants/{tenantId}/brands/{brandId}/promotions/{promotionId}', {
          params: { path: { tenantId, brandId, promotionId } },
          body: { ...change },
        }),
      );
    },

    async setBusinessModel(
      tenantId: string,
      brandId: string,
      setting: BusinessModelSetting,
    ): Promise<Brand> {
      return unwrap(
        await client.PUT('/v1/tenants/{tenantId}/brands/{brandId}/business-model', {
          params: brandPath(tenantId, brandId),
          body: { businessModel: setting.businessModel, claimPacks: [...setting.claimPacks] },
        }),
      );
    },

    async listDocuments(tenantId: string, brandId: string): Promise<readonly BrandDocument[]> {
      const page = unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/documents', {
          params: { path: { tenantId, brandId }, query: { limit: PAGE_SIZE } },
        }),
      );
      return page.items;
    },

    async addDocument(
      tenantId: string,
      brandId: string,
      document: NewDocument,
    ): Promise<BrandDocument> {
      return unwrap(
        await client.POST('/v1/tenants/{tenantId}/brands/{brandId}/documents', {
          params: brandPath(tenantId, brandId),
          body: {
            kind: document.kind,
            title: document.title,
            text: document.text,
            ...(document.sourceUri === undefined ? {} : { sourceUri: document.sourceUri }),
          },
        }),
      );
    },

    async eraseDocument(
      tenantId: string,
      brandId: string,
      documentId: string,
      reason: ErasureReason,
    ): Promise<void> {
      expectNoContent(
        await client.DELETE('/v1/tenants/{tenantId}/brands/{brandId}/documents/{documentId}', {
          params: { path: { tenantId, brandId, documentId }, query: { reason } },
        }),
      );
    },

    async search(tenantId: string, brandId: string, query: string): Promise<readonly SearchHit[]> {
      const result = unwrap(
        await client.POST('/v1/tenants/{tenantId}/brands/{brandId}/search', {
          params: brandPath(tenantId, brandId),
          body: { query, limit: 8 },
        }),
      );
      return result.hits;
    },

    async listProfiles(tenantId: string, brandId: string): Promise<readonly ProfileSummary[]> {
      const page = unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/profiles', {
          params: brandPath(tenantId, brandId),
        }),
      );
      return page.items;
    },

    async getProfile(tenantId: string, brandId: string, version: number): Promise<ProfileVersion> {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/profiles/{version}', {
          params: { path: { tenantId, brandId, version } },
        }),
      );
    },

    async approveProfile(tenantId: string, brandId: string, version: number): Promise<void> {
      expectNoContent(
        await client.POST('/v1/tenants/{tenantId}/brands/{brandId}/profiles/{version}/approval', {
          params: { path: { tenantId, brandId, version } },
        }),
      );
    },

    async requestProfileExtraction(tenantId: string, brandId: string): Promise<ProfileExtraction> {
      return unwrap(
        await client.POST('/v1/tenants/{tenantId}/brands/{brandId}/profile-extractions', {
          params: brandPath(tenantId, brandId),
        }),
      );
    },

    async getProfileExtraction(
      tenantId: string,
      brandId: string,
      extractionId: string,
    ): Promise<ProfileExtraction> {
      return unwrap(
        await client.GET(
          '/v1/tenants/{tenantId}/brands/{brandId}/profile-extractions/{extractionId}',
          { params: { path: { tenantId, brandId, extractionId } } },
        ),
      );
    },

    async listApprovals(tenantId: string): Promise<readonly Approval[]> {
      const page = unwrap(
        await client.GET('/v1/tenants/{tenantId}/approvals', {
          params: { path: { tenantId }, query: { limit: PAGE_SIZE } },
        }),
      );
      return page.items;
    },

    async decideApproval(
      tenantId: string,
      approvalId: string,
      decision: 'approve' | 'reject',
      note: string | undefined,
    ): Promise<Approval> {
      return unwrap(
        await client.POST('/v1/tenants/{tenantId}/approvals/{approvalId}/decision', {
          params: { path: { tenantId, approvalId } },
          body: { decision, ...(note === undefined ? {} : { note }) },
        }),
      );
    },

    async listConnections(tenantId, brandId) {
      const result = unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/connections', {
          params: brandPath(tenantId, brandId),
        }),
      );
      return result.items;
    },

    async addConnection(tenantId, brandId, provider, externalAccount, accessToken) {
      return unwrap(
        await client.POST('/v1/tenants/{tenantId}/brands/{brandId}/connections', {
          params: brandPath(tenantId, brandId),
          body: { provider, externalAccount, ...(accessToken !== undefined && { accessToken }) },
        }),
      );
    },

    async setConnectionStatus(tenantId, brandId, connectionId, status) {
      return unwrap(
        await client.POST(
          '/v1/tenants/{tenantId}/brands/{brandId}/connections/{connectionId}/status',
          { params: { path: { tenantId, brandId, connectionId } }, body: { status } },
        ),
      );
    },

    async getReadiness(tenantId, brandId) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/onboarding/readiness', {
          params: brandPath(tenantId, brandId),
        }),
      );
    },

    async setRequirementStatus(tenantId, brandId, key, change) {
      return unwrap(
        await client.PUT('/v1/tenants/{tenantId}/brands/{brandId}/onboarding/requirements/{key}', {
          params: { path: { tenantId, brandId, key } },
          body: {
            status: change.status,
            owner: change.owner,
            ...(change.note === undefined ? {} : { note: change.note }),
            ...(change.evidenceUrl === undefined ? {} : { evidenceUrl: change.evidenceUrl }),
          },
        }),
      );
    },

    async listServices(tenantId, brandId) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/booking/services', {
          params: brandPath(tenantId, brandId),
        }),
      ).items;
    },

    async saveService(tenantId, brandId, service, serviceId) {
      return serviceId === undefined
        ? unwrap(
            await client.POST('/v1/tenants/{tenantId}/brands/{brandId}/booking/services', {
              params: brandPath(tenantId, brandId),
              body: service,
            }),
          )
        : unwrap(
            await client.PUT(
              '/v1/tenants/{tenantId}/brands/{brandId}/booking/services/{serviceId}',
              { params: { path: { tenantId, brandId, serviceId } }, body: service },
            ),
          );
    },

    async listProviders(tenantId, brandId) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/booking/providers', {
          params: brandPath(tenantId, brandId),
        }),
      ).items;
    },

    async saveProvider(tenantId, brandId, provider, providerId) {
      const body = { ...provider, serviceIds: [...provider.serviceIds] };
      return providerId === undefined
        ? unwrap(
            await client.POST('/v1/tenants/{tenantId}/brands/{brandId}/booking/providers', {
              params: brandPath(tenantId, brandId),
              body,
            }),
          )
        : unwrap(
            await client.PUT(
              '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers/{providerId}',
              { params: { path: { tenantId, brandId, providerId } }, body },
            ),
          );
    },

    async listAreas(tenantId, brandId) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/booking/areas', {
          params: brandPath(tenantId, brandId),
        }),
      ).items;
    },

    async saveArea(tenantId, brandId, area, areaId) {
      return areaId === undefined
        ? unwrap(
            await client.POST('/v1/tenants/{tenantId}/brands/{brandId}/booking/areas', {
              params: brandPath(tenantId, brandId),
              body: area,
            }),
          )
        : unwrap(
            await client.PUT('/v1/tenants/{tenantId}/brands/{brandId}/booking/areas/{areaId}', {
              params: { path: { tenantId, brandId, areaId } },
              body: area,
            }),
          );
    },

    async getWeeklyHours(tenantId, brandId, providerId) {
      return unwrap(
        await client.GET(
          '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers/{providerId}/weekly-hours',
          { params: { path: { tenantId, brandId, providerId } } },
        ),
      ).windows;
    },

    async replaceWeeklyHours(tenantId, brandId, providerId, windows) {
      unwrap(
        await client.PUT(
          '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers/{providerId}/weekly-hours',
          { params: { path: { tenantId, brandId, providerId } }, body: { windows: [...windows] } },
        ),
      );
    },

    async listTimeOff(tenantId, brandId, providerId) {
      return unwrap(
        await client.GET(
          '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers/{providerId}/time-off',
          { params: { path: { tenantId, brandId, providerId } } },
        ),
      ).items;
    },

    async addTimeOff(tenantId, brandId, providerId, timeOff) {
      unwrap(
        await client.POST(
          '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers/{providerId}/time-off',
          { params: { path: { tenantId, brandId, providerId } }, body: timeOff },
        ),
      );
    },

    async removeTimeOff(tenantId, brandId, providerId, timeOffId) {
      expectNoContent(
        await client.DELETE(
          '/v1/tenants/{tenantId}/brands/{brandId}/booking/providers/{providerId}/time-off/{timeOffId}',
          { params: { path: { tenantId, brandId, providerId, timeOffId } } },
        ),
      );
    },

    async getBookingSettings(tenantId, brandId) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/booking/settings', {
          params: brandPath(tenantId, brandId),
        }),
      );
    },

    async updateBookingSettings(tenantId, brandId, settings) {
      unwrap(
        await client.PUT('/v1/tenants/{tenantId}/brands/{brandId}/booking/settings', {
          params: brandPath(tenantId, brandId),
          body: settings,
        }),
      );
    },

    async findAvailability(tenantId, brandId, query) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/booking/availability', {
          params: { path: { tenantId, brandId }, query },
        }),
      ).items;
    },

    async listBookings(tenantId, brandId, range) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings', {
          params: { path: { tenantId, brandId }, query: { ...range, limit: 200 } },
        }),
      ).items;
    },

    async requestBooking(tenantId, brandId, booking) {
      return unwrap(
        await client.POST('/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings', {
          params: brandPath(tenantId, brandId),
          body: { ...booking, channel: 'console' },
        }),
      );
    },

    async confirmBooking(tenantId, brandId, bookingId, customerId) {
      unwrap(
        await client.POST(
          '/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings/{bookingId}/confirm',
          {
            params: { path: { tenantId, brandId, bookingId } },
            body: customerId === undefined ? {} : { customerId },
          },
        ),
      );
    },

    async completeBooking(tenantId, brandId, bookingId) {
      unwrap(
        await client.POST(
          '/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings/{bookingId}/complete',
          { params: { path: { tenantId, brandId, bookingId } } },
        ),
      );
    },

    async markNoShow(tenantId, brandId, bookingId) {
      unwrap(
        await client.POST(
          '/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings/{bookingId}/no-show',
          { params: { path: { tenantId, brandId, bookingId } } },
        ),
      );
    },

    async cancelBooking(tenantId, brandId, bookingId, reason) {
      unwrap(
        await client.POST(
          '/v1/tenants/{tenantId}/brands/{brandId}/booking/bookings/{bookingId}/cancel',
          { params: { path: { tenantId, brandId, bookingId } }, body: { reason } },
        ),
      );
    },

    async createCustomer(tenantId, brandId, customer) {
      const created = unwrap(
        await client.POST('/v1/tenants/{tenantId}/brands/{brandId}/booking/customers', {
          params: brandPath(tenantId, brandId),
          body: customer,
        }),
      );
      return { id: created.id };
    },

    async getCustomer(tenantId, brandId, customerId) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/booking/customers/{customerId}', {
          params: { path: { tenantId, brandId, customerId } },
        }),
      );
    },

    async listContent(tenantId, brandId, status) {
      const page = unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/content/items', {
          params: {
            path: { tenantId, brandId },
            query: { limit: PAGE_SIZE, ...(status === undefined ? {} : { status }) },
          },
        }),
      );
      return page.items;
    },

    async getContent(tenantId, brandId, itemId) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}', {
          params: { path: { tenantId, brandId, itemId } },
        }),
      );
    },

    async contentRounds(tenantId, brandId, itemId) {
      const rounds = unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/rounds', {
          params: { path: { tenantId, brandId, itemId } },
        }),
      );
      return rounds.items;
    },

    async createContent(tenantId, brandId, item) {
      return unwrap(
        await client.POST('/v1/tenants/{tenantId}/brands/{brandId}/content/items', {
          params: brandPath(tenantId, brandId),
          body: item,
        }),
      );
    },

    async updateContent(tenantId, brandId, itemId, fields) {
      return unwrap(
        await client.PATCH('/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}', {
          params: { path: { tenantId, brandId, itemId } },
          body: fields,
        }),
      );
    },

    async checkContent(tenantId, brandId, itemId) {
      unwrap(
        await client.POST(
          '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/guardrail-check',
          { params: { path: { tenantId, brandId, itemId } } },
        ),
      );
    },

    async moveContent(tenantId, brandId, itemId, action) {
      const params = { params: { path: { tenantId, brandId, itemId } } };
      const base = '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}';
      switch (action) {
        case 'draft':
          return unwrap(await client.POST(`${base}/draft`, params));
        case 'submit':
          return unwrap(await client.POST(`${base}/submit`, params));
        case 'unschedule':
          return unwrap(await client.POST(`${base}/unschedule`, params));
        case 'archive':
          return unwrap(await client.POST(`${base}/archive`, params));
        case 'revise':
          return unwrap(await client.POST(`${base}/revise`, params));
      }
    },

    async passContentToClient(tenantId, brandId, itemId, soundHeard) {
      return unwrap(
        await client.POST(
          '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/pass-to-client',
          {
            params: { path: { tenantId, brandId, itemId } },
            body: soundHeard ? { soundHeard } : {},
          },
        ),
      );
    },

    async reviewContent(tenantId, brandId, itemId, decision, comment, soundHeard = false) {
      const params = { params: { path: { tenantId, brandId, itemId } } };
      if (decision === 'approve') {
        return unwrap(
          await client.POST(
            '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/approve',
            {
              ...params,
              body: {
                ...(comment === undefined ? {} : { comment }),
                ...(soundHeard ? { soundHeard } : {}),
              },
            },
          ),
        );
      }
      return unwrap(
        await client.POST(
          '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/request-changes',
          { ...params, body: { comment: comment ?? '' } },
        ),
      );
    },

    async scheduleContent(tenantId, brandId, itemId, plannedAt) {
      return unwrap(
        await client.POST(
          '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/schedule',
          { params: { path: { tenantId, brandId, itemId } }, body: { plannedAt } },
        ),
      );
    },

    async publishContent(tenantId, brandId, itemId, liveUrl, publishedAt) {
      return unwrap(
        await client.POST(
          '/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/publish',
          {
            params: { path: { tenantId, brandId, itemId } },
            body: { liveUrl, ...(publishedAt === undefined ? {} : { publishedAt }) },
          },
        ),
      );
    },

    async recordContentMetrics(tenantId, brandId, itemId, metrics) {
      unwrap(
        await client.PUT('/v1/tenants/{tenantId}/brands/{brandId}/content/items/{itemId}/metrics', {
          params: { path: { tenantId, brandId, itemId } },
          body: metrics,
        }),
      );
    },

    async contentCalendar(tenantId, brandId, period, date) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/content/calendar', {
          params: { path: { tenantId, brandId }, query: { period, date } },
        }),
      );
    },

    async contentSummary(tenantId, brandId, from, to) {
      const result = unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/content/metrics/summary', {
          params: { path: { tenantId, brandId }, query: { from, to } },
        }),
      );
      return result.items;
    },

    async pageTwoKeywords(tenantId, brandId, days) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/reports/seo-page-two', {
          params: { path: { tenantId, brandId }, query: { days, limit: 500 } },
        }),
      );
    },

    async weeklySummary(tenantId, brandId, weekStart) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/reports/weekly', {
          params: {
            path: { tenantId, brandId },
            query: weekStart === undefined ? {} : { weekStart },
          },
        }),
      );
    },

    async listAnomalies(tenantId, brandId, status) {
      const page = unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/anomalies', {
          params: {
            path: { tenantId, brandId },
            query: { limit: PAGE_SIZE, ...(status === undefined ? {} : { status }) },
          },
        }),
      );
      return page.items;
    },

    async acknowledgeAnomaly(tenantId, brandId, anomalyId) {
      return unwrap(
        await client.POST(
          '/v1/tenants/{tenantId}/brands/{brandId}/anomalies/{anomalyId}/acknowledge',
          { params: { path: { tenantId, brandId, anomalyId } } },
        ),
      );
    },

    async marketingDaily(tenantId, brandId, from, to) {
      const page = unwrap(
        await client.GET('/v1/tenants/{tenantId}/brands/{brandId}/reports/marketing-daily', {
          params: { path: { tenantId, brandId }, query: { from, to } },
        }),
      );
      return page.items;
    },
  };
}
