/**
 * End to end against a real PostgreSQL (RLS on): real JWT verification, real
 * adapters, real audit chain. Only the identity provider is local.
 */
import { Secret } from '@agency-os/config';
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
  type BrandId,
  type LocalDate,
} from '@agency-os/analytics';
import {
  createBrandFacts as createInsightBrandFacts,
  createInsightReadModels,
  createInsightService,
  createKyselyInsightUnitOfWork,
  PERSONA_APPROVAL_KIND,
} from '@agency-os/insight';
import { appendAuditEvent } from '@agency-os/audit';
import { createDatabase, withAccessScope, type Database } from '@agency-os/db';
import { ok, uuidV7Generator, type TenantId, type UserId } from '@agency-os/kernel';
import { createLogger } from '@agency-os/observability';
import { withClient } from '@agency-os/testing';
import { createHash, createPublicKey, randomBytes } from 'node:crypto';
import { generateVaultKey } from '@agency-os/vault';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  createEmbedder,
  createLedgerSpendGuard,
  createLocalHashEmbeddingGateway,
} from '@agency-os/agent-runtime';
import { createApprovalsService, createKyselyApprovalsUnitOfWork } from '@agency-os/approvals';
import {
  createBrandBrainService,
  createKyselyBrandBrainUnitOfWork,
  createProfileExtractionRunner,
  type BrandBrainService,
  type BrandDocumentId,
  type BrandProfile,
  type ProfileExtractionId,
} from '@agency-os/brand-brain';
import {
  BOOKING_TIME_ZONE,
  createBookingService,
  createCatalogueService,
  createCustomerCipher,
  createCustomerService,
  createKyselyBookingUnitOfWork,
  generateBookingKey,
  parseDataKeys,
  parseLookupKey,
  createBookingReportingFacts,
} from '@agency-os/booking';
import { createAnalyticsAdapter } from '../src/adapters/analytics.js';
import { createBookingAdapter } from '../src/adapters/booking.js';
import { createApprovalsAdapter } from '../src/adapters/approvals.js';
import { createBrandBrainAdapter } from '../src/adapters/brand-brain.js';
import {
  createAnalyticsFacts,
  createBrandBrainFacts,
  createResearchFacts,
  createOnboardingAdapter,
} from '../src/adapters/onboarding.js';
import { createOnboardingService, createRequirementStatusStore } from '@agency-os/onboarding';
import {
  createKyselyPipelineUnitOfWork,
  createPipelineService,
  PIPELINE_APPROVAL_KINDS,
  createPipelineReportingFacts,
} from '@agency-os/pipeline';
import {
  createBrandDirectory,
  createOfferCatalog,
  createPipelineAdapter,
  createPipelineApprovals,
} from '../src/adapters/pipeline.js';
import {
  CONTENT_REVIEW_KIND,
  createContentInsightsReader,
  createContentService,
  createFileMediaStore,
  createKyselyContentUnitOfWork,
  createMediaFetcher,
  createUploadTickets,
  createWorkshopService,
  createWorkshopTickets,
  createZipArchiver,
  createMediaLibraryService,
  createMediaReviewService,
  createIdeaService,
  createWeeklyIdeasService,
  createLearningService,
  createProductionService,
  createProductionHelperService,
  createKyselyHelperKeys,
  timerPause,
  createMediaLinks,
  createChannelResultsService,
  createInstagramPostService,
  createPublishingService,
  createContentReportingFacts,
  type MediaAssetId,
} from '@agency-os/content';
import {
  createBrandFacts,
  createContentFacts,
  createGrowthService,
  createKyselyGrowthUnitOfWork,
  createKyselyInspirationKeyLookup,
  createOwnedData,
  LESSON_APPROVAL_KIND,
} from '@agency-os/growth';
import { createContentMediaAdapter } from '../src/adapters/content-media.js';
import { createContentIdeasAdapter, createCustomerSource } from '../src/adapters/content-ideas.js';
import { createContentWorkshopAdapter } from '../src/adapters/content-workshop.js';
import { createContentProductionAdapter } from '../src/adapters/content-production.js';
import { createContentProductionHelperAdapter } from '../src/adapters/content-production-helpers.js';
import { createContentPublishingAdapter } from '../src/adapters/content-publishing.js';
import { createClientReadAdapter } from '../src/adapters/client-read.js';
import { createContentAdapter, createContentBrandSource } from '../src/adapters/content.js';
import {
  createContentIdeas,
  createLaunchAdapter,
  createLaunchAnalytics,
  createResearchAdapter,
  createResearchSource,
} from '../src/adapters/web.js';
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
  createInsightAdapter,
  createOwnedAudienceSource,
  createPersonaCheck,
  createPersonaLeadSource,
} from '../src/adapters/insight.js';
import {
  createFeedbackAdapter,
  createFeedbackBrandSource,
  createFeedbackKnowledge,
} from '../src/adapters/feedback.js';
import {
  createFeedbackService,
  createKyselyFeedbackUnitOfWork,
  GAP_DOCUMENT_REVIEW_KIND,
} from '@agency-os/feedback';
import {
  createGrowthAdapter,
  createLandingPageSource,
  createTrendSignalCheck,
} from '../src/adapters/growth.js';
import {
  createKyselyMediaUnitOfWork,
  createMediaService,
  MEDIA_PROPOSAL_KIND,
} from '@agency-os/media';
import {
  createMediaAdapter,
  createMediaBrandSource,
  createMediaPerformanceSource,
} from '../src/adapters/media.js';
import {
  APPROVAL_KINDS as LOCAL_SEARCH_APPROVAL_KINDS,
  createKyselyLocalSearchUnitOfWork,
  createLocalSearchService,
  createUnconfiguredGbpConnector,
  type LocalSearchService,
  createLocalSearchReportingFacts,
} from '@agency-os/local-search';
import {
  createLocalSearchAdapter,
  createLocalSearchApprovals,
  createLocalSearchBrandFacts,
  createLocalSearchContentIdeas,
  createLocalSearchFacts,
  createLocalSearchResearch,
} from '../src/adapters/local-search.js';
import {
  createReportingAdapter,
  createReportingAnalytics,
  createReportingBooking,
  createReportingBrands,
  createReportingContent,
  createReportingLocalSearch,
  createReportingPipeline,
} from '../src/adapters/reporting.js';
import { createReportingService, createReportingStore } from '@agency-os/reporting';
import { createPostgresAdapters } from '../src/adapters/postgres.js';
import { createUnconfiguredProvisioning } from '../src/adapters/tenancy.js';
import { PERMISSIONS } from '../src/auth/permissions.js';
import { createJwtVerifier } from '../src/auth/token-verifier.js';
import { buildApp, type ApiServer } from '../src/http/app.js';
import { planDto } from './content-production-fakes.js';
import { AUDIENCE, createTestIssuer, ISSUER, NOW, type TestIssuer } from './tokens.js';

const { adminUrl, appUrl } = inject('postgres');

function bookingCipher() {
  const dataKeys = parseDataKeys(`e2e-1:${generateBookingKey()}`);
  const lookupKey = parseLookupKey(generateBookingKey());
  if (!dataKeys.ok || !lookupKey.ok) throw new Error('booking test keys');
  return createCustomerCipher({
    dataKeys: dataKeys.value,
    activeKeyId: 'e2e-1',
    lookupKey: lookupKey.value,
  });
}
const VAULT = generateVaultKey('e2e-1');
const VAULT_KEY = {
  keyId: VAULT.keyId,
  key: createPublicKey({
    key: Buffer.from(VAULT.publicKey, 'base64'),
    format: 'der',
    type: 'spki',
  }),
};

interface Seeded {
  tenantId: TenantId;
  otherTenantId: TenantId;
  userId: UserId;
  subject: string;
}

async function seed(role: string): Promise<Seeded> {
  const suffix = randomBytes(5).toString('hex');
  const seeded: Seeded = {
    tenantId: uuidV7Generator.next<'TenantId'>(),
    otherTenantId: uuidV7Generator.next<'TenantId'>(),
    userId: uuidV7Generator.next<'UserId'>(),
    subject: `idp|e2e-${suffix}`,
  };
  await withClient(adminUrl, async (client) => {
    await client.query(
      'INSERT INTO core.tenants (id, slug, name) VALUES ($1, $2, $3), ($4, $5, $6)',
      [
        seeded.tenantId,
        `sound-healing-${suffix}`,
        'Sound Healing Studio',
        seeded.otherTenantId,
        `other-${suffix}`,
        'Other Brand',
      ],
    );
    await client.query(
      'INSERT INTO core.users (id, idp_subject, email, display_name) VALUES ($1, $2, $3, $4)',
      [seeded.userId, seeded.subject, `e2e-${suffix}@example.com`, 'E2E User'],
    );
    await client.query(
      'INSERT INTO core.memberships (id, tenant_id, user_id, role) VALUES ($1, $2, $3, $4)',
      [uuidV7Generator.next(), seeded.tenantId, seeded.userId, role],
    );
  });
  return seeded;
}

/** Another member of an existing tenant, with its own sign-in subject. */
async function seedMember(
  tenantId: TenantId,
  role: string,
): Promise<{ readonly userId: UserId; readonly subject: string }> {
  const suffix = randomBytes(5).toString('hex');
  const member = { userId: uuidV7Generator.next<'UserId'>(), subject: `idp|e2e-${suffix}` };
  await withClient(adminUrl, async (client) => {
    await client.query(
      'INSERT INTO core.users (id, idp_subject, email, display_name) VALUES ($1, $2, $3, $4)',
      [member.userId, member.subject, `e2e-${suffix}@example.com`, 'E2E Member'],
    );
    await client.query(
      'INSERT INTO core.memberships (id, tenant_id, user_id, role) VALUES ($1, $2, $3, $4)',
      [uuidV7Generator.next(), tenantId, member.userId, role],
    );
  });
  return member;
}

describe('API end to end (PostgreSQL + RLS)', () => {
  let db: Database;
  let app: ApiServer;
  let issuer: TestIssuer;
  /** The worker's side of Brand Brain (embedding), driven directly here. */
  let brandBrain: BrandBrainService;
  /** The worker's side of Local Search (event-triggered review requests), driven directly here. */
  let localSearch: LocalSearchService;
  const mediaRoot = mkdtempSync(join(tmpdir(), 'api-media-'));
  const mediaLinkKey = new Secret(Buffer.alloc(32, 7).toString('base64'));
  const mediaLinks = createMediaLinks({
    key: mediaLinkKey,
    clock: { now: () => NOW },
  });

  beforeAll(async () => {
    db = createDatabase({
      connectionString: appUrl,
      applicationName: 'api-e2e',
      maxConnections: 4,
      connectionTimeoutMs: 5_000,
      idleTimeoutMs: 1_000,
      statementTimeoutMs: 5_000,
      lockTimeoutMs: 2_000,
      idleInTransactionTimeoutMs: 10_000,
      tls: 'disabled',
    });
    issuer = await createTestIssuer();
    brandBrain = createBrandBrainService({
      uow: createKyselyBrandBrainUnitOfWork(db, uuidV7Generator),
      // The offline embedder keeps this suite hermetic; Voyage itself is tested in agent-runtime.
      embedder: createEmbedder({
        gateway: createLocalHashEmbeddingGateway(),
        model: 'local-hash-v1',
        spend: createLedgerSpendGuard(db, uuidV7Generator, { now: () => NOW }),
        clock: { now: () => NOW },
        ids: uuidV7Generator,
      }),
      ids: uuidV7Generator,
      clock: { now: () => NOW },
    });
    const connections = createConnectionsService({
      store: createConnectionsStore({
        db,
        ids: uuidV7Generator,
        now: () => NOW,
        vaultKey: VAULT_KEY,
      }),
      clock: { now: () => NOW },
    });
    const learning = createLearningService({
      uow: createKyselyContentUnitOfWork({
        db,
        ids: uuidV7Generator,
        clock: { now: () => NOW },
      }),
      brands: createContentBrandSource(brandBrain),
      ids: uuidV7Generator,
      clock: { now: () => NOW },
    });
    const growth = createGrowthService({
      uow: createKyselyGrowthUnitOfWork({ db, ids: uuidV7Generator, clock: { now: () => NOW } }),
      brands: createBrandFacts(brandBrain),
      content: createContentFacts(createContentInsightsReader({ db })),
      owned: createOwnedData(createGrowthDataStore({ db })),
      containsPersonalData: (text) => text.includes('@'),
      inboxRandom: { bytes: (length) => new Uint8Array(randomBytes(length)) },
      inboxKeys: createKyselyInspirationKeyLookup(db),
      linksWaiting: async (ref, actor) => {
        await learning.linksArrived({ ...ref, actor });
      },
      ids: uuidV7Generator,
      clock: { now: () => NOW },
    });
    const fixedClock = { now: () => NOW };
    const insightUow = createKyselyInsightUnitOfWork({
      db,
      ids: uuidV7Generator,
      clock: fixedClock,
    });
    const insightBrands = createInsightBrandFacts(brandBrain);
    const insight = createInsightService({
      uow: insightUow,
      brands: insightBrands,
      ids: uuidV7Generator,
      clock: fixedClock,
    });
    const insightBookingUow = createKyselyBookingUnitOfWork(db, uuidV7Generator);
    const insightReadModels = createInsightReadModels({
      uow: insightUow,
      brands: insightBrands,
      owned: createOwnedAudienceSource({
        analytics: createAudienceDataStore({ db }),
        catalogue: createCatalogueService({
          uow: insightBookingUow,
          ids: uuidV7Generator,
          clock: fixedClock,
        }),
        bookings: createBookingService({
          uow: insightBookingUow,
          ids: uuidV7Generator,
          clock: fixedClock,
          timeZone: BOOKING_TIME_ZONE,
          slotStepMinutes: 15,
        }),
        pipeline: createPipelineService({
          uow: createKyselyPipelineUnitOfWork({
            db,
            ids: uuidV7Generator,
            approvalsIn: createPipelineApprovals({ ids: uuidV7Generator, clock: fixedClock }),
          }),
          brands: createBrandDirectory(brandBrain),
          offers: createOfferCatalog(brandBrain),
          ids: uuidV7Generator,
          clock: fixedClock,
        }),
      }),
      leads: createPersonaLeadSource({
        content: createContentInsightsReader({ db }),
        analytics: createGrowthDataStore({ db }),
      }),
      containsPersonalData: (text) => text.includes('@'),
      clock: fixedClock,
    });
    const contentService = createContentService({
      uow: createKyselyContentUnitOfWork({
        db,
        ids: uuidV7Generator,
        clock: { now: () => NOW },
      }),
      brands: createContentBrandSource(brandBrain),
      trendSignals: createTrendSignalCheck(growth),
      personas: createPersonaCheck(insight),
      ids: uuidV7Generator,
      clock: { now: () => NOW },
    });
    const webDependencies = {
      uow: createKyselyLaunchUnitOfWork({ db, ids: uuidV7Generator, clock: fixedClock }),
      brands: createWebBrandFacts(brandBrain),
      analytics: createLaunchAnalytics({
        seo: createSeoReportStore({ db }),
        daily: createMarketingDailyStore({ db }),
        audience: createAudienceDataStore({ db }),
        rankings: createSearchRankingStore({ db }),
      }),
      research: createResearchSource(insight, 200),
      content: createContentIdeas(contentService),
      keywordPlanner: createUnconfiguredKeywordPlanner(),
      youtube: createUnconfiguredYouTubeSource(),
      ids: uuidV7Generator,
      clock: fixedClock,
    };
    localSearch = createLocalSearchService({
      uow: createKyselyLocalSearchUnitOfWork({
        db,
        ids: uuidV7Generator,
        approvalsIn: createLocalSearchApprovals({ ids: uuidV7Generator, clock: fixedClock }),
      }),
      brands: createLocalSearchBrandFacts(brandBrain),
      research: createLocalSearchResearch(createResearchService(webDependencies)),
      content: createLocalSearchContentIdeas(contentService),
      gbp: createUnconfiguredGbpConnector(),
      ids: uuidV7Generator,
      clock: fixedClock,
    });
    app = await buildApp({
      logger: createLogger({ service: 'api-e2e', level: 'silent', environment: 'test' }),
      version: 'e2e',
      ids: uuidV7Generator,
      tokenVerifier: createJwtVerifier({
        issuer: ISSUER,
        audience: AUDIENCE,
        keys: issuer.keys,
        clock: { now: () => NOW },
      }),
      ...createPostgresAdapters(db),
      // Provisioning has its own end-to-end suite (provisioning-e2e.test.ts).
      provisioning: createUnconfiguredProvisioning(),
      approvals: createApprovalsAdapter(
        createApprovalsService({
          uow: createKyselyApprovalsUnitOfWork(db, uuidV7Generator),
          ids: uuidV7Generator,
          clock: { now: () => NOW },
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
      brandBrain: createBrandBrainAdapter(brandBrain),
      analytics: createAnalyticsAdapter(
        connections,
        createSeoReportsService({ store: createSeoReportStore({ db }) }),
        createMarketingDailyService({ store: createMarketingDailyStore({ db }) }),
        createMetaAdsReportService({ store: createMetaAdsReportStore({ db }) }),
        {
          weekly: createWeeklyReportService({
            store: createWeeklyReportStore({ db }),
            clock: { now: () => NOW },
          }),
          anomalies: createAnomalyService({
            store: createAnomalyStore({ db, ids: uuidV7Generator }),
            clock: { now: () => NOW },
          }),
        },
      ),
      onboarding: createOnboardingAdapter(
        createOnboardingService({
          store: createRequirementStatusStore({ db, ids: uuidV7Generator, now: () => NOW }),
          brandFacts: createBrandBrainFacts(brandBrain),
          connectionFacts: createAnalyticsFacts(connections),
          researchFacts: createResearchFacts(createResearchProgramService(webDependencies)),
          localSearchFacts: createLocalSearchFacts(localSearch),
        }),
      ),
      booking: (() => {
        const uow = createKyselyBookingUnitOfWork(db, uuidV7Generator);
        const clock = { now: () => NOW };
        return createBookingAdapter({
          catalogue: createCatalogueService({ uow, ids: uuidV7Generator, clock }),
          bookings: createBookingService({
            uow,
            ids: uuidV7Generator,
            clock,
            timeZone: BOOKING_TIME_ZONE,
            slotStepMinutes: 15,
          }),
          customers: createCustomerService({
            uow,
            cipher: bookingCipher(),
            ids: uuidV7Generator,
            clock,
          }),
        });
      })(),
      pipeline: createPipelineAdapter(
        createPipelineService({
          uow: createKyselyPipelineUnitOfWork({
            db,
            ids: uuidV7Generator,
            approvalsIn: createPipelineApprovals({
              ids: uuidV7Generator,
              clock: { now: () => NOW },
            }),
          }),
          brands: createBrandDirectory(brandBrain),
          offers: createOfferCatalog(brandBrain),
          ids: uuidV7Generator,
          clock: { now: () => NOW },
        }),
      ),
      content: createContentAdapter(contentService, createLandingPageSource(growth)),
      contentMedia: createContentMediaAdapter(
        createMediaLibraryService({
          uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: fixedClock }),
          brands: createContentBrandSource(brandBrain),
          store: createFileMediaStore(mediaRoot),
          fetcher: createMediaFetcher(),
          archiver: createZipArchiver(),
          ids: uuidV7Generator,
          clock: fixedClock,
          quotaBytes: 1_000_000,
        }),
        createMediaReviewService({
          uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: fixedClock }),
          ids: uuidV7Generator,
          clock: fixedClock,
        }),
        {
          tickets: createUploadTickets({ key: mediaLinkKey, clock: { now: () => NOW } }),
          publicUrl: new URL('https://api.example.com'),
        },
      ),
      contentWorkshop: createContentWorkshopAdapter({
        service: createWorkshopService({
          uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: fixedClock }),
          brands: createContentBrandSource(brandBrain),
          store: createFileMediaStore(mediaRoot),
          archiver: createZipArchiver(),
          house: [],
          ids: uuidV7Generator,
          clock: fixedClock,
          quotaBytes: 1_000_000,
        }),
        tickets: createWorkshopTickets({ key: mediaLinkKey, clock: { now: () => NOW } }),
        publicUrl: new URL('https://api.example.com'),
      }),
      contentProduction: createContentProductionAdapter(
        createProductionService({
          uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: fixedClock }),
          brands: createContentBrandSource(brandBrain),
          ids: uuidV7Generator,
          clock: fixedClock,
        }),
        learning,
      ),
      contentProductionHelpers: createContentProductionHelperAdapter(
        createProductionHelperService({
          uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: fixedClock }),
          keys: createKyselyHelperKeys(db),
          ids: uuidV7Generator,
          clock: fixedClock,
          random: { bytes: (length) => new Uint8Array(randomBytes(length)) },
          pause: timerPause,
        }),
      ),
      // Short, so a held question is answered within the test.
      productionHelperWait: { holdMs: 3_000, intervalMs: 50 },
      contentIdeas: createContentIdeasAdapter(
        createIdeaService({
          uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: fixedClock }),
          brands: createContentBrandSource(brandBrain),
          customers: createCustomerSource(insight, brandBrain),
          ids: uuidV7Generator,
          clock: fixedClock,
        }),
        createWeeklyIdeasService({
          uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: fixedClock }),
          brands: createContentBrandSource(brandBrain),
          clock: fixedClock,
        }),
      ),
      contentPublishing: createContentPublishingAdapter(
        createPublishingService({
          uow: createKyselyContentUnitOfWork({
            db,
            ids: uuidV7Generator,
            clock: fixedClock,
            vaultKey: VAULT_KEY,
          }),
          brands: createContentBrandSource(brandBrain),
          directory: {
            pages: () =>
              Promise.resolve(
                ok([
                  {
                    id: '100',
                    name: 'เพจจริง',
                    token: new Secret('page-token-of-100'),
                    instagram: null,
                  },
                ]),
              ),
          },
          ids: uuidV7Generator,
          clock: fixedClock,
        }),
        createChannelResultsService({
          uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: fixedClock }),
          brands: createContentBrandSource(brandBrain),
          clock: fixedClock,
        }),
        createInstagramPostService({
          uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: fixedClock }),
          brands: createContentBrandSource(brandBrain),
          ids: uuidV7Generator,
          clock: fixedClock,
        }),
        { links: mediaLinks, store: createFileMediaStore(mediaRoot) },
      ),
      clientRead: createClientReadAdapter(
        createClientReadService({
          ...webDependencies,
          uow: createKyselyClientReadUnitOfWork({ db, ids: uuidV7Generator }),
        }),
      ),
      launch: createLaunchAdapter(createLaunchService(webDependencies)),
      localSearch: createLocalSearchAdapter(localSearch),
      reporting: createReportingAdapter(
        createReportingService({
          store: createReportingStore({ db, ids: uuidV7Generator, clock: { now: () => NOW } }),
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
          clock: { now: () => NOW },
        }),
      ),
      research: createResearchAdapter(
        createResearchProgramService(webDependencies),
        createResearchService(webDependencies),
      ),
      feedback: createFeedbackAdapter(
        createFeedbackService({
          uow: createKyselyFeedbackUnitOfWork({
            db,
            ids: uuidV7Generator,
            clock: { now: () => NOW },
            knowledgeIn: createFeedbackKnowledge({
              ids: uuidV7Generator,
              clock: { now: () => NOW },
              embedder: createEmbedder({
                gateway: createLocalHashEmbeddingGateway(),
                model: 'local-hash-v1',
                spend: createLedgerSpendGuard(db, uuidV7Generator, { now: () => NOW }),
                clock: { now: () => NOW },
                ids: uuidV7Generator,
              }),
            }),
          }),
          brands: createFeedbackBrandSource(brandBrain),
          ids: uuidV7Generator,
          clock: { now: () => NOW },
        }),
      ),
      growth: createGrowthAdapter(growth, learning),
      insight: createInsightAdapter(insight, insightReadModels),
      media: createMediaAdapter(
        createMediaService({
          uow: createKyselyMediaUnitOfWork({
            db,
            ids: uuidV7Generator,
            clock: { now: () => NOW },
          }),
          brands: createMediaBrandSource(brandBrain),
          performance: createMediaPerformanceSource(
            createMetaAdsReportService({ store: createMetaAdsReportStore({ db }) }),
          ),
          ids: uuidV7Generator,
          clock: { now: () => NOW },
        }),
      ),
      rateLimit: { max: 1_000, timeWindowMs: 60_000 },
      trustProxy: false,
    });
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    rmSync(mediaRoot, { recursive: true, force: true });
  });

  const get = async (url: string, subject: string) =>
    app.inject({
      method: 'GET',
      url,
      headers: { authorization: `Bearer ${await issuer.sign({ sub: subject })}` },
    });

  it('is ready when the database is reachable', async () => {
    expect((await app.inject({ method: 'GET', url: '/health/ready' })).statusCode).toBe(200);
  });

  it('resolves the signed-in user and lists only their tenants', async () => {
    const seeded = await seed('client_admin');
    const response = await get('/v1/me', seeded.subject);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      userId: seeded.userId,
      platformOperator: false,
      memberships: [
        {
          tenantId: seeded.tenantId,
          tenantName: 'Sound Healing Studio',
          role: 'client_admin',
          // The client's admin holds every permission but the agency's side of content (drafts,
          // writing, the team's review: ADR 0055), the client read (ADR 0079), insight.write,
          // web.launch.manage and
          // research writes: the agency researches, proposes personas and runs the launch; the
          // client confirms personas and reads the research; budget.read is the agency's own AI spend
          // (permissions.ts, ADR 0035, 0044, 0047, 0048).
          permissions: PERMISSIONS.filter(
            (permission) =>
              ![
                'content.draft.read',
                'content.write',
                'content.review',
                'insight.write',
                'web.launch.manage',
                'web.client_read.read',
                'web.client_read.write',
                'research.write',
                'research.manage',
                'budget.read',
              ].includes(permission),
          ),
        },
      ],
    });
  });

  it('serves a member their tenant and hides every other tenant', async () => {
    const seeded = await seed('client_viewer');
    const own = await get(`/v1/tenants/${seeded.tenantId}`, seeded.subject);
    expect(own.statusCode).toBe(200);
    expect(own.json()).toMatchObject({
      id: seeded.tenantId,
      name: 'Sound Healing Studio',
      status: 'active',
    });

    const other = await get(`/v1/tenants/${seeded.otherTenantId}`, seeded.subject);
    expect(other.statusCode).toBe(404);
  });

  it('verifies the tenant audit chain for a role with audit.verify', async () => {
    const seeded = await seed('client_admin');
    for (const action of ['booking.requested', 'booking.confirmed']) {
      await withAccessScope(db, { tenantId: seeded.tenantId }, (trx) =>
        appendAuditEvent(
          trx,
          {
            tenantId: seeded.tenantId,
            occurredAt: new Date('2026-12-01T00:00:00.000Z'),
            actor: { type: 'agent', id: 'conversation-agent' },
            action,
          },
          uuidV7Generator,
        ),
      );
    }
    const response = await get(`/v1/tenants/${seeded.tenantId}/audit/verification`, seeded.subject);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ verified: true, lastVerifiedSeq: '2' });
  });

  it('reports a broken chain with the failing sequence', async () => {
    const seeded = await seed('agency_owner');
    await withAccessScope(db, { tenantId: seeded.tenantId }, (trx) =>
      appendAuditEvent(
        trx,
        {
          tenantId: seeded.tenantId,
          occurredAt: new Date(0),
          actor: { type: 'system', id: 's' },
          action: 'tenant.created',
        },
        uuidV7Generator,
      ),
    );
    await withClient(adminUrl, async (client) => {
      await client.query('BEGIN');
      await client.query(
        'ALTER TABLE core.audit_events DISABLE TRIGGER audit_events_forbid_update_delete',
      );
      await client.query(
        `UPDATE core.audit_events SET action = 'tenant.deleted' WHERE tenant_id = $1`,
        [seeded.tenantId],
      );
      await client.query(
        'ALTER TABLE core.audit_events ENABLE TRIGGER audit_events_forbid_update_delete',
      );
      await client.query('COMMIT');
    });
    const response = await get(`/v1/tenants/${seeded.tenantId}/audit/verification`, seeded.subject);
    expect(response.json()).toEqual({
      verified: false,
      lastVerifiedSeq: '0',
      brokenAtSeq: '1',
      reason: 'hash_mismatch',
    });
  });

  it('rejects a valid token whose user does not exist in the directory', async () => {
    expect((await get('/v1/me', 'idp|nobody')).statusCode).toBe(401);
  });

  it('rejects a disabled user', async () => {
    const seeded = await seed('ops');
    await withClient(adminUrl, (client) =>
      client.query("UPDATE core.users SET status = 'disabled' WHERE id = $1", [seeded.userId]),
    );
    expect((await get('/v1/me', seeded.subject)).statusCode).toBe(401);
  });

  it('runs an approval from agent request to human decision, with audit and outbox', async () => {
    const seeded = await seed('client_approver');
    const service = createApprovalsService({
      uow: createKyselyApprovalsUnitOfWork(db, uuidV7Generator),
      ids: uuidV7Generator,
      clock: { now: () => NOW },
    });
    const opened = await service.request({
      tenantId: seeded.tenantId,
      kind: 'content.publish',
      subject: { type: 'content_item', id: 'post-1' },
      requestedBy: { type: 'agent', id: 'content-agent' },
      payload: { caption: 'Sound bath' },
    });
    const approvalId = opened.ok ? opened.value.id : '';

    const queue = await get(`/v1/tenants/${seeded.tenantId}/approvals`, seeded.subject);
    expect(queue.json<{ items: { id: string }[] }>().items.map((item) => item.id)).toEqual([
      approvalId,
    ]);

    const decided = await app.inject({
      method: 'POST',
      url: `/v1/tenants/${seeded.tenantId}/approvals/${approvalId}/decision`,
      headers: { authorization: `Bearer ${await issuer.sign({ sub: seeded.subject })}` },
      payload: { decision: 'approve' },
    });
    expect(decided.statusCode).toBe(200);
    expect(decided.json()).toMatchObject({ status: 'approved', decision: { by: seeded.userId } });

    const rows = await withClient(adminUrl, async (client) => ({
      audit: (
        await client.query<{ action: string; actor_id: string }>(
          'SELECT action, actor_id FROM core.audit_events WHERE tenant_id = $1 ORDER BY seq',
          [seeded.tenantId],
        )
      ).rows,
      outbox: (
        await client.query<{ event_type: string }>(
          'SELECT event_type FROM core.outbox_events WHERE tenant_id = $1 ORDER BY created_at, id',
          [seeded.tenantId],
        )
      ).rows.map((row) => row.event_type),
    }));
    expect(rows.audit).toEqual([
      { action: 'approval.requested', actor_id: 'content-agent' },
      { action: 'approval.approved', actor_id: seeded.userId },
    ]);
    expect(rows.outbox).toEqual(['approval.requested', 'approval.decided']);

    const emptied = await get(`/v1/tenants/${seeded.tenantId}/approvals`, seeded.subject);
    expect(emptied.json()).toEqual({ items: [] });
  });

  it('never shows or decides another tenant’s approvals', async () => {
    const [mine, theirs] = await Promise.all([seed('client_admin'), seed('client_admin')]);
    const service = createApprovalsService({
      uow: createKyselyApprovalsUnitOfWork(db, uuidV7Generator),
      ids: uuidV7Generator,
      clock: { now: () => NOW },
    });
    const opened = await service.request({
      tenantId: theirs.tenantId,
      kind: 'content.publish',
      subject: { type: 'content_item', id: 'secret-post' },
      requestedBy: { type: 'agent', id: 'content-agent' },
    });
    const theirApproval = opened.ok ? opened.value.id : '';

    const queue = await get(`/v1/tenants/${mine.tenantId}/approvals`, mine.subject);
    expect(queue.json()).toEqual({ items: [] });

    const attempt = await app.inject({
      method: 'POST',
      url: `/v1/tenants/${mine.tenantId}/approvals/${theirApproval}/decision`,
      headers: { authorization: `Bearer ${await issuer.sign({ sub: mine.subject })}` },
      payload: { decision: 'approve' },
    });
    expect(attempt.statusCode).toBe(404);
  });

  describe('Brand Brain', () => {
    const call = async (
      subject: string,
      method: 'GET' | 'POST' | 'DELETE' | 'PATCH' | 'PUT',
      url: string,
      payload?: Record<string, unknown>,
    ) =>
      app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${await issuer.sign({ sub: subject })}` },
        ...(payload !== undefined && { payload }),
      });

    const withBudget = async (tenantId: TenantId) => {
      await withClient(adminUrl, (client) =>
        client.query(
          `INSERT INTO core.tenant_budgets (tenant_id, monthly_cap_micros, currency) VALUES ($1, 5000000, 'USD')`,
          [tenantId],
        ),
      );
    };

    it('runs brand → document → search → profile approval → erasure against the real schema', async () => {
      const seeded = await seed('client_admin');
      await withBudget(seeded.tenantId);
      const base = `/v1/tenants/${seeded.tenantId}/brands`;

      const created = await call(seeded.subject, 'POST', base, { name: 'Sonora Sound Studio' });
      expect(created.statusCode).toBe(201);
      const brandId = created.json<{ id: string }>().id;

      const document = {
        kind: 'service_doc',
        title: 'Private Session ที่บ้าน',
        text: 'session ส่วนตัว 90 นาที ที่บ้านของคุณ ราคา 3,500 บาท นนทบุรีเพิ่มค่าเดินทาง 500 บาท',
      };
      const added = await call(seeded.subject, 'POST', `${base}/${brandId}/documents`, document);
      expect(added.statusCode).toBe(201);
      expect(added.json()).toMatchObject({ status: 'pending', chunkCount: 1 });
      const documentId = added.json<{ id: string }>().id;
      const again = await call(seeded.subject, 'POST', `${base}/${brandId}/documents`, document);
      expect(again.statusCode).toBe(200);
      expect(again.json<{ id: string }>().id).toBe(documentId);

      // What the worker does when it receives brand_document.added.
      const embedded = await brandBrain.embedDocument({
        tenantId: seeded.tenantId,
        documentId: documentId as BrandDocumentId,
      });
      expect(embedded.ok && embedded.value).toBe('embedded');

      const listed = await call(seeded.subject, 'GET', `${base}/${brandId}/documents`);
      expect(listed.json()).toMatchObject({
        items: [{ id: documentId, status: 'embedded', embeddingModel: 'local-hash-v1' }],
      });

      const text = await call(
        seeded.subject,
        'GET',
        `${base}/${brandId}/documents/${documentId}/text?maxChunks=5`,
      );
      expect(text.statusCode).toBe(200);
      expect(text.json()).toEqual({
        documentId,
        kind: 'service_doc',
        title: 'Private Session ที่บ้าน',
        totalChunks: 1,
        chunks: [{ ordinal: 0, content: document.text }],
      });

      const search = await call(seeded.subject, 'POST', `${base}/${brandId}/search`, {
        query: 'session ที่บ้านราคาเท่าไหร่',
      });
      expect(search.statusCode).toBe(200);
      expect(search.json()).toMatchObject({ hits: [{ documentId, documentKind: 'service_doc' }] });

      const profile = {
        identity: { name: 'Sonora', positioning: 'Sound baths at home in Bangkok.' },
        voice: {
          traits: ['อบอุ่น'],
          formality: 'friendly',
          preferredTerms: [],
          avoidTerms: ['รักษา'],
          languages: ['th'],
        },
        offers: [],
        audiences: [],
        serviceAreas: ['กรุงเทพมหานคร', 'นนทบุรี'],
        guardrails: { prohibitedClaims: ['รักษาโรค'], requiredDisclaimers: [] },
      };
      const draft = await call(seeded.subject, 'POST', `${base}/${brandId}/profiles`, { profile });
      expect(draft.statusCode).toBe(201);
      expect(draft.json()).toMatchObject({ version: 1, status: 'draft' });
      expect(
        (await call(seeded.subject, 'GET', `${base}/${brandId}/profiles/approved`)).statusCode,
      ).toBe(404);
      const approved = await call(seeded.subject, 'POST', `${base}/${brandId}/profiles/1/approval`);
      expect(approved.json()).toMatchObject({
        version: 1,
        status: 'approved',
        approval: { by: seeded.userId },
      });
      const current = await call(seeded.subject, 'GET', `${base}/${brandId}/profiles/approved`);
      expect(current.json()).toMatchObject({ version: 1, profile });

      const erased = await call(
        seeded.subject,
        'DELETE',
        `${base}/${brandId}/documents/${documentId}?reason=data_subject_request`,
      );
      expect(erased.statusCode).toBe(204);
      const afterErasure = await call(seeded.subject, 'POST', `${base}/${brandId}/search`, {
        query: 'session ที่บ้านราคาเท่าไหร่',
      });
      expect(afterErasure.json()).toEqual({ hits: [] });
      const textAfterErasure = await call(
        seeded.subject,
        'GET',
        `${base}/${brandId}/documents/${documentId}/text`,
      );
      expect(textAfterErasure.statusCode).toBe(404);

      const actions = await withClient(adminUrl, async (client) => {
        const result = await client.query<{ action: string; actor_id: string }>(
          'SELECT action, actor_id FROM core.audit_events WHERE tenant_id = $1 ORDER BY seq',
          [seeded.tenantId],
        );
        return result.rows;
      });
      expect(actions.map((row) => row.action)).toEqual([
        'brand.created',
        'brand_document.added',
        'brand_document.embedded',
        'brand_document.text_read',
        'brand_profile.drafted',
        'brand_profile.approved',
        'brand_document.erased',
      ]);
      expect(actions.find((row) => row.action === 'brand_document.erased')?.actor_id).toBe(
        seeded.userId,
      );
    });

    it('runs an AI profile extraction from request to a draft a human approves', async () => {
      const seeded = await seed('client_admin');
      const base = `/v1/tenants/${seeded.tenantId}/brands`;
      const created = await call(seeded.subject, 'POST', base, { name: 'Hush Sound Studio' });
      const brandId = created.json<{ id: string }>().id;
      await call(seeded.subject, 'POST', `${base}/${brandId}/documents`, {
        kind: 'service_doc',
        title: 'Private Session',
        text: 'session ส่วนตัว 90 นาที ราคา 3,800 บาท',
      });

      const requested = await call(
        seeded.subject,
        'POST',
        `${base}/${brandId}/profile-extractions`,
      );
      expect(requested.statusCode).toBe(202);
      const extractionId = requested.json<{ id: string }>().id;
      const repeated = await call(seeded.subject, 'POST', `${base}/${brandId}/profile-extractions`);
      expect(repeated.statusCode).toBe(200);
      expect(repeated.json<{ id: string }>().id).toBe(extractionId);

      // What the worker does when it receives brand_profile.extraction_requested, with a
      // scripted extractor in place of the model.
      const profile: BrandProfile = {
        identity: { name: 'Hush Sound Studio', positioning: 'Sound baths at home in Bangkok.' },
        voice: {
          traits: ['สงบ'],
          formality: 'friendly',
          preferredTerms: [],
          avoidTerms: [],
          languages: ['th'],
        },
        offers: [
          {
            name: 'Private Session',
            audience: 'b2c',
            description: '90 นาที',
            price: { amountMinor: 380_000, currency: 'THB', unit: 'session' },
          },
        ],
        audiences: [],
        serviceAreas: ['กรุงเทพมหานคร'],
        guardrails: { prohibitedClaims: ['รักษาโรค'], requiredDisclaimers: [] },
      };
      const runner = createProfileExtractionRunner({
        uow: createKyselyBrandBrainUnitOfWork(db, uuidV7Generator),
        extractor: {
          extract: (request) => {
            expect(request.documents[0]?.text).toBe('session ส่วนตัว 90 นาที ราคา 3,800 บาท');
            return Promise.resolve(
              ok({ profile, callId: 'call-1', model: 'claude-opus-5-5', costMicros: 1n }),
            );
          },
        },
        ids: uuidV7Generator,
        clock: { now: () => NOW },
      });
      const outcome = await runner.run({
        tenantId: seeded.tenantId,
        extractionId: extractionId as ProfileExtractionId,
      });
      expect(outcome).toEqual(ok('succeeded'));

      const status = await call(
        seeded.subject,
        'GET',
        `${base}/${brandId}/profile-extractions/${extractionId}`,
      );
      expect(status.json()).toMatchObject({ status: 'succeeded', profileVersion: 1 });
      const draft = await call(seeded.subject, 'GET', `${base}/${brandId}/profiles/1`);
      expect(draft.json()).toMatchObject({
        status: 'draft',
        createdBy: { type: 'agent', id: 'brand_brain.profile_extract' },
        profile,
      });
      const approved = await call(seeded.subject, 'POST', `${base}/${brandId}/profiles/1/approval`);
      expect(approved.json()).toMatchObject({
        status: 'approved',
        approval: { by: seeded.userId },
      });
    });

    it("never reaches another tenant's brand, even with its id", async () => {
      const owner = await seed('client_admin');
      const outsider = await seed('client_admin');
      const created = await call(owner.subject, 'POST', `/v1/tenants/${owner.tenantId}/brands`, {
        name: 'Private Brand',
      });
      const brandId = created.json<{ id: string }>().id;

      // Through the outsider's own tenant: RLS hides the row.
      const viaOwnTenant = await call(
        outsider.subject,
        'GET',
        `/v1/tenants/${outsider.tenantId}/brands/${brandId}`,
      );
      expect(viaOwnTenant.statusCode).toBe(404);
      // Through the owner's tenant: not a member, so the tenant itself is hidden.
      const viaOwnerTenant = await call(
        outsider.subject,
        'GET',
        `/v1/tenants/${owner.tenantId}/brands/${brandId}`,
      );
      expect(viaOwnerTenant.statusCode).toBe(404);
      const list = await call(outsider.subject, 'GET', `/v1/tenants/${outsider.tenantId}/brands`);
      expect(list.json()).toEqual({ items: [] });
    });

    it('lets a viewer read but not write, approve or erase', async () => {
      const viewer = await seed('client_viewer');
      const base = `/v1/tenants/${viewer.tenantId}/brands`;
      expect((await call(viewer.subject, 'GET', base)).statusCode).toBe(200);
      expect((await call(viewer.subject, 'POST', base, { name: 'Nope' })).statusCode).toBe(403);
    });

    it('connects a Meta ad account, sealing its token in the vault and never returning it', async () => {
      const owner = await seed('agency_owner');
      const ownerBase = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', ownerBase, { name: 'Ads Brand' })).json<{
        id: string;
      }>().id;
      const connections = `${ownerBase}/${brandId}/connections`;
      const accessToken = `EAAGe2e${'k'.repeat(80)}`;

      const withoutToken = await call(owner.subject, 'POST', connections, {
        provider: 'meta_ads',
        externalAccount: '1234567890',
      });
      expect(withoutToken.statusCode).toBe(400);

      const created = await call(owner.subject, 'POST', connections, {
        provider: 'meta_ads',
        externalAccount: '1234567890',
        accessToken,
      });
      expect(created.statusCode).toBe(201);
      expect(created.body).not.toContain(accessToken);
      expect(created.json()).toMatchObject({
        provider: 'meta_ads',
        externalAccount: 'act_1234567890',
      });
      const listed = await call(owner.subject, 'GET', connections);
      expect(listed.body).not.toContain(accessToken);

      const stored = await withClient(adminUrl, (client) =>
        client.query<{ key_id: string; sealed: boolean }>(
          `SELECT v.key_id, position($2::bytea IN v.ciphertext) = 0 AS sealed
             FROM analytics.connections c JOIN vault.credentials v ON v.id = c.credential_id
            WHERE c.tenant_id = $1`,
          [owner.tenantId, Buffer.from(accessToken)],
        ),
      );
      expect(stored.rows).toEqual([{ key_id: 'e2e-1', sealed: true }]);

      // The synced campaigns read back through the report, in the owner's tenant only.
      const connectionId = created.json<{ id: string }>().id;
      await withClient(adminUrl, (client) =>
        client.query(
          `INSERT INTO analytics.meta_ads_daily
             (tenant_id, connection_id, date, campaign_id, campaign_name, impressions, clicks,
              spend_minor, currency, leads, purchases, purchase_value_minor, sync_run_id)
           VALUES ($1, $2, '2026-11-02', '22', 'Workshops', 900, 30, 80000, 'THB', 2, 0, 0, $3),
                  ($1, $2, '2026-11-01', '11', 'Home sessions', 1200, 40, 125050, 'THB', 3, 1, 450000, $3),
                  ($1, $2, '2026-12-01', '11', 'Home sessions', 1, 1, 1, 'THB', 0, 0, 0, $3)`,
          [owner.tenantId, connectionId, uuidV7Generator.next()],
        ),
      );
      const report = `${ownerBase}/${brandId}/reports/meta-ads-daily?from=2026-11-01&to=2026-11-30`;
      const daily = await call(owner.subject, 'GET', report);
      expect(daily.statusCode).toBe(200);
      expect(daily.json()).toEqual({
        items: [
          {
            date: '2026-11-01',
            adAccount: 'act_1234567890',
            campaignId: '11',
            campaignName: 'Home sessions',
            impressions: 1200,
            clicks: 40,
            spendMinor: 125050,
            currency: 'THB',
            leads: 3,
            purchases: 1,
            purchaseValueMinor: 450000,
          },
          expect.objectContaining({ date: '2026-11-02', campaignId: '22', spendMinor: 80000 }),
        ],
      });
      const tooLong = await call(
        owner.subject,
        'GET',
        `${ownerBase}/${brandId}/reports/meta-ads-daily?from=2025-11-01&to=2026-11-30`,
      );
      expect(tooLong.statusCode).toBe(400);
      const outsider = await seed('agency_owner');
      expect((await call(outsider.subject, 'GET', report)).statusCode).toBe(404);
      const viaOwnTenant = await call(
        outsider.subject,
        'GET',
        `/v1/tenants/${outsider.tenantId}/brands/${brandId}/reports/meta-ads-daily?from=2026-11-01&to=2026-11-30`,
      );
      expect(viaOwnTenant.json()).toEqual({ items: [] });
    });

    it('serves the weekly summary and the anomalies, and audits an acknowledgement', async () => {
      const owner = await seed('agency_owner');
      const ownerBase = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (
        await call(owner.subject, 'POST', ownerBase, { name: 'Report Brand' })
      ).json<{
        id: string;
      }>().id;
      const brand = `${ownerBase}/${brandId}`;
      const connectionId = (
        await call(owner.subject, 'POST', `${brand}/connections`, {
          provider: 'ga4',
          externalAccount: '987654321',
        })
      ).json<{ id: string }>().id;
      await withClient(adminUrl, async (client) => {
        await client.query(
          `INSERT INTO analytics.ga4_daily
             (tenant_id, connection_id, date, channel_group, source, medium, campaign, landing_page,
              device, sessions, total_users, new_users, engaged_sessions, key_events, revenue_minor,
              currency, sync_run_id)
           VALUES ($1, $2, '2026-11-24', 'Organic Search', 'google', 'organic', '(not set)', '/', 'mobile', 150, 1, 1, 0, 3, 450000, 'THB', $3),
                  ($1, $2, '2026-11-17', 'Organic Search', 'google', 'organic', '(not set)', '/', 'mobile', 100, 1, 1, 0, 1, 0, 'THB', $3)`,
          [owner.tenantId, connectionId, uuidV7Generator.next()],
        );
        await client.query(
          "UPDATE analytics.connections SET synced_through = '2026-11-29' WHERE id = $1",
          [connectionId],
        );
      });

      // NOW is Tuesday 2026-12-01 in Bangkok: the default week is Nov 23–29.
      const weekly = await call(owner.subject, 'GET', `${brand}/reports/weekly`);
      expect(weekly.statusCode).toBe(200);
      const summary = weekly.json<{
        week: unknown;
        complete: boolean;
        metrics: { metric: string }[];
        channels: unknown[];
        freshness: unknown[];
      }>();
      expect(summary).toMatchObject({
        week: { start: '2026-11-23', end: '2026-11-29' },
        complete: true,
        channels: [
          {
            channel: 'Organic Search',
            currency: 'THB',
            sessions: { thisWeek: 150, lastWeek: 100, changePct: 50 },
          },
        ],
        freshness: [{ provider: 'ga4', account: 'properties/987654321', lagging: false }],
      });
      expect(summary.metrics.find((metric) => metric.metric === 'revenue')).toEqual({
        metric: 'revenue',
        currency: 'THB',
        thisWeek: 450000,
        lastWeek: 0,
        fourWeekAverage: 0,
      });
      expect(
        (await call(owner.subject, 'GET', `${brand}/reports/weekly?weekStart=2026-11-24`))
          .statusCode,
      ).toBe(400);

      const [anomalyId] = await createAnomalyStore({ db, ids: uuidV7Generator }).recordAnomalies(
        owner.tenantId,
        [
          {
            brandId: brandId as BrandId,
            metric: 'sessions',
            date: '2026-11-24' as LocalDate,
            value: 150,
            expected: 20,
            deviationPct: 650,
            zScore: 130,
            baselineSize: 8,
            direction: 'up',
            severity: 'critical',
            currency: null,
          },
        ],
        { workflowId: 'e2e-scan', detectedAt: NOW },
      );
      const open = await call(owner.subject, 'GET', `${brand}/anomalies?status=open`);
      expect(open.json()).toEqual({
        items: [
          {
            id: anomalyId,
            brandId,
            metric: 'sessions',
            date: '2026-11-24',
            value: 150,
            expected: 20,
            deviationPct: 650,
            zScore: 130,
            baselineSize: 8,
            direction: 'up',
            severity: 'critical',
            status: 'open',
            detectedAt: NOW.toISOString(),
          },
        ],
      });

      const viewer = await seed('client_viewer');
      const viewerAck = await call(
        viewer.subject,
        'POST',
        `/v1/tenants/${viewer.tenantId}/brands/${brandId}/anomalies/${String(anomalyId)}/acknowledge`,
      );
      expect(viewerAck.statusCode).toBe(403);
      const outsider = await seed('agency_owner');
      const crossTenant = await call(
        outsider.subject,
        'POST',
        `/v1/tenants/${outsider.tenantId}/brands/${brandId}/anomalies/${String(anomalyId)}/acknowledge`,
      );
      expect(crossTenant.statusCode).toBe(404);

      const acknowledged = await call(
        owner.subject,
        'POST',
        `${brand}/anomalies/${String(anomalyId)}/acknowledge`,
      );
      expect(acknowledged.statusCode).toBe(200);
      expect(acknowledged.json()).toMatchObject({
        status: 'acknowledged',
        acknowledgedBy: owner.userId,
        acknowledgedAt: NOW.toISOString(),
      });
      const afterwards = await call(owner.subject, 'GET', `${brand}/anomalies?status=open`);
      expect(afterwards.json()).toEqual({ items: [] });
      const audited = await withClient(adminUrl, (client) =>
        client.query<{ action: string; target_id: string }>(
          "SELECT action, target_id FROM core.audit_events WHERE tenant_id = $1 AND action = 'analytics.anomaly_acknowledged'",
          [owner.tenantId],
        ),
      );
      expect(audited.rows).toEqual([
        { action: 'analytics.anomaly_acknowledged', target_id: anomalyId },
      ]);
    });

    it('connects a Search Console property, pauses and resumes it, with RLS and audit', async () => {
      const seeded = await seed('performance');
      const base = `/v1/tenants/${seeded.tenantId}/brands`;
      const brand = await call(seeded.subject, 'POST', base, { name: 'Data Brand' });
      expect(brand.statusCode).toBe(403);
      const owner = await seed('agency_owner');
      const ownerBase = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', ownerBase, { name: 'Data Brand' })).json<{
        id: string;
      }>().id;
      const connections = `${ownerBase}/${brandId}/connections`;

      const added = await call(owner.subject, 'POST', connections, {
        provider: 'search_console',
        externalAccount: 'example.com',
      });
      expect(added.statusCode).toBe(400);

      const created = await call(owner.subject, 'POST', connections, {
        provider: 'search_console',
        externalAccount: 'sc-domain:Example.com',
      });
      expect(created.statusCode).toBe(201);
      const connection = created.json<{
        id: string;
        externalAccount: string;
        status: string;
        historyStart: string;
      }>();
      expect(connection).toMatchObject({
        externalAccount: 'sc-domain:example.com',
        status: 'active',
      });
      expect(connection.historyStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      const duplicate = await call(owner.subject, 'POST', connections, {
        provider: 'search_console',
        externalAccount: 'sc-domain:example.com',
      });
      expect(duplicate.statusCode).toBe(409);

      const paused = await call(owner.subject, 'POST', `${connections}/${connection.id}/status`, {
        status: 'paused',
      });
      expect(paused.json()).toMatchObject({ status: 'paused' });
      const listed = await call(owner.subject, 'GET', connections);
      expect(listed.json<{ items: { status: string }[] }>().items).toEqual([
        expect.objectContaining({ status: 'paused' }),
      ]);

      // Another tenant cannot see or change it, even with both ids (404: tenants stay hidden).
      const outsider = await seed('agency_owner');
      expect(
        (
          await call(
            outsider.subject,
            'GET',
            `/v1/tenants/${owner.tenantId}/brands/${brandId}/connections`,
          )
        ).statusCode,
      ).toBe(404);
      const crossTenant = await call(
        outsider.subject,
        'POST',
        `/v1/tenants/${outsider.tenantId}/brands/${brandId}/connections/${connection.id}/status`,
        { status: 'active' },
      );
      expect(crossTenant.statusCode).toBe(404);

      const audited = await withClient(adminUrl, (client) =>
        client.query(
          "SELECT action FROM core.audit_events WHERE tenant_id = $1 AND action LIKE 'analytics.%' ORDER BY seq",
          [owner.tenantId],
        ),
      );
      expect(audited.rows.map((row: { action: string }) => row.action)).toEqual([
        'analytics.connection_created',
        'analytics.connection_status_changed',
      ]);

      // The SEO page-two report reads the synced facts in the tenant's scope.
      await withClient(adminUrl, async (client) => {
        await client.query(
          `INSERT INTO analytics.search_console_daily
             (tenant_id, connection_id, date, page, query, country, device, clicks, impressions, position, sync_run_id)
           VALUES ($1, $2, '2026-11-20', 'https://example.com/a', 'page two term', 'tha', 'MOBILE', 1, 300, 13.5, $3),
                  ($1, $2, '2026-11-20', 'https://example.com/b', 'page one term', 'tha', 'MOBILE', 50, 300, 2, $3)`,
          [owner.tenantId, connection.id, uuidV7Generator.next()],
        );
        await client.query(
          "UPDATE analytics.connections SET synced_through = '2026-11-28' WHERE id = $1",
          [connection.id],
        );
      });
      const report = await call(
        owner.subject,
        'GET',
        `${ownerBase}/${brandId}/reports/seo-page-two`,
      );
      expect(report.statusCode).toBe(200);
      expect(report.json()).toEqual({
        window: { start: '2026-11-01', end: '2026-11-28' },
        targetPosition: 5,
        items: [
          {
            query: 'page two term',
            page: 'https://example.com/a',
            clicks: 1,
            impressions: 300,
            ctr: 1 / 300,
            position: 13.5,
            potentialClicks: 20,
          },
        ],
      });
      expect(
        (
          await call(
            outsider.subject,
            'GET',
            `/v1/tenants/${owner.tenantId}/brands/${brandId}/reports/seo-page-two`,
          )
        ).statusCode,
      ).toBe(404);

      const daily = await call(
        owner.subject,
        'GET',
        `${ownerBase}/${brandId}/reports/marketing-daily?from=2026-11-01&to=2026-11-28`,
      );
      expect(daily.json()).toEqual({
        items: [
          {
            date: '2026-11-20',
            searchClicks: 51,
            searchImpressions: 600,
            sessions: 0,
            engagedSessions: 0,
            keyEvents: 0,
            revenueMinor: 0,
          },
        ],
      });
    });

    it('reports data readiness from real Brand Brain and connection facts, and records manual statuses', async () => {
      const owner = await seed('agency_owner');
      const ownerBase = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', ownerBase, { name: 'Ready Brand' })).json<{
        id: string;
      }>().id;
      const onboarding = `${ownerBase}/${brandId}/onboarding`;
      interface Report {
        score: number;
        engines: { engine: string; ready: boolean }[];
        requirements: { key: string; status: string; note?: string }[];
      }
      const statusOf = (report: Report, key: string) =>
        report.requirements.find((requirement) => requirement.key === key);

      const empty = (await call(owner.subject, 'GET', `${onboarding}/readiness`)).json<Report>();
      expect(empty.score).toBe(0);
      expect(empty.engines.every((engine) => !engine.ready)).toBe(true);

      await call(owner.subject, 'POST', `${ownerBase}/${brandId}/documents`, {
        kind: 'service_doc',
        title: 'บริการ',
        text: 'Sound bath 60 นาที 2,500 บาท',
        sourceUri: 'https://example.com/services',
      });
      await call(owner.subject, 'POST', `${ownerBase}/${brandId}/connections`, {
        provider: 'ga4',
        externalAccount: '123456789',
      });
      const recorded = await app.inject({
        method: 'PUT',
        url: `${onboarding}/requirements/media.approved_budget`,
        headers: { authorization: `Bearer ${await issuer.sign({ sub: owner.subject })}` },
        payload: { status: 'verified', note: 'อนุมัติทางอีเมล' },
      });
      expect(recorded.statusCode).toBe(200);
      expect(recorded.json()).toMatchObject({
        key: 'media.approved_budget',
        status: 'verified',
        owner: 'client',
        note: 'อนุมัติทางอีเมล',
      });
      const automatic = await app.inject({
        method: 'PUT',
        url: `${onboarding}/requirements/reporting.ga4`,
        headers: { authorization: `Bearer ${await issuer.sign({ sub: owner.subject })}` },
        payload: { status: 'verified', note: 'x' },
      });
      expect(automatic.statusCode).toBe(400);

      const report = (await call(owner.subject, 'GET', `${onboarding}/readiness`)).json<Report>();
      expect(statusOf(report, 'brand_brain.services_pricing')).toMatchObject({
        status: 'verified',
        note: 'พบเอกสาร 1 ฉบับ',
      });
      expect(statusOf(report, 'reporting.ga4')).toMatchObject({ status: 'provided' });
      expect(statusOf(report, 'media.approved_budget')).toMatchObject({ status: 'verified' });
      expect(report.score).toBeGreaterThan(0);

      const outsider = await seed('agency_owner');
      expect(
        (
          await call(
            outsider.subject,
            'GET',
            `/v1/tenants/${outsider.tenantId}/brands/${brandId}/onboarding/readiness`,
          )
        ).statusCode,
      ).toBe(404);
      const audited = await withClient(adminUrl, (client) =>
        client.query<{ metadata: unknown }>(
          "SELECT metadata FROM core.audit_events WHERE tenant_id = $1 AND action = 'onboarding.requirement_status_changed'",
          [owner.tenantId],
        ),
      );
      expect(audited.rows).toEqual([
        { metadata: { key: 'media.approved_budget', status: 'verified' } },
      ]);
    });
    it('runs the feedback loop: questions, a weekly group, a topic and an approved gap document in Brand Brain', async () => {
      const owner = await seed('agency_owner');
      const ownerBase = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (
        await call(owner.subject, 'POST', ownerBase, { name: 'Feedback Brand' })
      ).json<{ id: string }>().id;
      const feedback = `${ownerBase}/${brandId}/feedback`;
      const asked = [];
      for (const text of ['มีที่จอดรถไหมคะ โทร 081-234-5678', 'มีที่จอดรถมั้ยครับ']) {
        const recorded = await call(owner.subject, 'POST', `${feedback}/questions`, {
          channel: 'claude_chat',
          text,
        });
        expect(recorded.statusCode).toBe(201);
        asked.push(recorded.json<{ id: string; text: string }>());
      }
      expect(asked[0]?.text).toBe('มีที่จอดรถไหมคะ โทร [redacted-phone]');

      const week = await call(owner.subject, 'GET', `${feedback}/questions/weekly`);
      const group = week.json<{ groups: { questionIds: string[]; count: number }[] }>().groups[0];
      expect(group?.count).toBe(2);
      const topic = (
        await call(owner.subject, 'POST', `${feedback}/topics`, {
          name: 'ที่จอดรถ',
          questionIds: group?.questionIds,
        })
      ).json<{ id: string; questionCount: number }>();
      expect(topic.questionCount).toBe(2);
      const drafted = await call(owner.subject, 'POST', `${feedback}/documents`, {
        topicId: topic.id,
        title: 'ที่จอดรถ',
        kind: 'faq',
        body: '## จอดรถได้ที่ไหน\n\nชั้น B1 ของอาคาร',
        sourceQuestionIds: group?.questionIds,
      });
      expect(drafted.statusCode).toBe(201);
      const documentUrl = `${feedback}/documents/${drafted.json<{ id: string }>().id}`;
      const submitted = await call(owner.subject, 'POST', `${documentUrl}/submit`);
      const approvalId = submitted.json<{ review: { approvalId: string } }>().review.approvalId;

      // In the approvals queue, but decided only by the feedback routes.
      const queue = await call(owner.subject, 'GET', `/v1/tenants/${owner.tenantId}/approvals`);
      expect(queue.json()).toMatchObject({
        items: [{ id: approvalId, kind: 'feedback.gap_document' }],
      });
      const generic = await call(
        owner.subject,
        'POST',
        `/v1/tenants/${owner.tenantId}/approvals/${approvalId}/decision`,
        { decision: 'approve' },
      );
      expect(generic.statusCode).toBe(409);
      const before = await call(owner.subject, 'GET', `${ownerBase}/${brandId}/documents`);
      expect(before.json()).toMatchObject({ items: [] });

      const strategist = await seed('strategist');
      await withClient(adminUrl, (client) =>
        client.query(
          'INSERT INTO core.memberships (id, tenant_id, user_id, role) VALUES ($1, $2, $3, $4)',
          [uuidV7Generator.next(), owner.tenantId, strategist.userId, 'strategist'],
        ),
      );
      expect(
        (await call(strategist.subject, 'POST', `${documentUrl}/approve`, {})).statusCode,
      ).toBe(403);

      const approved = await call(owner.subject, 'POST', `${documentUrl}/approve`, {
        comment: 'ถูกต้อง',
      });
      expect(approved.statusCode).toBe(200);
      const brandDocumentId = approved.json<{ brandDocumentId: string }>().brandDocumentId;
      const after = await call(owner.subject, 'GET', `${ownerBase}/${brandId}/documents`);
      expect(after.json()).toMatchObject({
        items: [{ id: brandDocumentId, kind: 'faq', title: 'ที่จอดรถ', status: 'pending' }],
      });
      const resolved = await call(owner.subject, 'GET', `${feedback}/topics/${topic.id}`);
      expect(resolved.json()).toMatchObject({
        status: 'resolved',
        resolvedDocumentId: brandDocumentId,
      });

      const outsider = await seed('agency_owner');
      expect(
        (
          await call(
            outsider.subject,
            'GET',
            `/v1/tenants/${outsider.tenantId}/brands/${brandId}/feedback/topics`,
          )
        ).statusCode,
      ).toBe(404);
      const audit = await withClient(adminUrl, (client) =>
        client.query<{ action: string; metadata: unknown }>(
          "SELECT action, metadata FROM core.audit_events WHERE tenant_id = $1 AND action LIKE 'feedback.%' ORDER BY seq",
          [owner.tenantId],
        ),
      );
      expect(audit.rows.map((row) => row.action)).toContain('feedback.gap_document_approved');
      const text = JSON.stringify(audit.rows);
      // The whole phone number, not a fragment: ids and timestamps in the rows are random and
      // can contain any three digits.
      for (const words of ['จอดรถ', '081-234-5678', '0812345678', 'ถูกต้อง']) {
        expect(text).not.toContain(words);
      }
    });

    it('keeps a file with its post: upload, attach, serve in parts, and hide it from others', async () => {
      const owner = await seed('agency_owner');
      const brands = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', brands, { name: 'Media Brand' })).json<{
        id: string;
      }>().id;
      const content = `${brands}/${brandId}/content`;
      // A PNG header is all the library reads.
      const header = Buffer.alloc(24);
      Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(header);
      header.writeUInt32BE(1080, 16);
      header.writeUInt32BE(1350, 20);
      const uploaded = await app.inject({
        method: 'POST',
        url: `${content}/media/files?origin=design`,
        headers: {
          authorization: `Bearer ${await issuer.sign({ sub: owner.subject })}`,
          'content-type': 'application/octet-stream',
        },
        payload: header,
      });
      expect(uploaded.statusCode).toBe(201);
      const asset = uploaded.json<{ id: string }>();
      expect(asset).toMatchObject({ mimeType: 'image/png', width: 1080, height: 1350 });

      const item = (
        await call(owner.subject, 'POST', `${content}/items`, {
          format: 'caption',
          channel: 'facebook',
          audience: 'b2c',
          language: 'th',
          title: 'โพสต์พร้อมภาพ',
        })
      ).json<{ id: string }>();
      const files = `${content}/items/${item.id}/media`;
      const attached = await call(owner.subject, 'PUT', files, { assetIds: [asset.id] });
      expect(attached.statusCode).toBe(200);
      expect((await call(owner.subject, 'GET', files)).json()).toEqual({ items: [asset] });

      const mediaProfile = {
        identity: { name: 'Sonora', positioning: 'Sound baths at home in Bangkok.' },
        voice: {
          traits: ['อบอุ่น'],
          formality: 'friendly',
          preferredTerms: [],
          avoidTerms: ['รักษา'],
          languages: ['th'],
        },
        offers: [],
        audiences: [],
        serviceAreas: ['กรุงเทพมหานคร'],
        guardrails: {
          prohibitedClaims: ['รักษาโรค'],
          requiredDisclaimers: ['ไม่ใช่การรักษาทางการแพทย์'],
        },
      };
      await call(owner.subject, 'POST', `${brands}/${brandId}/profiles`, { profile: mediaProfile });
      await call(owner.subject, 'POST', `${brands}/${brandId}/profiles/1/approval`);

      // A look at taste and finish can be kept, but none is needed to submit (19 Dec 2026).
      const review = `${files}-review`;
      const scores = {
        idea: 4,
        composition: 4,
        typography: 3,
        colour: 5,
        finish: 4,
        brand_fit: 4,
      };
      const looked = await call(owner.subject, 'POST', review, {
        reviewer: 'agent',
        scores,
        sound: 'none',
        fixes: ['ตัวหนังสือเล็กเกินไปบนมือถือ'],
      });
      expect([looked.statusCode, looked.json()]).toMatchObject([201, { status: 'needs_work' }]);
      expect((await call(owner.subject, 'GET', review)).json()).toEqual(looked.json());

      const bytes = `${content}/media/${asset.id}/content`;
      const part = await app.inject({
        method: 'GET',
        url: bytes,
        headers: {
          authorization: `Bearer ${await issuer.sign({ sub: owner.subject })}`,
          range: 'bytes=0-7',
        },
      });
      expect(part.statusCode).toBe(206);
      expect(part.rawPayload).toEqual(header.subarray(0, 8));

      // The owner connects the Page: its token is sealed, and nobody can read it back.
      const channels = `${content}/channels`;
      const connected = await call(owner.subject, 'POST', channels, {
        token: 'user-token-that-is-not-kept',
      });
      expect(connected.json()).toMatchObject({
        outcome: 'connected',
        accounts: [{ channel: 'facebook', displayName: 'เพจจริง', autoPost: false }],
      });
      const on = await call(owner.subject, 'PATCH', `${channels}/facebook`, { autoPost: true });
      expect(on.json()).toMatchObject({ autoPost: true });
      const publishing = await call(owner.subject, 'GET', `${content}/items/${item.id}/publishing`);
      expect(publishing.json()).toMatchObject({ problem: 'empty_post', willPost: false });
      const vault = await withClient(adminUrl, (client) =>
        client.query<{ row: string }>(
          'SELECT c::text AS row FROM vault.credentials c WHERE tenant_id = $1',
          [owner.tenantId],
        ),
      );
      expect(vault.rows).toHaveLength(1);
      expect(vault.rows[0]?.row).not.toContain('page-token');

      // A signed link opens this file for Instagram, without a sign-in.
      const link = mediaLinks.create({
        tenantId: owner.tenantId,
        brandId: brandId as BrandId,
        assetId: asset.id as MediaAssetId,
      });
      const opened = await app.inject({ method: 'GET', url: `/v1/public/media/${link}` });
      expect(opened.statusCode).toBe(200);
      expect(opened.rawPayload).toEqual(header);

      // Another workspace cannot reach it, even with its own path and this id.
      const stranger = await seed('agency_owner');
      expect((await call(stranger.subject, 'GET', bytes)).statusCode).toBe(404);
      const crossed = bytes.replace(owner.tenantId, stranger.tenantId);
      expect((await call(stranger.subject, 'GET', crossed)).statusCode).toBe(404);
      const theirs = channels.replace(owner.tenantId, stranger.tenantId);
      expect((await call(stranger.subject, 'GET', channels)).statusCode).toBe(404);
      expect((await call(stranger.subject, 'GET', theirs)).statusCode).toBe(404);
    });

    it('takes a set from a chat to the client and back as one download', async () => {
      const owner = await seed('agency_owner');
      const client = await seedMember(owner.tenantId, 'client_approver');
      const brands = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', brands, { name: 'Set Brand' })).json<{
        id: string;
      }>().id;
      const content = `${brands}/${brandId}/content`;
      const profile = {
        identity: { name: 'Set Brand', positioning: 'ร้านบริการ' },
        voice: {
          traits: ['เป็นกันเอง'],
          formality: 'friendly',
          preferredTerms: [],
          avoidTerms: [],
          languages: ['th'],
        },
        offers: [],
        audiences: [],
        serviceAreas: ['กรุงเทพมหานคร'],
        guardrails: { prohibitedClaims: [], requiredDisclaimers: [] },
      };
      await call(owner.subject, 'POST', `${brands}/${brandId}/profiles`, { profile });
      await call(owner.subject, 'POST', `${brands}/${brandId}/profiles/1/approval`);

      const picture = (width: number, height: number) => {
        const bytes = Buffer.alloc(24);
        Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(bytes);
        bytes.writeUInt32BE(width, 16);
        bytes.writeUInt32BE(height, 20);
        return bytes;
      };
      const pictures = [picture(1080, 1350), picture(1080, 1920)];
      const assetIds: string[] = [];
      for (const bytes of pictures) {
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        const asked = await call(owner.subject, 'POST', `${content}/media/uploads`, {
          sha256,
          origin: 'design',
        });
        const address = new URL(asked.json<{ uploadUrl: string }>().uploadUrl);
        expect(address.origin).toBe('https://api.example.com');
        const put = (payload: Buffer) =>
          app.inject({
            method: 'PUT',
            url: address.pathname,
            headers: { 'content-type': 'application/octet-stream' },
            payload,
          });
        // The address takes the file it was made for, and no other.
        expect((await put(Buffer.concat([bytes, Buffer.from('x')]))).statusCode).toBe(400);
        const stored = await put(bytes);
        expect(stored.statusCode).toBe(201);
        assetIds.push(stored.json<{ id: string }>().id);
      }

      const item = (
        await call(owner.subject, 'POST', `${content}/items`, {
          format: 'media_set',
          channel: 'multi',
          audience: 'b2c',
          language: 'th',
          title: 'เล็บเจล',
          body: 'ทำเล็บเจล',
        })
      ).json<{ id: string }>();
      const itemUrl = `${content}/items/${item.id}`;
      // Ordered in the console and taken by a worker (ADR 0062).
      await call(owner.subject, 'PUT', `${itemUrl}/production`);
      const take = `/v1/tenants/${owner.tenantId}/content/production/take`;
      const taken = await call(owner.subject, 'POST', take);
      expect(taken.json()).toMatchObject({ job: { itemId: item.id, kind: 'make', attempt: 1 } });
      expect((await call(owner.subject, 'POST', take)).json()).toEqual({ job: null });
      // Ideas are asked for, found by the worker and picked (ADR 0062).
      await call(owner.subject, 'PUT', `${content}/ideas/research`);
      const asked = (await call(owner.subject, 'POST', take)).json<{ job: { id: string } }>();
      expect(asked).toMatchObject({ job: { kind: 'ideas', attempt: 1 } });
      const idea = { title: 'เล็บสุภาพ', hook: 'เล็บใส่สูท', reason: 'คนทักมาก', brief: 'คลิปจริง' };
      const found = await call(owner.subject, 'POST', `${content}/ideas`, {
        jobId: asked.job.id,
        attempt: 1,
        learned: { worked: [], notWorked: [], gaps: ['ยังไม่ได้เชื่อม Meta'] },
        groups: [{ name: 'คนทำงาน', audience: 'b2c', ideas: [idea, idea, idea] }],
      });
      expect(found.statusCode).toBe(201);
      const board = (await call(owner.subject, 'GET', `${content}/ideas`)).json<{
        batch: { groups: { ideas: { id: string }[] }[] };
      }>();
      const ideaIds = board.batch.groups[0]?.ideas.slice(0, 2).map(({ id }) => id);
      const ordered = await call(owner.subject, 'POST', `${content}/ideas/order`, { ideaIds });
      expect(ordered.json<{ jobs: unknown[] }>().jobs).toHaveLength(2);
      expect((await call(client.subject, 'GET', `${content}/ideas`)).statusCode).toBe(403);
      // The worker gets the workshop, fills it, and says what the piece will be (ADR 0063).
      const standard = Buffer.from('The standard of the brand');
      const place = await call(owner.subject, 'POST', `${content}/workshop/uploads`, {
        path: 'STANDARD.md',
        sha256: createHash('sha256').update(standard).digest('hex'),
      });
      const kept = await app.inject({
        method: 'PUT',
        url: new URL(place.json<{ uploadUrl: string }>().uploadUrl).pathname,
        headers: { 'content-type': 'application/octet-stream' },
        payload: standard,
      });
      expect(kept.json()).toMatchObject({ path: 'STANDARD.md', byteSize: standard.length });
      const folder = await call(owner.subject, 'POST', `${content}/workshop/downloads`);
      const download = folder.json<{ downloadUrl: string; files: number }>();
      expect(download.files).toBe(1);
      const unpacked = await app.inject({
        method: 'GET',
        url: new URL(download.downloadUrl).pathname,
      });
      expect(unpacked.statusCode).toBe(200);
      expect(unpacked.rawPayload.includes(standard)).toBe(true);
      expect((await call(client.subject, 'GET', `${content}/workshop`)).statusCode).toBe(403);

      const unplanned = await call(owner.subject, 'POST', `${itemUrl}/submit`);
      expect(unplanned.json()).toMatchObject({ details: { reason: 'plan_missing' } });
      const { id: jobId } = taken.json<{ job: { id: string } }>().job;
      const planned = { attempt: 1, plan: planDto() };
      const written = await call(
        owner.subject,
        'PUT',
        `${content}/production/${jobId}/plan`,
        planned,
      );
      expect(written.json()).toMatchObject({ plan: planDto() });
      const empty = await call(owner.subject, 'POST', `${itemUrl}/submit`);
      expect(empty.json()).toMatchObject({ details: { reason: 'set_needs_files' } });
      await call(owner.subject, 'PUT', `${itemUrl}/media`, { assetIds });
      const score = { idea: 4, composition: 4, typography: 4, colour: 4, finish: 4, brand_fit: 4 };
      await call(owner.subject, 'POST', `${itemUrl}/media-review`, {
        reviewer: 'agent',
        scores: score,
        sound: 'none',
        fixes: [],
      });
      await call(owner.subject, 'POST', `${itemUrl}/submit`);
      expect((await call(owner.subject, 'GET', `${itemUrl}/production`)).json()).toMatchObject({
        job: { status: 'done' },
      });
      expect((await call(client.subject, 'GET', `${itemUrl}/production`)).statusCode).toBe(403);

      const file = `${content}/media/${assetIds[0] ?? ''}/content`;
      const reach = async (url: string) => (await call(client.subject, 'GET', url)).statusCode;
      const archive = `${itemUrl}/media/archive`;
      expect([await reach(file), await reach(archive)]).toEqual([404, 404]);
      expect(await reach(`${content}/media`)).toBe(403);
      await call(owner.subject, 'POST', `${itemUrl}/pass-to-client`, {});
      expect([await reach(file), await reach(archive)]).toEqual([200, 409]);
      const listed = await call(client.subject, 'GET', `${content}/items?status=client_review`);
      expect(listed.json()).toMatchObject({
        items: [
          {
            id: item.id,
            media: { coverId: assetIds[0], storyId: assetIds[1], clips: 0, feed: 1, stories: 1 },
          },
        ],
      });
      await call(client.subject, 'POST', `${itemUrl}/approve`, {});
      const zip = await call(client.subject, 'GET', archive);
      expect(zip.statusCode).toBe(200);
      expect(zip.rawPayload.length).toBe(Number(zip.headers['content-length']));
      for (const part of [...pictures, 'feed-1.png', 'story-1.png', 'caption.txt', 'ทำเล็บเจล']) {
        expect(zip.rawPayload.includes(part)).toBe(true);
      }
    });

    it('starts Claude at once: a connected computer is told about an order made while it waits', async () => {
      const owner = await seed('agency_owner');
      const other = await seed('agency_owner');
      const tenant = `/v1/tenants/${owner.tenantId}/content/production`;
      const brands = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', brands, { name: 'Helper Brand' })).json<{
        id: string;
      }>().id;
      const item = (
        await call(owner.subject, 'POST', `${brands}/${brandId}/content/items`, {
          format: 'caption',
          channel: 'facebook',
          audience: 'b2c',
          language: 'th',
          title: 'เล็บเจล',
          body: 'ทำเล็บเจล',
        })
      ).json<{ id: string }>();

      expect((await call(owner.subject, 'GET', `${tenant}/helper`)).json()).toEqual({
        online: false,
        waitingJobIds: [],
      });
      const connected = await call(owner.subject, 'POST', `${tenant}/helpers`, { name: 'Mac' });
      expect(connected.statusCode).toBe(201);
      const { id: helperId, token } = connected.json<{ id: string; token: string }>();
      const wait = (key: string, payload = { running: 0, diskFreeGb: 42.5 }) =>
        app.inject({
          method: 'POST',
          url: '/v1/public/production-helper/wait',
          headers: { authorization: `Helper ${key}` },
          payload,
        });

      // Nothing waits: the question is held, and answered once the console orders a piece.
      const held = wait(token);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await call(owner.subject, 'PUT', `${brands}/${brandId}/content/items/${item.id}/production`);
      const answered = await held;
      expect(answered.statusCode).toBe(200);
      const { jobs } = answered.json<{ jobs: { id: string }[] }>();
      expect(jobs).toEqual([
        { id: jobs[0]?.id, kind: 'make', brandId, itemId: item.id, attempt: 1 },
      ]);

      // While Claude runs, the computer says so under RLS, with the hand-out number it was told.
      const progress = (key: string, attempt = 1, jobId = jobs[0]?.id ?? '') =>
        app.inject({
          method: 'POST',
          url: `/v1/public/production-helper/jobs/${jobId}/progress`,
          headers: { authorization: `Helper ${key}` },
          payload: { brandId, attempt },
        });
      const early = await progress(token);
      expect(early.statusCode).toBe(409);
      expect(early.json()).toMatchObject({ details: { reason: 'not_taken' } });
      expect((await call(owner.subject, 'POST', `${tenant}/take`)).json()).toMatchObject({
        job: { id: jobs[0]?.id, attempt: 1 },
      });
      const kept = await progress(token);
      expect(kept.statusCode).toBe(200);
      expect(kept.json()).toEqual({ added: false });
      expect((await progress(token, 2)).json()).toMatchObject({ details: { reason: 'not_taken' } });
      // Another workspace's computer finds no such order.
      const strangerToken = (
        await call(
          other.subject,
          'POST',
          `/v1/tenants/${other.tenantId}/content/production/helpers`,
          {
            name: 'Other Mac',
          },
        )
      ).json<{ token: string }>().token;
      expect((await progress(strangerToken)).statusCode).toBe(404);

      expect((await call(owner.subject, 'GET', `${tenant}/helper`)).json()).toEqual({
        online: true,
        lastSeenAt: NOW.toISOString(),
        diskFreeGb: 42.5,
        running: 0,
        waitingJobIds: [],
      });
      // Another workspace's people neither see nor disconnect this computer.
      const elsewhere = `/v1/tenants/${other.tenantId}/content/production`;
      expect((await call(other.subject, 'GET', `${elsewhere}/helper`)).json()).toMatchObject({
        online: false,
        waitingJobIds: [],
      });
      expect(
        (await call(other.subject, 'DELETE', `${elsewhere}/helpers/${helperId}`)).statusCode,
      ).toBe(404);

      const list: unknown = (await call(owner.subject, 'GET', `${tenant}/helpers`)).json();
      expect(list).toEqual({
        helpers: [
          {
            id: helperId,
            name: 'Mac',
            createdAt: NOW.toISOString(),
            lastSeenAt: NOW.toISOString(),
            online: true,
          },
        ],
      });
      expect(JSON.stringify(list)).not.toContain(token);
      expect(
        (await call(owner.subject, 'DELETE', `${tenant}/helpers/${helperId}`)).statusCode,
      ).toBe(204);
      expect((await wait(token)).statusCode).toBe(401);
      expect((await call(owner.subject, 'GET', `${tenant}/helpers`)).json()).toEqual({
        helpers: [],
      });
      const { rows } = await withClient(adminUrl, (client) =>
        client.query<{ action: string; metadata: unknown }>(
          `SELECT action, metadata FROM core.audit_events
            WHERE tenant_id = $1 AND action LIKE 'content.production_helper_%' ORDER BY seq`,
          [owner.tenantId],
        ),
      );
      expect(rows.map(({ action }) => action)).toEqual([
        'content.production_helper_connected',
        'content.production_helper_revoked',
      ]);
      expect(JSON.stringify(rows)).not.toContain(token);
    });

    it('lets Claude on a connected computer work with its key, for its person, until revoked (ADR 0069)', async () => {
      const owner = await seed('agency_owner');
      const other = await seed('agency_owner');
      const brands = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', brands, { name: 'Key Brand' })).json<{
        id: string;
      }>().id;
      const items = `${brands}/${brandId}/content/items`;
      const item = (
        await call(owner.subject, 'POST', items, {
          format: 'caption',
          channel: 'facebook',
          audience: 'b2c',
          language: 'th',
          title: 'เล็บเจล',
          body: 'ทำเล็บเจล',
        })
      ).json<{ id: string }>();
      await call(owner.subject, 'PUT', `${items}/${item.id}/production`);
      const production = `/v1/tenants/${owner.tenantId}/content/production`;
      const { token } = (
        await call(owner.subject, 'POST', `${production}/helpers`, { name: 'Mac' })
      ).json<{ token: string }>();
      const asHelper = (method: 'GET' | 'POST', url: string, payload?: unknown, key = token) =>
        app.inject({
          method,
          url,
          headers: { authorization: `Helper ${key}` },
          ...(payload !== undefined && { payload: payload as Record<string, unknown> }),
        });

      // It reads the brand's work and takes the order, recorded as the person who connected it.
      expect((await asHelper('GET', items)).statusCode).toBe(200);
      const taken = await asHelper('POST', `${production}/take`, { kinds: ['make'] });
      expect(taken.statusCode).toBe(200);
      expect(taken.json()).toMatchObject({ job: { itemId: item.id, attempt: 1 } });
      // A write no order needs, and another workspace, stay shut.
      expect((await asHelper('POST', `${items}/${item.id}/archive`)).statusCode).toBe(403);
      const elsewhere = `/v1/tenants/${other.tenantId}/content/production/take`;
      expect((await asHelper('POST', elsewhere, { kinds: ['make'] })).statusCode).toBe(404);
      // It finds its workspace as the MCP tools do, and only that one.
      const me = await asHelper('GET', '/v1/me');
      expect(me.statusCode).toBe(200);
      expect(me.json<{ memberships: { tenantId: string }[] }>().memberships).toEqual([
        expect.objectContaining({ tenantId: owner.tenantId }),
      ]);
      expect((await asHelper('GET', '/v1/platform/tenants')).statusCode).toBe(403);

      // Disabling the person stops the computer they connected; enabling them brings it back.
      const setStatus = (status: string) =>
        withClient(adminUrl, (client) =>
          client.query('UPDATE core.users SET status = $2 WHERE id = $1', [owner.userId, status]),
        );
      await setStatus('disabled');
      expect((await asHelper('GET', items)).statusCode).toBe(404);
      await setStatus('active');
      expect((await asHelper('GET', items)).statusCode).toBe(200);

      // Revoking the key in the console stops it at the next call.
      const { helpers } = (await call(owner.subject, 'GET', `${production}/helpers`)).json<{
        helpers: { id: string }[];
      }>();
      for (const { id } of helpers) {
        await call(owner.subject, 'DELETE', `${production}/helpers/${id}`);
      }
      expect((await asHelper('GET', items)).statusCode).toBe(401);
    });

    it('runs content from draft to published with a review, guardrails, results and RLS', async () => {
      const owner = await seed('agency_owner');
      const ownerBase = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (
        await call(owner.subject, 'POST', ownerBase, { name: 'Content Brand' })
      ).json<{
        id: string;
      }>().id;
      const content = `${ownerBase}/${brandId}/content`;
      const created = await call(owner.subject, 'POST', `${content}/items`, {
        format: 'caption',
        channel: 'instagram',
        audience: 'b2c',
        language: 'th',
        title: 'Sound bath วันอาทิตย์',
        body: 'ผ่อนคลายกับเสียงชามร้อง ช่วยรักษาโรคนอนไม่หลับ',
        hashtags: ['#SoundBath'],
      });
      expect(created.statusCode).toBe(201);
      const item = created.json<{ id: string; status: string; hashtags: string[] }>();
      expect(item).toMatchObject({ status: 'draft', hashtags: ['SoundBath'] });
      const itemUrl = `${content}/items/${item.id}`;

      // No approved profile yet: nothing to check against, so no review.
      const early = await call(owner.subject, 'POST', `${itemUrl}/submit`);
      expect(early.statusCode).toBe(409);

      const profile = {
        identity: { name: 'Sonora', positioning: 'Sound baths at home in Bangkok.' },
        voice: {
          traits: ['อบอุ่น'],
          formality: 'friendly',
          preferredTerms: [],
          avoidTerms: ['รักษา'],
          languages: ['th'],
        },
        offers: [],
        audiences: [],
        serviceAreas: ['กรุงเทพมหานคร'],
        guardrails: {
          prohibitedClaims: ['รักษาโรค'],
          requiredDisclaimers: ['ไม่ใช่การรักษาทางการแพทย์'],
        },
      };
      await call(owner.subject, 'POST', `${ownerBase}/${brandId}/profiles`, { profile });
      await call(owner.subject, 'POST', `${ownerBase}/${brandId}/profiles/1/approval`);

      const submitted = await call(owner.subject, 'POST', `${itemUrl}/submit`);
      expect(submitted.statusCode).toBe(200);
      const inReview = submitted.json<{
        status: string;
        review: { approvalId: string };
        guardrailCheck: {
          findings: { kind: string; field: string }[];
          missingDisclaimers: string[];
        };
        allowedActions: string[];
      }>();
      expect(inReview).toMatchObject({
        status: 'in_review',
        allowedActions: ['pass_to_client', 'approve', 'request_changes'],
        guardrailCheck: {
          findings: [
            { kind: 'avoid_term', field: 'body' },
            { kind: 'prohibited_claim', field: 'body' },
          ],
          missingDisclaimers: ['ไม่ใช่การรักษาทางการแพทย์'],
        },
      });

      // The review is in the approvals queue, but only the content routes decide it.
      const queue = await call(owner.subject, 'GET', `/v1/tenants/${owner.tenantId}/approvals`);
      expect(queue.json()).toMatchObject({
        items: [{ id: inReview.review.approvalId, kind: 'content.review' }],
      });
      const generic = await call(
        owner.subject,
        'POST',
        `/v1/tenants/${owner.tenantId}/approvals/${inReview.review.approvalId}/decision`,
        { decision: 'approve' },
      );
      expect(generic.statusCode).toBe(409);

      const viewer = await seed('client_viewer');
      await withClient(adminUrl, (client) =>
        client.query(
          'INSERT INTO core.memberships (id, tenant_id, user_id, role) VALUES ($1, $2, $3, $4)',
          [uuidV7Generator.next(), owner.tenantId, viewer.userId, 'client_viewer'],
        ),
      );
      // Nothing tells a client that the team is still looking at something.
      const approver = await seedMember(owner.tenantId, 'client_approver');
      const seenBy = async (subject: string) => [
        (await call(subject, 'GET', itemUrl)).statusCode,
        (await call(subject, 'GET', `${content}/items`)).json<{ items: unknown[] }>().items.length,
      ];
      expect(await seenBy(viewer.subject)).toEqual([404, 0]);
      const clientQueue = await call(
        approver.subject,
        'GET',
        `/v1/tenants/${owner.tenantId}/approvals`,
      );
      expect(clientQueue.json()).toEqual({ items: [] });
      expect((await call(viewer.subject, 'POST', `${itemUrl}/approve`, {})).statusCode).toBe(403);
      expect((await call(approver.subject, 'POST', `${itemUrl}/approve`, {})).statusCode).toBe(404);

      const back = await call(owner.subject, 'POST', `${itemUrl}/request-changes`, {
        comment: 'ตัดคำว่ารักษาโรค และใส่ข้อความว่าไม่ใช่การรักษาทางการแพทย์',
      });
      expect(back.json()).toMatchObject({ status: 'changes_requested' });
      const fixed = await call(owner.subject, 'PATCH', itemUrl, {
        body: 'ผ่อนคลายกับเสียงชามร้อง (ไม่ใช่การรักษาทางการแพทย์)',
      });
      expect(fixed.statusCode).toBe(200);
      const check = await call(owner.subject, 'POST', `${itemUrl}/guardrail-check`);
      expect(check.json()).toMatchObject({ findings: [], missingDisclaimers: [] });
      expect((await call(owner.subject, 'POST', `${itemUrl}/submit`)).statusCode).toBe(200);
      const passed = await call(owner.subject, 'POST', `${itemUrl}/pass-to-client`, {});
      expect(passed.json()).toMatchObject({
        status: 'client_review',
        teamPass: { by: owner.userId },
      });
      expect(await seenBy(viewer.subject)).toEqual([200, 1]);
      const approved = await call(approver.subject, 'POST', `${itemUrl}/approve`, {
        comment: 'ผ่าน',
      });
      expect(approved.json()).toMatchObject({
        status: 'approved',
        decision: { by: approver.userId, side: 'client' },
        allowedActions: [],
      });

      const scheduled = await call(owner.subject, 'POST', `${itemUrl}/schedule`, {
        plannedAt: '2026-12-04T19:00:00+07:00',
      });
      expect(scheduled.json()).toMatchObject({
        status: 'scheduled',
        plannedAt: '2026-12-04T12:00:00.000Z',
      });
      const week = await call(
        owner.subject,
        'GET',
        `${content}/calendar?period=week&date=2026-12-01`,
      );
      expect(week.json()).toMatchObject({ from: '2026-11-30', items: [{ id: item.id }] });
      const published = await call(owner.subject, 'POST', `${itemUrl}/publish`, {
        liveUrl: 'https://www.instagram.com/p/abc/',
      });
      expect(published.json()).toMatchObject({ status: 'published', allowedActions: ['archive'] });
      const recorded = await call(owner.subject, 'PUT', `${itemUrl}/metrics`, {
        reach: 1_500,
        engagements: 120,
        linkClicks: 14,
        bookings: 2,
      });
      expect(recorded.json()).toMatchObject({ reach: 1_500, recordedBy: { type: 'user' } });
      const summary = await call(
        owner.subject,
        'GET',
        `${content}/metrics/summary?from=2026-12-01&to=2026-12-31`,
      );
      expect(summary.json()).toEqual({
        items: [
          {
            format: 'caption',
            channel: 'instagram',
            published: 1,
            measured: 1,
            reach: 1_500,
            engagements: 120,
            linkClicks: 14,
            bookings: 2,
            saves: 0,
            shares: 0,
          },
        ],
      });

      const outsider = await seed('agency_owner');
      expect(
        (
          await call(
            outsider.subject,
            'GET',
            `/v1/tenants/${outsider.tenantId}/brands/${brandId}/content/items/${item.id}`,
          )
        ).statusCode,
      ).toBe(404);
      const events = await withClient(adminUrl, (client) =>
        client.query<{ event_type: string }>(
          "SELECT event_type FROM core.outbox_events WHERE tenant_id = $1 AND aggregate_type = 'content_item' ORDER BY created_at, id",
          [owner.tenantId],
        ),
      );
      expect(events.rows.map((row) => row.event_type)).toEqual([
        'content.submitted',
        'content.submitted',
        'content.approved',
        'content.published',
      ]);
    });

    it('lets a client admin make a send-only key that a bot uses to add links, until she revokes it (ADR 0077)', async () => {
      const owner = await seed('agency_owner');
      const base = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', base, { name: 'Inbox Brand' })).json<{
        id: string;
      }>().id;
      const otherBrand = (await call(owner.subject, 'POST', base, { name: 'Another Brand' })).json<{
        id: string;
      }>().id;
      const board = `${base}/${brandId}/growth/inspiration`;
      const admin = await seedMember(owner.tenantId, 'client_admin');
      const viewer = await seedMember(owner.tenantId, 'client_viewer');
      const bot = (token: string | undefined, payload: Record<string, unknown>) =>
        app.inject({
          method: 'POST',
          url: '/v1/public/inspiration-inbox',
          ...(token !== undefined && { headers: { authorization: `Bearer ${token}` } }),
          payload,
        });

      expect((await call(viewer.subject, 'POST', `${board}/keys`, { label: 'x' })).statusCode).toBe(
        403,
      );
      expect((await call(viewer.subject, 'GET', `${board}/keys`)).statusCode).toBe(403);
      const made = await call(admin.subject, 'POST', `${board}/keys`, { label: 'Grok Bot ของแกม' });
      expect(made.statusCode).toBe(201);
      const { key, secret } = made.json<{ key: { id: string; label: string }; secret: string }>();
      expect(secret).toMatch(/^ik_[A-Za-z0-9_-]{43}$/);
      const listed = await call(admin.subject, 'GET', `${board}/keys`);
      expect(listed.json()).toMatchObject({ items: [{ id: key.id, label: 'Grok Bot ของแกม' }] });
      expect(listed.body).not.toContain(secret);

      // The bot signs in with nothing but the key.
      const sent = await bot(secret, {
        text: 'สรุปจาก Grok\n1. https://www.instagram.com/p/AAA/\n2. https://vm.tiktok.com/ZS1/',
        note: 'ชอบโทนสี',
      });
      expect(sent.statusCode).toBe(200);
      expect(sent.json()).toEqual({ added: 2, duplicates: 0, restored: 0, rejected: [] });
      // The links queued one order; Claude takes it, learns and closes it (ADR 0078).
      const content = `${base}/${brandId}/content`;
      const reading = async () =>
        (await call(viewer.subject, 'GET', `${board}/reading`)).json<{
          reading: { jobId: string; status: string } | null;
        }>().reading;
      expect(await reading()).toMatchObject({ status: 'queued' });
      expect((await call(viewer.subject, 'POST', `${board}/reading`)).statusCode).toBe(403);
      const asked = await call(admin.subject, 'POST', `${board}/reading`);
      expect(asked.json<{ jobId: string }>().jobId).toBe((await reading())?.jobId);
      const taken = await call(
        owner.subject,
        'POST',
        `/v1/tenants/${owner.tenantId}/content/production/take`,
        { kinds: ['learn'] },
      );
      const { job } = taken.json<{ job: { id: string; kind: string; attempt: number } }>();
      expect(job.kind).toBe('learn');
      const closing = { attempt: job.attempt };
      const closed = await call(
        owner.subject,
        'POST',
        `${content}/production/${job.id}/learned`,
        closing,
      );
      expect(closed.json()).toMatchObject({ kind: 'learn', status: 'done' });
      expect(await reading()).toMatchObject({ status: 'done' });

      const links = (await call(viewer.subject, 'GET', board)).json<{
        items: { addedVia: string; addedBy: { type: string; id: string } }[];
      }>().items;
      expect(links.map((link) => [link.addedVia, link.addedBy.type])).toEqual([
        ['inbox', 'agent'],
        ['inbox', 'agent'],
      ]);
      expect(links[0]?.addedBy.id).toBe(`inspiration-key:${key.id}`);
      // It goes to the key's own brand only.
      const elsewhere = `${base}/${otherBrand}/growth/inspiration`;
      expect(
        (await call(owner.subject, 'GET', elsewhere)).json<{ items: unknown[] }>().items,
      ).toEqual([]);
      expect(
        (await call(admin.subject, 'GET', `${board}/keys`)).json<{
          items: { lastUsedAt?: string }[];
        }>().items[0]?.lastUsedAt,
      ).toBeDefined();

      // A key made without it reads no questions; one made for it does, once per question (ADR 0083).
      const asked2 = await call(owner.subject, 'POST', `${board}/questions`, {
        question: 'เดือนนี้อยากเน้นเล็บทรงไหน',
      });
      expect(asked2.statusCode).toBe(201);
      const questionId = asked2.json<{ id: string }>().id;
      expect(
        (await call(viewer.subject, 'POST', `${board}/questions`, { question: 'x' })).statusCode,
      ).toBe(403);
      const inbox = (token: string, method: 'GET' | 'POST', path = '', payload?: object) =>
        app.inject({
          method,
          url: `/v1/public/inspiration-inbox/questions${path}`,
          headers: { authorization: `Bearer ${token}` },
          ...(payload !== undefined && { payload }),
        });
      expect((await inbox(secret, 'GET')).statusCode).toBe(403);
      const talker = (
        await call(admin.subject, 'POST', `${board}/keys`, {
          label: 'Grok ถามตอบ',
          answersQuestions: true,
        })
      ).json<{ secret: string }>().secret;
      expect((await inbox(talker, 'GET')).json()).toMatchObject({
        questions: [{ id: questionId, question: 'เดือนนี้อยากเน้นเล็บทรงไหน' }],
      });
      const reply = { answer: 'ทรงอัลมอนด์ สีนู้ด' };
      expect((await inbox(talker, 'POST', `/${questionId}/answer`, reply)).statusCode).toBe(200);
      expect((await inbox(talker, 'POST', `/${questionId}/answer`, reply)).statusCode).toBe(200);
      expect(
        (await inbox(talker, 'POST', `/${questionId}/answer`, { answer: 'อื่น' })).statusCode,
      ).toBe(409);
      expect((await inbox(talker, 'GET')).json()).toEqual({ questions: [] });
      expect((await call(viewer.subject, 'GET', `${board}/questions`)).json()).toMatchObject({
        items: [{ id: questionId, status: 'answered', answer: reply.answer }],
      });

      // The key opens nothing else: not the board, not a person's route.
      for (const url of [board, `${base}/${brandId}/growth/trends`, base]) {
        const refused = await app.inject({
          method: 'GET',
          url,
          headers: { authorization: `Bearer ${secret}` },
        });
        expect(refused.statusCode).toBe(401);
      }
      expect((await bot(undefined, { text: 'https://a.com/x' })).statusCode).toBe(401);
      expect((await bot(`ik_${'A'.repeat(43)}`, { text: 'https://a.com/x' })).statusCode).toBe(401);
      expect((await bot(secret, { text: 'ไม่มีลิงก์' })).statusCode).toBe(400);

      expect(
        (await call(viewer.subject, 'POST', `${board}/keys/${key.id}/revoke`)).statusCode,
      ).toBe(403);
      expect((await call(admin.subject, 'POST', `${board}/keys/${key.id}/revoke`)).statusCode).toBe(
        204,
      );
      expect((await call(admin.subject, 'POST', `${board}/keys/${key.id}/revoke`)).statusCode).toBe(
        204,
      );
      const after = await bot(secret, { text: 'https://example.com/late' });
      expect(after.statusCode).toBe(401);
      expect(after.body).not.toContain('example.com');
      expect(
        (await call(viewer.subject, 'GET', board)).json<{ items: unknown[] }>().items,
      ).toHaveLength(2);
    });

    it('keeps an inspiration board per brand: a client admin pastes links, Claude learns them, the viewer only reads (ADR 0076)', async () => {
      const owner = await seed('agency_owner');
      const base = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', base, { name: 'Inspo Brand' })).json<{
        id: string;
      }>().id;
      const board = `${base}/${brandId}/growth/inspiration`;
      const admin = await seedMember(owner.tenantId, 'client_admin');
      const viewer = await seedMember(owner.tenantId, 'client_viewer');

      const added = await call(admin.subject, 'POST', board, {
        text: 'สรุปจาก Grok\n1. https://www.instagram.com/p/AAA/?igsh=1 นู้ดขอบทอง\n2) https://vm.tiktok.com/ZS1/\nhttps://instagram.com/p/AAA',
        note: 'ชอบโทนสี',
      });
      expect(added.statusCode).toBe(200);
      const first = added.json<{
        added: { id: string; platform: string; addedVia: string; note: string }[];
        duplicates: unknown[];
      }>();
      expect(first.added.map((link) => [link.platform, link.addedVia, link.note])).toEqual([
        ['instagram', 'page', 'ชอบโทนสี · นู้ดขอบทอง'],
        ['tiktok', 'page', 'ชอบโทนสี'],
      ]);
      const again = await call(admin.subject, 'POST', board, {
        text: 'https://instagram.com/p/AAA/',
      });
      expect(again.json<{ duplicates: unknown[] }>().duplicates).toHaveLength(1);

      expect(
        (await call(viewer.subject, 'POST', board, { text: 'https://a.com/x' })).statusCode,
      ).toBe(403);
      expect(
        (await call(viewer.subject, 'GET', board)).json<{ items: unknown[] }>().items,
      ).toHaveLength(2);
      expect((await call(admin.subject, 'POST', board, { text: 'no links here' })).statusCode).toBe(
        400,
      );
      const leaking = await call(admin.subject, 'POST', board, {
        text: 'https://example.com/leak',
        note: 'ติดต่อ someone@example.com',
      });
      expect(leaking.json()).toMatchObject({ rejected: [{ reason: 'personal_data' }] });

      const [link] = first.added;
      const learned = await call(owner.subject, 'POST', `${board}/${link?.id ?? ''}/learned`, {
        summary: 'รีลเล็บมินิมอลโทนนู้ด',
        takeaway: 'ใช้โทนนู้ดกับมุมถ่ายใกล้',
      });
      expect(learned.json()).toMatchObject({ status: 'learned', learnedBy: { type: 'user' } });
      const dismissed = await call(admin.subject, 'POST', `${board}/${link?.id ?? ''}/status`, {
        status: 'dismissed',
      });
      expect(dismissed.json()).toMatchObject({
        status: 'dismissed',
        learnedSummary: 'รีลเล็บมินิมอลโทนนู้ด',
      });
      expect(
        (await call(viewer.subject, 'GET', board)).json<{ items: unknown[] }>().items,
      ).toHaveLength(1);

      // Another tenant's brand never sees these links.
      const other = await seed('agency_owner');
      const otherBrand = (
        await call(other.subject, 'POST', `/v1/tenants/${other.tenantId}/brands`, { name: 'Other' })
      ).json<{ id: string }>().id;
      const otherBoard = `/v1/tenants/${other.tenantId}/brands/${otherBrand}/growth/inspiration`;
      expect(
        (await call(other.subject, 'GET', otherBoard)).json<{ items: unknown[] }>().items,
      ).toEqual([]);
      // Through the owner's tenant the outsider is not a member, so the tenant itself is hidden.
      expect((await call(other.subject, 'GET', board)).statusCode).toBe(404);
      const viaOwnTenant = `/v1/tenants/${other.tenantId}/brands/${brandId}/growth/inspiration`;
      expect((await call(other.subject, 'GET', viaOwnTenant)).statusCode).toBe(404);
    });

    it('runs the growth loop: landing pages, a cited trend, a briefed item with its link, the scorecard and an unsupported lesson', async () => {
      const owner = await seed('agency_owner');
      const ownerBase = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (
        await call(owner.subject, 'POST', ownerBase, { name: 'Growth Brand' })
      ).json<{ id: string }>().id;
      const growthBase = `${ownerBase}/${brandId}/growth`;
      const profile = {
        identity: { name: 'Sonora', positioning: 'Sound baths at home in Bangkok.' },
        voice: {
          traits: ['อบอุ่น'],
          formality: 'friendly',
          preferredTerms: [],
          avoidTerms: ['หายขาด'],
          languages: ['th'],
        },
        offers: [
          { name: 'Sound bath at home', audience: 'b2c', description: 'Private session at home.' },
        ],
        audiences: [{ name: 'Busy professionals', description: 'Bangkok office workers.' }],
        serviceAreas: ['กรุงเทพมหานคร'],
        guardrails: { prohibitedClaims: ['รักษาโรค'], requiredDisclaimers: [] },
      };
      expect(
        (await call(owner.subject, 'POST', `${ownerBase}/${brandId}/profiles`, { profile }))
          .statusCode,
      ).toBe(201);
      expect(
        (await call(owner.subject, 'POST', `${ownerBase}/${brandId}/profiles/1/approval`))
          .statusCode,
      ).toBe(200);

      const settings = await call(owner.subject, 'PUT', `${growthBase}/settings`, {
        landingPages: { booking_request: 'https://sonora.example/book?utm_source=old' },
      });
      expect(settings.json()).toMatchObject({
        landingPages: { booking_request: 'https://sonora.example/book', default: null },
        halfLifeWeeks: 6,
      });

      const recorded = await call(owner.subject, 'POST', `${growthBase}/trends`, {
        topic: 'Sound bath ช่วงปีใหม่',
        summary: 'คลิปซาวด์บาธช่วงปีใหม่ยอดวิวสูงขึ้น',
        sourceType: 'youtube',
        sourceUrl: 'https://www.youtube.com/results?search_query=sound+bath',
        metricText: 'top 10 videos median 120k views',
        observedOn: '2026-12-01',
        growthPct: 200,
        relatedOffer: 'Sound bath at home',
      });
      expect(recorded.statusCode).toBe(201);
      const signal = recorded.json<{ signal: { id: string; state: string } }>().signal;
      expect(signal.state).toBe('rising');
      const leaking = await call(owner.subject, 'POST', `${growthBase}/trends`, {
        topic: 'x',
        summary: 'ติดต่อ someone@example.com',
        sourceType: 'news',
        sourceUrl: 'https://news.example/a',
        metricText: 'x',
        observedOn: '2026-12-01',
        relatedOffer: 'Sound bath at home',
      });
      expect(leaking.statusCode).toBe(400);

      const content = `${ownerBase}/${brandId}/content/items`;
      const item = await call(owner.subject, 'POST', content, {
        format: 'caption',
        channel: 'instagram',
        audience: 'b2c',
        language: 'th',
        title: 'ซาวด์บาธส่งท้ายปี',
        body: 'พักใจกับเสียงชามร้องที่บ้านคุณ',
        goal: 'booking_request',
        hook: 'ปีนี้เหนื่อยไหม?',
        hookType: 'question',
        trendSignalIds: [signal.id],
        variantGroup: 'ny-hook',
        variantLabel: 'a',
      });
      expect(item.statusCode).toBe(201);
      const created = item.json<{ id: string; campaign: string; trackingLink: string }>();
      expect(created.campaign).toBe(`ct-${created.id.replaceAll('-', '').slice(-12)}`);
      expect(created.trackingLink).toBe(
        `https://sonora.example/book?utm_source=instagram&utm_medium=social&utm_campaign=${created.campaign}&utm_content=a`,
      );
      const unknown = await call(owner.subject, 'POST', content, {
        format: 'caption',
        channel: 'instagram',
        audience: 'b2c',
        language: 'th',
        title: 'x',
        trendSignalIds: [uuidV7Generator.next()],
      });
      expect(unknown.statusCode).toBe(400);

      const scorecard = await call(owner.subject, 'GET', `${growthBase}/scorecard?weeks=4`);
      expect(scorecard.statusCode).toBe(200);
      expect(scorecard.json()).toMatchObject({ halfLifeWeeks: 6, weeks: [{}, {}, {}, {}] });
      const trends = await call(owner.subject, 'GET', `${growthBase}/trends`);
      expect(trends.json()).toMatchObject({ items: [{ id: signal.id, observationCount: 1 }] });

      const lesson = await call(owner.subject, 'POST', `${growthBase}/lessons`, {
        statement: 'โพสต์ที่เปิดด้วยคำถามได้ลีดมากกว่า',
        area: 'hook',
        metric: 'leads_per_item',
        direction: 'higher',
        scope: { hookType: 'question' },
        evidence: {},
        evidenceFrom: '2026-11-01',
        evidenceTo: '2026-11-30',
      });
      expect(lesson.statusCode).toBe(409);
      expect(lesson.json()).toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'insufficient_evidence' },
      });
      const identity = await call(owner.subject, 'POST', `${growthBase}/lessons`, {
        statement: 'เปลี่ยนน้ำเสียงให้เป็นทางการ',
        area: 'brand_identity',
        metric: 'leads_per_item',
        direction: 'higher',
        scope: { audience: 'b2b' },
        evidence: {},
        evidenceFrom: '2026-11-01',
        evidenceTo: '2026-11-30',
      });
      expect(identity.json()).toMatchObject({
        details: { reason: 'brand_identity_needs_profile_version' },
      });

      const outsider = await seed('agency_owner');
      expect(
        (
          await call(
            outsider.subject,
            'GET',
            `/v1/tenants/${outsider.tenantId}/brands/${brandId}/growth/trends`,
          )
        ).statusCode,
      ).toBe(404);
    });

    it('runs insight: evidence, a supported finding, a persona confirmed in its module and used by content', async () => {
      const owner = await seed('agency_owner');
      const ownerBase = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (
        await call(owner.subject, 'POST', ownerBase, { name: 'Insight Brand' })
      ).json<{ id: string }>().id;
      const insightBase = `${ownerBase}/${brandId}/insight`;
      const record = (body: Record<string, unknown>) =>
        call(owner.subject, 'POST', `${insightBase}/evidence`, {
          sourceType: 'pantip',
          method: 'chat_web',
          sourceUrl: `https://pantip.com/topic/${String(randomBytes(3).readUIntBE(0, 3))}`,
          excerpt: 'คนถามว่าซาวด์บาธที่บ้านปลอดภัยไหม',
          observedOn: '2026-11-30',
          ...body,
        });
      const evidenceIds: string[] = [];
      for (const body of [
        {},
        {},
        {
          sourceType: 'search_console',
          method: 'first_party',
          sourceUrl: undefined,
          dataset: 'Search Console 90 days',
          metric: { label: 'impressions', value: 1200 },
        },
      ]) {
        const recorded = await record(body);
        expect(recorded.statusCode).toBe(201);
        evidenceIds.push(recorded.json<{ id: string }>().id);
      }
      const handle = await record({ excerpt: 'รีวิวจาก @someone' });
      expect(handle.statusCode).toBe(409);
      expect(handle.json()).toMatchObject({ details: { reason: 'personal_data_in_evidence' } });
      const wrongMethod = await record({ method: 'api' });
      expect(wrongMethod.json()).toMatchObject({
        details: { reason: 'method_not_allowed_for_source' },
      });

      const finding = await call(owner.subject, 'POST', `${insightBase}/findings`, {
        kind: 'objection',
        audience: 'b2c',
        statement: 'กังวลเรื่องความปลอดภัยเมื่อมีคนมาที่บ้าน',
        evidenceIds,
      });
      expect(finding.statusCode).toBe(201);
      expect(finding.json()).toMatchObject({ strength: { label: 'supported', evidence: 3 } });
      const health = await call(owner.subject, 'POST', `${insightBase}/findings`, {
        kind: 'pain_point',
        statement: 'กลุ่มคนเป็นโรคนอนไม่หลับ',
        evidenceIds,
      });
      expect(health.statusCode).toBe(409);
      expect(health.json()).toMatchObject({
        details: { reason: 'health_condition_segmentation' },
      });

      const proposed = await call(owner.subject, 'POST', `${insightBase}/personas`, {
        name: 'คนทำงานที่อยากพักผ่อนที่บ้าน',
        audience: 'b2c',
        description: 'ทำงานหนัก อยากพักผ่อนอย่างลึกโดยไม่ต้องออกจากบ้าน',
        leadGoal: 'booking_request',
        cta: 'จองเซสชันที่บ้าน',
        findingIds: [finding.json<{ id: string }>().id],
        submit: true,
      });
      expect(proposed.statusCode).toBe(201);
      const persona = proposed.json<{ id: string; status: string; openApprovalId: string }>();
      expect(persona.status).toBe('pending_confirmation');

      // Generic approvals cannot decide it: only the insight routes can.
      const generic = await call(
        owner.subject,
        'POST',
        `/v1/tenants/${owner.tenantId}/approvals/${persona.openApprovalId}/decision`,
        { decision: 'approve' },
      );
      expect(generic.statusCode).toBe(409);
      expect(generic.json()).toMatchObject({ details: { reason: 'decided_in_module' } });

      const content = `${ownerBase}/${brandId}/content/items`;
      const draft = {
        format: 'caption',
        channel: 'instagram',
        audience: 'b2c',
        language: 'th',
        title: 'พักใจที่บ้าน',
        body: 'เสียงชามร้องที่บ้านคุณ',
        personaId: persona.id,
      };
      const early = await call(owner.subject, 'POST', content, draft);
      expect(early.statusCode).toBe(409);
      expect(early.json()).toMatchObject({ details: { reason: 'persona_not_confirmed' } });

      const confirmed = await call(
        owner.subject,
        'POST',
        `${insightBase}/personas/${persona.id}/confirm`,
        { note: 'ตรงกับลูกค้าจริง' },
      );
      expect(confirmed.statusCode).toBe(200);
      expect(confirmed.json()).toMatchObject({ status: 'confirmed', decidedBy: owner.userId });

      const item = await call(owner.subject, 'POST', content, draft);
      expect(item.statusCode).toBe(201);
      expect(item.json()).toMatchObject({ personaId: persona.id });

      const leads = await call(owner.subject, 'GET', `${insightBase}/persona-leads?days=30`);
      expect(leads.json()).toMatchObject({
        attributionDays: 30,
        personas: [{ personaId: persona.id, items: 0, leads: 0, status: 'confirmed' }],
      });
      const owned = await call(owner.subject, 'GET', `${insightBase}/owned-audience`);
      expect(owned.statusCode).toBe(200);
      expect(owned.json()).toMatchObject({
        searchConsole: { totalQueries: 0 },
        booking: { available: false },
      });
      const listed = await call(owner.subject, 'GET', `${insightBase}/personas`);
      expect(listed.json<{ items: unknown[] }>().items).toHaveLength(1);

      const outsider = await seed('agency_owner');
      expect(
        (
          await call(
            outsider.subject,
            'GET',
            `/v1/tenants/${outsider.tenantId}/brands/${brandId}/insight/evidence`,
          )
        ).statusCode,
      ).toBe(404);
    });

    it('runs brand research with no launch, then a launch that waits for it to be approved', async () => {
      const owner = await seed('agency_owner');
      const ownerBase = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (
        await call(owner.subject, 'POST', ownerBase, { name: 'Launch Brand' })
      ).json<{ id: string }>().id;
      const researchBase = `${ownerBase}/${brandId}/research`;
      const launchBase = `${ownerBase}/${brandId}/launch`;
      expect((await call(owner.subject, 'GET', researchBase)).json()).toMatchObject({
        program: null,
        next: { prompt: 'research_market_and_audience' },
      });

      // Research needs no launch: the first write creates the brand's program (ADR 0047).
      const evidence = await call(
        owner.subject,
        'POST',
        `${ownerBase}/${brandId}/insight/evidence`,
        {
          sourceType: 'serp',
          method: 'chat_web',
          sourceUrl: 'https://www.google.com/search?q=sound+bath',
          excerpt: 'หน้าแรกเป็นหน้าบริการและ Maps',
          observedOn: '2026-11-30',
        },
      );
      const evidenceId = evidence.json<{ id: string }>().id;
      const competitor = await call(owner.subject, 'POST', `${researchBase}/competitors`, {
        name: 'Rival Studio',
        siteUrl: 'https://rival.example/',
        evidenceId,
      });
      expect(competitor.statusCode).toBe(201);
      expect((await call(owner.subject, 'GET', researchBase)).json()).toMatchObject({
        program: { stage: 'collecting', scopeVersion: 0 },
        scope: null,
      });
      const scope = await call(owner.subject, 'PUT', `${researchBase}/scope`, {
        goals: ['เพิ่มการจอง session ที่บ้าน'],
        audiences: [
          {
            audience: 'b2c',
            primaryConversion: 'booking_request',
            description: 'คนทำงานที่เครียดสะสม',
          },
        ],
        currentSiteUrl: 'https://brand.example/',
      });
      expect(scope.statusCode).toBe(200);
      expect(scope.json()).toMatchObject({
        program: { scopeVersion: 1 },
        scope: { baseline: { windows: [{ days: 28 }, { days: 90 }] } },
      });
      const keyword = await call(owner.subject, 'POST', `${researchBase}/keywords`, {
        query: 'Sound Bath Bangkok',
        language: 'en',
        intent: 'local',
        cluster: 'local',
        source: 'chat_recorded',
        volume: { min: 100, max: 1000, source: 'chat_recorded' },
        evidenceId,
      });
      expect(keyword.statusCode).toBe(201);
      expect(keyword.json()).toMatchObject({ query: 'sound bath bangkok', ranking: null });
      const uncited = await call(owner.subject, 'POST', `${researchBase}/keywords`, {
        query: 'gong bath',
        language: 'en',
        intent: 'local',
        cluster: 'local',
        source: 'search_console',
      });
      expect(uncited.json()).toMatchObject({ details: { reason: 'not_in_search_console' } });
      // Fails closed: a 503 without calling anything (5xx carry no reason, ADR 0040).
      const metrics = await call(owner.subject, 'POST', `${researchBase}/keyword-metrics`);
      expect(metrics.statusCode).toBe(503);
      expect(metrics.json()).toMatchObject({ code: 'DEPENDENCY_UNAVAILABLE' });

      const opportunity = await call(owner.subject, 'POST', `${researchBase}/opportunities`, {
        title: 'Sound bath ที่บ้าน ราคาเท่าไหร่',
        cluster: 'local',
        intent: 'transactional',
        audience: 'b2c',
        keywordIds: [keyword.json<{ id: string }>().id],
        evidenceIds: [evidenceId],
      });
      expect(opportunity.statusCode).toBe(201);
      expect(opportunity.json()).toMatchObject({ scoring: { demand: 3, gap: 2, intentFit: 3 } });
      const sent = await call(
        owner.subject,
        'POST',
        `${researchBase}/opportunities/${opportunity.json<{ id: string }>().id}/send-to-content`,
      );
      expect(sent.statusCode).toBe(200);
      const itemId = sent.json<{ contentItemId: string }>().contentItemId;
      const item = await call(
        owner.subject,
        'GET',
        `${ownerBase}/${brandId}/content/items/${itemId}`,
      );
      expect(item.json()).toMatchObject({
        status: 'idea',
        format: 'blog_post',
        channel: 'website',
        goal: 'booking_request',
      });

      const dossier = await call(owner.subject, 'GET', `${researchBase}/dossier`);
      expect(dossier.statusCode).toBe(200);
      expect(dossier.json()).toMatchObject({
        passed: false,
        stage: 'collecting',
        keywords: [{ query: 'sound bath bangkok' }],
      });
      const refused = await call(owner.subject, 'POST', `${researchBase}/submit`);
      expect(refused.json()).toMatchObject({ details: { reason: 'dossier_checks_failed' } });
      expect(
        (
          await call(owner.subject, 'POST', `${researchBase}/decide`, { decision: 'approve' })
        ).json(),
      ).toMatchObject({ details: { reason: 'gate_not_pending' } });

      // The launch keeps its own intake and waits at research until research is approved.
      expect((await call(owner.subject, 'GET', launchBase)).json()).toMatchObject({
        details: { reason: 'launch_project_not_found' },
      });
      const intake = await call(owner.subject, 'PUT', `${launchBase}/intake`, {
        goals: ['เว็บใหม่ที่จองได้'],
        audiences: [
          {
            audience: 'b2c',
            primaryConversion: 'booking_request',
            description: 'คนทำงานที่เครียดสะสม',
          },
        ],
        currentSiteUrl: 'https://brand.example/',
      });
      expect(intake.json()).toMatchObject({
        project: { stage: 'intake', briefVersion: 1 },
        next: { prompt: 'launch_intake' },
      });
      expect(
        (await call(owner.subject, 'POST', `${launchBase}/intake/approve`)).json(),
      ).toMatchObject({
        project: { stage: 'research' },
        research: { stage: 'collecting', approved: false },
        next: { stage: 'strategy', prompt: 'research_market_and_audience' },
      });
      expect(
        (await call(owner.subject, 'POST', `${launchBase}/strategy/start`)).json(),
      ).toMatchObject({ details: { reason: 'research_not_approved' } });

      const client = await seedMember(owner.tenantId, 'client_approver');
      expect((await call(client.subject, 'GET', researchBase)).statusCode).toBe(200);
      expect((await call(client.subject, 'POST', `${launchBase}/intake/approve`)).statusCode).toBe(
        403,
      );
      expect(
        (await call(client.subject, 'POST', `${researchBase}/decide`, { decision: 'approve' }))
          .statusCode,
      ).toBe(403);
      expect(
        (
          await call(client.subject, 'POST', `${researchBase}/competitors`, {
            name: 'Other',
            siteUrl: 'https://other.example/',
          })
        ).statusCode,
      ).toBe(403);
      const outsider = await seed('agency_owner');
      for (const path of ['launch', 'research']) {
        expect(
          (
            await call(
              outsider.subject,
              'GET',
              `/v1/tenants/${outsider.tenantId}/brands/${brandId}/${path}`,
            )
          ).statusCode,
        ).toBe(404);
      }
    });

    it('keeps the client’s words, stops a design that contradicts them, and hides it all from the client', async () => {
      const owner = await seed('agency_owner');
      const ownerBase = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', ownerBase, { name: 'Calm Brand' })).json<{
        id: string;
      }>().id;
      const base = `${ownerBase}/${brandId}/client-read`;
      const today = '2026-12-01';
      expect((await call(owner.subject, 'GET', base)).json()).toMatchObject({ state: 'empty' });

      const words = await call(owner.subject, 'POST', `${base}/statements`, {
        items: [
          {
            voice: 'client',
            quote: 'อยากให้เห็นงานจริงก่อน โทร 081-234-5678',
            saidOn: today,
          },
          { voice: 'forwarded', quote: 'Use generous white space', saidOn: today },
        ],
      });
      expect(words.statusCode).toBe(200);
      const [own, advice] = words.json<{ recorded: { id: string; quote: string }[] }>().recorded;
      expect(own?.quote).toContain('อยากให้เห็นงานจริงก่อน');
      expect(own?.quote).not.toContain('081-234-5678');

      const read = {
        summary: 'แบรนด์มาก่อนตัวบุคคล',
        priorities: ['แบรนด์'],
        meanings: [
          { statementId: own?.id, meaning: 'เปิดหน้าด้วยแบรนด์' },
          { statementId: advice?.id, meaning: 'เว้นที่ว่าง' },
        ],
        rules: [{ text: 'ภาพแรกไม่ใช่รูปผู้ก่อตั้ง', statementIds: [own?.id] }],
      };
      const partial = await call(owner.subject, 'PUT', base, {
        ...read,
        meanings: read.meanings.slice(0, 1),
      });
      expect(partial.statusCode).toBe(409);
      expect(partial.json()).toMatchObject({ details: { reason: 'statements_unaccounted' } });
      expect((await call(owner.subject, 'PUT', base, read)).json()).toMatchObject({ version: 1 });

      const check = await call(owner.subject, 'POST', `${base}/checks`, {
        readVersion: 1,
        designName: 'หน้าแรก',
        designLook: 'รูปผู้ก่อตั้งเต็มจอ',
        answers: [
          { statementId: own?.id, result: 'contradicts', seenIn: 'รูปผู้ก่อตั้งเต็มจอ' },
          { statementId: advice?.id, result: 'answers', seenIn: 'พื้นที่ว่างรอบหัวเรื่อง' },
        ],
      });
      const { id: checkId, outcome } = check.json<{ id: string; outcome: string }>();
      expect(outcome).toBe('not_ready');
      const design = {
        round: '1',
        name: 'หน้าแรก',
        look: 'รูปผู้ก่อตั้งเต็มจอ',
        shownOn: today,
        checkId,
      };
      expect((await call(owner.subject, 'POST', `${base}/designs`, design)).json()).toMatchObject({
        details: { reason: 'design_not_ready' },
      });
      const shown = await call(owner.subject, 'POST', `${base}/designs`, {
        ...design,
        shownReason: 'ลูกค้าขอดูเทียบ',
      });
      expect(shown.statusCode).toBe(200);
      expect((await call(owner.subject, 'GET', base)).json()).toMatchObject({
        state: 'ready',
        designs: [{ checkOutcome: 'not_ready', shownReason: 'ลูกค้าขอดูเทียบ' }],
        checks: [{ contradictions: [{ statementId: own?.id, voice: 'client' }] }],
      });

      expect(
        (await call(owner.subject, 'POST', `${base}/statements/${String(own?.id)}/erase`))
          .statusCode,
      ).toBe(204);
      expect((await call(owner.subject, 'GET', base)).json()).toMatchObject({ state: 'stale' });

      const client = await seedMember(owner.tenantId, 'client_admin');
      expect((await call(client.subject, 'GET', base)).statusCode).toBe(403);
      const outsider = await seed('agency_owner');
      expect(
        (
          await call(
            outsider.subject,
            'GET',
            `/v1/tenants/${outsider.tenantId}/brands/${brandId}/client-read`,
          )
        ).statusCode,
      ).toBe(404);
    });

    it('runs a budget proposal from guardrails to a manual application, and honours the kill switch', async () => {
      const owner = await seed('agency_owner');
      const ownerBase = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', ownerBase, { name: 'Media Brand' })).json<{
        id: string;
      }>().id;
      const media = `${ownerBase}/${brandId}/media`;
      const connection = await call(owner.subject, 'POST', `${ownerBase}/${brandId}/connections`, {
        provider: 'meta_ads',
        externalAccount: '555000111',
        accessToken: `EAAGe2e${'m'.repeat(80)}`,
      });
      expect(connection.statusCode).toBe(201);
      // NOW is 2026-12-01 in Bangkok, so the 7-day window ends 2026-11-30.
      await withClient(adminUrl, (client) =>
        client.query(
          `INSERT INTO analytics.meta_ads_daily
             (tenant_id, connection_id, date, campaign_id, campaign_name, impressions, clicks,
              spend_minor, currency, leads, purchases, purchase_value_minor, sync_run_id)
           VALUES ($1, $2, '2026-11-30', '11', 'Home sessions', 1000, 50, 70000, 'THB', 7, 1, 350000, $3),
                  ($1, $2, '2026-11-20', '11', 'Home sessions', 1000, 50, 80000, 'THB', 4, 0, 0, $3),
                  ($1, $2, '2026-11-29', '22', 'Workshops', 500, 10, 140000, 'THB', 10, 0, 0, $3)`,
          [owner.tenantId, connection.json<{ id: string }>().id, uuidV7Generator.next()],
        ),
      );

      const performance = await call(owner.subject, 'GET', `${media}/performance?window=7`);
      expect(performance.statusCode).toBe(200);
      expect(performance.json()).toMatchObject({
        asOf: '2026-11-30',
        guardrailsConfigured: false,
        killSwitch: { state: 'active' },
        campaigns: [
          { campaignId: '22', current: { spendMinor: 140_000, cplMinor: 14_000 } },
          {
            campaignId: '11',
            automationAllowed: false,
            current: { spendMinor: 70_000, leads: 7, cplMinor: 10_000, roasBp: 50_000 },
            trend: { cplBp: -5_000 },
          },
        ],
      });

      const proposal = {
        windowDays: 7,
        changes: [
          { campaignId: '11', currentDailyBudgetMinor: 10_000, proposedDailyBudgetMinor: 12_000 },
        ],
        rationale: 'CPL ของ Home sessions ลดลงครึ่งหนึ่ง เพิ่มงบ 20%',
      };
      // Unconfigured: the preview says why, and drafting is refused.
      const early = await call(owner.subject, 'POST', `${media}/proposals/preview`, proposal);
      expect(early.json()).toMatchObject({
        allowed: false,
        violations: [
          { code: 'guardrails_not_configured' },
          { code: 'campaign_not_allowed', campaignId: '11' },
          { code: 'no_spend_cap', currency: 'THB' },
        ],
      });
      expect((await call(owner.subject, 'POST', `${media}/proposals`, proposal)).statusCode).toBe(
        409,
      );

      const guardrails = await call(owner.subject, 'PUT', `${media}/guardrails`, {
        maxChangeBp: 3_000,
        proposalValidityDays: 7,
        spendCaps: [{ currency: 'THB', dailyCapMinor: 50_000, monthlyCapMinor: 1_500_000 }],
        allowedCampaignIds: ['11', '22'],
      });
      expect(guardrails.statusCode).toBe(200);
      expect(guardrails.json()).toMatchObject({
        configured: true,
        settingsUpdatedBy: owner.userId,
      });

      const drafted = await call(owner.subject, 'POST', `${media}/proposals`, proposal);
      expect(drafted.statusCode).toBe(201);
      const draft = drafted.json<{ id: string }>();
      expect(drafted.json()).toMatchObject({
        status: 'draft',
        asOf: '2026-11-30',
        changes: [
          {
            campaignId: '11',
            campaignName: 'Home sessions',
            deltaMinor: 2_000,
            changeBp: 2_000,
            cited: { current: { cplMinor: 10_000 } },
          },
        ],
        // 12,000 for 11 + 20,000 (22's 7-day average) a day, 31 days of December left.
        projections: [
          { currency: 'THB', projectedDailyMinor: 32_000, projectedMonthlyMinor: 992_000 },
        ],
        allowedActions: ['edit', 'delete', 'submit'],
      });
      const proposalUrl = `${media}/proposals/${draft.id}`;

      const submitted = await call(owner.subject, 'POST', `${proposalUrl}/submit`);
      expect(submitted.statusCode).toBe(200);
      const approvalId = submitted.json<{ submission: { approvalId: string } }>().submission
        .approvalId;
      // The generic approvals route refuses a budget proposal: it is decided on its own page.
      const generic = await call(
        owner.subject,
        'POST',
        `/v1/tenants/${owner.tenantId}/approvals/${approvalId}/decision`,
        { decision: 'approve' },
      );
      expect(generic.statusCode).toBe(409);

      const approved = await call(owner.subject, 'POST', `${proposalUrl}/approve`, { note: 'ok' });
      expect(approved.json()).toMatchObject({
        status: 'approved',
        allowedActions: ['mark_applied'],
      });
      const applied = await call(owner.subject, 'POST', `${proposalUrl}/mark-applied`, {
        note: 'ปรับงบใน Ads Manager แล้ว',
      });
      expect(applied.json()).toMatchObject({ status: 'applied_manually' });
      const details = await call(owner.subject, 'GET', proposalUrl);
      expect(details.json()).toMatchObject({
        snapshot: { asOf: '2026-11-30', campaigns: [{ campaignId: '22' }, { campaignId: '11' }] },
        killSwitch: { state: 'active' },
      });

      // The kill switch: recorded with who and why; new proposals are refused while it is stopped.
      const stopped = await call(owner.subject, 'PUT', `${media}/kill-switch`, {
        state: 'stopped',
        reason: 'overspend',
      });
      expect(stopped.json()).toMatchObject({
        killSwitch: { state: 'stopped', reason: 'overspend', changedBy: owner.userId },
      });
      expect((await call(owner.subject, 'POST', `${media}/proposals`, proposal)).statusCode).toBe(
        409,
      );
      const listed = await call(owner.subject, 'GET', `${media}/proposals`);
      expect(listed.json()).toMatchObject({
        items: [{ id: draft.id, status: 'applied_manually' }],
        killSwitch: { state: 'stopped' },
      });

      const audit = await withClient(adminUrl, (client) =>
        client.query<{ action: string }>(
          `SELECT action FROM core.audit_events WHERE tenant_id = $1 AND action LIKE 'media.%' ORDER BY seq`,
          [owner.tenantId],
        ),
      );
      expect(audit.rows.map((row) => row.action)).toEqual([
        'media.guardrails_updated',
        'media.proposal_drafted',
        'media.proposal_submitted',
        'media.proposal_approved',
        'media.proposal_applied',
        'media.kill_switch_stopped',
      ]);

      // Another tenant's member reaches nothing; a viewer reads but cannot draft or stop.
      const stranger = await seed('agency_owner');
      expect((await call(stranger.subject, 'GET', proposalUrl)).statusCode).toBe(404);
      const viewer = await seed('client_viewer');
      await withClient(adminUrl, (client) =>
        client.query(
          'INSERT INTO core.memberships (id, tenant_id, user_id, role) VALUES ($1, $2, $3, $4)',
          [uuidV7Generator.next(), owner.tenantId, viewer.userId, 'client_viewer'],
        ),
      );
      expect((await call(viewer.subject, 'GET', `${media}/guardrails`)).statusCode).toBe(200);
      expect(
        (
          await call(viewer.subject, 'PUT', `${media}/kill-switch`, {
            state: 'active',
            reason: 'issue_resolved',
          })
        ).statusCode,
      ).toBe(403);
      expect((await call(viewer.subject, 'POST', `${media}/proposals`, proposal)).statusCode).toBe(
        403,
      );
    });
  });

  describe('Booking', () => {
    const call = async (
      subject: string,
      method: 'GET' | 'POST' | 'PUT' | 'DELETE',
      url: string,
      payload?: Record<string, unknown>,
    ) =>
      app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${await issuer.sign({ sub: subject })}` },
        ...(payload !== undefined && { payload }),
      });

    it('runs catalogue → free slots → request → confirm with an encrypted customer, and refuses a double booking', async () => {
      const owner = await seed('agency_owner');
      const brandId = (
        await call(owner.subject, 'POST', `/v1/tenants/${owner.tenantId}/brands`, {
          name: 'Sound Healing',
        })
      ).json<{ id: string }>().id;
      const base = `/v1/tenants/${owner.tenantId}/brands/${brandId}/booking`;

      const service = (
        await call(owner.subject, 'POST', `${base}/services`, {
          name: 'Sound bath at home',
          durationMinutes: 60,
          bufferMinutes: 15,
          priceMinor: 350_000,
          currency: 'THB',
          audience: 'b2c',
          active: true,
        })
      ).json<{ id: string }>();
      const area = (
        await call(owner.subject, 'POST', `${base}/areas`, {
          name: 'Sathorn',
          travelMinutes: 30,
          active: true,
        })
      ).json<{ id: string }>();
      const provider = (
        await call(owner.subject, 'POST', `${base}/providers`, {
          displayName: 'Ploy',
          active: true,
          serviceIds: [service.id],
        })
      ).json<{ id: string }>();
      const week = await call(
        owner.subject,
        'PUT',
        `${base}/providers/${provider.id}/weekly-hours`,
        {
          windows: [{ weekday: 1, startMinute: 540, endMinute: 1080 }],
        },
      );
      expect(week.statusCode).toBe(200);

      const slots = await call(
        owner.subject,
        'GET',
        `${base}/availability?serviceId=${service.id}&areaId=${area.id}&from=2026-12-07&to=2026-12-07`,
      );
      const first = slots.json<{ items: { providerId: string; startsAt: string }[] }>().items[0];
      expect(first).toEqual({
        providerId: provider.id,
        startsAt: '2026-12-07T02:30:00.000Z',
        endsAt: '2026-12-07T03:30:00.000Z',
      });

      const customer = await call(owner.subject, 'POST', `${base}/customers`, {
        name: 'สมชาย ใจดี',
        phone: '081-234-5678',
        address: '99 ซอยสาทร 11',
      });
      expect(customer.statusCode).toBe(201);
      const customerId = customer.json<{ id: string }>().id;
      const stored = await withClient(adminUrl, async (client) => {
        const row = await client.query<{ everything: string }>(
          'SELECT row_to_json(c)::text AS everything FROM booking.customers c WHERE id = $1',
          [customerId],
        );
        return row.rows[0]?.everything ?? '';
      });
      expect(stored).not.toContain('สมชาย');
      expect(stored).not.toContain('66812345678');

      const request = {
        serviceId: service.id,
        areaId: area.id,
        providerId: provider.id,
        startsAt: first?.startsAt ?? '',
        channel: 'console',
      };
      const booked = await call(owner.subject, 'POST', `${base}/bookings`, request);
      expect(booked.statusCode).toBe(201);
      const bookingId = booked.json<{ id: string }>().id;
      expect(booked.json()).toMatchObject({ status: 'requested', priceMinor: 350_000 });
      const clash = await call(owner.subject, 'POST', `${base}/bookings`, {
        ...request,
        startsAt: '2026-12-07T03:00:00.000Z',
      });
      expect(clash.statusCode).toBe(409);

      const confirmed = await call(owner.subject, 'POST', `${base}/bookings/${bookingId}/confirm`, {
        customerId,
      });
      expect(confirmed.json()).toMatchObject({ status: 'confirmed', customerId });
      const read = await call(owner.subject, 'GET', `${base}/customers/${customerId}`);
      expect(read.json()).toMatchObject({ name: 'สมชาย ใจดี', phone: '+66812345678' });

      const facts = await withClient(adminUrl, async (client) => {
        const events = await client.query<{ event_type: string }>(
          'SELECT event_type FROM core.outbox_events WHERE tenant_id = $1 ORDER BY id',
          [owner.tenantId],
        );
        const reads = await client.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM core.audit_events WHERE tenant_id = $1 AND action = 'booking.customer_read'",
          [owner.tenantId],
        );
        return { events: events.rows.map((row) => row.event_type), reads: reads.rows[0]?.n };
      });
      expect(facts.events).toEqual(['booking.requested', 'booking.confirmed']);
      expect(facts.reads).toBe(1);

      // Another tenant's member sees nothing, even with every id.
      const outsider = await seed('agency_owner');
      const foreign = `/v1/tenants/${outsider.tenantId}/brands/${brandId}/booking`;
      expect(
        (await call(outsider.subject, 'GET', `${foreign}/bookings/${bookingId}`)).statusCode,
      ).toBe(404);
      expect(
        (await call(outsider.subject, 'GET', `${foreign}/customers/${customerId}`)).statusCode,
      ).toBe(404);
    });

    it('lets a strategist read the schedule but not customers, and not change bookings', async () => {
      const strategist = await seed('strategist');
      const base = `/v1/tenants/${strategist.tenantId}/brands/${uuidV7Generator.next()}/booking`;
      expect((await call(strategist.subject, 'GET', `${base}/services`)).statusCode).toBe(200);
      expect(
        (await call(strategist.subject, 'GET', `${base}/customers/${uuidV7Generator.next()}`))
          .statusCode,
      ).toBe(403);
      expect(
        (
          await call(strategist.subject, 'POST', `${base}/customers`, {
            name: 'A',
            phone: '0812345678',
          })
        ).statusCode,
      ).toBe(403);
    });
  });

  describe('B2B pipeline', () => {
    const call = async (
      subject: string,
      method: 'GET' | 'POST' | 'PUT' | 'PATCH',
      url: string,
      payload?: Record<string, unknown>,
    ) =>
      app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${await issuer.sign({ sub: subject })}` },
        ...(payload !== undefined && { payload }),
      });

    it('records accounts, contacts and deals, and routes outreach and proposals through approvals', async () => {
      const owner = await seed('agency_owner');
      const brands = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', brands, { name: 'Pipeline Brand' })).json<{
        id: string;
      }>().id;
      const base = `${brands}/${brandId}/pipeline`;

      const icp = await call(owner.subject, 'PUT', `${base}/icp`, {
        industries: ['Technology'],
        sizeBands: ['201_500'],
        regions: ['Bangkok'],
        roles: ['HR Director'],
      });
      expect(icp.json()).toMatchObject({ configured: true, stageProbabilities: { lead: 10 } });

      const account = await call(owner.subject, 'POST', `${base}/accounts`, {
        name: 'Siam Tech Co., Ltd.',
        website: 'https://siamtech.example',
        source: 'public_website',
      });
      expect(account.statusCode).toBe(201);
      const accountId = account.json<{ id: string }>().id;
      const contact = await call(owner.subject, 'POST', `${base}/accounts/${accountId}/contacts`, {
        fullName: 'คุณสมหญิง ใจดี',
        role: 'HR Director',
        email: 'somying@siamtech.example',
        source: 'event',
      });
      expect(contact.statusCode).toBe(201);
      const contactId = contact.json<{ id: string }>().id;
      const deal = await call(owner.subject, 'POST', `${base}/deals`, {
        accountId,
        title: 'Workshop Q1',
        valueMinor: 12_000_000,
        expectedCloseDate: '2027-01-15',
      });
      expect(deal.json()).toMatchObject({ stage: 'lead', currency: 'THB' });
      const dealId = deal.json<{ id: string }>().id;
      for (const stage of ['contacted', 'proposal_sent']) {
        expect(
          (await call(owner.subject, 'POST', `${base}/deals/${dealId}/stage`, { stage }))
            .statusCode,
        ).toBe(200);
      }
      expect(
        (await call(owner.subject, 'POST', `${base}/deals/${dealId}/stage`, { stage: 'lead' }))
          .statusCode,
      ).toBe(409);
      const forecast = await call(owner.subject, 'GET', `${base}/forecast`);
      expect(forecast.json()).toMatchObject({
        currencies: [{ currency: 'THB', weightedTotalMinor: 6_000_000 }],
      });

      const draft = await call(owner.subject, 'POST', `${base}/outreach`, {
        contactId,
        dealId,
        channel: 'email',
        subject: 'Sound bath สำหรับทีม',
        body: 'เรียน คุณสมหญิง',
      });
      expect(draft.statusCode).toBe(201);
      const draftId = draft.json<{ id: string }>().id;
      const submitted = await call(owner.subject, 'POST', `${base}/outreach/${draftId}/submission`);
      const approvalId = submitted.json<{ approvalId: string }>().approvalId;
      const queue = await call(owner.subject, 'GET', `/v1/tenants/${owner.tenantId}/approvals`);
      expect(queue.json()).toMatchObject({
        items: [
          { id: approvalId, kind: 'pipeline.outreach', payload: { outreachDraftId: draftId } },
        ],
      });
      // The generic queue cannot decide it: pipeline.approve decides, with the draft.
      const generic = await call(
        owner.subject,
        'POST',
        `/v1/tenants/${owner.tenantId}/approvals/${approvalId}/decision`,
        { decision: 'approve' },
      );
      expect(generic.statusCode).toBe(409);
      const approved = await call(owner.subject, 'POST', `${base}/outreach/${draftId}/decision`, {
        decision: 'approve',
      });
      expect(approved.json()).toMatchObject({ status: 'approved', decidedBy: owner.userId });
      const sent = await call(owner.subject, 'POST', `${base}/outreach/${draftId}/sent`);
      expect(sent.json()).toMatchObject({ status: 'sent', sentBy: owner.userId });
      const approvalRow = await withClient(adminUrl, (client) =>
        client.query<{ status: string; decided_by: string }>(
          'SELECT status, decided_by FROM core.approval_requests WHERE id = $1',
          [approvalId],
        ),
      );
      expect(approvalRow.rows).toEqual([{ status: 'approved', decided_by: owner.userId }]);

      const optedOut = await call(owner.subject, 'POST', `${base}/contacts/${contactId}/opt-out`);
      expect(optedOut.json()).toMatchObject({ optedOut: true });
      const refused = await call(owner.subject, 'POST', `${base}/outreach`, {
        contactId,
        channel: 'linkedin',
        body: 'สวัสดีครับ',
      });
      expect(refused.statusCode).toBe(409);

      const proposal = await call(owner.subject, 'POST', `${base}/proposals`, {
        dealId,
        title: 'Sound bath workshop',
        lines: [{ description: 'Workshop 90 นาที', quantity: 2, unitPriceMinor: 2_500_000 }],
        discountMinor: 100_000,
        validUntil: '2026-12-31',
        bodyMarkdown: '# ข้อเสนอ',
      });
      expect(proposal.json()).toMatchObject({
        subtotalMinor: 5_000_000,
        vatMinor: 343_000,
        totalMinor: 5_243_000,
        status: 'draft',
      });
      const proposalId = proposal.json<{ id: string }>().id;
      await call(owner.subject, 'POST', `${base}/proposals/${proposalId}/submission`);
      const decided = await call(
        owner.subject,
        'POST',
        `${base}/proposals/${proposalId}/decision`,
        {
          decision: 'reject',
          note: 'ปรับราคา',
        },
      );
      expect(decided.json()).toMatchObject({ status: 'rejected', decisionNote: 'ปรับราคา' });

      const audit = await withClient(adminUrl, (client) =>
        client.query<{ action: string; metadata: unknown }>(
          "SELECT action, metadata FROM core.audit_events WHERE tenant_id = $1 AND action LIKE 'pipeline.%' ORDER BY seq",
          [owner.tenantId],
        ),
      );
      expect(audit.rows.map((row) => row.action)).toContain('pipeline.outreach_approved');
      const text = JSON.stringify(audit.rows);
      for (const personal of ['somying', 'สมหญิง', 'เรียน']) expect(text).not.toContain(personal);

      const outsider = await seed('agency_owner');
      expect(
        (
          await call(
            outsider.subject,
            'GET',
            `/v1/tenants/${outsider.tenantId}/brands/${brandId}/pipeline/accounts`,
          )
        ).statusCode,
      ).toBe(404);
      const viewer = await seed('engineer');
      expect(
        (
          await call(
            viewer.subject,
            'GET',
            `/v1/tenants/${viewer.tenantId}/brands/${brandId}/pipeline/deals`,
          )
        ).statusCode,
      ).toBe(403);
    });
  });

  describe('Progress reporting', () => {
    const call = async (
      subject: string,
      method: 'GET' | 'POST',
      url: string,
      payload?: Record<string, unknown>,
    ) =>
      app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${await issuer.sign({ sub: subject })}` },
        ...(payload !== undefined && { payload }),
      });

    it('freezes a baseline before marketing and reports the last week against it, with RLS and audit', async () => {
      const owner = await seed('agency_owner');
      const brands = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', brands, { name: 'Progress Brand' })).json<{
        id: string;
      }>().id;
      const base = `${brands}/${brandId}/progress`;
      const record = (payload: Record<string, unknown>) =>
        call(owner.subject, 'POST', `${base}/observations`, payload);

      // Before marketing (1 Nov): 28 inquiries over the 28 days, 120 LINE friends on 31 Oct.
      expect(
        (
          await record({
            metric: 'inquiries',
            from: '2026-10-04',
            to: '2026-10-31',
            value: 28,
            source: 'client',
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await record({
            metric: 'line_friends',
            from: '2026-10-31',
            value: 120,
            source: 'public_page',
            sourceUrl: 'https://page.line.me/progress',
          })
        ).statusCode,
      ).toBe(200);
      // Overlapping a recorded range is refused.
      expect(
        (
          await record({
            metric: 'inquiries',
            from: '2026-10-30',
            to: '2026-11-05',
            value: 3,
            source: 'client',
          })
        ).statusCode,
      ).toBe(409);

      const captured = await call(owner.subject, 'POST', `${base}/baselines`, {
        marketingStart: '2026-11-01',
      });
      expect(captured.statusCode).toBe(201);
      expect(captured.json()).toMatchObject({
        marketingStart: '2026-11-01',
        windowDays: 28,
        window: { start: '2026-10-04', end: '2026-10-31' },
        status: 'current',
      });
      const frozen = captured.json<{
        metrics: { metric: string; status: string; value?: number }[];
      }>().metrics;
      expect(frozen.find((row) => row.metric === 'inquiries')).toMatchObject({
        status: 'measured',
        value: 28,
        coveredDays: 28,
      });
      expect(frozen.find((row) => row.metric === 'line_friends')).toMatchObject({
        status: 'measured',
        value: 120,
        observedOn: '2026-10-31',
      });
      expect(frozen.find((row) => row.metric === 'search_clicks')).toMatchObject({
        status: 'not_tracked',
      });
      // One current baseline: replacing it needs a reason.
      expect(
        (await call(owner.subject, 'POST', `${base}/baselines`, { marketingStart: '2026-11-01' }))
          .statusCode,
      ).toBe(409);

      // The last complete week (23–29 Nov): 21 inquiries, 150 friends.
      await record({
        metric: 'inquiries',
        from: '2026-11-23',
        to: '2026-11-29',
        value: 21,
        source: 'client',
      });
      await record({
        metric: 'line_friends',
        from: '2026-11-29',
        value: 150,
        source: 'platform_insights',
      });
      const report = await call(owner.subject, 'GET', `${base}/report?period=week`);
      expect(report.statusCode).toBe(200);
      const body = report.json<{
        period: unknown;
        inProgress: boolean;
        rows: {
          metric: string;
          verdict: string;
          comparedWith: string | null;
          vsBaseline?: unknown;
        }[];
        untracked: string[];
        improved: string[];
      }>();
      expect(body.period).toEqual({
        kind: 'week',
        start: '2026-11-23',
        end: '2026-11-29',
        days: 7,
      });
      expect(body.inProgress).toBe(false);
      expect(body.rows.find((row) => row.metric === 'inquiries')).toMatchObject({
        verdict: 'improved',
        comparedWith: 'baseline',
        vsBaseline: { difference: 2, changePct: 200 },
      });
      expect(body.rows.find((row) => row.metric === 'line_friends')).toMatchObject({
        verdict: 'improved',
        vsBaseline: { difference: 30, changePct: 25 },
      });
      expect(body.improved).toEqual(expect.arrayContaining(['inquiries', 'line_friends']));
      expect(body.untracked).toContain('search_clicks');

      // Another tenant sees nothing, even with both ids.
      const outsider = await seed('agency_owner');
      expect((await call(outsider.subject, 'GET', `${base}/baselines`)).statusCode).toBe(404);
      expect(
        (
          await call(
            outsider.subject,
            'GET',
            `/v1/tenants/${outsider.tenantId}/brands/${brandId}/progress/report?period=month`,
          )
        ).statusCode,
      ).toBe(404);

      const audited = await withClient(adminUrl, (client) =>
        client.query(
          "SELECT action FROM core.audit_events WHERE tenant_id = $1 AND action LIKE 'reporting.%' ORDER BY seq",
          [owner.tenantId],
        ),
      );
      expect(audited.rows.map((row: { action: string }) => row.action)).toEqual([
        'reporting.observation_recorded',
        'reporting.observation_recorded',
        'reporting.baseline_captured',
        'reporting.observation_recorded',
        'reporting.observation_recorded',
      ]);
    });
  });

  describe('Local Search', () => {
    const call = async (
      subject: string,
      method: 'GET' | 'POST' | 'PUT',
      url: string,
      payload?: Record<string, unknown>,
    ) =>
      app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${await issuer.sign({ sub: subject })}` },
        ...(payload !== undefined && { payload }),
      });

    it('records a listing, imports de-identified reviews, escalates and routes the reply through its own approval', async () => {
      const owner = await seed('agency_owner');
      const brands = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', brands, { name: 'Lampang Solar' })).json<{
        id: string;
      }>().id;
      expect(
        (
          await call(owner.subject, 'PUT', `${brands}/${brandId}/business-model`, {
            businessModel: 'quote_project',
            claimPacks: ['financial_return'],
          })
        ).statusCode,
      ).toBe(200);
      const base = `${brands}/${brandId}/local-search`;
      interface Report {
        readonly requirements: readonly { readonly key: string; readonly status: string }[];
      }
      const readiness = async () =>
        Object.fromEntries(
          (await call(owner.subject, 'GET', `${brands}/${brandId}/onboarding/readiness`))
            .json<Report>()
            .requirements.filter((row) => row.key.startsWith('local_search.'))
            .map((row) => [row.key, row.status]),
        );
      expect(await readiness()).toEqual({
        'local_search.google_business_profile_manager': 'missing',
        'local_search.location_verified': 'missing',
      });

      const location = await call(owner.subject, 'POST', `${base}/locations`, {
        placeId: 'ChIJfictionalLampang01',
        reviewUrl: 'https://g.page/r/fictional-lampang/review',
        name: 'Lampang Solar',
        categories: ['Solar energy contractor'],
        verified: true,
        managerAccess: true,
      });
      expect(location.statusCode).toBe(201);
      const locationId = location.json<{ id: string }>().id;
      expect(await readiness()).toEqual({
        'local_search.google_business_profile_manager': 'verified',
        'local_search.location_verified': 'verified',
      });

      const rating = await call(owner.subject, 'POST', `${base}/locations/${locationId}/ratings`, {
        capturedOn: '2026-11-30',
        rating: 4.6,
        reviewCount: 18,
      });
      expect(rating.json()).toMatchObject({ rating: 4.6, ratingX100: 460, reviewCount: 18 });

      const csv = [
        'review_id,reviewer,rating,date,text',
        'fictional-r1,สมชาย ทดสอบ,2,2026-11-28,สมชาย รอช่างนานมาก โทร 0812345678',
        'fictional-r2,Anna Example,5,2026-11-29,Great work by the team',
      ].join('\n');
      const imported = await call(
        owner.subject,
        'POST',
        `${base}/locations/${locationId}/reviews/import`,
        { csv },
      );
      expect(imported.json()).toMatchObject({ received: 2, imported: 2, escalated: 1 });
      expect(imported.body).not.toContain('สมชาย');
      expect(imported.body).not.toContain('0812345678');
      const again = await call(
        owner.subject,
        'POST',
        `${base}/locations/${locationId}/reviews/import`,
        { csv },
      );
      expect(again.json()).toMatchObject({ imported: 0, duplicates: 2 });

      const negative = await call(owner.subject, 'GET', `${base}/reviews?escalation=open`);
      const [review] = negative.json<{ items: { id: string; rating: number }[] }>().items;
      expect(review).toMatchObject({ rating: 2 });
      const reviewId = review?.id ?? '';

      const refused = await call(owner.subject, 'POST', `${base}/reviews/${reviewId}/replies`, {
        body: 'ขอบคุณค่ะ เราคืนเงินให้เต็มจำนวน',
      });
      expect(refused.statusCode).toBe(400);
      const drafted = await call(owner.subject, 'POST', `${base}/reviews/${reviewId}/replies`, {
        body: 'ขออภัยในความไม่สะดวกค่ะ รบกวนติดต่อเราทางไลน์ของร้าน เพื่อให้ทีมงานดูแลต่อค่ะ',
      });
      expect(drafted.statusCode).toBe(201);
      const replyId = drafted.json<{ id: string }>().id;
      const submitted = await call(owner.subject, 'POST', `${base}/replies/${replyId}/submit`);
      expect(submitted.json()).toMatchObject({ status: 'pending_approval' });
      const approvalId = submitted.json<{ approvalId: string }>().approvalId;
      const queue = await call(owner.subject, 'GET', `/v1/tenants/${owner.tenantId}/approvals`);
      expect(queue.json()).toMatchObject({
        items: [
          {
            id: approvalId,
            kind: 'local_search.review_reply',
            payload: { replyId, reviewId, rating: 2 },
          },
        ],
      });
      // The generic queue cannot decide it: local_search.approve decides, with the reply.
      const generic = await call(
        owner.subject,
        'POST',
        `/v1/tenants/${owner.tenantId}/approvals/${approvalId}/decision`,
        { decision: 'approve' },
      );
      expect(generic.statusCode).toBe(409);
      const approved = await call(owner.subject, 'POST', `${base}/replies/${replyId}/approve`, {
        note: 'ok',
      });
      expect(approved.json()).toMatchObject({ status: 'approved', decidedBy: owner.userId });
      const posted = await call(owner.subject, 'POST', `${base}/replies/${replyId}/mark-posted`);
      expect(posted.json()).toMatchObject({ status: 'posted', postedBy: owner.userId });
      const approvalRow = await withClient(adminUrl, (client) =>
        client.query<{ status: string; decided_by: string }>(
          'SELECT status, decided_by FROM core.approval_requests WHERE id = $1',
          [approvalId],
        ),
      );
      expect(approvalRow.rows).toEqual([{ status: 'approved', decided_by: owner.userId }]);

      // An approval request that expired meanwhile cannot be decided: the reply stays pending.
      const positive = (
        await call(owner.subject, 'GET', `${base}/reviews?locationId=${locationId}`)
      )
        .json<{ items: { id: string; rating: number }[] }>()
        .items.find((row) => row.rating === 5);
      const thanks = await call(
        owner.subject,
        'POST',
        `${base}/reviews/${positive?.id ?? ''}/replies`,
        {
          body: 'ขอบคุณมากค่ะ ดีใจที่ทีมงานดูแลได้ดี',
        },
      );
      const thanksId = thanks.json<{ id: string }>().id;
      const pending = await call(owner.subject, 'POST', `${base}/replies/${thanksId}/submit`);
      await withClient(adminUrl, (client) =>
        client.query("UPDATE core.approval_requests SET status = 'expired' WHERE id = $1", [
          pending.json<{ approvalId: string }>().approvalId,
        ]),
      );
      const late = await call(owner.subject, 'POST', `${base}/replies/${thanksId}/approve`, {});
      expect(late.statusCode).toBe(409);
      expect(
        (await call(owner.subject, 'GET', `${base}/replies/${thanksId}`)).json(),
      ).toMatchObject({ status: 'pending_approval' });

      const outbox = await withClient(adminUrl, (client) =>
        client.query<{ payload: Record<string, unknown> }>(
          "SELECT payload FROM core.outbox_events WHERE tenant_id = $1 AND event_type = 'local_search.negative_review_escalated'",
          [owner.tenantId],
        ),
      );
      expect(outbox.rows.map((row) => row.payload)).toEqual([
        { reviewId, brandId, locationId, rating: 2 },
      ]);
      const audit = await withClient(adminUrl, (client) =>
        client.query<{ action: string; metadata: unknown }>(
          "SELECT action, metadata FROM core.audit_events WHERE tenant_id = $1 AND action LIKE 'local_search.%' ORDER BY seq",
          [owner.tenantId],
        ),
      );
      expect(audit.rows.map((row) => row.action)).toEqual(
        expect.arrayContaining(['local_search.reviews_imported', 'local_search.reply_approved']),
      );
      const text = JSON.stringify([audit.rows, outbox.rows]);
      for (const personal of ['สมชาย', 'Anna', '0812345678']) expect(text).not.toContain(personal);

      // A won deal opens a review request draft for a quote_project brand (the worker's path).
      const pipeline = `${brands}/${brandId}/pipeline`;
      const accountId = (
        await call(owner.subject, 'POST', `${pipeline}/accounts`, {
          name: 'Fictional Factory Co., Ltd.',
          source: 'referral',
        })
      ).json<{ id: string }>().id;
      const dealId = (
        await call(owner.subject, 'POST', `${pipeline}/deals`, {
          accountId,
          title: 'Rooftop 50 kW',
          valueMinor: 150_000_000,
        })
      ).json<{ id: string }>().id;
      for (const stage of ['contacted', 'proposal_sent', 'won']) {
        expect(
          (await call(owner.subject, 'POST', `${pipeline}/deals/${dealId}/stage`, { stage }))
            .statusCode,
        ).toBe(200);
      }
      const opened = await localSearch.openTriggeredRequest({
        tenantId: owner.tenantId,
        brandId: brandId as BrandId,
        trigger: 'deal_won',
        triggerRef: dealId,
        contact: { kind: 'pipeline_account', ref: accountId },
      });
      expect(opened).toMatchObject({ ok: true, value: { outcome: 'opened' } });
      const requests = await call(owner.subject, 'GET', `${base}/review-requests`);
      expect(requests.json()).toMatchObject({
        items: [
          {
            trigger: 'deal_won',
            triggerRef: dealId,
            contact: { kind: 'pipeline_account', ref: accountId },
            status: 'draft',
            locationId,
          },
        ],
      });
      expect(requests.json<{ items: { message?: string }[] }>().items[0]?.message).toContain(
        'https://g.page/r/fictional-lampang/review',
      );

      const viewer = await seed('engineer');
      expect(
        (
          await call(
            viewer.subject,
            'GET',
            `/v1/tenants/${viewer.tenantId}/brands/${brandId}/local-search`,
          )
        ).statusCode,
      ).toBe(404);
    });

    it('imports the monthly Insights file by store code, corrects it, refuses an overlap and shows the comparison', async () => {
      const owner = await seed('agency_owner');
      const brands = `/v1/tenants/${owner.tenantId}/brands`;
      const brandId = (await call(owner.subject, 'POST', brands, { name: 'Example Nails' })).json<{
        id: string;
      }>().id;
      const base = `${brands}/${brandId}/local-search`;
      const location = await call(owner.subject, 'POST', `${base}/locations`, {
        placeId: 'ChIJfictionalNails001',
        storeCode: '14102936934552325159',
        name: 'Example Nails',
      });
      expect(location.statusCode).toBe(201);
      expect(location.json()).toMatchObject({ storeCode: '14102936934552325159' });
      const locationId = location.json<{ id: string }>().id;

      const header =
        'Store code,Business name,Address,Labels,"Google Search - Mobile","Google Search - Desktop","Google Maps - Mobile","Google Maps - Desktop",Calls,Messages,Bookings,Directions,Website clicks,Food orders,Food menu clicks,Hotel bookings';
      const description = ',,,,"d","d","d","d","d","d","d","d","d","d","d","d"';
      const file = (searchMobile: number) =>
        [
          header,
          description,
          `14102936934552325159,Example Nails,"A1, 2nd Floor, Example Mall",,${String(searchMobile)},204,786,52,179,0,0,218,60,0,0,0`,
          '999,Someone Else,"B1",,1,1,1,1,1,1,1,1,1,0,0,0',
        ].join('\r\n');
      const october = { periodStart: '2026-10-01', periodEnd: '2026-10-31' };
      const november = { periodStart: '2026-11-01', periodEnd: '2026-11-30' };
      const post = (dates: typeof october, csv: string) =>
        call(owner.subject, 'POST', `${base}/performance/import`, { ...dates, csv });

      const first = await post(october, file(1000));
      expect(first.statusCode).toBe(200);
      expect(first.json()).toMatchObject({
        created: 1,
        unmatched: 1,
        rows: [
          { status: 'created', locationId },
          { status: 'no_listing', storeCode: '999' },
        ],
      });
      expect((await post(october, file(1100))).json()).toMatchObject({ corrected: 1, created: 0 });
      // 20 Oct – 20 Nov shares days with October: refused, nothing written.
      const overlap = await post({ periodStart: '2026-10-20', periodEnd: '2026-11-20' }, file(5));
      expect(overlap.statusCode).toBe(409);
      expect(overlap.json()).toMatchObject({ details: { reason: 'period_overlap' } });
      expect((await post(november, file(1300))).json()).toMatchObject({ created: 1 });

      const terms = await call(
        owner.subject,
        'POST',
        `${base}/locations/${locationId}/search-terms`,
        {
          ...november,
          terms: [
            { term: 'Nail Salon Lampang', impressions: 40 },
            { term: 'nails near me', impressions: 15, isUpperBound: true },
            { term: 'call 081-234-5678', impressions: 2 },
          ],
        },
      );
      expect(terms.json()).toMatchObject({ recorded: 3, redacted: 1 });
      expect(terms.body).not.toContain('081-234-5678');

      const view = await call(owner.subject, 'GET', `${base}/performance`);
      expect(view.statusCode).toBe(200);
      expect(view.json()).toMatchObject({
        periods: [{ periodEnd: '2026-11-30' }, { periodEnd: '2026-10-31' }],
        comparisons: [{ locationId, figures: { profileViews: { change: 200 } } }],
        topTerms: [{ term: 'nail salon lampang', impressions: 40 }, { term: 'nails near me' }, {}],
        newestPeriodEnd: '2026-11-30',
        staleAfterDays: 40,
      });

      const manual = await call(
        owner.subject,
        'POST',
        `${base}/locations/${locationId}/performance`,
        {
          periodStart: '2026-12-01',
          periodEnd: '2026-12-01',
          counts: {
            searchMobile: 1,
            searchDesktop: 1,
            mapsMobile: 1,
            mapsDesktop: 1,
            calls: 1,
            messages: 1,
            bookings: 1,
            directions: 1,
            websiteClicks: 1,
          },
        },
      );
      expect(manual.json()).toMatchObject({ outcome: 'created', period: { source: 'manual' } });

      const audit = await withClient(adminUrl, (client) =>
        client.query<{ action: string; metadata: Record<string, unknown> }>(
          "SELECT action, metadata FROM core.audit_events WHERE tenant_id = $1 AND action LIKE 'local_search.%' ORDER BY seq",
          [owner.tenantId],
        ),
      );
      expect(audit.rows.map((row) => row.action)).toEqual(
        expect.arrayContaining([
          'local_search.insights_imported',
          'local_search.performance_recorded',
          'local_search.performance_corrected',
          'local_search.search_terms_recorded',
        ]),
      );
      const text = JSON.stringify(audit.rows);
      for (const typed of ['Example Mall', 'nails near me', '081-234-5678']) {
        expect(text).not.toContain(typed);
      }

      // Reading needs local_search.read: an outsider's tenant is a 404 and writes are refused.
      const outsider = await seed('engineer');
      expect(
        (
          await call(
            outsider.subject,
            'GET',
            `/v1/tenants/${outsider.tenantId}/brands/${brandId}/local-search/performance`,
          )
        ).statusCode,
      ).toBe(404);
    });
  });
});
