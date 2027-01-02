// Composition root and process entry point. Logic lives in tested modules.
import {
  createEmbedder,
  createAgentRuntime,
  createAnthropicGatewayFromOptions,
  createLedgerSpendGuard,
  createUnconfiguredEmbeddingGateway,
  createUnconfiguredModelGateway,
  createVoyageGateway,
} from '@agency-os/agent-runtime';
import {
  createAnalyticsStore,
  createAnomalyService,
  createAnomalyStore,
  createGa4Client,
  createGoogleTokenProvider,
  createSearchConsoleClient,
  createMetaAdsClient,
  createSyncService,
  createVaultCredentialReader,
  createGrowthDataStore,
  SCOPES,
} from '@agency-os/analytics';
import {
  createChannelTokenReader,
  createContentInsightsReader,
  createFileMediaStore,
  createIdeaResearcher,
  createItemEmbeddingService,
  createKyselyContentUnitOfWork,
  createMediaLinks,
  createChannelResultsRunner,
  createChannelTenantDirectory,
  createInstagramPostRunner,
  createMetaChannelReader,
  createMetaInstagramPostFinder,
  createMetaInsightsReader,
  createMetaPublisher,
  createInsightsRunner,
  createInsightsTenantDirectory,
  createPostingRunner,
  createPostingTenantDirectory,
  createPublishedTenantDirectory,
  createWeeklyIdeasRunner,
  createWeeklyIdeasTenantDirectory,
  MAX_PENDING_BATCH,
  type MetaRefusal,
} from '@agency-os/content';
import {
  createBrandFacts,
  createContentFacts,
  createGrowthService,
  createGrowthTenantDirectory,
  createKyselyGrowthUnitOfWork,
  createOwnedData,
} from '@agency-os/growth';
import {
  createBrandFacts as createInsightBrandFacts,
  createInsightService,
  createInsightTenantDirectory,
  createKyselyInsightUnitOfWork,
} from '@agency-os/insight';
import { createApprovalsService, createKyselyApprovalsUnitOfWork } from '@agency-os/approvals';
import {
  BOOKING_TIME_ZONE,
  createBookingService,
  createKyselyBookingUnitOfWork,
  createReminderScanner,
  createReminderService,
  DEFAULT_SLOT_STEP_MINUTES,
} from '@agency-os/booking';
import {
  createKyselyLocalSearchUnitOfWork,
  createLocalSearchBrandFacts,
  createLocalSearchService,
  createUnconfiguredGbpConnector,
} from '@agency-os/local-search';
import {
  createBrandBrainService,
  createKyselyBrandBrainUnitOfWork,
  createProfileExtractionRunner,
  createProfileExtractor,
  redactPersonalData,
} from '@agency-os/brand-brain';
import { loadConfig, readProcessEnvironment } from '@agency-os/config';
import { createDatabase, type DatabaseOptions } from '@agency-os/db';
import { systemClock, uuidV7Generator } from '@agency-os/kernel';
import { createLogger, startTelemetry } from '@agency-os/observability';
import { createOutboxRelay, runRelayLoop } from '@agency-os/outbox';
import {
  createKyselyLaunchUnitOfWork,
  createPageSpeedProbe,
  createPerformanceMeasurer,
} from '@agency-os/web';
import { Client, Connection } from '@temporalio/client';
import { NativeConnection, Runtime, Worker } from '@temporalio/worker';
import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createAnalyticsActivities } from './activities/analytics-activities.js';
import { createApprovalActivities } from './activities/approval-activities.js';
import { createBookingActivities } from './activities/booking-activities.js';
import { createBrandBrainActivities } from './activities/brand-brain-activities.js';
import { createContentEmbeddingActivities } from './activities/content-embedding-activities.js';
import { createChannelResultsActivities } from './activities/channel-results-activities.js';
import { createContentInsightsActivities } from './activities/content-insights-activities.js';
import { createContentPostingActivities } from './activities/content-posting-activities.js';
import { createInstagramPostActivities } from './activities/instagram-post-activities.js';
import { createProfileExtractionActivities } from './activities/profile-extraction-activities.js';
import { createGrowthActivities } from './activities/growth-activities.js';
import { createInsightActivities } from './activities/insight-activities.js';
import {
  createLocalSearchActivities,
  triggerOnlyPorts,
} from './activities/local-search-activities.js';
import { createReportingActivities } from './activities/reporting-activities.js';
import { createWeeklyIdeasActivities } from './activities/weekly-ideas-activities.js';
import { createWebActivities } from './activities/web-activities.js';
import { workflowBundlerOptions, workflowsPath } from './bundler.js';
import { workerConfigSchema } from './config.js';
import { loadGoogleServiceAccountKey } from './google-key.js';
import { createTemporalEventPublisher } from './publishing/temporal-publisher.js';
import { ensureAnalyticsSchedule } from './scheduling/analytics-schedule.js';
import { ensureBookingReminderSchedule } from './scheduling/booking-reminder-schedule.js';
import { ensureChannelResultsSchedule } from './scheduling/channel-results-schedule.js';
import { ensureContentInsightsSchedule } from './scheduling/content-insights-schedule.js';
import { ensureContentPostingSchedule } from './scheduling/content-posting-schedule.js';
import { ensureGrowthSchedules } from './scheduling/growth-schedule.js';
import { ensureInsightSchedule } from './scheduling/insight-schedule.js';
import { ensureWeeklyIdeasSchedule } from './scheduling/weekly-ideas-schedule.js';
import { ensureReportingSchedule } from './scheduling/reporting-schedule.js';

const loaded = loadConfig(workerConfigSchema, readProcessEnvironment());
if (!loaded.ok) {
  createLogger({ service: 'worker', level: 'error', environment: 'unknown' }).fatal(
    { issues: loaded.error.details?.['issues'] },
    'invalid configuration',
  );
  process.exit(78);
}
const config = loaded.value;

const telemetry = startTelemetry({
  serviceName: 'agency-os-worker',
  serviceVersion: config.SERVICE_VERSION,
  environment: config.NODE_ENV,
  ...(config.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT && {
    otlpTracesEndpoint: config.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT,
  }),
});
const logger = createLogger({
  service: 'worker',
  level: config.LOG_LEVEL,
  environment: config.NODE_ENV,
});

// A configured but unreadable or invalid Google key stops the worker before it connects to
// anything; no key at all only means Google syncs fail closed.
const googleKeyLoaded = loadGoogleServiceAccountKey(config, (path) => readFileSync(path, 'utf8'));
if (!googleKeyLoaded.ok) {
  logger.fatal({ err: googleKeyLoaded.error }, 'invalid Google service account key');
  process.exit(78);
}
const googleKey = googleKeyLoaded.value;
if (googleKey === undefined) {
  logger.warn('No Google service account key: Search Console and GA4 syncs will fail closed');
} else {
  logger.info({ serviceAccount: googleKey.clientEmail }, 'Google service account key loaded');
}
if (config.VAULT_PRIVATE_KEYS === undefined) {
  logger.warn('VAULT_PRIVATE_KEYS is not set: Meta Ads syncs will fail closed');
}

const databaseDefaults: Omit<DatabaseOptions, 'connectionString' | 'applicationName'> = {
  maxConnections: 5,
  connectionTimeoutMs: 5_000,
  idleTimeoutMs: 30_000,
  statementTimeoutMs: 15_000,
  lockTimeoutMs: 5_000,
  idleInTransactionTimeoutMs: 30_000,
  tls:
    config.DATABASE_TLS_CA === undefined ? 'disabled' : { caCertificate: config.DATABASE_TLS_CA },
};
const db = createDatabase({
  ...databaseDefaults,
  connectionString: config.DATABASE_URL.reveal().href,
  applicationName: 'agency-os-worker',
});
const relayDb = createDatabase({
  ...databaseDefaults,
  connectionString: config.DATABASE_RELAY_URL.reveal().href,
  applicationName: 'agency-os-outbox-relay',
});

// We own shutdown (relay first, then the worker), so Temporal must not install signal handlers.
Runtime.install({ shutdownSignals: [] });
const connectionOptions = {
  address: config.TEMPORAL_ADDRESS,
  tls: config.TEMPORAL_TLS,
  ...(config.TEMPORAL_API_KEY && { apiKey: config.TEMPORAL_API_KEY.reveal() }),
};
const nativeConnection = await NativeConnection.connect(connectionOptions);
const clientConnection = await Connection.connect(connectionOptions);
const client = new Client({ connection: clientConnection, namespace: config.TEMPORAL_NAMESPACE });

const approvals = createApprovalsService({
  uow: createKyselyApprovalsUnitOfWork(db, uuidV7Generator),
  ids: uuidV7Generator,
  clock: systemClock,
});

if (config.VOYAGE_API_KEY === undefined) {
  logger.warn(
    'VOYAGE_API_KEY is not set: Brand Brain documents and content items will fail to embed',
  );
}
// One embedder for Brand Brain documents and content items: budget-checked, costs to the ledger.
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

// Published content items are embedded for winning-example retrieval (ADR 0043), personal
// identifiers redacted first; without a key the job fails closed and the daily back-fill retries.
const itemEmbeddings = createItemEmbeddingService({
  uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock }),
  embedder,
  redact: (text) => redactPersonalData(text).text,
  clock: systemClock,
});

// Posting approved items to Facebook and Instagram (ADR 0053 §4). Only this process opens the
// Pages' tokens. Without the media folder or the vault key nothing is posted and nothing fails.
if (config.MEDIA_ROOT === undefined || config.VAULT_PRIVATE_KEYS === undefined) {
  logger.warn('MEDIA_ROOT or VAULT_PRIVATE_KEYS is not set: approved posts will not go out');
}
const { PUBLIC_API_URL: publicApiUrl } = config;
const mediaLinks =
  config.MEDIA_LINK_KEY === undefined
    ? undefined
    : createMediaLinks({ key: config.MEDIA_LINK_KEY, clock: systemClock });
if (mediaLinks === undefined || publicApiUrl === undefined) {
  logger.warn('MEDIA_LINK_KEY or PUBLIC_API_URL is not set: Instagram photos will wait');
}
const postingFiles =
  config.MEDIA_ROOT === undefined ? undefined : createFileMediaStore(config.MEDIA_ROOT);
const postingRunner =
  postingFiles === undefined || config.VAULT_PRIVATE_KEYS === undefined
    ? undefined
    : createPostingRunner({
        uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock }),
        tokens: createChannelTokenReader({
          db,
          keys: config.VAULT_PRIVATE_KEYS,
          ids: uuidV7Generator,
          clock: systemClock,
        }),
        publisher: createMetaPublisher({
          blob: (ref) => postingFiles.blob(ref),
          publicLink: (ref) =>
            mediaLinks === undefined || publicApiUrl === undefined
              ? undefined
              : new URL(`/v1/public/media/${mediaLinks.create(ref)}`, publicApiUrl).href,
        }),
        ids: uuidV7Generator,
        clock: systemClock,
        sleep: (ms) => sleep(ms),
        // Two minutes of waiting for a video; the next run goes on from there.
        poll: { everyMs: 10_000, times: 12 },
      });

// Meta's own code says why a reading stopped; the stored reason is only its kind.
const noteMetaRefusal = (refusal: MetaRefusal) => {
  logger.warn({ refusal }, 'Meta refused a call');
};

// Reading the numbers of the posts that are out (ADR 0075). Same vault key as posting; without it
// nothing is read and nothing fails.
const insightsRunner =
  config.VAULT_PRIVATE_KEYS === undefined
    ? undefined
    : createInsightsRunner({
        uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock }),
        tokens: createChannelTokenReader({
          db,
          keys: config.VAULT_PRIVATE_KEYS,
          ids: uuidV7Generator,
          clock: systemClock,
        }),
        reader: createMetaInsightsReader({ onRefusal: noteMetaRefusal }),
        clock: systemClock,
      });

// Reading what the brands' whole accounts did (ADR 0081), with the same key and tokens.
const channelResultsRunner =
  config.VAULT_PRIVATE_KEYS === undefined
    ? undefined
    : createChannelResultsRunner({
        uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock }),
        tokens: createChannelTokenReader({
          db,
          keys: config.VAULT_PRIVATE_KEYS,
          ids: uuidV7Generator,
          clock: systemClock,
        }),
        channels: createMetaChannelReader({ onRefusal: noteMetaRefusal }),
        posts: createMetaInsightsReader({ onRefusal: noteMetaRefusal }),
        clock: systemClock,
      });

// Public Instagram posts a chat asks to see (ADR 0084), through the brand's own account. Without
// the vault key every request ends as not connected.
const instagramPostRunner = createInstagramPostRunner({
  uow: createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock }),
  tokens:
    config.VAULT_PRIVATE_KEYS === undefined
      ? undefined
      : createChannelTokenReader({
          db,
          keys: config.VAULT_PRIVATE_KEYS,
          ids: uuidV7Generator,
          clock: systemClock,
        }),
  finder: createMetaInstagramPostFinder({ onRefusal: noteMetaRefusal, clock: systemClock }),
  clock: systemClock,
});

// The weekly order for ideas of the brands a person switched on (ADR 0082). It only queues the
// order; Claude on the agency's computer does the research.
const contentUow = createKyselyContentUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock });
const weeklyIdeasRunner = createWeeklyIdeasRunner({
  uow: contentUow,
  ideas: createIdeaResearcher({
    uow: contentUow,
    brands: {
      async brandExists(ref) {
        const brand = await brandBrain.getBrand(ref);
        if (!brand.ok && brand.error.code !== 'NOT_FOUND') throw brand.error;
        return brand.ok;
      },
    },
    ids: uuidV7Generator,
    clock: systemClock,
  }),
  clock: systemClock,
  onFailure: (brand, err) => {
    logger.error({ ...brand, err }, 'weekly order for ideas could not be placed');
  },
});

if (config.ANTHROPIC_API_KEY === undefined) {
  logger.info(
    'ANTHROPIC_API_KEY is not set: server-side profile extraction is off; draft profiles in agent chat over MCP',
  );
}
const profileExtractionRunner = createProfileExtractionRunner({
  uow: createKyselyBrandBrainUnitOfWork(db, uuidV7Generator),
  extractor: createProfileExtractor({
    runtime: createAgentRuntime({
      gateway:
        config.ANTHROPIC_API_KEY === undefined
          ? createUnconfiguredModelGateway()
          : createAnthropicGatewayFromOptions({ apiKey: config.ANTHROPIC_API_KEY.reveal() }),
      spend: createLedgerSpendGuard(db, uuidV7Generator, systemClock),
      clock: systemClock,
      ids: uuidV7Generator,
    }),
  }),
  ids: uuidV7Generator,
  clock: systemClock,
});

// One token provider for both Google APIs (the service account holds both read-only scopes).
const googleTokens =
  googleKey === undefined
    ? undefined
    : createGoogleTokenProvider({
        key: googleKey,
        scopes: [SCOPES.searchConsole, SCOPES.analytics],
        clock: systemClock,
      });
const analyticsSync = createSyncService({
  store: createAnalyticsStore({ app: db, scheduler: relayDb, ids: uuidV7Generator }),
  searchConsole:
    googleTokens === undefined ? undefined : createSearchConsoleClient({ tokens: googleTokens }),
  ga4: googleTokens === undefined ? undefined : createGa4Client({ tokens: googleTokens }),
  metaAds: createMetaAdsClient(),
  credentials:
    config.VAULT_PRIVATE_KEYS === undefined
      ? undefined
      : createVaultCredentialReader({
          db,
          keys: config.VAULT_PRIVATE_KEYS,
          ids: uuidV7Generator,
          clock: systemClock,
        }),
  clock: systemClock,
  // Twelve 7-day windows: a new connection's 16-month backfill finishes in about six hours.
  maxWindowsPerRun: 12,
  syncIntervalMs: 55 * 60_000,
});

// Booking reminders (ADR 0032 §7): the system role finds confirmed sessions starting soon; each
// reminder is recorded in its tenant's own scope. No customer data or keys are needed here.
const bookingReminders = createReminderService({
  scanner: createReminderScanner(relayDb),
  uow: createKyselyBookingUnitOfWork(db, uuidV7Generator),
  ids: uuidV7Generator,
  clock: systemClock,
});

// Review requests opened by finished work (ADR 0050): a completed booking or a won deal, when
// the brand's playbook asks. Each event is handled in its tenant's own scope; the request is a
// draft that a person approves and sends. Research, content and approvals are never reached here.
const triggerPorts = triggerOnlyPorts();
const localSearch = createLocalSearchService({
  uow: createKyselyLocalSearchUnitOfWork({
    db,
    ids: uuidV7Generator,
    approvalsIn: triggerPorts.approvalsIn,
  }),
  brands: createLocalSearchBrandFacts(brandBrain),
  research: triggerPorts.research,
  content: triggerPorts.content,
  gbp: createUnconfiguredGbpConnector(),
  ids: uuidV7Generator,
  clock: systemClock,
});
const bookingsForReviews = createBookingService({
  uow: createKyselyBookingUnitOfWork(db, uuidV7Generator),
  ids: uuidV7Generator,
  clock: systemClock,
  timeZone: BOOKING_TIME_ZONE,
  slotStepMinutes: DEFAULT_SLOT_STEP_MINUTES,
});

// The daily anomaly scan (ADR 0034): lists tenants as the scheduler role, then reads and writes
// each tenant's data in its own scope.
const anomalies = createAnomalyService({
  store: createAnomalyStore({ db, scheduler: relayDb, ids: uuidV7Generator }),
  clock: systemClock,
});

// The Growth Content Loop's scheduled work (ADR 0040): tenants are listed as the scheduler role
// (analytics for owned data, growth for live trends and approved lessons), the work runs in each
// tenant's own scope. Search queries holding personal identifiers are never stored.
const growth = createGrowthService({
  uow: createKyselyGrowthUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock }),
  brands: createBrandFacts(brandBrain),
  content: createContentFacts(createContentInsightsReader({ db })),
  owned: createOwnedData(createGrowthDataStore({ db })),
  containsPersonalData: (text) =>
    Object.values(redactPersonalData(text).counts).some((count) => count > 0),
  tenants: createGrowthTenantDirectory({
    scheduler: relayDb,
    ownedDataTenants: async (page) =>
      (await anomalies.listScanTenants(page.after)).tenantIds.slice(0, page.limit),
  }),
  ids: uuidV7Generator,
  clock: systemClock,
});

// The weekly persona freshness re-check (ADR 0035 §4): tenants with confirmed personas are listed
// as the scheduler role; each tenant's personas are re-checked in its own scope.
const insight = createInsightService({
  uow: createKyselyInsightUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock }),
  brands: createInsightBrandFacts(brandBrain),
  tenants: createInsightTenantDirectory(relayDb),
  ids: uuidV7Generator,
  clock: systemClock,
});

// Site performance baselines (ADR 0044 §5): PageSpeed Insights, plus CrUX with a key. Without a
// key PageSpeed runs keyless at a low shared quota; the key goes in a header, never a URL or a log.
if (config.GOOGLE_API_KEY === undefined) {
  logger.info('GOOGLE_API_KEY is not set: PageSpeed runs keyless and the CrUX API is skipped');
}
const performanceMeasurer = createPerformanceMeasurer({
  uow: createKyselyLaunchUnitOfWork({ db, ids: uuidV7Generator, clock: systemClock }),
  probe: createPageSpeedProbe({ apiKey: config.GOOGLE_API_KEY?.reveal() }),
  ids: uuidV7Generator,
  clock: systemClock,
});

const bundlePath = fileURLToPath(new URL('./workflow-bundle.js', import.meta.url));
const worker = await Worker.create({
  connection: nativeConnection,
  namespace: config.TEMPORAL_NAMESPACE,
  taskQueue: config.TEMPORAL_TASK_QUEUE,
  activities: {
    ...createApprovalActivities({ approvals }),
    ...createBrandBrainActivities({ brandBrain }),
    ...createProfileExtractionActivities({ runner: profileExtractionRunner }),
    ...createAnalyticsActivities({ sync: analyticsSync, dueBatchSize: 200 }),
    ...createBookingActivities({ reminders: bookingReminders, batchSize: 500 }),
    ...createReportingActivities({ anomalies }),
    ...createGrowthActivities({ growth }),
    ...createContentEmbeddingActivities({
      embeddings: itemEmbeddings,
      tenants: createPublishedTenantDirectory(relayDb),
      batchSize: MAX_PENDING_BATCH,
    }),
    ...createContentPostingActivities({
      runner: postingRunner,
      tenants: createPostingTenantDirectory(relayDb),
    }),
    ...createContentInsightsActivities({
      runner: insightsRunner,
      tenants: createInsightsTenantDirectory(relayDb, systemClock),
    }),
    ...createChannelResultsActivities({
      runner: channelResultsRunner,
      tenants: createChannelTenantDirectory(relayDb),
    }),
    ...createInstagramPostActivities({ runner: instagramPostRunner }),
    ...createWeeklyIdeasActivities({
      runner: weeklyIdeasRunner,
      tenants: createWeeklyIdeasTenantDirectory(relayDb),
    }),
    ...createInsightActivities({ insight }),
    ...createWebActivities({ measurer: performanceMeasurer }),
    ...createLocalSearchActivities({ localSearch, bookings: bookingsForReviews }),
  },
  ...(existsSync(bundlePath)
    ? { workflowBundle: { codePath: bundlePath } }
    : { workflowsPath: workflowsPath('.ts'), bundlerOptions: workflowBundlerOptions }),
});

const relay = createOutboxRelay({
  db: relayDb,
  publisher: createTemporalEventPublisher({
    workflows: client.workflow,
    taskQueue: config.TEMPORAL_TASK_QUEUE,
  }),
  policy: { baseDelayMs: 1_000, maxDelayMs: 300_000, maxAttempts: 12 },
  random: () => (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) / 2 ** 32,
  logger,
  batchSize: config.OUTBOX_BATCH_SIZE,
  leaseMs: config.OUTBOX_LEASE_MS,
});

const stop = new AbortController();
const relayLoop = runRelayLoop(relay, {
  idleIntervalMs: config.OUTBOX_IDLE_INTERVAL_MS,
  errorBackoffMs: 5_000,
  signal: stop.signal,
  logger,
});
if (config.ANALYTICS_SCHEDULE_ENABLED) {
  const schedule = await ensureAnalyticsSchedule(client.schedule, config.TEMPORAL_TASK_QUEUE);
  logger.info({ schedule }, 'analytics sync schedule ready');
  const reporting = await ensureReportingSchedule(client.schedule, config.TEMPORAL_TASK_QUEUE);
  logger.info({ schedule: reporting }, 'anomaly scan schedule ready');
  const growthSchedules = await ensureGrowthSchedules(client.schedule, config.TEMPORAL_TASK_QUEUE);
  logger.info({ schedules: growthSchedules }, 'growth schedules ready');
  const insightSchedule = await ensureInsightSchedule(client.schedule, config.TEMPORAL_TASK_QUEUE);
  logger.info({ schedule: insightSchedule }, 'persona re-check schedule ready');
}
if (config.CONTENT_POSTING_SCHEDULE_ENABLED) {
  const schedule = await ensureContentPostingSchedule(client.schedule, config.TEMPORAL_TASK_QUEUE);
  logger.info({ schedule }, 'content posting schedule ready');
  const insights = await ensureContentInsightsSchedule(client.schedule, config.TEMPORAL_TASK_QUEUE);
  logger.info({ schedule: insights }, 'content insights schedule ready');
  const channels = await ensureChannelResultsSchedule(client.schedule, config.TEMPORAL_TASK_QUEUE);
  logger.info({ schedule: channels }, 'channel results schedule ready');
}
if (config.WEEKLY_IDEAS_SCHEDULE_ENABLED) {
  const schedule = await ensureWeeklyIdeasSchedule(client.schedule, config.TEMPORAL_TASK_QUEUE);
  logger.info({ schedule }, 'weekly ideas schedule ready');
}
if (config.BOOKING_REMINDER_SCHEDULE_ENABLED) {
  const schedule = await ensureBookingReminderSchedule(client.schedule, config.TEMPORAL_TASK_QUEUE);
  logger.info({ schedule }, 'booking reminder schedule ready');
}
const workerRun = worker.run();
logger.info({ taskQueue: config.TEMPORAL_TASK_QUEUE }, 'worker started');

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');
  stop.abort();
  worker.shutdown();
  await Promise.allSettled([relayLoop, workerRun]);
  await Promise.allSettled([
    db.destroy(),
    relayDb.destroy(),
    nativeConnection.close(),
    clientConnection.close(),
  ]);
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

await workerRun.catch((error: unknown) => {
  logger.fatal({ err: error }, 'worker stopped unexpectedly');
  process.exitCode = 1;
});
