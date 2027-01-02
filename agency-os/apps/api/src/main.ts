// Composition root and process entry point. Business logic lives elsewhere (and is tested there).
import {
  createAnomalyService,
  createAnomalyStore,
  createConnectionsService,
  createConnectionsStore,
  createMarketingDailyService,
  createMarketingDailyStore,
  createMetaAdsReportService,
  createMetaAdsReportStore,
  createSeoReportsService,
  createSeoReportStore,
  createWeeklyReportService,
  createWeeklyReportStore,
  createGrowthDataStore,
  createAudienceDataStore,
  createSearchRankingStore,
} from '@agency-os/analytics';
import { studioKit } from '@agency-os/studio';
import { loadConfig, readProcessEnvironment } from '@agency-os/config';
import { createDatabase } from '@agency-os/db';
import { systemClock, uuidV7Generator } from '@agency-os/kernel';
import { createLogger, startTelemetry } from '@agency-os/observability';
import { createRemoteJWKSet } from 'jose';
import {
  createEmbedder,
  createLedgerSpendGuard,
  createUnconfiguredEmbeddingGateway,
  createVoyageGateway,
} from '@agency-os/agent-runtime';
import { createApprovalsService, createKyselyApprovalsUnitOfWork } from '@agency-os/approvals';
import {
  createBrandBrainService,
  createKyselyBrandBrainUnitOfWork,
  redactPersonalData,
} from '@agency-os/brand-brain';
import {
  CONTENT_REVIEW_KIND,
  createContentInsightsReader,
  createContentService,
  createFileMediaStore,
  createMediaFetcher,
  createMediaLibraryService,
  createMediaLinks,
  createMediaReviewService,
  createUploadTickets,
  createWorkshopService,
  createWorkshopTickets,
  createZipArchiver,
  createMetaChannelDirectory,
  createIdeaService,
  createWeeklyIdeasService,
  createLearningService,
  createProductionService,
  createProductionHelperService,
  createKyselyHelperKeys,
  timerPause,
  createChannelResultsService,
  createInstagramPostService,
  createPublishingService,
  createKyselyContentUnitOfWork,
  createContentReportingFacts,
} from '@agency-os/content';
import {
  createFeedbackService,
  createKyselyFeedbackUnitOfWork,
  GAP_DOCUMENT_REVIEW_KIND,
} from '@agency-os/feedback';
import {
  createBrandFacts,
  createContentFacts,
  createGrowthService,
  createKyselyGrowthUnitOfWork,
  createKyselyInspirationKeyLookup,
  createOwnedData,
  LESSON_APPROVAL_KIND,
} from '@agency-os/growth';
import {
  createBrandFacts as createInsightBrandFacts,
  createInsightReadModels,
  createInsightService,
  createKyselyInsightUnitOfWork,
  MAX_PAGE as INSIGHT_MAX_PAGE,
  PERSONA_APPROVAL_KIND,
} from '@agency-os/insight';
import {
  createBrandFacts as createWebBrandFacts,
  createClientReadService,
  createKyselyClientReadUnitOfWork,
  createKyselyLaunchUnitOfWork,
  createLaunchService,
  createResearchProgramService,
  createResearchService,
  createUnconfiguredKeywordPlanner,
  createUnconfiguredYouTubeSource,
  LEGACY_GATE_KINDS as LEGACY_LAUNCH_GATE_KINDS,
  RESEARCH_APPROVAL_KIND,
} from '@agency-os/web';
import {
  createKyselyMediaUnitOfWork,
  createMediaService,
  MEDIA_PROPOSAL_KIND,
} from '@agency-os/media';
import { createReportingService, createReportingStore } from '@agency-os/reporting';
import { createOnboardingService, createRequirementStatusStore } from '@agency-os/onboarding';
import {
  APPROVAL_KINDS as LOCAL_SEARCH_APPROVAL_KINDS,
  createKyselyLocalSearchUnitOfWork,
  createLocalSearchReportingFacts,
  createLocalSearchService,
  createUnconfiguredGbpConnector,
} from '@agency-os/local-search';
import {
  BOOKING_TIME_ZONE,
  createBookingService,
  createCatalogueService,
  createCustomerCipher,
  createCustomerService,
  createKyselyBookingUnitOfWork,
  createUnconfiguredCustomerCipher,
  DEFAULT_SLOT_STEP_MINUTES,
  createBookingReportingFacts,
} from '@agency-os/booking';
import {
  createKyselyPipelineUnitOfWork,
  createPipelineService,
  PIPELINE_APPROVAL_KINDS,
  createPipelineReportingFacts,
} from '@agency-os/pipeline';
import { createApprovalsAdapter } from './adapters/approvals.js';
import { createBookingAdapter } from './adapters/booking.js';
import { createAnalyticsAdapter } from './adapters/analytics.js';
import { createBrandBrainAdapter } from './adapters/brand-brain.js';
import { createContentWorkshopAdapter } from './adapters/content-workshop.js';
import { createContentMediaAdapter } from './adapters/content-media.js';
import { createContentIdeasAdapter, createCustomerSource } from './adapters/content-ideas.js';
import { createContentProductionAdapter } from './adapters/content-production.js';
import { createContentProductionHelperAdapter } from './adapters/content-production-helpers.js';
import { createContentPublishingAdapter } from './adapters/content-publishing.js';
import { createClientReadAdapter } from './adapters/client-read.js';
import { createContentAdapter, createContentBrandSource } from './adapters/content.js';
import {
  createFeedbackAdapter,
  createFeedbackBrandSource,
  createFeedbackKnowledge,
} from './adapters/feedback.js';
import {
  createGrowthAdapter,
  createLandingPageSource,
  createTrendSignalCheck,
} from './adapters/growth.js';
import {
  createInsightAdapter,
  createOwnedAudienceSource,
  createPersonaCheck,
  createPersonaLeadSource,
} from './adapters/insight.js';
import {
  createContentIdeas,
  createLaunchAdapter,
  createLaunchAnalytics,
  createResearchAdapter,
  createResearchSource,
} from './adapters/web.js';
import {
  createMediaAdapter,
  createMediaBrandSource,
  createMediaPerformanceSource,
} from './adapters/media.js';
import {
  createAnalyticsFacts,
  createBrandBrainFacts,
  createResearchFacts,
  createOnboardingAdapter,
} from './adapters/onboarding.js';
import {
  createBrandDirectory,
  createOfferCatalog,
  createPipelineAdapter,
  createPipelineApprovals,
} from './adapters/pipeline.js';
import {
  createLocalSearchAdapter,
  createLocalSearchApprovals,
  createLocalSearchBrandFacts,
  createLocalSearchContentIdeas,
  createLocalSearchFacts,
  createLocalSearchResearch,
} from './adapters/local-search.js';
import {
  createReportingAdapter,
  createReportingAnalytics,
  createReportingBooking,
  createReportingBrands,
  createReportingContent,
  createReportingLocalSearch,
  createReportingPipeline,
} from './adapters/reporting.js';
import { createPostgresAdapters } from './adapters/postgres.js';
import { createProvisioningAdapter, createUnconfiguredProvisioning } from './adapters/tenancy.js';
import {
  createKeycloakAdmin,
  createKyselyProvisioningUnitOfWork,
  createProvisioningService,
} from '@agency-os/tenancy';
import { randomBytes } from 'node:crypto';
import { createValkeyClient } from './adapters/valkey.js';
import { activePublicKey } from '@agency-os/vault';
import { createJwtVerifier } from './auth/token-verifier.js';
import { apiConfigSchema } from './config.js';
import { buildApp } from './http/app.js';

const loaded = loadConfig(apiConfigSchema, readProcessEnvironment());
if (!loaded.ok) {
  createLogger({ service: 'api', level: 'error', environment: 'unknown' }).fatal(
    { issues: loaded.error.details?.['issues'] },
    'invalid configuration',
  );
  process.exit(78);
}
const config = loaded.value;

const telemetry = startTelemetry({
  serviceName: 'agency-os-api',
  serviceVersion: config.SERVICE_VERSION,
  environment: config.NODE_ENV,
  ...(config.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT && {
    otlpTracesEndpoint: config.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT,
  }),
});
const logger = createLogger({
  service: 'api',
  level: config.LOG_LEVEL,
  environment: config.NODE_ENV,
});

const db = createDatabase({
  connectionString: config.DATABASE_URL.reveal().href,
  applicationName: 'agency-os-api',
  maxConnections: config.DATABASE_POOL_MAX,
  connectionTimeoutMs: 5_000,
  idleTimeoutMs: 30_000,
  statementTimeoutMs: 5_000,
  lockTimeoutMs: 2_000,
  idleInTransactionTimeoutMs: 10_000,
  tls:
    config.DATABASE_TLS_CA === undefined ? 'disabled' : { caCertificate: config.DATABASE_TLS_CA },
});

// Provisioning (ADR 0048) has its own pool, as the agency_provisioner login role: a small one, it
// serves rare operator and invite actions. The config already checked the three settings come
// together; without them (local development) provisioning routes fail closed.
const provisionerDb =
  config.DATABASE_PROVISIONER_URL === undefined
    ? undefined
    : createDatabase({
        connectionString: config.DATABASE_PROVISIONER_URL.reveal().href,
        applicationName: 'agency-os-api-provisioner',
        maxConnections: 2,
        connectionTimeoutMs: 5_000,
        idleTimeoutMs: 30_000,
        statementTimeoutMs: 5_000,
        lockTimeoutMs: 2_000,
        idleInTransactionTimeoutMs: 10_000,
        tls:
          config.DATABASE_TLS_CA === undefined
            ? 'disabled'
            : { caCertificate: config.DATABASE_TLS_CA },
      });
const secureRandom = { bytes: (length: number) => new Uint8Array(randomBytes(length)) };
const provisioning =
  provisionerDb === undefined ||
  config.KEYCLOAK_ADMIN_URL === undefined ||
  config.KEYCLOAK_PROVISIONER_CLIENT_SECRET === undefined
    ? createUnconfiguredProvisioning()
    : createProvisioningAdapter(
        createProvisioningService({
          uow: createKyselyProvisioningUnitOfWork(provisionerDb, uuidV7Generator),
          identityProvider: createKeycloakAdmin(
            {
              baseUrl: config.KEYCLOAK_ADMIN_URL,
              realm: config.KEYCLOAK_REALM,
              clientId: config.KEYCLOAK_PROVISIONER_CLIENT_ID,
              clientSecret: config.KEYCLOAK_PROVISIONER_CLIENT_SECRET.reveal(),
            },
            { random: secureRandom, clock: systemClock },
          ),
          random: secureRandom,
          ids: uuidV7Generator,
          clock: systemClock,
        }),
      );
if (provisionerDb === undefined) {
  logger.warn('DATABASE_PROVISIONER_URL is not set: tenant and member provisioning is disabled');
}

// The config already checked that the active id is among the keys; this only narrows the type.
const vaultKey = (() => {
  if (config.VAULT_PUBLIC_KEYS === undefined || config.VAULT_ACTIVE_KEY_ID === undefined) {
    return undefined;
  }
  const active = activePublicKey(config.VAULT_PUBLIC_KEYS, config.VAULT_ACTIVE_KEY_ID);
  if (!active.ok) throw active.error;
  return active.value;
})();

// Customer data is sealed and opened only here (ADR 0032 §5). The config already checked the three
// settings come together and the active id is among the keys; without them (local development
// only) customer routes fail closed.
const customerCipher =
  config.BOOKING_DATA_KEYS === undefined ||
  config.BOOKING_DATA_ACTIVE_KEY_ID === undefined ||
  config.BOOKING_LOOKUP_KEY === undefined
    ? createUnconfiguredCustomerCipher()
    : createCustomerCipher({
        dataKeys: config.BOOKING_DATA_KEYS,
        activeKeyId: config.BOOKING_DATA_ACTIVE_KEY_ID,
        lookupKey: config.BOOKING_LOOKUP_KEY,
      });
if (config.BOOKING_DATA_KEYS === undefined) {
  logger.warn('BOOKING_DATA_KEYS is not set: booking customer data cannot be stored or read');
}
const bookingUow = createKyselyBookingUnitOfWork(db, uuidV7Generator);

const valkey =
  config.VALKEY_URL === undefined
    ? undefined
    : createValkeyClient({ url: config.VALKEY_URL.reveal().href });

const connections = createConnectionsService({
  store: createConnectionsStore({
    db,
    ids: uuidV7Generator,
    now: () => systemClock.now(),
    ...(vaultKey !== undefined && { vaultKey }),
  }),
  clock: systemClock,
});

// Without a key (local dev only; production config requires it) search fails closed.
const embedder = createEmbedder({
  gateway:
    config.VOYAGE_API_KEY === undefined
      ? createUnconfiguredEmbeddingGateway()
      : createVoyageGateway({ apiKey: config.VOYAGE_API_KEY.reveal() }),
  spend: createLedgerSpendGuard(db, uuidV7Generator, systemClock),
  clock: systemClock,
  ids: uuidV7Generator,
});

const brandBrain = createBrandBrainService({
  uow: createKyselyBrandBrainUnitOfWork(db, uuidV7Generator),
  embedder,
  ids: uuidV7Generator,
  clock: systemClock,
});

// The Growth Content Loop (ADR 0040): reads content and analytics through their public readers,
// Brand Brain through its service; text holding personal identifiers is never stored.
const growth = createGrowthService({
  uow: createKyselyGrowthUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock }),
  brands: createBrandFacts(brandBrain),
  content: createContentFacts(createContentInsightsReader({ db })),
  owned: createOwnedData(createGrowthDataStore({ db })),
  containsPersonalData: (text) =>
    Object.values(redactPersonalData(text).counts).some((count) => count > 0),
  // Send-only keys of the inspiration board (ADR 0077).
  inboxRandom: secureRandom,
  inboxKeys: createKyselyInspirationKeyLookup(db),
  linksWaiting: async (ref, actor) => {
    // The links are saved by now: an order that cannot be queued is asked for on the page.
    try {
      const asked = await learningOrders().linksArrived({ ...ref, actor });
      if (!asked.ok) throw asked.error;
    } catch (error) {
      logger.warn({ err: error, brandId: ref.brandId }, 'no order to learn from new links');
    }
  },
  ids: uuidV7Generator,
  clock: systemClock,
});
/** Orders to learn from the board (ADR 0078); the queue's unit of work is made further down. */
function learningOrders() {
  return learning;
}
const metaAdsReport = createMetaAdsReportService({ store: createMetaAdsReportStore({ db }) });

const containsPersonalData = (text: string) =>
  Object.values(redactPersonalData(text).counts).some((count) => count > 0);
const contentInsights = createContentInsightsReader({ db });
const catalogue = createCatalogueService({
  uow: bookingUow,
  ids: uuidV7Generator,
  clock: systemClock,
});
const bookings = createBookingService({
  uow: bookingUow,
  ids: uuidV7Generator,
  clock: systemClock,
  timeZone: BOOKING_TIME_ZONE,
  slotStepMinutes: DEFAULT_SLOT_STEP_MINUTES,
});
const pipeline = createPipelineService({
  uow: createKyselyPipelineUnitOfWork({
    db,
    ids: uuidV7Generator,
    approvalsIn: createPipelineApprovals({ ids: uuidV7Generator, clock: systemClock }),
  }),
  brands: createBrandDirectory(brandBrain),
  offers: createOfferCatalog(brandBrain),
  ids: uuidV7Generator,
  clock: systemClock,
});

// Insight (ADR 0035): evidence, findings and personas; owned data through each module's public
// API, never another module's tables.
const insightUow = createKyselyInsightUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock });
const insightBrands = createInsightBrandFacts(brandBrain);
const insight = createInsightService({
  uow: insightUow,
  brands: insightBrands,
  ids: uuidV7Generator,
  clock: systemClock,
});
const insightReadModels = createInsightReadModels({
  uow: insightUow,
  brands: insightBrands,
  owned: createOwnedAudienceSource({
    analytics: createAudienceDataStore({ db }),
    catalogue,
    bookings,
    pipeline,
  }),
  leads: createPersonaLeadSource({
    content: contentInsights,
    analytics: createGrowthDataStore({ db }),
  }),
  containsPersonalData,
  clock: systemClock,
});

const content = createContentService({
  uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock }),
  brands: createContentBrandSource(brandBrain),
  trendSignals: createTrendSignalCheck(growth),
  personas: createPersonaCheck(insight),
  ids: uuidV7Generator,
  clock: systemClock,
});

// The media library (ADR 0053): bytes on a private disk, rows in the content schema.
const contentUow = createKyselyContentUnitOfWork({
  db,
  ids: uuidV7Generator,
  clock: systemClock,
  vaultKey,
});
const learning = createLearningService({
  uow: contentUow,
  brands: createContentBrandSource(brandBrain),
  ids: uuidV7Generator,
  clock: systemClock,
});
const mediaStore =
  config.MEDIA_ROOT === undefined ? undefined : createFileMediaStore(config.MEDIA_ROOT);
const mediaLibrary =
  mediaStore === undefined
    ? undefined
    : createMediaLibraryService({
        uow: contentUow,
        brands: createContentBrandSource(brandBrain),
        store: mediaStore,
        fetcher: createMediaFetcher(),
        archiver: createZipArchiver(),
        ids: uuidV7Generator,
        clock: systemClock,
        quotaBytes: config.MEDIA_QUOTA_BYTES,
      });

// Posting to the brands' channels (ADR 0053 §4). The API connects accounts and shows what
// happened; only the worker can open a token and post.
const channelPublishing = createPublishingService({
  uow: contentUow,
  brands: createContentBrandSource(brandBrain),
  directory: createMetaChannelDirectory(),
  ids: uuidV7Generator,
  clock: systemClock,
});
/** What the accounts did (ADR 0081), from what the worker read; no token is needed here. */
const channelResults = createChannelResultsService({
  uow: contentUow,
  brands: createContentBrandSource(brandBrain),
  clock: systemClock,
});
/** Public Instagram posts a chat asks to see (ADR 0084); the worker reads them. */
const instagramPosts = createInstagramPostService({
  uow: contentUow,
  brands: createContentBrandSource(brandBrain),
  ids: uuidV7Generator,
  clock: systemClock,
});
const mediaLinks =
  config.MEDIA_LINK_KEY === undefined
    ? undefined
    : createMediaLinks({ key: config.MEDIA_LINK_KEY, clock: systemClock });

// A chat sends files straight to this API at signed addresses (ADR 0055).
const uploadAddresses =
  config.MEDIA_LINK_KEY === undefined || config.PUBLIC_API_URL === undefined
    ? undefined
    : {
        tickets: createUploadTickets({ key: config.MEDIA_LINK_KEY, clock: systemClock }),
        publicUrl: config.PUBLIC_API_URL,
      };

// The folder every worker starts from (ADR 0063): the house studio and the brand's own files.
const workshop =
  mediaStore === undefined ||
  config.MEDIA_LINK_KEY === undefined ||
  config.PUBLIC_API_URL === undefined
    ? undefined
    : {
        service: createWorkshopService({
          uow: contentUow,
          brands: createContentBrandSource(brandBrain),
          store: mediaStore,
          archiver: createZipArchiver(),
          house: studioKit(),
          ids: uuidV7Generator,
          clock: systemClock,
          quotaBytes: config.MEDIA_QUOTA_BYTES,
        }),
        tickets: createWorkshopTickets({ key: config.MEDIA_LINK_KEY, clock: systemClock }),
        publicUrl: config.PUBLIC_API_URL,
      };

// Brand research (ADR 0047) and website launches (ADR 0044): analytics, insight and content only
// through their public services. Keyword Planner and YouTube fail closed until their credentials
// exist; PageSpeed is measured by the worker, never here.
const webDependencies = {
  uow: createKyselyLaunchUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock }),
  brands: createWebBrandFacts(brandBrain),
  analytics: createLaunchAnalytics({
    seo: createSeoReportStore({ db }),
    daily: createMarketingDailyStore({ db }),
    audience: createAudienceDataStore({ db }),
    rankings: createSearchRankingStore({ db }),
  }),
  research: createResearchSource(insight, INSIGHT_MAX_PAGE),
  content: createContentIdeas(content),
  keywordPlanner: createUnconfiguredKeywordPlanner(),
  youtube: createUnconfiguredYouTubeSource(),
  ids: uuidV7Generator,
  clock: systemClock,
};
const researchPrograms = createResearchProgramService(webDependencies);
const research = createResearchService(webDependencies);

// Local Search (ADR 0050): Brand Brain, brand research and the Content Engine only through their
// public services; the GBP API fails closed until access (C5). Nothing here posts or sends.
const localSearch = createLocalSearchService({
  uow: createKyselyLocalSearchUnitOfWork({
    db,
    ids: uuidV7Generator,
    approvalsIn: createLocalSearchApprovals({ ids: uuidV7Generator, clock: systemClock }),
  }),
  brands: createLocalSearchBrandFacts(brandBrain),
  research: createLocalSearchResearch(research),
  content: createLocalSearchContentIdeas(content),
  gbp: createUnconfiguredGbpConnector(),
  ids: uuidV7Generator,
  clock: systemClock,
});

const app = await buildApp({
  logger,
  version: config.SERVICE_VERSION,
  ids: uuidV7Generator,
  tokenVerifier: createJwtVerifier({
    issuer: config.OIDC_ISSUER,
    audience: config.OIDC_AUDIENCE,
    keys: createRemoteJWKSet(config.OIDC_JWKS_URL, {
      timeoutDuration: 5_000,
      cooldownDuration: 30_000,
      cacheMaxAge: 600_000,
    }),
    clock: systemClock,
  }),
  ...createPostgresAdapters(db, systemClock),
  provisioning,
  approvals: createApprovalsAdapter(
    createApprovalsService({
      uow: createKyselyApprovalsUnitOfWork(db, uuidV7Generator),
      ids: uuidV7Generator,
      clock: systemClock,
      // Decided with their own record, under their own permission: the pipeline's outreach and
      // proposals (ADR 0036), content reviews (ADR 0037), gap documents (ADR 0038), playbook
      // lessons (ADR 0040), budget proposals (ADR 0042), persona confirmations (ADR 0035), the
      // brand research gate (ADR 0047) and the launch gates it replaced (ADR 0044; any left
      // pending were cancelled by migration 0032, and they stay refused here).
      moduleDecidedKinds: [
        ...PIPELINE_APPROVAL_KINDS,
        CONTENT_REVIEW_KIND,
        GAP_DOCUMENT_REVIEW_KIND,
        LESSON_APPROVAL_KIND,
        MEDIA_PROPOSAL_KIND,
        PERSONA_APPROVAL_KIND,
        RESEARCH_APPROVAL_KIND,
        ...Object.values(LOCAL_SEARCH_APPROVAL_KINDS),
        ...Object.values(LEGACY_LAUNCH_GATE_KINDS),
      ],
    }),
  ),
  analytics: createAnalyticsAdapter(
    connections,
    createSeoReportsService({ store: createSeoReportStore({ db }) }),
    createMarketingDailyService({ store: createMarketingDailyStore({ db }) }),
    metaAdsReport,
    {
      weekly: createWeeklyReportService({
        store: createWeeklyReportStore({ db }),
        clock: systemClock,
      }),
      // No scheduler connection: the API never lists tenants (the worker's scan does).
      anomalies: createAnomalyService({
        store: createAnomalyStore({ db, ids: uuidV7Generator }),
        clock: systemClock,
      }),
    },
  ),
  booking: createBookingAdapter({
    catalogue,
    bookings,
    customers: createCustomerService({
      uow: bookingUow,
      cipher: customerCipher,
      ids: uuidV7Generator,
      clock: systemClock,
    }),
  }),
  brandBrain: createBrandBrainAdapter(brandBrain),
  onboarding: createOnboardingAdapter(
    createOnboardingService({
      store: createRequirementStatusStore({
        db,
        ids: uuidV7Generator,
        now: () => systemClock.now(),
      }),
      brandFacts: createBrandBrainFacts(brandBrain),
      connectionFacts: createAnalyticsFacts(connections),
      researchFacts: createResearchFacts(researchPrograms),
      localSearchFacts: createLocalSearchFacts(localSearch),
    }),
  ),
  pipeline: createPipelineAdapter(pipeline),
  content: createContentAdapter(content, createLandingPageSource(growth)),
  contentMedia: createContentMediaAdapter(
    mediaLibrary,
    createMediaReviewService({ uow: contentUow, ids: uuidV7Generator, clock: systemClock }),
    uploadAddresses,
  ),
  contentProduction: createContentProductionAdapter(
    createProductionService({
      uow: contentUow,
      brands: createContentBrandSource(brandBrain),
      ids: uuidV7Generator,
      clock: systemClock,
    }),
    learning,
  ),
  contentProductionHelpers: createContentProductionHelperAdapter(
    createProductionHelperService({
      uow: contentUow,
      keys: createKyselyHelperKeys(db),
      ids: uuidV7Generator,
      clock: systemClock,
      random: secureRandom,
      pause: timerPause,
    }),
  ),
  contentIdeas: createContentIdeasAdapter(
    createIdeaService({
      uow: contentUow,
      brands: createContentBrandSource(brandBrain),
      customers: createCustomerSource(insight, brandBrain),
      ids: uuidV7Generator,
      clock: systemClock,
    }),
    createWeeklyIdeasService({
      uow: contentUow,
      brands: createContentBrandSource(brandBrain),
      clock: systemClock,
    }),
  ),
  contentWorkshop: createContentWorkshopAdapter(workshop),
  contentPublishing: createContentPublishingAdapter(
    channelPublishing,
    channelResults,
    instagramPosts,
    {
      links: mediaLinks,
      store: mediaStore,
    },
  ),
  feedback: createFeedbackAdapter(
    createFeedbackService({
      uow: createKyselyFeedbackUnitOfWork({
        db,
        ids: uuidV7Generator,
        clock: systemClock,
        knowledgeIn: createFeedbackKnowledge({
          ids: uuidV7Generator,
          clock: systemClock,
          embedder,
        }),
      }),
      brands: createFeedbackBrandSource(brandBrain),
      ids: uuidV7Generator,
      clock: systemClock,
    }),
  ),
  growth: createGrowthAdapter(growth, learning),
  insight: createInsightAdapter(insight, insightReadModels),
  clientRead: createClientReadAdapter(
    createClientReadService({
      ...webDependencies,
      uow: createKyselyClientReadUnitOfWork({ db, ids: uuidV7Generator }),
    }),
  ),
  launch: createLaunchAdapter(createLaunchService(webDependencies)),
  research: createResearchAdapter(researchPrograms, research),
  localSearch: createLocalSearchAdapter(localSearch),
  reporting: createReportingAdapter(
    createReportingService({
      store: createReportingStore({ db, ids: uuidV7Generator, clock: systemClock }),
      sources: {
        brands: createReportingBrands(brandBrain),
        analytics: createReportingAnalytics({
          connections,
          totals: createWeeklyReportStore({ db }),
        }),
        localSearch: createReportingLocalSearch(createLocalSearchReportingFacts(db)),
        pipeline: createReportingPipeline(createPipelineReportingFacts(db)),
        booking: createReportingBooking(createBookingReportingFacts(db)),
        content: createReportingContent(createContentReportingFacts(db)),
      },
      clock: systemClock,
    }),
  ),
  media: createMediaAdapter(
    createMediaService({
      uow: createKyselyMediaUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock }),
      brands: createMediaBrandSource(brandBrain),
      performance: createMediaPerformanceSource(metaAdsReport),
      ids: uuidV7Generator,
      clock: systemClock,
    }),
  ),
  rateLimit: {
    max: config.RATE_LIMIT_PER_MINUTE,
    timeWindowMs: 60_000,
    ...(valkey && { store: valkey }),
  },
  trustProxy: config.TRUST_PROXY,
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');
  await app.close();
  await db.destroy();
  await provisionerDb?.destroy();
  await valkey?.quit();
  await telemetry.shutdown();
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    shutdown(signal).then(
      () => process.exit(0),
      (error: unknown) => {
        logger.fatal({ err: error }, 'shutdown failed');
        process.exit(1);
      },
    );
  });
}

await app.listen({ host: config.HOST, port: config.PORT });
