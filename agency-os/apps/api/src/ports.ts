import type {
  BrandTool,
  ReportChannel,
  BrandProfile,
  DocumentInput,
  DocumentKind,
  ErasureReason,
} from '@agency-os/brand-brain';
import type { MarketingMetric } from '@agency-os/analytics';
import type {
  FigureStatus,
  ManualMetric,
  MetricArea,
  MetricDirection,
  MetricKey,
  MetricKind,
  MetricUnit,
  ObservationSource,
  PeriodKind,
  Verdict as ProgressVerdict,
} from '@agency-os/reporting/contract';
import type {
  ChannelPostKind,
  CheckedField,
  ContentAction,
  ContentAudience,
  ContentChannel,
  ContentFormat,
  ContentGoal,
  ContentLanguage,
  ContentStatus,
  FindingKind,
  HookType,
  IdeaGroupInput,
  InstagramPost,
  InstagramReadStatus,
  Learned,
  MediaMimeType,
  MediaOrigin,
  MediaReviewInput,
  MediaReviewStatus,
  MediaReviewer,
  MediaScores,
  MediaSound,
  MediaSource,
  MediaUse,
  PieceLook,
  PostProblem,
  PostingChannel,
  ProductionBasis,
  ProductionKind,
  ProductionPlan,
  ProductionReport,
  ProductionStatus,
  ProductionStyle,
  ProductionStyleId,
  PublicationStatus,
  ReviewSide,
  TemplateGroup,
} from '@agency-os/content';
import type {
  DocumentAction,
  GapDocumentKind,
  GapDocumentStatus,
  QuestionChannel,
  TopicStatus,
} from '@agency-os/feedback';
import type {
  InspirationPlatform,
  InspirationSource,
  InboxQuestionStatus,
  InspirationStatus,
  LessonArea,
  LessonDirection,
  LessonMetric,
  LessonStatus,
  SourceType,
  TrendState,
  TrendStatus,
} from '@agency-os/growth/contract';
import type { Intent } from '@agency-os/web/contract';
import type {
  ClientReadBody,
  ClientReadDto,
  ClientReadViewDto,
  DesignCheckBody,
  DesignCheckDto,
  RecordedStatementsDto,
  ShownDesignBody,
  ShownDesignDto,
  StatementsBody,
} from './routes/client-read-schemas.js';
import type { IntakeBody, ProjectViewDto, ReopenBody } from './routes/launch-schemas.js';
import type {
  CompetitorBoardDto,
  CompetitorBody,
  CompetitorDto,
  DossierDto,
  GapBody,
  GapDto,
  GeoBaselineDto,
  GeoBoardDto,
  GeoObservationBody,
  GeoRecordedDto,
  KeywordBody,
  KeywordDto,
  OpportunityBody,
  OpportunityDto,
  PerformanceBoardDto,
  ProgramViewDto,
  RunDto,
  ScopeBody,
  UniverseDto,
} from './routes/research-schemas.js';
import type { AppError, JsonObject, Result, TenantId, UserId } from '@agency-os/kernel';
import type {
  KillSwitchState,
  ProposalAction as MediaProposalAction,
  ProposalStatus as MediaProposalStatus,
  ViolationCode,
  WindowDays,
} from '@agency-os/media/contract';
import type {
  AreaSkipReason,
  ContactKind,
  Day as LocalDay,
  Escalation,
  FactCheckStatus,
  FactTopic,
  FixTarget,
  GeoAssistant,
  HeadlineFigure,
  PerformanceSource,
  RatingSource,
  ReplyStatus,
  RequestChannel,
  RequestStatus,
  RequestTrigger,
  SkipReason,
  Verdict,
} from '@agency-os/local-search/contract';
import type {
  BusinessModel,
  ClaimPack,
  Engine,
  Level,
  Owner,
  RequirementSource,
  RequirementStatus,
} from '@agency-os/onboarding';
import type {
  AccountStatus,
  DataSource,
  DealStage,
  LostReason,
  OpenStage,
  OutreachChannel,
  OutreachStatus,
  ProposalOutcome,
  ProposalStatus,
  SizeBand,
} from '@agency-os/pipeline/contract';
import type {
  Audience,
  EvidenceMethod,
  EvidenceSourceType,
  FindingKind as InsightFindingKind,
  LeadGoal,
  PersonaStatus,
  SearchIntent,
  StrengthLabel,
} from '@agency-os/insight/contract';
import type { Role } from './auth/permissions.js';
import type { BudgetStatusDto } from './provisioning-port.js';

export interface UserRecord {
  readonly userId: UserId;
  readonly status: 'active' | 'disabled' | 'deleted';
}

export interface MembershipView {
  readonly tenantId: TenantId;
  readonly tenantName: string;
  readonly role: Role;
}

/** Resolves authenticated identities and their tenant roles. */
export interface IdentityDirectory {
  findUserBySubject(subject: string): Promise<UserRecord | undefined>;
  /** The user's role in an active tenant; undefined when not a member or the tenant is not active. */
  findRole(userId: UserId, tenantId: TenantId): Promise<Role | undefined>;
  listMemberships(userId: UserId): Promise<MembershipView[]>;
  /** Whether the user may create and manage tenants (core.platform_operators, ADR 0048). */
  isPlatformOperator(userId: UserId): Promise<boolean>;
}

export interface TenantAccessScope {
  readonly tenantId: TenantId;
  readonly userId: UserId;
}

/** Content reads and decisions also say who is looking: the team or the client (ADR 0055). */
export interface ContentAccessScope extends TenantAccessScope {
  readonly side: ReviewSide;
}

export interface TenantView {
  readonly id: TenantId;
  readonly slug: string;
  readonly name: string;
  readonly status: 'active' | 'suspended' | 'offboarded';
}

export interface TenantReader {
  getTenant(scope: TenantAccessScope): Promise<TenantView | undefined>;
  /** Month-to-date spend against the tenant's AI/API budget (ADR 0048, budget.read). */
  getBudgetStatus(scope: TenantAccessScope): Promise<BudgetStatusDto>;
}

export interface AuditChainStatus {
  readonly verified: boolean;
  /** Decimal string: sequence numbers are 64-bit. */
  readonly lastVerifiedSeq: string;
  readonly brokenAtSeq?: string;
  readonly reason?: string;
}

export interface AuditVerifier {
  verify(scope: TenantAccessScope): Promise<AuditChainStatus>;
}

export interface ReadinessProbe {
  isReady(): Promise<boolean>;
}

export interface ApprovalView {
  readonly id: string;
  readonly kind: string;
  readonly subject: { readonly type: string; readonly id: string };
  readonly status: 'pending' | 'approved' | 'rejected' | 'expired' | 'cancelled';
  readonly requestedBy: { readonly type: 'user' | 'agent' | 'system'; readonly id: string };
  readonly payload: JsonObject;
  readonly expiresAt?: string;
  readonly decision?: { readonly by: string; readonly at: string; readonly note?: string };
  readonly createdAt: string;
}

export interface ApprovalCursor {
  readonly createdAt: Date;
  readonly id: string;
}

export interface ApprovalsPort {
  listPending(
    scope: TenantAccessScope,
    page: {
      readonly limit: number;
      readonly after?: ApprovalCursor;
      /** Kinds this reader may not see. */
      readonly hiddenKinds?: readonly string[];
    },
  ): Promise<{ readonly items: readonly ApprovalView[]; readonly next?: ApprovalCursor }>;
  decide(
    scope: TenantAccessScope,
    command: {
      readonly approvalId: string;
      readonly decision: 'approve' | 'reject';
      readonly note?: string;
    },
  ): Promise<Result<ApprovalView, AppError>>;
}

export interface IdPage<T> {
  readonly items: readonly T[];
  /** Id of the last item when more follow; the route turns it into an opaque cursor. */
  readonly nextAfter?: string;
}

/** A promotion with what it is today on the Bangkok calendar (ADR 0058). */
export interface PromotionView {
  readonly id: string;
  readonly name: string;
  readonly offer: string;
  readonly startsOn: string;
  readonly endsOn?: string;
  readonly active: boolean;
  readonly state: 'upcoming' | 'running' | 'ended' | 'off';
  readonly origin: 'client' | 'team' | 'found';
  readonly sourceUrl?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PromotionInputView {
  readonly name: string;
  readonly offer: string;
  readonly startsOn?: string | undefined;
  readonly endsOn?: string | null | undefined;
  readonly origin?: 'client' | 'team' | 'found' | undefined;
  readonly sourceUrl?: string | null | undefined;
}

export interface PromotionPatchView {
  readonly name?: string | undefined;
  readonly offer?: string | undefined;
  readonly startsOn?: string | undefined;
  readonly endsOn?: string | null | undefined;
  readonly sourceUrl?: string | null | undefined;
  readonly active?: boolean | undefined;
}

export interface BrandView {
  readonly id: string;
  readonly name: string;
  /** How the brand sells (ADR 0049); null = the legacy playbook until someone sets it. */
  readonly businessModel: BusinessModel | null;
  readonly claimPacks: ClaimPack[];
  /** Extra tools in this brand's menus (ADR 0056). */
  readonly tools: BrandTool[];
  /** Channels the brand's report is about (ADR 0081); empty = all of them. */
  readonly reportChannels: ReportChannel[];
  readonly createdAt: string;
}

export interface BrandDocumentView {
  readonly id: string;
  readonly kind: DocumentKind;
  readonly title: string;
  readonly sourceUri?: string;
  readonly charCount: number;
  readonly chunkCount: number;
  readonly status: 'pending' | 'embedded' | 'failed';
  readonly embeddingModel?: string;
  readonly embeddedAt?: string;
  readonly failureReason?: string;
  readonly createdAt: string;
}

/** A page of one document's stored (already redacted) text, in chunk order. */
export interface DocumentTextView {
  readonly documentId: string;
  readonly kind: DocumentKind;
  readonly title: string;
  readonly sourceUri?: string;
  readonly totalChunks: number;
  readonly chunks: readonly { readonly ordinal: number; readonly content: string }[];
  /** Present when more chunks follow; pass it back as `fromChunk`. */
  readonly nextChunk?: number;
}

export interface SearchHitView {
  readonly documentId: string;
  readonly documentTitle: string;
  readonly documentKind: DocumentKind;
  readonly content: string;
  readonly score: number;
}

export interface ProfileSummaryView {
  readonly version: number;
  readonly status: 'draft' | 'approved' | 'superseded';
  readonly createdBy: { readonly type: 'user' | 'agent' | 'system'; readonly id: string };
  readonly approval?: { readonly by: string; readonly at: string };
  readonly createdAt: string;
}

export interface ProfileView extends ProfileSummaryView {
  readonly profile: BrandProfile;
}

export interface PageRequest {
  readonly limit: number;
  readonly after?: string;
}

export interface ProfileExtractionView {
  readonly id: string;
  readonly status: 'pending' | 'succeeded' | 'failed';
  readonly requestedBy: { readonly type: 'user' | 'agent' | 'system'; readonly id: string };
  readonly profileVersion?: number;
  readonly failureReason?: string;
  readonly completedAt?: string;
  readonly createdAt: string;
}

/** Brand Brain as the HTTP layer sees it: ids already validated as UUIDs, ISO dates out. */
export interface BrandBrainPort {
  listBrands(
    scope: TenantAccessScope,
    page: PageRequest,
  ): Promise<Result<IdPage<BrandView>, AppError>>;
  createBrand(scope: TenantAccessScope, name: string): Promise<Result<BrandView, AppError>>;
  getBrand(scope: TenantAccessScope, brandId: string): Promise<Result<BrandView, AppError>>;
  setBusinessModel(
    scope: TenantAccessScope,
    brandId: string,
    setting: { readonly businessModel: string; readonly claimPacks: readonly string[] },
  ): Promise<Result<BrandView, AppError>>;
  setReportChannels(
    scope: TenantAccessScope,
    brandId: string,
    channels: readonly string[],
  ): Promise<Result<BrandView, AppError>>;
  setTools(
    scope: TenantAccessScope,
    brandId: string,
    tools: readonly string[],
  ): Promise<Result<BrandView, AppError>>;
  listPromotions(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<PromotionView[], AppError>>;
  addPromotion(
    scope: TenantAccessScope,
    brandId: string,
    input: PromotionInputView,
  ): Promise<Result<PromotionView, AppError>>;
  updatePromotion(
    scope: TenantAccessScope,
    brandId: string,
    promotionId: string,
    patch: PromotionPatchView,
  ): Promise<Result<PromotionView, AppError>>;
  listDocuments(
    scope: TenantAccessScope,
    brandId: string,
    page: PageRequest,
  ): Promise<Result<IdPage<BrandDocumentView>, AppError>>;
  addDocument(
    scope: TenantAccessScope,
    brandId: string,
    document: DocumentInput,
  ): Promise<Result<{ readonly document: BrandDocumentView; readonly created: boolean }, AppError>>;
  eraseDocument(
    scope: TenantAccessScope,
    brandId: string,
    documentId: string,
    reason: ErasureReason,
  ): Promise<Result<void, AppError>>;
  readDocumentText(
    scope: TenantAccessScope,
    brandId: string,
    documentId: string,
    window: { readonly fromChunk: number; readonly maxChunks: number },
  ): Promise<Result<DocumentTextView, AppError>>;
  search(
    scope: TenantAccessScope,
    brandId: string,
    query: { readonly text: string; readonly limit: number },
  ): Promise<Result<readonly SearchHitView[], AppError>>;
  listProfiles(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<readonly ProfileSummaryView[], AppError>>;
  saveProfileDraft(
    scope: TenantAccessScope,
    brandId: string,
    profile: unknown,
  ): Promise<Result<ProfileView, AppError>>;
  getProfile(
    scope: TenantAccessScope,
    brandId: string,
    version: number,
  ): Promise<Result<ProfileView, AppError>>;
  getApprovedProfile(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<ProfileView, AppError>>;
  approveProfile(
    scope: TenantAccessScope,
    brandId: string,
    version: number,
  ): Promise<Result<ProfileView, AppError>>;
  requestProfileExtraction(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<
    Result<{ readonly extraction: ProfileExtractionView; readonly created: boolean }, AppError>
  >;
  getProfileExtraction(
    scope: TenantAccessScope,
    brandId: string,
    extractionId: string,
  ): Promise<Result<ProfileExtractionView, AppError>>;
}

/** A data connection as the API shows it (ADR 0028). No credentials, no provider data. */
export interface ConnectionViewDto {
  readonly id: string;
  readonly brandId: string;
  readonly provider: 'search_console' | 'ga4' | 'meta_ads';
  readonly externalAccount: string;
  readonly status: 'active' | 'paused' | 'needs_attention' | 'revoked';
  readonly historyStart: string;
  readonly syncedThrough?: string;
  readonly lastSyncedAt?: string;
  readonly lastError?: string;
  readonly createdAt: string;
}

/** One page-two search term in the SEO report (Sprint 7 item 5). */
export interface PageTwoKeywordDto {
  readonly query: string;
  readonly page: string;
  readonly clicks: number;
  readonly impressions: number;
  readonly ctr: number;
  readonly position: number;
  readonly potentialClicks: number;
}

export interface PageTwoReportDto {
  /** Absent when the brand has no synced Search Console data yet. */
  readonly window?: { readonly start: string; readonly end: string };
  readonly targetPosition: number;
  readonly items: readonly PageTwoKeywordDto[];
}

/** One day of a brand's Google Search and GA4 totals. */
export interface MarketingDayDto {
  readonly date: string;
  readonly searchClicks: number;
  readonly searchImpressions: number;
  readonly sessions: number;
  readonly engagedSessions: number;
  readonly keyEvents: number;
  readonly revenueMinor: number;
  readonly currency?: string;
}

/** One Meta Ads campaign on one day, for one of the brand's ad accounts. */
export interface MetaAdsCampaignDayDto {
  readonly date: string;
  readonly adAccount: string;
  readonly campaignId: string;
  readonly campaignName: string;
  readonly impressions: number;
  readonly clicks: number;
  readonly spendMinor: number;
  readonly currency: string;
  readonly leads: number;
  readonly purchases: number;
  readonly purchaseValueMinor: number;
}

/** One measure this week and last week. */
export interface WeekPairDto {
  readonly thisWeek: number;
  readonly lastWeek: number;
  /** Absent when last week was 0. */
  readonly changePct?: number;
}

/** The deterministic weekly summary of one brand (ADR 0034 §3); arrays as Fastify serialises. */
export interface WeeklySummaryDto {
  readonly week: { readonly start: string; readonly end: string };
  readonly previousWeek: { readonly start: string; readonly end: string };
  readonly averageWeeks: { readonly start: string; readonly end: string };
  readonly complete: boolean;
  metrics: {
    readonly metric: MarketingMetric;
    readonly currency?: string;
    readonly thisWeek: number;
    readonly lastWeek: number;
    readonly fourWeekAverage: number;
    readonly changeVsLastWeekPct?: number;
    readonly changeVsAveragePct?: number;
  }[];
  channels: {
    readonly channel: string;
    readonly currency: string;
    readonly sessions: WeekPairDto;
    readonly keyEvents: WeekPairDto;
    readonly revenueMinor: WeekPairDto;
  }[];
  campaigns: {
    readonly adAccount: string;
    readonly campaignId: string;
    readonly campaignName: string;
    readonly currency: string;
    readonly spendMinor: WeekPairDto;
    readonly leads: WeekPairDto;
    readonly purchases: WeekPairDto;
  }[];
  freshness: {
    readonly provider: 'search_console' | 'ga4' | 'meta_ads';
    readonly account: string;
    readonly status: 'active' | 'paused' | 'needs_attention' | 'revoked';
    readonly syncedThrough?: string;
    readonly lastSyncedAt?: string;
    readonly lagging: boolean;
  }[];
}

/** A day on which a brand metric broke from its baseline. */
export interface AnomalyDto {
  readonly id: string;
  readonly brandId: string;
  readonly metric: MarketingMetric;
  readonly date: string;
  readonly value: number;
  readonly expected: number;
  readonly deviationPct?: number;
  readonly zScore?: number;
  readonly baselineSize: number;
  readonly direction: 'up' | 'down';
  readonly severity: 'info' | 'warning' | 'critical';
  readonly currency?: string;
  readonly status: 'open' | 'acknowledged';
  readonly acknowledgedBy?: string;
  readonly acknowledgedAt?: string;
  readonly detectedAt: string;
}

export interface AnalyticsPort {
  listConnections(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<readonly ConnectionViewDto[], AppError>>;
  addConnection(
    scope: TenantAccessScope,
    brandId: string,
    connection: {
      readonly provider: 'search_console' | 'ga4' | 'meta_ads';
      readonly externalAccount: string;
      /** Meta's System User token; sealed into the vault, never returned or logged. */
      readonly accessToken?: string | undefined;
    },
  ): Promise<Result<ConnectionViewDto, AppError>>;
  setConnectionStatus(
    scope: TenantAccessScope,
    brandId: string,
    connectionId: string,
    status: 'active' | 'paused',
  ): Promise<Result<ConnectionViewDto, AppError>>;
  pageTwoKeywords(
    scope: TenantAccessScope,
    brandId: string,
    options: { readonly days: number; readonly minImpressions: number; readonly limit: number },
  ): Promise<Result<PageTwoReportDto, AppError>>;
  marketingDaily(
    scope: TenantAccessScope,
    brandId: string,
    range: { readonly from: string; readonly to: string },
  ): Promise<Result<readonly MarketingDayDto[], AppError>>;
  metaAdsDaily(
    scope: TenantAccessScope,
    brandId: string,
    range: { readonly from: string; readonly to: string },
  ): Promise<Result<readonly MetaAdsCampaignDayDto[], AppError>>;
  weeklySummary(
    scope: TenantAccessScope,
    brandId: string,
    query: { readonly weekStart?: string | undefined },
  ): Promise<Result<WeeklySummaryDto, AppError>>;
  listAnomalies(
    scope: TenantAccessScope,
    brandId: string,
    query: {
      readonly status?: 'open' | 'acknowledged' | undefined;
      readonly limit: number;
      readonly after?: string;
    },
  ): Promise<Result<IdPage<AnomalyDto>, AppError>>;
  acknowledgeAnomaly(
    scope: TenantAccessScope,
    brandId: string,
    anomalyId: string,
  ): Promise<Result<AnomalyDto, AppError>>;
}

/** One data requirement in a brand's readiness report (ADR 0031). */
export interface ReadinessRequirementDto {
  readonly key: string;
  readonly engine: Engine;
  readonly label: string;
  readonly howToObtain: string;
  readonly level: Level;
  readonly source: RequirementSource;
  readonly status: RequirementStatus;
  readonly owner: Owner;
  readonly note?: string;
  readonly evidenceUrl?: string;
  readonly updatedAt?: string;
}

export interface ReadinessEngineDto {
  readonly engine: Engine;
  readonly label: string;
  readonly ready: boolean;
  readonly score: number;
  readonly openBlockers: readonly string[];
}

export interface ReadinessDto {
  readonly businessModel: BusinessModel | null;
  readonly claimPacks: readonly ClaimPack[];
  readonly engineOrder: readonly Engine[];
  readonly score: number;
  readonly engines: readonly ReadinessEngineDto[];
  readonly requirements: readonly ReadinessRequirementDto[];
}

export interface RequirementStatusChange {
  readonly status: RequirementStatus;
  readonly owner?: Owner | undefined;
  readonly note?: string | undefined;
  readonly evidenceUrl?: string | undefined;
}

export interface OnboardingPort {
  getReadiness(scope: TenantAccessScope, brandId: string): Promise<Result<ReadinessDto, AppError>>;
  setRequirementStatus(
    scope: TenantAccessScope,
    brandId: string,
    key: string,
    change: RequirementStatusChange,
  ): Promise<Result<ReadinessRequirementDto, AppError>>;
}

// ---- Booking (ADR 0032) -------------------------------------------------------------------

export type BookingStatusDto = 'requested' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
export type BookingChannelDto = 'console' | 'chat' | 'line' | 'web';
export type CancellationReasonDto =
  | 'customer_request'
  | 'customer_unreachable'
  | 'provider_unavailable'
  | 'emergency'
  | 'duplicate'
  | 'other';

export interface BookableServiceInput {
  readonly name: string;
  readonly durationMinutes: number;
  readonly bufferMinutes: number;
  readonly priceMinor: number;
  readonly currency: string;
  readonly audience: 'b2c' | 'b2b';
  readonly active: boolean;
}

export interface BookableServiceDto extends BookableServiceInput {
  readonly id: string;
  readonly createdAt: string;
}

export interface ProviderInputDto {
  readonly displayName: string;
  readonly active: boolean;
  readonly serviceIds: readonly string[];
}

export interface ProviderDto extends ProviderInputDto {
  readonly serviceIds: string[];
  readonly id: string;
  readonly createdAt: string;
}

export interface AreaInputDto {
  readonly name: string;
  readonly travelMinutes: number;
  readonly active: boolean;
}

export interface AreaDto extends AreaInputDto {
  readonly id: string;
  readonly createdAt: string;
}

export interface WeeklyWindowDto {
  readonly weekday: number;
  readonly startMinute: number;
  readonly endMinute: number;
}

export interface TimeOffDto {
  readonly id: string;
  readonly providerId: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly note?: string;
  readonly createdAt: string;
}

export interface BookingSettingsDto {
  readonly lateCancellationHours: number;
}

export interface FreeSlotDto {
  readonly providerId: string;
  readonly startsAt: string;
  readonly endsAt: string;
}

/** A booking as the API shows it: a customer id, never the customer's personal data. */
export interface BookingDto {
  readonly id: string;
  readonly serviceId: string;
  readonly providerId: string;
  readonly areaId: string;
  readonly customerId?: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly blockedFrom: string;
  readonly blockedUntil: string;
  readonly status: BookingStatusDto;
  readonly channel: BookingChannelDto;
  readonly notes?: string;
  readonly priceMinor: number;
  readonly currency: string;
  readonly cancellation?: {
    readonly reason: CancellationReasonDto;
    readonly at: string;
    readonly late: boolean;
  };
  readonly createdBy: { readonly type: 'user' | 'agent' | 'system'; readonly id: string };
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BookingCursorDto {
  readonly startsAt: Date;
  readonly id: string;
}

export interface CustomerInputDto {
  readonly name: string;
  readonly phone?: string | undefined;
  readonly lineId?: string | undefined;
  readonly address?: string | undefined;
}

/** Decrypted customer data: only for `booking.customer.read`, every read audited. */
export interface CustomerDto {
  readonly id: string;
  readonly name: string;
  readonly phone?: string;
  readonly lineId?: string;
  readonly address?: string;
  readonly createdAt: string;
}

/** Booking Engine as the HTTP layer sees it: ids already validated as UUIDs. */
export interface BookingPort {
  listServices(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<readonly BookableServiceDto[], AppError>>;
  createService(
    scope: TenantAccessScope,
    brandId: string,
    input: BookableServiceInput,
  ): Promise<Result<BookableServiceDto, AppError>>;
  updateService(
    scope: TenantAccessScope,
    brandId: string,
    serviceId: string,
    input: BookableServiceInput,
  ): Promise<Result<BookableServiceDto, AppError>>;
  listProviders(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<readonly ProviderDto[], AppError>>;
  createProvider(
    scope: TenantAccessScope,
    brandId: string,
    input: ProviderInputDto,
  ): Promise<Result<ProviderDto, AppError>>;
  updateProvider(
    scope: TenantAccessScope,
    brandId: string,
    providerId: string,
    input: ProviderInputDto,
  ): Promise<Result<ProviderDto, AppError>>;
  listAreas(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<readonly AreaDto[], AppError>>;
  createArea(
    scope: TenantAccessScope,
    brandId: string,
    input: AreaInputDto,
  ): Promise<Result<AreaDto, AppError>>;
  updateArea(
    scope: TenantAccessScope,
    brandId: string,
    areaId: string,
    input: AreaInputDto,
  ): Promise<Result<AreaDto, AppError>>;
  getWeeklyHours(
    scope: TenantAccessScope,
    brandId: string,
    providerId: string,
  ): Promise<Result<readonly WeeklyWindowDto[], AppError>>;
  replaceWeeklyHours(
    scope: TenantAccessScope,
    brandId: string,
    providerId: string,
    windows: readonly WeeklyWindowDto[],
  ): Promise<Result<readonly WeeklyWindowDto[], AppError>>;
  listTimeOff(
    scope: TenantAccessScope,
    brandId: string,
    providerId: string,
  ): Promise<Result<readonly TimeOffDto[], AppError>>;
  addTimeOff(
    scope: TenantAccessScope,
    brandId: string,
    providerId: string,
    input: {
      readonly startsAt: string;
      readonly endsAt: string;
      readonly note?: string | undefined;
    },
  ): Promise<Result<TimeOffDto, AppError>>;
  removeTimeOff(
    scope: TenantAccessScope,
    brandId: string,
    providerId: string,
    timeOffId: string,
  ): Promise<Result<void, AppError>>;
  getSettings(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<BookingSettingsDto, AppError>>;
  updateSettings(
    scope: TenantAccessScope,
    brandId: string,
    settings: BookingSettingsDto,
  ): Promise<Result<BookingSettingsDto, AppError>>;
  findAvailability(
    scope: TenantAccessScope,
    brandId: string,
    query: {
      readonly serviceId: string;
      readonly areaId: string;
      readonly from: string;
      readonly to: string;
      readonly providerId?: string | undefined;
    },
  ): Promise<Result<readonly FreeSlotDto[], AppError>>;
  listBookings(
    scope: TenantAccessScope,
    brandId: string,
    filter: {
      readonly from: string;
      readonly to: string;
      readonly statuses?: readonly BookingStatusDto[] | undefined;
      readonly providerId?: string | undefined;
    },
    page: { readonly limit: number; readonly after?: BookingCursorDto | undefined },
  ): Promise<
    Result<{ readonly items: readonly BookingDto[]; readonly next?: BookingCursorDto }, AppError>
  >;
  getBooking(
    scope: TenantAccessScope,
    brandId: string,
    bookingId: string,
  ): Promise<Result<BookingDto, AppError>>;
  requestBooking(
    scope: TenantAccessScope,
    brandId: string,
    request: {
      readonly serviceId: string;
      readonly areaId: string;
      readonly providerId: string;
      readonly startsAt: string;
      readonly channel: BookingChannelDto;
      readonly customerId?: string | undefined;
      readonly notes?: string | undefined;
    },
  ): Promise<Result<BookingDto, AppError>>;
  rescheduleBooking(
    scope: TenantAccessScope,
    brandId: string,
    bookingId: string,
    change: { readonly startsAt: string; readonly providerId?: string | undefined },
  ): Promise<Result<BookingDto, AppError>>;
  confirmBooking(
    scope: TenantAccessScope,
    brandId: string,
    bookingId: string,
    change: { readonly customerId?: string | undefined },
  ): Promise<Result<BookingDto, AppError>>;
  completeBooking(
    scope: TenantAccessScope,
    brandId: string,
    bookingId: string,
  ): Promise<Result<BookingDto, AppError>>;
  markNoShow(
    scope: TenantAccessScope,
    brandId: string,
    bookingId: string,
  ): Promise<Result<BookingDto, AppError>>;
  cancelBooking(
    scope: TenantAccessScope,
    brandId: string,
    bookingId: string,
    reason: CancellationReasonDto,
  ): Promise<Result<BookingDto, AppError>>;
  createCustomer(
    scope: TenantAccessScope,
    brandId: string,
    input: CustomerInputDto,
  ): Promise<Result<{ readonly id: string; readonly createdAt: string }, AppError>>;
  readCustomer(
    scope: TenantAccessScope,
    brandId: string,
    customerId: string,
  ): Promise<Result<CustomerDto, AppError>>;
  findCustomersByPhone(
    scope: TenantAccessScope,
    brandId: string,
    phone: string,
  ): Promise<Result<readonly CustomerDto[], AppError>>;
}

/** A brand's ICP and pipeline settings (ADR 0036); defaults until someone saves them. */
export interface PipelineSettingsDto {
  readonly configured: boolean;
  readonly icp: {
    readonly industries: string[];
    readonly sizeBands: SizeBand[];
    readonly regions: string[];
    readonly roles: string[];
    readonly notes?: string;
  };
  readonly stageProbabilities: Readonly<Record<OpenStage, number>>;
}

export interface PipelineSettingsInputDto {
  readonly industries: readonly string[];
  readonly sizeBands: readonly SizeBand[];
  readonly regions: readonly string[];
  readonly roles: readonly string[];
  readonly notes?: string | undefined;
  readonly stageProbabilities?: Readonly<Record<OpenStage, number>> | undefined;
}

export interface AccountDto {
  readonly id: string;
  readonly name: string;
  readonly website?: string;
  readonly industry?: string;
  readonly sizeBand?: SizeBand;
  readonly region?: string;
  readonly fitScore?: number;
  readonly fitReason?: string;
  readonly status: AccountStatus;
  readonly source: DataSource;
  readonly sourceNote?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface NewAccountDto {
  readonly name: string;
  readonly website?: string | undefined;
  readonly industry?: string | undefined;
  readonly sizeBand?: SizeBand | undefined;
  readonly region?: string | undefined;
  readonly fitScore?: number | undefined;
  readonly fitReason?: string | undefined;
  readonly source: DataSource;
  readonly sourceNote?: string | undefined;
}

export interface AccountChangesDto {
  readonly name?: string | undefined;
  readonly website?: string | null | undefined;
  readonly industry?: string | null | undefined;
  readonly sizeBand?: SizeBand | null | undefined;
  readonly region?: string | null | undefined;
  readonly fit?: { readonly score: number | null; readonly reason: string | null } | undefined;
  readonly status?: AccountStatus | undefined;
}

/** A contact. Personal data: the HTTP layer never logs bodies, and audit holds ids only. */
export interface ContactDto {
  readonly id: string;
  readonly accountId: string;
  readonly fullName: string;
  readonly role?: string;
  readonly email?: string;
  readonly phone?: string;
  readonly source: DataSource;
  readonly sourceNote?: string;
  readonly optedOut: boolean;
  readonly optedOutAt?: string;
  readonly createdAt: string;
}

export interface NewContactDto {
  readonly fullName: string;
  readonly role?: string | undefined;
  readonly email?: string | undefined;
  readonly phone?: string | undefined;
  readonly source: DataSource;
  readonly sourceNote?: string | undefined;
}

export interface DealDto {
  readonly id: string;
  readonly accountId: string;
  readonly title: string;
  readonly offerText?: string;
  readonly offerName?: string;
  readonly valueMinor: number;
  readonly currency: string;
  readonly stage: DealStage;
  readonly expectedCloseDate?: string;
  readonly lostReason?: LostReason;
  readonly lostNote?: string;
  readonly stageChangedAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface NewDealDto {
  readonly accountId: string;
  readonly title: string;
  readonly offerText?: string | undefined;
  readonly offerName?: string | undefined;
  readonly valueMinor: number;
  readonly currency?: string | undefined;
  readonly expectedCloseDate?: string | undefined;
}

export interface DealChangesDto {
  readonly title?: string | undefined;
  readonly offerText?: string | null | undefined;
  readonly offerName?: string | null | undefined;
  readonly valueMinor?: number | undefined;
  readonly expectedCloseDate?: string | null | undefined;
}

export interface StageMoveDto {
  readonly stage: DealStage;
  readonly lostReason?: LostReason | undefined;
  readonly lostNote?: string | undefined;
}

export interface ForecastBucketDto {
  readonly weightedMinor: number;
  readonly openMinor: number;
  readonly dealCount: number;
}

export interface ForecastDto {
  readonly asOf: string;
  readonly currencies: {
    readonly currency: string;
    readonly months: (ForecastBucketDto & { readonly month: string })[];
    readonly unscheduled: ForecastBucketDto;
    readonly weightedTotalMinor: number;
    readonly openTotalMinor: number;
    readonly wonToDateMinor: number;
    readonly wonCount: number;
  }[];
}

/** Who decided and who sent: people, by user id. */
export interface ReviewDto {
  readonly approvalId?: string;
  readonly decidedBy?: string;
  readonly decidedAt?: string;
  readonly decisionNote?: string;
  readonly sentBy?: string;
  readonly sentAt?: string;
  readonly createdBy: { readonly type: 'user' | 'agent' | 'system'; readonly id: string };
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface OutreachDto extends ReviewDto {
  readonly id: string;
  readonly accountId: string;
  readonly contactId: string;
  readonly dealId?: string;
  readonly channel: OutreachChannel;
  readonly subject?: string;
  readonly body: string;
  readonly status: OutreachStatus;
}

export interface NewOutreachDto {
  readonly contactId: string;
  readonly dealId?: string | undefined;
  readonly channel: OutreachChannel;
  readonly subject?: string | undefined;
  readonly body: string;
}

export interface ProposalLineDto {
  readonly description: string;
  readonly quantity: number;
  readonly unitPriceMinor: number;
  readonly lineTotalMinor: number;
}

export interface ProposalDto extends ReviewDto {
  readonly id: string;
  readonly dealId: string;
  readonly title: string;
  readonly currency: string;
  readonly lines: ProposalLineDto[];
  readonly subtotalMinor: number;
  readonly discountMinor: number;
  readonly vatRateBp: number;
  readonly vatMinor: number;
  readonly totalMinor: number;
  readonly validUntil: string;
  readonly bodyMarkdown: string;
  readonly status: ProposalStatus;
  readonly outcomeAt?: string;
}

export interface NewProposalDto {
  readonly dealId: string;
  readonly title: string;
  readonly lines: readonly {
    readonly description: string;
    readonly quantity: number;
    readonly unitPriceMinor: number;
  }[];
  readonly discountMinor?: number | undefined;
  readonly vatRateBp?: number | undefined;
  readonly validUntil: string;
  readonly bodyMarkdown: string;
}

export interface DecisionDto {
  readonly decision: 'approve' | 'reject';
  readonly note?: string | undefined;
}

type Scoped<A extends unknown[], T> = (
  scope: TenantAccessScope,
  brandId: string,
  ...args: A
) => Promise<Result<T, AppError>>;

/** The B2B pipeline as the HTTP layer sees it (ADR 0036): ids validated as UUIDs, ISO dates out. */
export interface PipelinePort {
  readonly getSettings: Scoped<[], PipelineSettingsDto>;
  readonly saveSettings: Scoped<[settings: PipelineSettingsInputDto], PipelineSettingsDto>;
  readonly listAccounts: Scoped<
    [filter: { readonly status?: AccountStatus | undefined }, page: PageRequest],
    IdPage<AccountDto>
  >;
  readonly createAccount: Scoped<[account: NewAccountDto], AccountDto>;
  readonly getAccount: Scoped<[accountId: string], AccountDto>;
  readonly updateAccount: Scoped<[accountId: string, changes: AccountChangesDto], AccountDto>;
  readonly listContacts: Scoped<[accountId: string], readonly ContactDto[]>;
  readonly addContact: Scoped<[accountId: string, contact: NewContactDto], ContactDto>;
  readonly optOutContact: Scoped<[contactId: string], ContactDto>;
  readonly listDeals: Scoped<
    [
      filter: { readonly stage?: DealStage | undefined; readonly accountId?: string | undefined },
      page: PageRequest,
    ],
    IdPage<DealDto>
  >;
  readonly createDeal: Scoped<[deal: NewDealDto], DealDto>;
  readonly getDeal: Scoped<[dealId: string], DealDto>;
  readonly updateDeal: Scoped<[dealId: string, changes: DealChangesDto], DealDto>;
  readonly moveDealStage: Scoped<[dealId: string, move: StageMoveDto], DealDto>;
  readonly forecast: Scoped<[], ForecastDto>;
  readonly listOutreach: Scoped<
    [
      filter: {
        readonly status?: OutreachStatus | undefined;
        readonly accountId?: string | undefined;
      },
      page: PageRequest,
    ],
    IdPage<OutreachDto>
  >;
  readonly draftOutreach: Scoped<[draft: NewOutreachDto], OutreachDto>;
  readonly getOutreach: Scoped<[draftId: string], OutreachDto>;
  readonly submitOutreach: Scoped<[draftId: string], OutreachDto>;
  readonly decideOutreach: Scoped<[draftId: string, decision: DecisionDto], OutreachDto>;
  readonly markOutreachSent: Scoped<[draftId: string], OutreachDto>;
  readonly listProposals: Scoped<
    [
      filter: {
        readonly status?: ProposalStatus | undefined;
        readonly dealId?: string | undefined;
      },
      page: PageRequest,
    ],
    IdPage<ProposalDto>
  >;
  readonly draftProposal: Scoped<[proposal: NewProposalDto], ProposalDto>;
  readonly getProposal: Scoped<[proposalId: string], ProposalDto>;
  readonly submitProposal: Scoped<[proposalId: string], ProposalDto>;
  readonly decideProposal: Scoped<[proposalId: string, decision: DecisionDto], ProposalDto>;
  readonly markProposalSent: Scoped<[proposalId: string], ProposalDto>;
  readonly recordProposalOutcome: Scoped<
    [proposalId: string, outcome: ProposalOutcome],
    ProposalDto
  >;
}

/**
 * One guardrail finding (ADR 0037): a listed term found in a field, with its offsets. The content
 * DTOs use mutable arrays, as the response schemas they are serialised through do.
 */
export interface GuardrailFindingDto {
  readonly kind: FindingKind;
  readonly term: string;
  readonly field: CheckedField;
  /** Position in the hashtag list, for `hashtags`. */
  readonly index?: number;
  readonly start: number;
  readonly end: number;
}

export interface GuardrailCheckDto {
  readonly profileVersion: number;
  readonly checkedAt: string;
  readonly findings: GuardrailFindingDto[];
  readonly missingDisclaimers: string[];
  readonly truncated: boolean;
}

export interface ActorDto {
  readonly type: 'user' | 'agent' | 'system';
  readonly id: string;
}

/** A content item as the API shows it, with what may happen to it next. */
export interface ContentItemDto {
  readonly id: string;
  readonly brandId: string;
  readonly format: ContentFormat;
  readonly channel: ContentChannel;
  readonly audience: ContentAudience;
  readonly language: ContentLanguage;
  readonly title: string;
  readonly body: string;
  readonly hashtags: string[];
  readonly mediaNotes?: string;
  readonly mediaLinks: string[];
  readonly status: ContentStatus;
  readonly plannedAt?: string;
  readonly liveUrl?: string;
  readonly publishedAt?: string;
  readonly guardrailCheck?: GuardrailCheckDto;
  readonly review?: {
    readonly approvalId: string;
    readonly submittedAt: string;
    readonly submittedBy: ActorDto;
  };
  /** Who of the team let the client see the item, and when (ADR 0055). */
  readonly teamPass?: { readonly by: string; readonly at: string };
  readonly decision?: {
    readonly outcome: 'approved' | 'changes_requested';
    readonly by: string;
    /** Absent on decisions taken before ADR 0055. */
    readonly side?: ReviewSide;
    readonly at: string;
    readonly comment?: string;
  };
  /** What this caller may do next; the client only answers what it was sent. */
  readonly allowedActions: ContentAction[];
  /** The creator brief (ADR 0040). */
  readonly goal?: ContentGoal;
  readonly hook?: string;
  readonly hookType?: HookType;
  readonly trendSignalIds: string[];
  readonly variantGroup?: string;
  readonly variantLabel?: string;
  /** The insight persona the item is written for (ADR 0035). */
  readonly personaId?: string;
  /** The UTM campaign (`ct-<12 hex>`) GA4 and Meta results are attributed by. */
  readonly campaign: string;
  /** The tagged landing-page link; absent for website items or without a landing page. */
  readonly trackingLink?: string;
  readonly createdBy: ActorDto;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** What a card needs to show an item's files without loading them. */
export interface ItemMediaSummaryDto {
  readonly coverId?: string;
  readonly storyId?: string;
  readonly clipId?: string;
  readonly clips: number;
  readonly feed: number;
  readonly stories: number;
  readonly bytes: number;
}

export interface ContentListItemDto extends ContentItemDto {
  /** Absent for an item without files. */
  readonly media?: ItemMediaSummaryDto;
}

export interface ContentMetricsDto {
  readonly reach: number;
  readonly engagements: number;
  readonly linkClicks: number;
  readonly bookings: number;
}

export interface RecordedMetricsDto extends ContentMetricsDto {
  /** Read from the platform by the worker (ADR 0075); 0 until it has read the post. */
  readonly saves: number;
  readonly shares: number;
  /** Who last wrote reach and engagements. */
  readonly source: 'manual' | 'platform';
  readonly collectedAt: string | null;
  readonly recordedAt: string;
  readonly recordedBy: ActorDto;
}

export interface ContentItemDetailsDto extends ContentItemDto {
  readonly metrics?: RecordedMetricsDto;
}

export interface ContentCalendarDto {
  readonly period: 'week' | 'month';
  readonly from: string;
  readonly to: string;
  readonly items: ContentItemDto[];
}

export interface ContentSummaryRowDto extends ContentMetricsDto {
  readonly format: ContentFormat;
  readonly channel: ContentChannel;
  readonly published: number;
  readonly measured: number;
  readonly saves: number;
  readonly shares: number;
}

/** Fields of a content item as the HTTP body carries them (already schema-checked). */
export interface ContentFieldsDto {
  readonly format?: string | undefined;
  readonly channel?: string | undefined;
  readonly audience?: string | undefined;
  readonly language?: string | undefined;
  readonly title?: string | undefined;
  readonly body?: string | undefined;
  readonly hashtags?: readonly string[] | undefined;
  readonly mediaNotes?: string | null | undefined;
  readonly mediaLinks?: readonly string[] | undefined;
  /** ISO 8601 with offset; null clears the plan. */
  readonly plannedAt?: string | null | undefined;
  readonly goal?: string | null | undefined;
  readonly hook?: string | null | undefined;
  readonly hookType?: string | null | undefined;
  readonly trendSignalIds?: readonly string[] | undefined;
  readonly variantGroup?: string | null | undefined;
  readonly variantLabel?: string | null | undefined;
  /** A confirmed insight persona of the brand (ADR 0035); null clears it. */
  readonly personaId?: string | null | undefined;
}

/** Transitions that take no input beyond the item. */
export type SimpleContentAction = 'start_draft' | 'submit' | 'unschedule' | 'archive' | 'revise';

export interface MediaAssetDto {
  readonly id: string;
  readonly brandId: string;
  readonly kind: 'image' | 'video';
  /** Read off the kind and the shape: a clip, a feed image or a story. */
  readonly use: MediaUse;
  readonly mimeType: MediaMimeType;
  readonly byteSize: number;
  readonly width: number;
  readonly height: number;
  readonly durationMs?: number;
  /** Video only: whether the file carries a sound track. */
  readonly hasSound?: boolean;
  readonly source: MediaSource;
  readonly origin: MediaOrigin;
  readonly altText?: string;
  readonly rightsNote?: string;
  readonly createdBy: { readonly type: 'user' | 'agent' | 'system'; readonly id: string };
  readonly createdAt: string;
}

interface MediaDescriptionDto {
  readonly origin: MediaOrigin;
  readonly altText?: string | null | undefined;
  readonly rightsNote?: string | null | undefined;
}

/** The media library as the HTTP layer sees it (ADR 0053). */
export interface MediaReviewStateDto {
  readonly status: MediaReviewStatus;
  readonly hasSound: boolean;
  readonly latest?: {
    readonly id: string;
    readonly assetIds: string[];
    readonly reviewer: MediaReviewer;
    readonly scores?: MediaScores;
    readonly sound: MediaSound;
    readonly passed: boolean;
    readonly fixes: string[];
    readonly note?: string;
    readonly createdAt: string;
  };
}

export interface WorkshopFileDto {
  readonly path: string;
  readonly byteSize: number;
  readonly sha256: string;
}

export interface WorkshopMediaDto extends WorkshopFileDto {
  readonly contentType: string;
  /** The bytes in [start, end], or the whole file; undefined when the stored copy is lost. */
  open(range?: {
    readonly start: number;
    readonly end: number;
  }): Promise<AsyncIterable<Uint8Array> | undefined>;
}

/** The brands' workshops (ADR 0063): the folder that travels with every order. */
export interface ContentWorkshopPort {
  describe(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<
    Result<
      { readonly version: string; readonly byteSize: number; readonly files: WorkshopFileDto[] },
      AppError
    >
  >;
  createDownload(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<
    Result<
      {
        readonly downloadUrl: string;
        readonly expiresAt: string;
        readonly version: string;
        readonly byteSize: number;
        readonly files: number;
      },
      AppError
    >
  >;
  createUpload(
    scope: TenantAccessScope,
    brandId: string,
    file: {
      readonly path: string;
      readonly sha256: string;
      /** The SHA-256 of the file it replaces as last read, or `new`; left out, nothing is checked. */
      readonly replaces?: string;
    },
  ): Promise<Result<{ readonly uploadUrl: string; readonly expiresAt: string }, AppError>>;
  /** A text file of the brand's workshop as it is now. */
  readText(
    scope: TenantAccessScope,
    brandId: string,
    path: string,
  ): Promise<
    Result<{ readonly path: string; readonly sha256: string; readonly text: string }, AppError>
  >;
  /** A picture, clip or song of the brand's workshop, to see or hear (ADR 0067). */
  media(
    scope: TenantAccessScope,
    brandId: string,
    path: string,
  ): Promise<Result<WorkshopMediaDto, AppError>>;
  /** Takes a file out for good, when it is still the one with this SHA-256 (ADR 0067). */
  remove(
    scope: TenantAccessScope,
    brandId: string,
    file: { readonly path: string; readonly sha256: string },
  ): Promise<Result<void, AppError>>;
  /** Puts a file in another place without sending its bytes again (ADR 0067). */
  move(
    scope: TenantAccessScope,
    brandId: string,
    move: { readonly from: string; readonly to: string; readonly sha256: string },
  ): Promise<Result<WorkshopFileDto, AppError>>;
  /**
   * Undefined when the ticket is forged, damaged or expired. Files whose SHA-256 is in `have` are
   * left out of the ZIP; its `.workshop.json` lists them all.
   */
  open(
    ticket: string,
    have?: readonly string[],
  ): Promise<
    | Result<{ readonly byteSize: number; readonly body: AsyncIterable<Uint8Array> }, AppError>
    | undefined
  >;
  acceptUpload(
    ticket: string,
    body: AsyncIterable<Uint8Array>,
  ): Promise<Result<WorkshopFileDto, AppError> | undefined>;
}

/** What a piece is going to be (ADR 0062). */
export interface ProductionPlanDto {
  /** Empty for plans saved before the format was asked for. */
  readonly format: string;
  readonly message: string;
  readonly idea: string;
  readonly rejected: string[];
  readonly look: PieceLook;
  readonly material: string[];
  readonly facts: { readonly says: string; readonly source: string }[];
}

export interface ProductionJobDto {
  readonly id: string;
  readonly brandId: string;
  /** Missing on an order for ideas, which is for the whole brand. */
  readonly itemId?: string;
  readonly kind: ProductionKind;
  /** How the piece is arranged and paced; missing on an order for ideas. */
  readonly style?: ProductionStyleId;
  /** Whether the piece starts from a template or is made new; missing on an order for ideas. */
  readonly basis?: ProductionBasis;
  /** What the team told the worker when they ordered, in their words (ADR 0073). */
  readonly instruction?: string;
  readonly status: ProductionStatus;
  /** Which try this is; a worker sends it back with every report. */
  readonly attempt: number;
  readonly note?: string;
  /** What the worker said it was doing, oldest first. */
  readonly steps: { readonly at: string; readonly note: string }[];
  /** What the piece is going to be, once its worker wrote it down. */
  readonly plan?: ProductionPlanDto;
  /** On an order to keep a piece as a template: what the team asked, and the name it was saved under. */
  readonly template?: {
    readonly title: string;
    readonly use: string;
    readonly group: TemplateGroup;
    readonly name?: string;
  };
  readonly requestedAt: string;
  readonly takenAt?: string;
  readonly finishedAt?: string;
}

export interface ContentIdeaDto {
  readonly id: string;
  readonly audience: ContentAudience;
  readonly personaId?: string;
  readonly title: string;
  readonly hook: string;
  readonly hookType?: HookType;
  readonly goal?: ContentGoal;
  readonly reason: string;
  readonly brief: string;
  readonly sources: string[];
  /** The piece it became, once ordered. */
  readonly itemId?: string;
}

export interface IdeaBoardDto {
  readonly batch: {
    readonly id: string;
    readonly createdAt: string;
    readonly learned: { readonly [K in keyof Learned]: string[] };
    readonly groups: { readonly name: string; readonly ideas: ContentIdeaDto[] }[];
  } | null;
  readonly research: ProductionJobDto | null;
}

/** Whether the worker orders a round of ideas for the brand every Monday (ADR 0082). */
export interface WeeklyIdeasDto {
  readonly enabled: boolean;
  /** When a person last switched it; missing when nobody ever did. */
  readonly changedAt?: string;
  /** When the worker last ordered by it; missing when it never has. */
  readonly lastOrderedAt?: string;
}

/** Ideas to pick from, as the HTTP layer sees them (ADR 0062). */
export interface ContentIdeasPort {
  weekly(scope: TenantAccessScope, brandId: string): Promise<Result<WeeklyIdeasDto, AppError>>;
  setWeekly(
    scope: TenantAccessScope,
    brandId: string,
    enabled: boolean,
  ): Promise<Result<WeeklyIdeasDto, AppError>>;
  board(scope: TenantAccessScope, brandId: string): Promise<Result<IdeaBoardDto, AppError>>;
  research(scope: TenantAccessScope, brandId: string): Promise<Result<ProductionJobDto, AppError>>;
  cancelResearch(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<ProductionJobDto, AppError>>;
  save(
    scope: TenantAccessScope,
    brandId: string,
    found: {
      readonly jobId: string;
      readonly attempt: number;
      readonly learned: Learned;
      readonly groups: readonly IdeaGroupInput[];
    },
  ): Promise<Result<{ readonly saved: number }, AppError>>;
  /** Every new piece is made in `style`, starting from `basis`; each the default when missing. */
  order(
    scope: TenantAccessScope,
    brandId: string,
    ideaIds: readonly string[],
    style?: ProductionStyle,
    basis?: ProductionBasis,
  ): Promise<Result<ProductionJobDto[], AppError>>;
}

/** The production queue as the HTTP layer sees it (ADR 0062). */
export interface ContentProductionPort {
  plan(
    scope: TenantAccessScope,
    brandId: string,
    jobId: string,
    planned: { readonly attempt: number; readonly plan: ProductionPlan },
  ): Promise<Result<ProductionJobDto, AppError>>;
  queue(scope: TenantAccessScope, brandId: string): Promise<Result<ProductionJobDto[], AppError>>;
  state(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
  ): Promise<Result<ProductionJobDto | null, AppError>>;
  /**
   * Without `style` or `basis`, the item is made in the style and from the basis of its last
   * order, else the default. `instruction` is the team's words to the worker, for this order only.
   */
  order(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
    style?: ProductionStyle,
    basis?: ProductionBasis,
    instruction?: string,
  ): Promise<Result<ProductionJobDto, AppError>>;
  cancel(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
  ): Promise<Result<ProductionJobDto, AppError>>;
  /** Orders the approved item to be kept as a template (ADR 0068). */
  keepAsTemplate(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
    keep: { readonly title: string; readonly use: string; readonly group: string },
  ): Promise<Result<ProductionJobDto, AppError>>;
  /** The worker saved the template as `templates/<name>.json`. */
  finishTemplate(
    scope: TenantAccessScope,
    brandId: string,
    jobId: string,
    finished: { readonly attempt: number; readonly name: string },
  ): Promise<Result<ProductionJobDto, AppError>>;
  /** The worker went through the links that waited on the inspiration board (ADR 0078). */
  finishLearning(
    scope: TenantAccessScope,
    brandId: string,
    jobId: string,
    finished: { readonly attempt: number },
  ): Promise<Result<ProductionJobDto, AppError>>;
  /** `kinds` keeps to orders of those kinds. */
  take(
    scope: TenantAccessScope,
    kinds?: readonly ProductionKind[],
  ): Promise<Result<ProductionJobDto | null, AppError>>;
  report(
    scope: TenantAccessScope,
    brandId: string,
    jobId: string,
    report: ProductionReport & { readonly attempt: number },
  ): Promise<Result<ProductionJobDto, AppError>>;
}

/** A computer that starts Claude when an order waits (ADR 0062), as the console lists it. */
export interface ProductionHelperDto {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly lastSeenAt?: string;
  readonly online: boolean;
}

/** Whether the workspace has a computer on, and where its waiting orders stand. */
export interface HelperPresenceDto {
  readonly online: boolean;
  readonly lastSeenAt?: string;
  readonly diskFreeGb?: number;
  readonly running?: number;
  /** The workspace's orders a worker could take now, oldest first, at most 100. */
  readonly waitingJobIds: string[];
}

/** An order a helper is told about: enough to start Claude, nothing it could act on alone. */
export interface WaitingJobDto {
  readonly id: string;
  readonly kind: ProductionKind;
  readonly brandId: string;
  readonly itemId?: string;
  /** The hand-out number the next worker to take it gets; the helper sends it back with progress. */
  readonly attempt: number;
}

/** The helper a key belongs to, once the key was checked. */
export interface HelperCaller {
  readonly helperId: string;
  readonly tenantId: TenantId;
}

/** A checked key, with the person Claude on that computer acts for (ADR 0069). */
export interface AuthenticatedHelperCaller extends HelperCaller {
  readonly connectedBy: UserId;
}

export interface ContentProductionHelperPort {
  /** The key is in this answer only. */
  connect(
    scope: TenantAccessScope,
    name: string,
  ): Promise<
    Result<{ readonly id: string; readonly name: string; readonly token: string }, AppError>
  >;
  revoke(scope: TenantAccessScope, helperId: string): Promise<Result<void, AppError>>;
  list(scope: TenantAccessScope): Promise<Result<ProductionHelperDto[], AppError>>;
  presence(scope: TenantAccessScope): Promise<Result<HelperPresenceDto, AppError>>;
  /** `UNAUTHENTICATED`, with nothing about why, for an unknown or revoked key. */
  authenticate(token: string): Promise<Result<AuthenticatedHelperCaller, AppError>>;
  wait(
    caller: HelperCaller,
    heartbeat: { readonly running: number; readonly diskFreeGb: number },
    options: { readonly signal: AbortSignal; readonly holdMs: number; readonly intervalMs: number },
  ): Promise<Result<WaitingJobDto[], AppError>>;
  /** Claude still runs on the job: keeps it, and after a silence writes a line (ADR 0066). */
  progress(
    caller: HelperCaller,
    job: { readonly brandId: string; readonly jobId: string; readonly attempt: number },
  ): Promise<Result<{ readonly added: boolean }, AppError>>;
}

export interface ContentMediaPort {
  listAssets(
    scope: TenantAccessScope,
    brandId: string,
    query: { readonly limit: number; readonly before?: string | undefined },
  ): Promise<Result<{ readonly items: MediaAssetDto[]; readonly nextBefore?: string }, AppError>>;
  addAsset(
    scope: TenantAccessScope,
    brandId: string,
    input: { readonly origin: MediaOrigin; readonly body: AsyncIterable<Uint8Array> },
  ): Promise<Result<MediaAssetDto, AppError>>;
  importAsset(
    scope: TenantAccessScope,
    brandId: string,
    input: MediaDescriptionDto & { readonly url: string },
  ): Promise<Result<MediaAssetDto, AppError>>;
  getAsset(
    scope: ContentAccessScope,
    brandId: string,
    assetId: string,
  ): Promise<Result<MediaAssetDto, AppError>>;
  describeAsset(
    scope: TenantAccessScope,
    brandId: string,
    assetId: string,
    change: {
      readonly [Field in keyof MediaDescriptionDto]?: MediaDescriptionDto[Field] | undefined;
    },
  ): Promise<Result<MediaAssetDto, AppError>>;
  openAsset(
    scope: ContentAccessScope,
    brandId: string,
    assetId: string,
    range?: { readonly start: number; readonly end: number },
  ): Promise<Result<AsyncIterable<Uint8Array>, AppError>>;
  itemMedia(
    scope: ContentAccessScope,
    brandId: string,
    itemId: string,
  ): Promise<Result<MediaAssetDto[], AppError>>;
  setItemMedia(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
    assetIds: readonly string[],
  ): Promise<Result<MediaAssetDto[], AppError>>;
  itemReview(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
  ): Promise<Result<MediaReviewStateDto, AppError>>;
  recordReview(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
    review: MediaReviewInput,
  ): Promise<Result<MediaReviewStateDto, AppError>>;
  /** Every file of an approved item with its caption, as one ZIP of a known length. */
  openArchive(
    scope: ContentAccessScope,
    brandId: string,
    itemId: string,
  ): Promise<
    Result<
      {
        readonly title: string;
        readonly byteSize: number;
        readonly body: AsyncIterable<Uint8Array>;
      },
      AppError
    >
  >;
  /** An address that takes exactly one file, for a chat that has no session (ADR 0055). */
  createUpload(
    scope: TenantAccessScope,
    brandId: string,
    file: { readonly sha256: string; readonly origin: MediaOrigin },
  ): Promise<Result<{ readonly uploadUrl: string; readonly expiresAt: string }, AppError>>;
  /** Stores the file a ticket was made for; undefined when the ticket is not valid. */
  acceptUpload(
    ticket: string,
    body: AsyncIterable<Uint8Array>,
  ): Promise<Result<MediaAssetDto, AppError> | undefined>;
}

export interface ChannelAccountDto {
  readonly channel: PostingChannel;
  readonly externalId: string;
  readonly displayName: string;
  readonly status: 'active' | 'needs_attention';
  readonly lastError?: string;
  readonly autoPost: boolean;
  readonly autoPostSince?: string;
}

export interface PublicationDto {
  readonly status: PublicationStatus;
  readonly plannedAt: string;
  readonly sentAt?: string;
  readonly retryAt?: string;
  readonly liveUrl?: string;
  readonly error?: string;
}

export interface ChannelsDto {
  readonly accounts: ChannelAccountDto[];
  readonly problems: {
    readonly itemId: string;
    readonly title: string;
    readonly channel: PostingChannel;
    readonly status: 'failed' | 'needs_check';
    readonly error: string;
    readonly plannedAt: string;
  }[];
}

export type ConnectChannelsDto =
  | { readonly outcome: 'connected'; readonly accounts: ChannelAccountDto[] }
  | {
      readonly outcome: 'choose_page';
      readonly pages: { readonly id: string; readonly name: string }[];
    };

export interface ItemPublishingDto {
  readonly text: string;
  readonly problem?: PostProblem;
  readonly account?: ChannelAccountDto;
  readonly willPost: boolean;
  readonly publication?: PublicationDto;
}

/** Posting to a brand's channels as the HTTP layer sees it (ADR 0053 §4). */
/** Totals of one account and week; a number the platform did not give is absent. */
export interface ChannelFiguresDto {
  readonly followers?: number;
  readonly reach?: number;
  readonly views?: number;
  readonly engagements?: number;
  readonly profileViews?: number;
  readonly linkClicks?: number;
}
export interface ChannelPostDto {
  readonly kind: ChannelPostKind;
  readonly excerpt?: string;
  readonly permalink?: string;
  readonly postedAt: string;
  /** A number the platform did not give is absent. */
  readonly metrics?: {
    readonly reach?: number;
    readonly engagements?: number;
    readonly saves?: number;
    readonly shares?: number;
  };
}
export interface ChannelResultsDto {
  readonly week: { readonly start: string; readonly end: string };
  readonly previousWeek: { readonly start: string; readonly end: string };
  readonly postDays: number;
  readonly channels: {
    readonly channel: PostingChannel;
    readonly name: string;
    readonly status: 'active' | 'needs_attention';
    readonly readAt?: string;
    readonly error?: string;
    readonly thisWeek?: ChannelFiguresDto;
    readonly lastWeek?: ChannelFiguresDto;
    readonly postCount: number;
    readonly topPosts: ChannelPostDto[];
  }[];
}

/** One public Instagram post asked for through the brand's own account (ADR 0084). */
export interface InstagramPostReadDto {
  readonly id: string;
  readonly status: InstagramReadStatus;
  readonly error?: string;
  /** Only while `status` is `found`; emptied after about an hour. */
  readonly post?: {
    readonly permalink: string;
    readonly kind: InstagramPost['kind'];
    readonly caption?: string;
    readonly likes?: number;
    readonly comments?: number;
    readonly postedAt: string;
    readonly pictures: { readonly url: string; readonly of: 'image' | 'video' }[];
  };
}

export interface ContentPublishingPort {
  listChannels(scope: TenantAccessScope, brandId: string): Promise<Result<ChannelsDto, AppError>>;
  connect(
    scope: TenantAccessScope,
    brandId: string,
    input: { readonly token: string; readonly pageId?: string | undefined },
  ): Promise<Result<ConnectChannelsDto, AppError>>;
  setAutoPost(
    scope: TenantAccessScope,
    brandId: string,
    channel: PostingChannel,
    on: boolean,
  ): Promise<Result<ChannelAccountDto, AppError>>;
  itemPublishing(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
  ): Promise<Result<ItemPublishingDto, AppError>>;
  markNotPosted(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
  ): Promise<Result<PublicationDto, AppError>>;
  /** What the brand's Page and Instagram account did in a week, with their best posts (ADR 0081). */
  channelResults(
    scope: TenantAccessScope,
    brandId: string,
    weekStart: string | undefined,
  ): Promise<Result<ChannelResultsDto, AppError>>;
  requestInstagramPost(
    scope: TenantAccessScope,
    brandId: string,
    input: { readonly url: string; readonly account?: string | undefined },
  ): Promise<Result<InstagramPostReadDto, AppError>>;
  instagramPost(
    scope: TenantAccessScope,
    brandId: string,
    readId: string,
  ): Promise<Result<InstagramPostReadDto, AppError>>;
  /** The image behind a signed link, for a platform that has no sign-in here. */
  openLink(token: string): Promise<AsyncIterable<Uint8Array> | undefined>;
}

/** The Content Engine as the HTTP layer sees it (ADR 0037): ids validated, ISO dates out. */
/** A closed review round (0066): who decided, what they wrote, and what the round showed. */
export interface ContentRoundDto {
  readonly round: number;
  readonly outcome: 'approved' | 'changes_requested';
  readonly decidedAt: string;
  /** Absent on rounds decided before 0066. */
  readonly side?: 'team' | 'client';
  readonly comment?: string;
  /** The caption and files as submitted; absent on rounds before 0066. */
  readonly shown?: {
    readonly body: string;
    readonly hashtags: string[];
    readonly files: MediaAssetDto[];
  };
}

export interface ContentPort {
  listItems(
    scope: ContentAccessScope,
    brandId: string,
    query: {
      readonly status?: ContentStatus | undefined;
      readonly limit: number;
      readonly before?: string | undefined;
    },
  ): Promise<
    Result<{ readonly items: ContentListItemDto[]; readonly nextBefore?: string }, AppError>
  >;
  createItem(
    scope: TenantAccessScope,
    brandId: string,
    input: ContentFieldsDto & { readonly status: 'idea' | 'draft' },
  ): Promise<Result<ContentItemDto, AppError>>;
  getItem(
    scope: ContentAccessScope,
    brandId: string,
    itemId: string,
  ): Promise<Result<ContentItemDetailsDto, AppError>>;
  /** Closed review rounds, newest first; client roles get only the rounds the client decided. */
  reviewRounds(
    scope: ContentAccessScope,
    brandId: string,
    itemId: string,
  ): Promise<Result<ContentRoundDto[], AppError>>;
  updateItem(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
    input: ContentFieldsDto,
  ): Promise<Result<ContentItemDto, AppError>>;
  checkGuardrails(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
  ): Promise<Result<GuardrailCheckDto, AppError>>;
  act(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
    action: SimpleContentAction,
  ): Promise<Result<ContentItemDto, AppError>>;
  decide(
    scope: ContentAccessScope,
    brandId: string,
    itemId: string,
    decision: {
      readonly outcome: 'approve' | 'request_changes';
      readonly comment?: string | undefined;
      /** The person listened to the clip to the end and calls its sound good. */
      readonly soundHeard?: boolean | undefined;
    },
  ): Promise<Result<ContentItemDto, AppError>>;
  /** The team lets the client see an item (ADR 0055). */
  passToClient(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
    soundHeard: boolean | undefined,
  ): Promise<Result<ContentItemDto, AppError>>;
  schedule(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
    plannedAt: string,
  ): Promise<Result<ContentItemDto, AppError>>;
  publish(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
    publication: { readonly liveUrl: string; readonly publishedAt?: string | undefined },
  ): Promise<Result<ContentItemDto, AppError>>;
  calendar(
    scope: ContentAccessScope,
    brandId: string,
    query: { readonly period: 'week' | 'month'; readonly date: string },
  ): Promise<Result<ContentCalendarDto, AppError>>;
  recordMetrics(
    scope: TenantAccessScope,
    brandId: string,
    itemId: string,
    metrics: ContentMetricsDto,
  ): Promise<Result<RecordedMetricsDto, AppError>>;
  metricsSummary(
    scope: TenantAccessScope,
    brandId: string,
    range: { readonly from: string; readonly to: string },
  ): Promise<Result<readonly ContentSummaryRowDto[], AppError>>;
}

/** An unanswered question as the API shows it: de-identified text, never who asked. */
export interface QuestionDto {
  readonly id: string;
  readonly channel: QuestionChannel;
  readonly text: string;
  readonly context?: string;
  readonly redactedItems: number;
  readonly occurredAt: string;
  readonly topicId?: string;
  readonly recordedBy: ActorDto;
}

export interface GapTopicDto {
  readonly id: string;
  readonly brandId: string;
  readonly name: string;
  readonly notes?: string;
  readonly status: TopicStatus;
  readonly questionCount: number;
  readonly resolvedDocumentId?: string;
  readonly resolvedAt?: string;
  /** What a person can do from the board: dismiss an open topic or reopen a dismissed one. */
  readonly allowedActions: ('dismiss' | 'reopen')[];
  readonly createdBy: ActorDto;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface QuestionGroupDto {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly questionIds: string[];
  readonly examples: string[];
  readonly topicIds: string[];
  readonly unassigned: number;
  readonly firstAskedAt: string;
  readonly lastAskedAt: string;
}

export interface WeeklyGroupsDto {
  readonly week: { readonly start: string; readonly end: string };
  readonly total: number;
  readonly truncated: boolean;
  readonly groups: QuestionGroupDto[];
  readonly topics: { readonly id: string; readonly name: string; readonly status: TopicStatus }[];
}

export interface GapDocumentDto {
  readonly id: string;
  readonly brandId: string;
  readonly topicId: string;
  readonly title: string;
  readonly kind: GapDocumentKind;
  readonly body: string;
  readonly sourceQuestionIds: string[];
  readonly status: GapDocumentStatus;
  readonly review?: {
    readonly approvalId: string;
    readonly submittedAt: string;
    readonly submittedBy: ActorDto;
  };
  readonly decision?: {
    readonly outcome: 'approved' | 'changes_requested';
    readonly by: string;
    readonly at: string;
    readonly comment?: string;
  };
  readonly brandDocumentId?: string;
  readonly allowedActions: DocumentAction[];
  readonly createdBy: ActorDto;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface GapTopicDetailsDto extends GapTopicDto {
  readonly questions: QuestionDto[];
  readonly documents: GapDocumentDto[];
}

export interface GapDocumentDetailsDto extends GapDocumentDto {
  readonly topic: { readonly id: string; readonly name: string; readonly status: TopicStatus };
  readonly sources: QuestionDto[];
}

export interface GapDocumentFieldsDto {
  readonly title?: string | undefined;
  readonly kind?: GapDocumentKind | undefined;
  readonly body?: string | undefined;
  readonly sourceQuestionIds?: readonly string[] | undefined;
}

/** The Feedback Loop as the HTTP layer sees it (ADR 0038): ids validated, ISO dates out. */
export interface FeedbackPort {
  readonly recordQuestion: Scoped<
    [
      question: {
        readonly channel: QuestionChannel;
        readonly text: string;
        readonly context?: string | undefined;
        readonly occurredAt?: string | undefined;
      },
    ],
    QuestionDto
  >;
  readonly weeklyGroups: Scoped<[week: string | undefined], WeeklyGroupsDto>;
  readonly listTopics: Scoped<
    [
      query: {
        readonly status?: TopicStatus | undefined;
        readonly limit: number;
        readonly before?: string | undefined;
      },
    ],
    { readonly items: GapTopicDto[]; readonly nextBefore?: string }
  >;
  readonly createTopic: Scoped<
    [
      topic: {
        readonly name: string;
        readonly notes?: string | undefined;
        readonly questionIds?: readonly string[] | undefined;
      },
    ],
    GapTopicDto
  >;
  readonly getTopic: Scoped<[topicId: string], GapTopicDetailsDto>;
  readonly updateTopic: Scoped<
    [
      topicId: string,
      fields: { readonly name?: string | undefined; readonly notes?: string | null | undefined },
    ],
    GapTopicDto
  >;
  readonly assignQuestions: Scoped<
    [topicId: string, questionIds: readonly string[]],
    GapTopicDto & { readonly assigned: number }
  >;
  readonly moveTopic: Scoped<[topicId: string, action: 'dismiss' | 'reopen'], GapTopicDto>;
  readonly listDocuments: Scoped<
    [
      query: {
        readonly status?: GapDocumentStatus | undefined;
        readonly limit: number;
        readonly before?: string | undefined;
      },
    ],
    { readonly items: GapDocumentDto[]; readonly nextBefore?: string }
  >;
  readonly createDocument: Scoped<
    [document: GapDocumentFieldsDto & { readonly topicId: string }],
    GapDocumentDto
  >;
  readonly getDocument: Scoped<[documentId: string], GapDocumentDetailsDto>;
  readonly updateDocument: Scoped<
    [documentId: string, fields: GapDocumentFieldsDto],
    GapDocumentDto
  >;
  readonly submitDocument: Scoped<[documentId: string], GapDocumentDto>;
  readonly discardDocument: Scoped<[documentId: string], GapDocumentDto>;
  readonly decideDocument: Scoped<
    [
      documentId: string,
      decision: {
        readonly outcome: 'approve' | 'request_changes';
        readonly comment?: string | undefined;
      },
    ],
    GapDocumentDto
  >;
}

/** A trend signal as the API shows it (ADR 0040): public business information, no personal data. */
export interface TrendSignalDto {
  readonly id: string;
  readonly brandId: string;
  readonly sourceType: SourceType;
  readonly topic: string;
  readonly summary: string;
  readonly sourceUrl?: string;
  readonly relatedOffer?: string;
  readonly relatedAudience?: string;
  readonly status: TrendStatus;
  readonly state: TrendState;
  readonly momentum: number;
  readonly peakMomentum: number;
  readonly stateChangedAt: string;
  readonly firstObservedOn: string;
  readonly lastObservedOn: string;
  readonly observationCount: number;
  readonly createdBy: ActorDto;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Media Engine (ADR 0042). Money is in minor units; ratios and changes in basis points. */
export interface KillSwitchDto {
  readonly state: KillSwitchState;
  readonly reason?: string;
  readonly changedBy?: string;
  readonly changedAt?: string;
}

export interface SpendCapDto {
  readonly currency: string;
  readonly dailyCapMinor: number;
  readonly monthlyCapMinor: number;
}

export interface GuardrailSettingsDto {
  readonly maxChangeBp: number;
  readonly proposalValidityDays: number;
  readonly spendCaps: readonly SpendCapDto[];
  readonly allowedCampaignIds: readonly string[];
}

export interface GuardrailsDto {
  readonly configured: boolean;
  readonly maxChangeBp: number;
  readonly proposalValidityDays: number;
  readonly spendCaps: SpendCapDto[];
  readonly allowedCampaignIds: string[];
  readonly killSwitch: KillSwitchDto;
  readonly settingsUpdatedBy?: string;
  readonly settingsUpdatedAt?: string;
}

export interface PeriodMetricsDto {
  readonly spendMinor: number;
  readonly leads: number;
  readonly purchases: number;
  readonly purchaseValueMinor: number;
  readonly cplMinor: number | null;
  readonly roasBp: number | null;
}

export interface TrendDto {
  readonly spendBp: number | null;
  readonly leadsBp: number | null;
  readonly purchasesBp: number | null;
  readonly cplBp: number | null;
  readonly roasBp: number | null;
}

export interface CampaignPerformanceDto {
  readonly campaignId: string;
  readonly campaignName: string;
  readonly currency: string;
  readonly current: PeriodMetricsDto;
  readonly previous: PeriodMetricsDto;
  readonly trend: TrendDto;
  readonly averageDailySpendMinor: number;
}

export interface CurrencyPerformanceDto {
  readonly currency: string;
  readonly current: PeriodMetricsDto;
  readonly previous: PeriodMetricsDto;
  readonly trend: TrendDto;
  readonly monthToDateSpendMinor: number;
}

export interface PerformanceViewDto {
  readonly windowDays: number;
  readonly asOf: string;
  readonly current: { readonly from: string; readonly to: string };
  readonly previous: { readonly from: string; readonly to: string };
  readonly budgetMonth: { readonly month: string; readonly remainingDays: number };
  readonly campaigns: CampaignPerformanceDto[];
  readonly currencies: CurrencyPerformanceDto[];
  readonly complete: boolean;
}

export interface PerformanceReportDto extends Omit<PerformanceViewDto, 'campaigns'> {
  readonly campaigns: (CampaignPerformanceDto & { readonly automationAllowed: boolean })[];
  readonly guardrailsConfigured: boolean;
  readonly killSwitch: KillSwitchDto;
}

export interface BudgetChangeDto {
  readonly campaignId: string;
  readonly campaignName: string;
  readonly currency: string;
  readonly currentDailyBudgetMinor: number;
  readonly proposedDailyBudgetMinor: number;
  readonly deltaMinor: number;
  readonly changeBp: number;
}

export interface CurrencyProjectionDto {
  readonly currency: string;
  readonly proposedDailyMinor: number;
  readonly otherCampaignsDailyMinor: number;
  readonly projectedDailyMinor: number;
  readonly dailyCapMinor: number | null;
  readonly monthToDateSpendMinor: number;
  readonly remainingDays: number;
  readonly projectedMonthlyMinor: number;
  readonly monthlyCapMinor: number | null;
}

export interface ViolationDto {
  readonly code: ViolationCode;
  readonly campaignId?: string;
  readonly currency?: string;
  readonly limit?: number;
  readonly actual?: number;
}

export interface ProposalInputDto {
  readonly windowDays: WindowDays;
  readonly changes: readonly {
    readonly campaignId: string;
    readonly currentDailyBudgetMinor: number;
    readonly proposedDailyBudgetMinor: number;
  }[];
  readonly rationale: string;
}

export interface ProposalPreviewDto {
  readonly windowDays: number;
  readonly asOf: string;
  readonly allowed: boolean;
  readonly changes: (BudgetChangeDto & { readonly cited: CampaignPerformanceDto | null })[];
  readonly projections: CurrencyProjectionDto[];
  readonly violations: ViolationDto[];
  readonly killSwitch: KillSwitchDto;
}

export interface BudgetProposalDto {
  readonly id: string;
  readonly brandId: string;
  readonly status: MediaProposalStatus;
  readonly windowDays: number;
  readonly asOf: string;
  /** Each change with the campaign's numbers from the stored snapshot: what the proposal cites. */
  readonly changes: (BudgetChangeDto & { readonly cited: CampaignPerformanceDto | null })[];
  readonly projections: CurrencyProjectionDto[];
  readonly rationale: string;
  readonly submission?: {
    readonly approvalId: string;
    readonly submittedAt: string;
    readonly submittedBy: ActorDto;
    readonly expiresAt: string;
  };
  readonly decision?: {
    readonly outcome: 'approved' | 'rejected';
    readonly by: string;
    readonly at: string;
    readonly note?: string;
  };
  readonly application?: { readonly by: string; readonly at: string; readonly note: string };
  readonly expiredAt?: string;
  readonly allowedActions: MediaProposalAction[];
  readonly createdBy: ActorDto;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SignalInputDto {
  readonly topic: string;
  readonly summary: string;
  readonly sourceType: string;
  readonly sourceUrl: string;
  readonly metricText: string;
  readonly observedOn: string;
  readonly growthPct?: number | undefined;
  readonly relatedOffer?: string | undefined;
  readonly relatedAudience?: string | undefined;
}

export interface EvaluationDto {
  readonly outcome: 'holds' | 'does_not_hold' | 'insufficient';
  readonly from: string;
  readonly to: string;
  readonly scopeItems: number;
  readonly otherItems: number;
  readonly scopeValue?: number;
  readonly otherValue?: number;
}

export interface LessonScopeDto {
  readonly format?: string;
  readonly channel?: string;
  readonly hookType?: string;
  readonly audience?: string;
  readonly goal?: string;
}

export interface LessonDto {
  readonly id: string;
  readonly brandId: string;
  readonly statement: string;
  readonly area: LessonArea;
  readonly metric: LessonMetric;
  readonly direction: LessonDirection;
  readonly scope: LessonScopeDto;
  readonly evidence: {
    readonly itemIds: string[];
    readonly metricDeltas: { readonly label: string; readonly from: number; readonly to: number }[];
    readonly reviewerComments: number;
  };
  readonly evidenceFrom: string;
  readonly evidenceTo: string;
  readonly evaluation: EvaluationDto;
  readonly status: LessonStatus;
  readonly pendingAction?: 'adopt' | 'retire';
  readonly openApprovalId?: string;
  readonly lastConfirmedAt?: string;
  readonly lastCheckedAt?: string;
  readonly lastCheck?: EvaluationDto;
  readonly staleReason?: 'effect_gone' | 'no_recent_evidence';
  readonly staleSince?: string;
  readonly decidedBy?: string;
  readonly decidedAt?: string;
  readonly createdBy: ActorDto;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface LessonInputDto {
  readonly statement: string;
  readonly area: string;
  readonly metric: string;
  readonly direction: string;
  readonly scope: {
    readonly format?: string | undefined;
    readonly channel?: string | undefined;
    readonly hookType?: string | undefined;
    readonly audience?: string | undefined;
    readonly goal?: string | undefined;
  };
  readonly evidence: {
    readonly itemIds?: readonly string[] | undefined;
    readonly metricDeltas?:
      readonly { readonly label: string; readonly from: number; readonly to: number }[] | undefined;
    readonly reviewerComments?: number | undefined;
  };
  readonly evidenceFrom: string;
  readonly evidenceTo: string;
}

/** The default landing page and one per lead conversion (ADR 0049). */
export interface LandingPagesDto {
  readonly default: string | null;
  readonly line_add: string | null;
  readonly booking_request: string | null;
  readonly quote_request: string | null;
  readonly b2b_quote: string | null;
  readonly phone_call: string | null;
  readonly form_lead: string | null;
  readonly purchase: string | null;
}

export interface GrowthSettingsDto {
  readonly landingPages: LandingPagesDto;
  readonly halfLifeWeeks: number;
  readonly staleAfterWeeks: number;
}

export interface GrowthSettingsInputDto {
  readonly landingPages?:
    { readonly [K in keyof LandingPagesDto]?: string | null | undefined } | undefined;
  readonly halfLifeWeeks?: number | undefined;
  readonly staleAfterWeeks?: number | undefined;
}

export interface QualityDto {
  readonly firstDecisions: number;
  readonly firstPassRate?: number;
  readonly firstApprovals: number;
  readonly revisionsPerItem?: number;
  readonly medianHoursToApprove?: number;
  readonly submissions: number;
  readonly findingsPerSubmission?: number;
}

export interface TrendRefDto {
  readonly signalId: string;
  readonly topic: string;
  readonly state: TrendState;
  readonly since: string;
  readonly lastObservedOn: string;
}

/** The growth scorecard (ADR 0040 §4); attributed numbers, separate from typed results. */
export interface GrowthScorecardDto {
  readonly generatedAt: string;
  readonly today: string;
  readonly halfLifeWeeks: number;
  readonly attributionDays: number;
  readonly weeks: (QualityDto & {
    readonly week: string;
    readonly published: number;
    readonly sessions: number;
    readonly leads: number;
    readonly leadsPerPublished?: number;
  })[];
  readonly topItems: {
    readonly itemId: string;
    readonly title: string;
    readonly format: string;
    readonly channel: string;
    readonly hookType?: string;
    readonly goal?: string;
    readonly variantGroup?: string;
    readonly variantLabel?: string;
    readonly publishedOn: string;
    readonly sessions: number;
    readonly keyEvents: number;
    readonly metaLeads: number;
    readonly leads: number;
    readonly revenue: { readonly currency: string; readonly minor: number }[];
    readonly score: number;
  }[];
  readonly workingNow: {
    readonly dimension: 'format' | 'channel' | 'hookType';
    readonly value: string;
    readonly items: number;
    readonly leads: number;
    readonly score: number;
    readonly latestPublishedOn: string;
  }[];
  readonly stoppedWorking: {
    readonly fatigued: {
      readonly dimension: 'hookType' | 'format' | 'topic';
      readonly value: string;
      readonly recentItems: number;
      readonly baselineItems: number;
      readonly recentLeadsPerItem: number;
      readonly baselineLeadsPerItem: number;
      readonly since: string;
    }[];
    readonly fadingTrends: TrendRefDto[];
  };
  readonly abTests: {
    readonly variantGroup: string;
    readonly window?: { readonly from: string; readonly to: string };
    readonly variants: {
      readonly label: string;
      readonly itemId: string;
      readonly sessions: number;
      readonly leads: number;
      readonly rate: number;
    }[];
    readonly status: 'winner' | 'inconclusive' | 'insufficient';
    readonly winner?: string;
    readonly reason: string;
  }[];
  readonly itemsOnFadingTrends: {
    readonly itemId: string;
    readonly title: string;
    readonly status: string;
    readonly trends: TrendRefDto[];
  }[];
  readonly quality: QualityDto;
}

/** A brief to find the brand's winning examples for (ADR 0043). */
export interface ExampleBriefDto {
  readonly topic: string;
  readonly format?: string | undefined;
  readonly channel?: string | undefined;
  readonly audience?: string | undefined;
  readonly goal?: string | undefined;
  readonly limit?: number | undefined;
  readonly includeComebacks?: boolean | undefined;
}

export interface WinningExampleDto {
  readonly itemId: string;
  readonly title: string;
  readonly hook?: string;
  readonly hookType?: string;
  readonly format: string;
  readonly channel: string;
  readonly audience: string;
  readonly goal?: string;
  readonly bodyExcerpt: string;
  readonly bodyTruncated: boolean;
  readonly publishedOn: string;
  readonly similarity: number;
  readonly leads: number;
  readonly sessions: number;
  readonly decayedLeads: number;
  readonly score: number;
  readonly comeback: boolean;
  readonly fatigued: { readonly dimension: string; readonly value: string }[];
  readonly fadedTrends: { readonly signalId: string; readonly topic: string }[];
}

/** Winning examples for a brief, with the sample they rest on (ADR 0043). */
export interface WinningExamplesDto {
  readonly status: 'ok' | 'not_enough_data' | 'embeddings_not_configured';
  readonly rankedBy: 'similarity_and_leads' | 'similarity';
  readonly note: string;
  readonly generatedAt: string;
  readonly halfLifeWeeks: number;
  readonly includeComebacks: boolean;
  readonly sample: {
    readonly publishedItems: number;
    readonly embeddedItems: number;
    readonly attributedItems: number;
    readonly minAttributedItems: number;
    readonly candidates: number;
    readonly excludedAsStale: number;
  };
  readonly examples: WinningExampleDto[];
}

export interface ArmDto {
  readonly value: string;
  readonly items: number;
  readonly leadItems: number;
  readonly effectiveTrials: number;
  readonly alpha: number;
  readonly beta: number;
  readonly posteriorMean: number;
  readonly probabilityBest: number;
  readonly lowData: boolean;
  readonly fatigued: boolean;
}

export interface SlotPickDto {
  readonly value: string;
  readonly mode: 'exploit' | 'explore';
}

/** The bandit's suggestion for the next slots (ADR 0043): a suggestion, never a plan. */
export interface NextTestsDto {
  readonly status: 'ok' | 'not_enough_data';
  readonly note: string;
  readonly generatedAt: string;
  readonly week: string;
  readonly halfLifeWeeks: number;
  readonly channel?: string;
  readonly rule: {
    readonly explorationShare: number;
    readonly lowDataTrials: number;
    readonly minTrials: number;
    readonly maturityDays: number;
  };
  readonly trials: number;
  readonly slots: {
    readonly slot: number;
    readonly format: SlotPickDto;
    readonly hookType: SlotPickDto;
  }[];
  readonly families: {
    readonly format: {
      readonly trials: number;
      readonly effectiveTrials: number;
      readonly arms: ArmDto[];
    };
    readonly hookType: {
      readonly trials: number;
      readonly effectiveTrials: number;
      readonly arms: ArmDto[];
    };
  };
}

/** A link on the inspiration board (ADR 0076): a public address, a short note, what Claude learned. */
export interface InspirationLinkDto {
  readonly id: string;
  readonly brandId: string;
  readonly url: string;
  readonly host: string;
  readonly platform: InspirationPlatform;
  readonly note?: string;
  readonly status: InspirationStatus;
  readonly learnedSummary?: string;
  readonly learnedTakeaway?: string;
  readonly learnedAt?: string;
  readonly learnedBy?: ActorDto;
  readonly addedVia: InspirationSource;
  readonly addedBy: ActorDto;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** The newest order for Claude to learn from the board's links (ADR 0078). */
export interface InspirationReadingDto {
  readonly jobId: string;
  readonly status: ProductionStatus;
  /** What Claude said last: where it is, or what it needs. */
  readonly note?: string;
  readonly requestedAt: string;
  readonly finishedAt?: string;
}

/** A send-only key of the inspiration board (ADR 0077); the key itself is never shown again. */
export interface InspirationKeyDto {
  readonly id: string;
  readonly brandId: string;
  readonly label: string;
  /** May also read the brand's open questions and answer them (ADR 0083). */
  readonly answersQuestions: boolean;
  readonly createdAt: string;
  readonly lastUsedAt?: string;
}

/** A question left for the client's own bot, and the answer it sent back (ADR 0083). */
export interface InboxQuestionDto {
  readonly id: string;
  readonly brandId: string;
  readonly question: string;
  readonly status: InboxQuestionStatus;
  readonly askedBy: ActorDto;
  readonly askedAt: string;
  readonly fetchedAt?: string;
  readonly answer?: string;
  readonly answeredAt?: string;
}

export interface AddInspirationResultDto {
  readonly added: InspirationLinkDto[];
  readonly duplicates: InspirationLinkDto[];
  readonly restored: InspirationLinkDto[];
  readonly rejected: { readonly input: string; readonly reason: string }[];
}

/** The Growth Content Loop as the HTTP layer sees it (ADR 0040). */
export interface GrowthPort {
  listTrends(
    scope: TenantAccessScope,
    brandId: string,
    query: {
      readonly status?: TrendStatus | undefined;
      readonly state?: TrendState | undefined;
      readonly limit: number;
    },
  ): Promise<Result<TrendSignalDto[], AppError>>;
  recordSignal(
    scope: TenantAccessScope,
    brandId: string,
    input: SignalInputDto,
  ): Promise<Result<{ readonly signal: TrendSignalDto; readonly created: boolean }, AppError>>;
  setSignalStatus(
    scope: TenantAccessScope,
    brandId: string,
    signalId: string,
    status: TrendStatus,
  ): Promise<Result<TrendSignalDto, AppError>>;
  listInspiration(
    scope: TenantAccessScope,
    brandId: string,
    query: { readonly status?: InspirationStatus | undefined; readonly limit: number },
  ): Promise<Result<InspirationLinkDto[], AppError>>;
  addInspiration(
    scope: TenantAccessScope,
    brandId: string,
    input: {
      readonly links?:
        readonly { readonly url: string; readonly note?: string | undefined }[] | undefined;
      readonly text?: string | undefined;
      readonly note?: string | undefined;
      readonly source: 'page' | 'chat';
    },
  ): Promise<Result<AddInspirationResultDto, AppError>>;
  /** Null before the first order. */
  inspirationReading(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<InspirationReadingDto | null, AppError>>;
  /** Queues an order to read the links that wait; the open one when there is one. */
  requestInspirationReading(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<InspirationReadingDto, AppError>>;
  listInspirationKeys(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<InspirationKeyDto[], AppError>>;
  createInspirationKey(
    scope: TenantAccessScope,
    brandId: string,
    input: { readonly label: string; readonly answersQuestions: boolean },
  ): Promise<Result<{ readonly key: InspirationKeyDto; readonly secret: string }, AppError>>;
  revokeInspirationKey(
    scope: TenantAccessScope,
    brandId: string,
    keyId: string,
  ): Promise<Result<void, AppError>>;
  /** The public inbox: a bot's key adds links to its own brand and gets counts back, nothing else. */
  addFromInspirationKey(
    rawKey: string,
    input: {
      readonly links?:
        readonly { readonly url: string; readonly note?: string | undefined }[] | undefined;
      readonly text?: string | undefined;
      readonly note?: string | undefined;
    },
  ): Promise<
    Result<
      {
        readonly added: number;
        readonly duplicates: number;
        readonly restored: number;
        readonly rejected: { readonly input: string; readonly reason: string }[];
      },
      AppError
    >
  >;
  listInboxQuestions(
    scope: TenantAccessScope,
    brandId: string,
    limit: number,
  ): Promise<Result<InboxQuestionDto[], AppError>>;
  askInboxQuestion(
    scope: TenantAccessScope,
    brandId: string,
    question: string,
  ): Promise<Result<InboxQuestionDto, AppError>>;
  withdrawInboxQuestion(
    scope: TenantAccessScope,
    brandId: string,
    questionId: string,
  ): Promise<Result<InboxQuestionDto, AppError>>;
  /** For a bot's key made for questions: the open ones of its own brand. */
  questionsForKey(rawKey: string): Promise<Result<InboxQuestionDto[], AppError>>;
  answerFromKey(
    rawKey: string,
    questionId: string,
    answer: string,
  ): Promise<Result<InboxQuestionDto, AppError>>;
  learnInspiration(
    scope: TenantAccessScope,
    brandId: string,
    linkId: string,
    learning: { readonly summary: string; readonly takeaway: string },
  ): Promise<Result<InspirationLinkDto, AppError>>;
  setInspirationStatus(
    scope: TenantAccessScope,
    brandId: string,
    linkId: string,
    status: 'new' | 'unreadable' | 'dismissed',
  ): Promise<Result<InspirationLinkDto, AppError>>;
  scorecard(
    scope: TenantAccessScope,
    brandId: string,
    weeks: number,
  ): Promise<Result<GrowthScorecardDto, AppError>>;
  listLessons(
    scope: TenantAccessScope,
    brandId: string,
    query: { readonly status?: LessonStatus | undefined; readonly limit: number },
  ): Promise<Result<LessonDto[], AppError>>;
  proposeLesson(
    scope: TenantAccessScope,
    brandId: string,
    input: LessonInputDto,
  ): Promise<Result<LessonDto, AppError>>;
  decideLesson(
    scope: TenantAccessScope,
    brandId: string,
    lessonId: string,
    decision: 'approve' | 'reject',
    note?: string,
  ): Promise<Result<LessonDto, AppError>>;
  proposeRetirement(
    scope: TenantAccessScope,
    brandId: string,
    lessonId: string,
  ): Promise<Result<LessonDto, AppError>>;
  getSettings(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<GrowthSettingsDto, AppError>>;
  updateSettings(
    scope: TenantAccessScope,
    brandId: string,
    input: GrowthSettingsInputDto,
  ): Promise<Result<GrowthSettingsDto, AppError>>;
  findWinningExamples(
    scope: TenantAccessScope,
    brandId: string,
    brief: ExampleBriefDto,
  ): Promise<Result<WinningExamplesDto, AppError>>;
  recommendNextTests(
    scope: TenantAccessScope,
    brandId: string,
    query: { readonly slots: number; readonly channel?: string | undefined },
  ): Promise<Result<NextTestsDto, AppError>>;
}

export interface BudgetProposalDetailsDto extends BudgetProposalDto {
  /** The whole performance view as of drafting. */
  readonly snapshot: PerformanceViewDto;
  readonly killSwitch: KillSwitchDto;
}

export interface ProposalPageDto {
  readonly items: BudgetProposalDto[];
  readonly nextBefore?: string;
  readonly killSwitch: KillSwitchDto;
}

/** The Media Engine as the HTTP layer sees it (ADR 0042): ids validated as UUIDs, ISO dates out. */
export interface MediaPort {
  readonly getGuardrails: Scoped<[], GuardrailsDto>;
  readonly updateGuardrails: Scoped<[settings: GuardrailSettingsDto], GuardrailsDto>;
  readonly setKillSwitch: Scoped<
    [change: { readonly state: KillSwitchState; readonly reason: string }],
    GuardrailsDto
  >;
  readonly performance: Scoped<[windowDays: WindowDays], PerformanceReportDto>;
  readonly previewProposal: Scoped<[input: ProposalInputDto], ProposalPreviewDto>;
  readonly listProposals: Scoped<
    [
      query: {
        readonly status?: MediaProposalStatus | undefined;
        readonly limit: number;
        readonly before?: string | undefined;
      },
    ],
    ProposalPageDto
  >;
  readonly draftProposal: Scoped<[input: ProposalInputDto], BudgetProposalDto>;
  readonly getProposal: Scoped<[proposalId: string], BudgetProposalDetailsDto>;
  readonly updateProposal: Scoped<[proposalId: string, input: ProposalInputDto], BudgetProposalDto>;
  readonly deleteProposal: Scoped<[proposalId: string], null>;
  readonly submitProposal: Scoped<[proposalId: string], BudgetProposalDto>;
  readonly decideProposal: Scoped<
    [
      proposalId: string,
      decision: { readonly decision: 'approve' | 'reject'; readonly note?: string | undefined },
    ],
    BudgetProposalDto
  >;
  readonly markApplied: Scoped<[proposalId: string, note: string], BudgetProposalDto>;
}

/** Insight (ADR 0035): evidence, findings and personas, as the HTTP layer sees them. */
export interface EvidenceDto {
  readonly id: string;
  readonly brandId: string;
  readonly sourceType: EvidenceSourceType;
  readonly method: EvidenceMethod;
  readonly sourceUrl?: string;
  readonly dataset?: string;
  readonly excerpt: string;
  readonly redactedItems: number;
  readonly metric?: { readonly label: string; readonly value: number };
  readonly observedOn: string;
  readonly recordedBy: ActorDto;
  readonly createdAt: string;
}

export interface EvidenceInputDto {
  readonly sourceType: string;
  readonly method: string;
  readonly sourceUrl?: string | undefined;
  readonly dataset?: string | undefined;
  readonly excerpt: string;
  readonly metric?: { readonly label: string; readonly value: number } | undefined;
  readonly observedOn: string;
}

/** A person's own Keyword Planner export (ADR 0045), as the HTTP layer sees it. */
export interface PlannerExportDto {
  readonly id: string;
  readonly brandId: string;
  readonly label: string;
  readonly exportedOn: string;
  readonly periodFrom: string;
  readonly periodTo: string;
  readonly locations: string;
  readonly language: string;
  readonly rowCount: number;
  readonly status: 'pending_approval' | 'approved' | 'rejected';
  readonly openApprovalId?: string;
  readonly evidenceId?: string;
  readonly requestedBy: ActorDto;
  readonly decidedBy?: string;
  readonly decidedAt?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PlannerExportDetailDto extends PlannerExportDto {
  readonly rows: {
    readonly query: string;
    readonly shown: string;
    readonly min: number;
    readonly max: number;
  }[];
}

export interface PlannerExportInputDto {
  readonly label: string;
  readonly exportedOn: string;
  readonly periodFrom: string;
  readonly periodTo: string;
  readonly locations: string;
  readonly language: string;
  readonly rows: readonly { readonly query: string; readonly shown: string }[];
}

export interface StrengthDto {
  readonly evidence: number;
  readonly sourceTypes: number;
  readonly newestObservedOn?: string;
  readonly label: StrengthLabel;
}

export interface FindingDto {
  readonly id: string;
  readonly brandId: string;
  readonly kind: InsightFindingKind;
  readonly audience?: Audience;
  readonly statement: string;
  readonly evidenceIds: string[];
  readonly strength: StrengthDto;
  readonly createdBy: ActorDto;
  readonly createdAt: string;
}

export interface FindingInputDto {
  readonly kind: string;
  readonly audience?: string | undefined;
  readonly statement: string;
  readonly evidenceIds: readonly string[];
}

export interface PersonaDto {
  readonly id: string;
  readonly brandId: string;
  readonly name: string;
  readonly audience: Audience;
  readonly description: string;
  readonly leadGoal: LeadGoal;
  readonly cta: string;
  readonly findingIds: string[];
  readonly status: PersonaStatus;
  readonly openApprovalId?: string;
  readonly lastConfirmedAt?: string;
  readonly decidedBy?: string;
  readonly decidedAt?: string;
  readonly staleSince?: string;
  readonly retiredAt?: string;
  readonly strength: StrengthDto;
  readonly freshUntil?: string;
  readonly findings: FindingDto[];
  readonly createdBy: ActorDto;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PersonaInputDto {
  readonly name: string;
  readonly audience: string;
  readonly description: string;
  readonly leadGoal: string;
  readonly cta: string;
  readonly findingIds: readonly string[];
}

export interface ThemeDto {
  readonly theme: string;
  readonly queries: number;
  readonly impressions: number;
  readonly clicks: number;
}

export interface DimensionDto {
  readonly value: string;
  readonly sessions: number;
  readonly keyEvents: number;
}

export interface CountDto {
  readonly label: string;
  readonly count: number;
}

export interface OwnedAudienceDto {
  readonly from: string;
  readonly to: string;
  readonly searchConsole: {
    readonly totalQueries: number;
    readonly droppedForPersonalData: number;
    readonly topQueries: {
      readonly query: string;
      readonly impressions: number;
      readonly clicks: number;
      readonly mentionsHealthCondition: boolean;
    }[];
    readonly intents: (ThemeDto & { readonly theme: SearchIntent })[];
    readonly tokens: ThemeDto[];
  };
  readonly ga4: {
    readonly channels: DimensionDto[];
    readonly devices: DimensionDto[];
    readonly landingPages: DimensionDto[];
  };
  readonly metaAds: {
    readonly campaigns: {
      readonly campaignName: string;
      readonly impressions: number;
      readonly clicks: number;
      readonly leads: number;
      readonly spendMinor: number;
      readonly currency: string;
    }[];
  };
  readonly booking:
    | { readonly available: false }
    | {
        readonly available: true;
        readonly total: number;
        readonly services: CountDto[];
        readonly areas: CountDto[];
        readonly repeat: {
          readonly identifiedCustomers: number;
          readonly repeatCustomers: number;
          readonly rate?: number;
        };
      };
  readonly b2bIcp?: {
    readonly industries: string[];
    readonly sizeBands: string[];
    readonly regions: string[];
    readonly roles: string[];
    readonly notes?: string;
  };
}

export interface PersonaLeadsDto {
  readonly from: string;
  readonly to: string;
  readonly attributionDays: number;
  readonly personas: {
    readonly personaId: string;
    readonly name: string;
    readonly status: PersonaStatus;
    readonly items: number;
    readonly sessions: number;
    readonly keyEvents: number;
    readonly metaLeads: number;
    readonly leads: number;
  }[];
}

export interface InsightPort {
  listEvidence(
    scope: TenantAccessScope,
    brandId: string,
    query: { readonly sourceType?: EvidenceSourceType | undefined; readonly limit: number },
  ): Promise<Result<EvidenceDto[], AppError>>;
  recordEvidence(
    scope: TenantAccessScope,
    brandId: string,
    input: EvidenceInputDto,
  ): Promise<Result<EvidenceDto, AppError>>;
  listFindings(
    scope: TenantAccessScope,
    brandId: string,
    query: { readonly kind?: InsightFindingKind | undefined; readonly limit: number },
  ): Promise<Result<FindingDto[], AppError>>;
  proposeFinding(
    scope: TenantAccessScope,
    brandId: string,
    input: FindingInputDto,
  ): Promise<Result<FindingDto, AppError>>;
  addFindingEvidence(
    scope: TenantAccessScope,
    brandId: string,
    findingId: string,
    evidenceIds: readonly string[],
  ): Promise<Result<FindingDto, AppError>>;
  listPersonas(
    scope: TenantAccessScope,
    brandId: string,
    query: { readonly status?: PersonaStatus | undefined; readonly limit: number },
  ): Promise<Result<PersonaDto[], AppError>>;
  getPersona(
    scope: TenantAccessScope,
    brandId: string,
    personaId: string,
  ): Promise<Result<PersonaDto, AppError>>;
  proposePersona(
    scope: TenantAccessScope,
    brandId: string,
    input: PersonaInputDto,
    submit: boolean,
  ): Promise<Result<PersonaDto, AppError>>;
  submitPersona(
    scope: TenantAccessScope,
    brandId: string,
    personaId: string,
  ): Promise<Result<PersonaDto, AppError>>;
  decidePersona(
    scope: TenantAccessScope,
    brandId: string,
    personaId: string,
    decision: 'approve' | 'reject',
    note?: string,
  ): Promise<Result<PersonaDto, AppError>>;
  retirePersona(
    scope: TenantAccessScope,
    brandId: string,
    personaId: string,
  ): Promise<Result<PersonaDto, AppError>>;
  ownedAudience(
    scope: TenantAccessScope,
    brandId: string,
    days: number,
  ): Promise<Result<OwnedAudienceDto, AppError>>;
  personaLeads(
    scope: TenantAccessScope,
    brandId: string,
    days: number,
  ): Promise<Result<PersonaLeadsDto, AppError>>;
  recordPlannerExport(
    scope: TenantAccessScope,
    brandId: string,
    input: PlannerExportInputDto,
  ): Promise<Result<PlannerExportDetailDto, AppError>>;
  listPlannerExports(
    scope: TenantAccessScope,
    brandId: string,
    limit: number,
  ): Promise<Result<PlannerExportDto[], AppError>>;
  getPlannerExport(
    scope: TenantAccessScope,
    brandId: string,
    exportId: string,
  ): Promise<Result<PlannerExportDetailDto, AppError>>;
  decidePlannerExport(
    scope: TenantAccessScope,
    brandId: string,
    exportId: string,
    decision: 'approve' | 'reject',
    note?: string,
  ): Promise<Result<PlannerExportDetailDto, AppError>>;
}

/** The client read (ADR 0079): agency-side only; DTO types come from the route schemas. */
export interface ClientReadPort {
  view(scope: TenantAccessScope, brandId: string): Promise<Result<ClientReadViewDto, AppError>>;
  save(
    scope: TenantAccessScope,
    brandId: string,
    input: ClientReadBody,
  ): Promise<Result<ClientReadDto, AppError>>;
  recordStatements(
    scope: TenantAccessScope,
    brandId: string,
    items: StatementsBody['items'],
  ): Promise<Result<RecordedStatementsDto, AppError>>;
  eraseStatement(
    scope: TenantAccessScope,
    brandId: string,
    statementId: string,
  ): Promise<Result<void, AppError>>;
  recordShownDesign(
    scope: TenantAccessScope,
    brandId: string,
    input: ShownDesignBody,
  ): Promise<Result<ShownDesignDto, AppError>>;
  checkDesign(
    scope: TenantAccessScope,
    brandId: string,
    input: DesignCheckBody,
  ): Promise<Result<DesignCheckDto, AppError>>;
}

/**
 * Website launches (ADR 0044 as amended by ADR 0047): intake and the stage machine, consuming the
 * brand's approved research, as the HTTP layer sees them. DTO types come from the route schemas.
 */
export interface LaunchPort {
  getProject(scope: TenantAccessScope, brandId: string): Promise<Result<ProjectViewDto, AppError>>;
  saveIntake(
    scope: TenantAccessScope,
    brandId: string,
    input: IntakeBody,
  ): Promise<Result<ProjectViewDto, AppError>>;
  approveIntake(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<ProjectViewDto, AppError>>;
  reopen(
    scope: TenantAccessScope,
    brandId: string,
    input: ReopenBody,
  ): Promise<Result<ProjectViewDto, AppError>>;
  startStrategy(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<ProjectViewDto, AppError>>;
}

/**
 * Brand research programs (ADR 0047): the scope, research artefacts, the Research Dossier and its
 * one gate, shared by every engine, as the HTTP layer sees them.
 */
export interface ResearchPort {
  getProgram(scope: TenantAccessScope, brandId: string): Promise<Result<ProgramViewDto, AppError>>;
  saveScope(
    scope: TenantAccessScope,
    brandId: string,
    input: ScopeBody,
  ): Promise<Result<ProgramViewDto, AppError>>;
  setPerformanceWaiver(
    scope: TenantAccessScope,
    brandId: string,
    reason: string | null,
  ): Promise<Result<ProgramViewDto, AppError>>;
  dossier(scope: TenantAccessScope, brandId: string): Promise<Result<DossierDto, AppError>>;
  submit(scope: TenantAccessScope, brandId: string): Promise<Result<ProgramViewDto, AppError>>;
  decide(
    scope: TenantAccessScope,
    brandId: string,
    decision: 'approve' | 'reject',
    note?: string,
  ): Promise<Result<ProgramViewDto, AppError>>;
  reopen(
    scope: TenantAccessScope,
    brandId: string,
    reason: string,
  ): Promise<Result<ProgramViewDto, AppError>>;
  listKeywords(
    scope: TenantAccessScope,
    brandId: string,
    query: {
      readonly cluster?: string | undefined;
      readonly intent?: Intent | undefined;
      readonly limit: number;
    },
  ): Promise<Result<UniverseDto, AppError>>;
  recordKeyword(
    scope: TenantAccessScope,
    brandId: string,
    input: KeywordBody,
  ): Promise<Result<KeywordDto, AppError>>;
  requestKeywordMetrics(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<never, AppError>>;
  listCompetitors(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<CompetitorBoardDto, AppError>>;
  recordCompetitor(
    scope: TenantAccessScope,
    brandId: string,
    input: CompetitorBody,
  ): Promise<Result<CompetitorDto, AppError>>;
  recordGap(
    scope: TenantAccessScope,
    brandId: string,
    competitorId: string,
    input: GapBody,
  ): Promise<Result<GapDto, AppError>>;
  listOpportunities(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<OpportunityDto[], AppError>>;
  recordOpportunity(
    scope: TenantAccessScope,
    brandId: string,
    input: OpportunityBody,
  ): Promise<Result<OpportunityDto, AppError>>;
  sendToContent(
    scope: TenantAccessScope,
    brandId: string,
    opportunityId: string,
  ): Promise<Result<OpportunityDto, AppError>>;
  geo(scope: TenantAccessScope, brandId: string): Promise<Result<GeoBoardDto, AppError>>;
  recordGeoObservation(
    scope: TenantAccessScope,
    brandId: string,
    input: GeoObservationBody,
  ): Promise<Result<GeoRecordedDto, AppError>>;
  captureGeoBaseline(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<GeoBaselineDto, AppError>>;
  performance(
    scope: TenantAccessScope,
    brandId: string,
  ): Promise<Result<PerformanceBoardDto, AppError>>;
  requestPerformanceRun(
    scope: TenantAccessScope,
    brandId: string,
    strategy: 'mobile' | 'desktop',
  ): Promise<Result<RunDto, AppError>>;
}

/** Local Search (ADR 0050), as the HTTP layer sees it: ids validated as UUIDs, ISO dates out. */
export interface LocalActorDto {
  readonly type: 'user' | 'agent' | 'system';
  readonly id: string;
}

export interface OpeningHoursDto {
  readonly day: LocalDay;
  readonly opens: string;
  readonly closes: string;
}

export interface RatingSnapshotDto {
  readonly id: string;
  readonly locationId: string;
  readonly capturedOn: string;
  /** As Google shows it (4.7); `ratingX100` is the stored integer. */
  readonly rating: number;
  readonly ratingX100: number;
  readonly reviewCount: number;
  readonly source: RatingSource;
  readonly createdAt: string;
}

export interface LocationDto {
  readonly id: string;
  readonly placeId?: string;
  /** Google's store code: how a row of the monthly Insights file finds this listing. */
  readonly storeCode?: string;
  readonly mapsUrl?: string;
  readonly reviewUrl?: string;
  readonly name: string;
  readonly address?: string;
  readonly categories: string[];
  readonly hours: OpeningHoursDto[];
  readonly verified: boolean;
  readonly managerAccess: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface LocationViewDto extends LocationDto {
  readonly latestRating?: RatingSnapshotDto;
}

export interface LocationBody {
  readonly placeId?: string | undefined;
  readonly storeCode?: string | undefined;
  readonly mapsUrl?: string | undefined;
  readonly reviewUrl?: string | undefined;
  readonly name: string;
  readonly address?: string | undefined;
  readonly categories?: readonly string[] | undefined;
  readonly hours?: readonly OpeningHoursDto[] | undefined;
  readonly verified?: boolean | undefined;
  readonly managerAccess?: boolean | undefined;
}

export interface LocalSearchOverviewDto {
  readonly gbp: { readonly state: 'ready' | 'not_configured'; readonly reason?: string };
  readonly locations: LocationViewDto[];
  readonly reviews: {
    readonly total: number;
    readonly averageRating?: number;
    readonly negative: number;
    readonly openEscalations: number;
  };
  readonly pendingReplies: number;
  readonly pendingRequests: number;
}

/** The nine figures of a Google Business Profile performance period. */
export interface PerformanceCountsDto {
  readonly searchMobile: number;
  readonly searchDesktop: number;
  readonly mapsMobile: number;
  readonly mapsDesktop: number;
  readonly calls: number;
  readonly messages: number;
  readonly bookings: number;
  readonly directions: number;
  readonly websiteClicks: number;
}

export interface PerformancePeriodDto {
  readonly id: string;
  readonly locationId: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly counts: PerformanceCountsDto;
  /** The four "viewed the profile" figures summed. */
  readonly profileViews: number;
  readonly source: PerformanceSource;
  readonly fileSha256?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface FigureChangeDto {
  readonly current: number;
  readonly previous: number;
  readonly change: number;
  readonly changePercent: number | null;
}

export interface PerformanceComparisonDto {
  readonly locationId: string;
  readonly currentPeriodId: string;
  readonly previousPeriodId?: string;
  readonly figures?: Readonly<Record<HeadlineFigure, FigureChangeDto>>;
}

export interface SearchTermDto {
  readonly locationId: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  /** Typed by the public: untrusted text. */
  readonly term: string;
  readonly impressions: number;
  /** "<15" in Google's list: the true figure is below `impressions`. */
  readonly isUpperBound: boolean;
}

export interface GbpPerformanceViewDto {
  readonly periods: PerformancePeriodDto[];
  readonly comparisons: PerformanceComparisonDto[];
  readonly topTerms: SearchTermDto[];
  readonly newestPeriodEnd?: string;
  readonly lastUpdatedAt?: string;
  readonly stale: boolean;
  readonly staleAfterDays: number;
}

export interface InsightsRowDto {
  readonly row: number;
  readonly storeCode: string;
  readonly businessName: string;
  readonly status: 'created' | 'corrected' | 'unchanged' | 'no_listing';
  readonly locationId?: string;
  readonly periodId?: string;
  readonly ignored: { readonly column: string; readonly value: number }[];
}

export interface InsightsImportDto {
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly fileSha256: string;
  readonly received: number;
  readonly created: number;
  readonly corrected: number;
  readonly unchanged: number;
  readonly unmatched: number;
  readonly rows: InsightsRowDto[];
}

export interface PerformanceBody {
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly counts: PerformanceCountsDto;
}

export interface PerformanceRecordedDto {
  readonly outcome: 'created' | 'corrected' | 'unchanged';
  readonly period: PerformancePeriodDto;
}

export interface SearchTermsBody {
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly terms: readonly {
    readonly term: string;
    readonly impressions: number;
    readonly isUpperBound?: boolean | undefined;
  }[];
}

export interface SearchTermsRecordedDto {
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly recorded: number;
  readonly redacted: number;
  readonly terms: SearchTermDto[];
}

export interface LocalReviewDto {
  readonly id: string;
  readonly locationId: string;
  readonly rating: number;
  readonly reviewedOn: string;
  /** De-identified on import; untrusted text written by a member of the public. */
  readonly body?: string;
  readonly redactedItems: number;
  readonly ownerReplied: boolean;
  readonly escalation: Escalation;
  readonly escalatedAt?: string;
  readonly resolvedBy?: string;
  readonly resolvedAt?: string;
  readonly resolutionNote?: string;
  readonly createdAt: string;
}

export interface ReviewImportDto {
  readonly received: number;
  readonly imported: number;
  readonly duplicates: number;
  readonly escalated: number;
  readonly reviews: LocalReviewDto[];
}

interface LocalDecisionFields {
  readonly approvalId?: string;
  readonly decidedBy?: string;
  readonly decidedAt?: string;
  readonly decisionNote?: string;
  readonly createdBy: LocalActorDto;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ReviewReplyDto extends LocalDecisionFields {
  readonly id: string;
  readonly reviewId: string;
  readonly body: string;
  readonly status: ReplyStatus;
  readonly postedBy?: string;
  readonly postedAt?: string;
}

export interface ReviewRequestDto extends LocalDecisionFields {
  readonly id: string;
  readonly locationId?: string;
  readonly contact: { readonly kind: ContactKind; readonly ref: string };
  readonly trigger: RequestTrigger;
  readonly triggerRef?: string;
  readonly channel: RequestChannel;
  readonly message?: string;
  readonly status: RequestStatus;
  readonly skipReason?: SkipReason;
  readonly sentBy?: string;
  readonly sentAt?: string;
}

export interface ReviewRequestBody {
  readonly contact: { readonly kind: string; readonly ref: string };
  readonly channel: string;
  readonly message?: string | undefined;
  readonly locationId?: string | undefined;
}

export interface AreaPageDto {
  readonly id: string;
  readonly area: string;
  readonly keywords: string[];
  readonly contentItemId: string;
  readonly createdAt: string;
}

export interface AreaPageRunDto {
  readonly created: AreaPageDto[];
  readonly skipped: { readonly area: string; readonly reason: AreaSkipReason }[];
}

export interface GeoFactCheckDto {
  readonly id: string;
  readonly observationId?: string;
  readonly assistant: GeoAssistant;
  readonly observedOn: string;
  readonly question: string;
  readonly answerExcerpt: string;
  readonly topic: FactTopic;
  readonly profileFact: string;
  readonly verdict: Verdict;
  readonly proposedFix?: string;
  readonly fixTarget?: FixTarget;
  readonly status: FactCheckStatus;
  readonly resolvedBy?: string;
  readonly resolvedAt?: string;
  readonly resolutionNote?: string;
  readonly createdBy: LocalActorDto;
  readonly createdAt: string;
}

export interface GeoFactCheckBody {
  readonly observationId?: string | undefined;
  readonly assistant: string;
  readonly observedOn: string;
  readonly question: string;
  readonly answerExcerpt: string;
  readonly topic: string;
  readonly profileFact: string;
  readonly verdict: string;
  readonly proposedFix?: string | undefined;
  readonly fixTarget?: string | undefined;
}

export interface LocalGeoViewDto {
  readonly research: {
    readonly baseline?: {
      readonly capturedOn: string;
      readonly mentionRate: number | null;
      readonly shareOfVoice: number | null;
    };
    readonly current: {
      readonly answers: number;
      readonly mentionRate: number | null;
      readonly shareOfVoice: number | null;
      readonly latestObservedOn?: string;
    };
    readonly comparison?: {
      readonly daysSinceBaseline: number;
      readonly mentionRateDelta: number | null;
      readonly shareOfVoiceDelta: number | null;
    };
    readonly observations: {
      readonly id: string;
      readonly question: string;
      readonly assistant: GeoAssistant;
      readonly observedOn: string;
      readonly brandMentioned: boolean;
    }[];
  };
  readonly factChecks: GeoFactCheckDto[];
  readonly open: number;
}

export interface LocalDecisionBody {
  readonly decision: 'approve' | 'reject';
  readonly note?: string | undefined;
}

/** The Local Search engine as the HTTP layer sees it (ADR 0050). */
export interface LocalSearchPort {
  readonly overview: Scoped<[], LocalSearchOverviewDto>;
  readonly recordLocation: Scoped<[location: LocationBody], LocationDto>;
  readonly updateLocation: Scoped<[locationId: string, location: LocationBody], LocationDto>;
  readonly listRatings: Scoped<[locationId: string], RatingSnapshotDto[]>;
  readonly recordRating: Scoped<
    [
      locationId: string,
      snapshot: {
        readonly capturedOn: string;
        readonly rating: number;
        readonly reviewCount: number;
        readonly source?: string | undefined;
      },
    ],
    RatingSnapshotDto
  >;
  readonly importReviews: Scoped<[locationId: string, csv: string], ReviewImportDto>;
  /** The monthly Business Profile Manager Insights file (ADR 0074). */
  readonly importInsights: Scoped<
    [body: { readonly periodStart: string; readonly periodEnd: string; readonly csv: string }],
    InsightsImportDto
  >;
  readonly recordPerformance: Scoped<
    [locationId: string, body: PerformanceBody],
    PerformanceRecordedDto
  >;
  readonly recordSearchTerms: Scoped<
    [locationId: string, body: SearchTermsBody],
    SearchTermsRecordedDto
  >;
  readonly listPerformance: Scoped<[limit: number], GbpPerformanceViewDto>;
  readonly syncFromGbp: Scoped<[], never>;
  readonly listReviews: Scoped<
    [
      filter: {
        readonly escalation?: Escalation | undefined;
        readonly maxRating?: number | undefined;
        readonly locationId?: string | undefined;
      },
      page: PageRequest,
    ],
    IdPage<LocalReviewDto>
  >;
  readonly getReview: Scoped<[reviewId: string], LocalReviewDto>;
  readonly resolveEscalation: Scoped<[reviewId: string, note: string], LocalReviewDto>;
  readonly draftReply: Scoped<[reviewId: string, body: string], ReviewReplyDto>;
  readonly listReplies: Scoped<
    [
      filter: { readonly status?: ReplyStatus | undefined; readonly reviewId?: string | undefined },
      page: PageRequest,
    ],
    IdPage<ReviewReplyDto>
  >;
  readonly getReply: Scoped<[replyId: string], ReviewReplyDto>;
  readonly updateReply: Scoped<[replyId: string, body: string], ReviewReplyDto>;
  readonly submitReply: Scoped<[replyId: string], ReviewReplyDto>;
  readonly decideReply: Scoped<[replyId: string, decision: LocalDecisionBody], ReviewReplyDto>;
  readonly markReplyPosted: Scoped<[replyId: string], ReviewReplyDto>;
  readonly listRequests: Scoped<
    [filter: { readonly status?: RequestStatus | undefined }, page: PageRequest],
    IdPage<ReviewRequestDto>
  >;
  readonly createRequest: Scoped<[request: ReviewRequestBody], ReviewRequestDto>;
  readonly getRequest: Scoped<[requestId: string], ReviewRequestDto>;
  readonly updateRequest: Scoped<
    [
      requestId: string,
      changes: { readonly message?: string | undefined; readonly channel?: string | undefined },
    ],
    ReviewRequestDto
  >;
  readonly submitRequest: Scoped<[requestId: string], ReviewRequestDto>;
  readonly decideRequest: Scoped<
    [requestId: string, decision: LocalDecisionBody],
    ReviewRequestDto
  >;
  readonly markRequestSent: Scoped<[requestId: string], ReviewRequestDto>;
  readonly listAreaPages: Scoped<[], AreaPageDto[]>;
  readonly generateAreaPages: Scoped<[], AreaPageRunDto>;
  readonly geo: Scoped<[], LocalGeoViewDto>;
  readonly recordFactCheck: Scoped<[check: GeoFactCheckBody], GeoFactCheckDto>;
  readonly resolveFactCheck: Scoped<[factCheckId: string, note: string], GeoFactCheckDto>;
}

// ---- Progress reporting (ADR 0052) ----------------------------------------------------------

export interface ReportFigureDto {
  readonly status: FigureStatus;
  readonly value?: number;
  readonly coveredDays?: number;
  readonly perDay?: number;
  readonly observedOn?: string;
}

export interface ReportComparisonDto {
  readonly difference: number;
  readonly changePct?: number;
}

export interface ProgressRowDto {
  readonly metric: MetricKey;
  readonly label: string;
  readonly area: MetricArea;
  readonly kind: MetricKind;
  readonly unit: MetricUnit;
  readonly direction: MetricDirection;
  readonly currency: string | null;
  readonly current: ReportFigureDto;
  readonly previous: ReportFigureDto;
  readonly baseline: ReportFigureDto | null;
  readonly vsPrevious?: ReportComparisonDto;
  readonly vsBaseline?: ReportComparisonDto;
  readonly baselinePace?: number;
  readonly comparedWith: 'baseline' | 'previous' | null;
  readonly verdict: ProgressVerdict;
}

export interface ReportPeriodDto {
  readonly kind: PeriodKind;
  readonly start: string;
  readonly end: string;
  readonly days: number;
}

export interface BaselineSummaryDto {
  readonly id: string;
  readonly marketingStart: string;
  readonly windowDays: number;
  readonly window: { readonly start: string; readonly end: string };
  readonly status: 'current' | 'superseded';
  readonly capturedAt: string;
  readonly capturedBy: { readonly type: 'user' | 'agent' | 'system'; readonly id: string };
  readonly note?: string;
  readonly supersededAt?: string;
  readonly supersededReason?: string;
}

export interface BaselineMetricDto {
  readonly metric: string;
  readonly currency: string | null;
  readonly status: FigureStatus;
  readonly value?: number;
  readonly coveredDays?: number;
  readonly observedOn?: string;
}

export interface BaselineDto extends BaselineSummaryDto {
  readonly metrics: BaselineMetricDto[];
}

export interface BaselineBoardDto {
  readonly current: BaselineDto | null;
  readonly history: BaselineSummaryDto[];
}

export interface ProgressReportDto {
  readonly period: ReportPeriodDto;
  readonly previousPeriod: ReportPeriodDto;
  readonly through: string;
  readonly inProgress: boolean;
  readonly baseline: BaselineSummaryDto | null;
  readonly weeksSinceStart?: number;
  readonly rows: ProgressRowDto[];
  readonly untracked: MetricKey[];
  readonly improved: MetricKey[];
  readonly declined: MetricKey[];
}

export interface MetricObservationDto {
  readonly id: string;
  readonly metric: ManualMetric;
  readonly from: string;
  readonly to: string;
  readonly value: number;
  readonly source: ObservationSource;
  readonly sourceUrl?: string;
  readonly note?: string;
  readonly recordedBy: { readonly type: 'user' | 'agent' | 'system'; readonly id: string };
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CaptureBaselineBody {
  readonly marketingStart: string;
  readonly windowDays?: number | undefined;
  readonly note?: string | undefined;
  readonly replaceReason?: string | undefined;
}

export interface MetricObservationBody {
  readonly metric: ManualMetric;
  readonly from: string;
  readonly to?: string | undefined;
  readonly value: number;
  readonly source: ObservationSource;
  readonly sourceUrl?: string | undefined;
  readonly note?: string | undefined;
}

export interface ReportingPort {
  readonly getBaselines: Scoped<[], BaselineBoardDto>;
  readonly captureBaseline: Scoped<[body: CaptureBaselineBody], BaselineDto>;
  readonly recordObservation: Scoped<
    [body: MetricObservationBody],
    { readonly observation: MetricObservationDto; readonly corrected: boolean }
  >;
  readonly listObservations: Scoped<
    [
      query: {
        readonly metric?: ManualMetric | undefined;
        readonly limit?: number | undefined;
        readonly before?: string | undefined;
      },
    ],
    MetricObservationDto[]
  >;
  readonly progressReport: Scoped<
    [query: { readonly period: PeriodKind; readonly start?: string | undefined }],
    ProgressReportDto
  >;
}
