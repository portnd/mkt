/**
 * Against a real Temporal server (the same image as compose) and real
 * PostgreSQL: approval-gate workflow semantics, determinism (history replay),
 * the outbox → Temporal publisher, and the full request → decide → workflow
 * flow including expiry; Brand Brain document embedding with retries and failure.
 */
import {
  createApprovalsService,
  createKyselyApprovalsUnitOfWork,
  type ApprovalId,
  type ApprovalsService,
  type ApprovalStatus,
} from '@agency-os/approvals';
import type { Embedder } from '@agency-os/agent-runtime';
import {
  createBrandBrainService,
  createKyselyBrandBrainUnitOfWork,
  type BrandId,
  type BrandBrainService,
} from '@agency-os/brand-brain';
import { createDatabase, type Database } from '@agency-os/db';
import { ok, systemClock, uuidV7Generator, type TenantId, type UserId } from '@agency-os/kernel';
import { createOutboxRelay, type OutboxRelay, type PublishedEvent } from '@agency-os/outbox';
import { withClient } from '@agency-os/testing';
import { Client, Connection } from '@temporalio/client';
import { ApplicationFailure } from '@temporalio/common';
import { NativeConnection, Runtime, Worker } from '@temporalio/worker';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { testWorkflowBundle } from './workflow-bundle.js';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { createApprovalActivities } from '../src/activities/approval-activities.js';
import { createBrandBrainActivities } from '../src/activities/brand-brain-activities.js';
import {
  approvalGateWorkflowId,
  brandDocumentEmbeddingWorkflowId,
  contentItemEmbeddingWorkflowId,
  sitePerformanceWorkflowId,
  bookingReviewRequestWorkflowId,
  instagramPostWorkflowId,
  dealReviewRequestWorkflowId,
  brandProfileExtractionWorkflowId,
  createTemporalEventPublisher,
} from '../src/publishing/temporal-publisher.js';
import {
  approvalDecidedSignal,
  approvalGate,
  approvalStatusQuery,
} from '../src/workflows/approval-gate.js';
import { brandDocumentEmbedding } from '../src/workflows/embed-brand-document.js';
import { brandProfileExtraction } from '../src/workflows/extract-brand-profile.js';
import { instagramPostRead } from '../src/workflows/instagram-post.js';

const NAMESPACE = 'agency-os';
const { adminUrl, appUrl, relayUrl } = inject('postgres');

let container: StartedTestContainer;
let native: NativeConnection;
let connection: Connection;
let client: Client;

async function connectWithRetry(address: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      native = await NativeConnection.connect({ address });
      connection = await Connection.connect({ address });
      await connection.workflowService.getSystemInfo({});
      return;
    } catch (error) {
      if (attempt >= 30) throw error;
      await sleep(500);
    }
  }
}

beforeAll(async () => {
  const bundling = testWorkflowBundle();
  Runtime.install({ shutdownSignals: [] });
  container = await new GenericContainer('temporalio/temporal:1.5.1')
    .withCommand(['server', 'start-dev', '--ip', '0.0.0.0', '--namespace', NAMESPACE])
    .withExposedPorts(7233)
    .withWaitStrategy(Wait.forListeningPorts())
    .start();
  await connectWithRetry(`${container.getHost()}:${String(container.getMappedPort(7233))}`);
  client = new Client({ connection, namespace: NAMESPACE });
  // Bundled once here, so no test pays for webpack (slow under coverage on CI) in its own budget.
  await bundling;
}, 180_000);

afterAll(async () => {
  await native.close();
  await connection.close();
  await container.stop();
});

/** A worker on its own task queue, running until the test block finishes. */
async function startWorker(taskQueue: string, activities: object) {
  const worker = await Worker.create({
    connection: native,
    namespace: NAMESPACE,
    taskQueue,
    workflowBundle: await testWorkflowBundle(),
    // A stopping worker must not wait out a server long poll (up to a minute on CI).
    shutdownGraceTime: '1s',
    shutdownForceTime: '5s',
    activities,
  });
  const running = worker.run();
  return {
    stop: async () => {
      worker.shutdown();
      await running;
    },
  };
}

const fakeActivities = (status: ApprovalStatus = 'expired') => {
  const expireApproval = vi.fn(() => Promise.resolve(status));
  return { activities: { expireApproval }, expireApproval };
};

/** Brand Brain activities whose embed step follows a script, one entry per attempt. */
const fakeBrandActivities = (script: (() => Promise<string>)[], failStatus = 'failed') => {
  const embedBrandDocument = vi.fn(() => (script.shift() ?? (() => Promise.resolve('embedded')))());
  const failBrandDocument = vi.fn(() => Promise.resolve(failStatus));
  return {
    activities: { embedBrandDocument, failBrandDocument },
    embedBrandDocument,
    failBrandDocument,
  };
};

describe('brandProfileExtraction workflow', () => {
  const run = async (script: (() => Promise<string>)[]) => {
    const taskQueue = `extract-${randomBytes(4).toString('hex')}`;
    const runProfileExtraction = vi.fn(() =>
      (script.shift() ?? (() => Promise.resolve('succeeded')))(),
    );
    const failProfileExtraction = vi.fn(() => Promise.resolve('failed'));
    const worker = await startWorker(taskQueue, { runProfileExtraction, failProfileExtraction });
    try {
      const handle = await client.workflow.start(brandProfileExtraction, {
        taskQueue,
        workflowId: `extract-test-${randomUUID()}`,
        args: [{ tenantId: randomUUID(), extractionId: randomUUID() }],
      });
      return { outcome: await handle.result(), runProfileExtraction, failProfileExtraction };
    } finally {
      await worker.stop();
    }
  };

  it('completes when the draft is stored', async () => {
    const { outcome, failProfileExtraction } = await run([() => Promise.resolve('succeeded')]);
    expect(outcome).toBe('succeeded');
    expect(failProfileExtraction).not.toHaveBeenCalled();
  });

  it('retries a provider outage, then succeeds', async () => {
    const { outcome, runProfileExtraction } = await run([
      () => Promise.reject(ApplicationFailure.retryable('overloaded', 'DEPENDENCY_UNAVAILABLE')),
      () => Promise.resolve('succeeded'),
    ]);
    expect(outcome).toBe('succeeded');
    expect(runProfileExtraction).toHaveBeenCalledTimes(2);
  });

  it('fails the job with the reason on a permanent error, without retrying', async () => {
    const { outcome, runProfileExtraction, failProfileExtraction } = await run([
      () => Promise.reject(ApplicationFailure.nonRetryable('no budget', 'BUDGET_EXCEEDED')),
    ]);
    expect(outcome).toBe('failed');
    expect(runProfileExtraction).toHaveBeenCalledTimes(1);
    expect(failProfileExtraction).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'extraction_failed: BUDGET_EXCEEDED' }),
    );
  });

  it('reports a job the runner already failed (empty corpus) without failing it again', async () => {
    const { outcome, failProfileExtraction } = await run([() => Promise.resolve('failed')]);
    expect(outcome).toBe('failed');
    expect(failProfileExtraction).not.toHaveBeenCalled();
  });
});

describe('brandDocumentEmbedding workflow', () => {
  const run = async (script: (() => Promise<string>)[], failStatus?: string) => {
    const taskQueue = `embed-${randomBytes(4).toString('hex')}`;
    const fake = fakeBrandActivities(script, failStatus);
    const worker = await startWorker(taskQueue, fake.activities);
    try {
      const handle = await client.workflow.start(brandDocumentEmbedding, {
        taskQueue,
        workflowId: `embed-test-${randomUUID()}`,
        args: [{ tenantId: randomUUID(), documentId: randomUUID() }],
      });
      return { outcome: await handle.result(), handle, ...fake };
    } finally {
      await worker.stop();
    }
  };

  it('completes when the document is embedded', async () => {
    const { outcome, failBrandDocument } = await run([() => Promise.resolve('embedded')]);
    expect(outcome).toBe('embedded');
    expect(failBrandDocument).not.toHaveBeenCalled();
  });

  it('retries a transient provider failure, then succeeds', async () => {
    const { outcome, embedBrandDocument } = await run([
      () => Promise.reject(ApplicationFailure.retryable('voyage 503', 'DEPENDENCY_UNAVAILABLE')),
      () => Promise.resolve('embedded'),
    ]);
    expect(outcome).toBe('embedded');
    expect(embedBrandDocument).toHaveBeenCalledTimes(2);
  });

  it('marks the document failed with the reason on a permanent failure, without retrying', async () => {
    const { outcome, embedBrandDocument, failBrandDocument } = await run([
      () => Promise.reject(ApplicationFailure.nonRetryable('no budget', 'BUDGET_EXCEEDED')),
    ]);
    expect(outcome).toBe('failed');
    expect(embedBrandDocument).toHaveBeenCalledTimes(1);
    expect(failBrandDocument).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'embedding_failed: BUDGET_EXCEEDED' }),
    );
  });

  it('ends quietly when the document was erased before embedding', async () => {
    const { outcome, failBrandDocument } = await run([() => Promise.resolve('erased')]);
    expect(outcome).toBe('erased');
    expect(failBrandDocument).not.toHaveBeenCalled();
  });

  it('ends quietly when the document was erased before it could be marked failed', async () => {
    const { outcome } = await run(
      [() => Promise.reject(ApplicationFailure.nonRetryable('no budget', 'BUDGET_EXCEEDED'))],
      'erased',
    );
    expect(outcome).toBe('erased');
  });

  it('reports a document that had already failed without failing it again', async () => {
    const { outcome, failBrandDocument } = await run([() => Promise.resolve('failed')]);
    expect(outcome).toBe('failed');
    expect(failBrandDocument).not.toHaveBeenCalled();
  });

  it('is deterministic: its recorded history replays without divergence', async () => {
    const { handle } = await run([
      () => Promise.reject(ApplicationFailure.nonRetryable('bad key', 'CONFIG_INVALID')),
    ]);
    await expect(
      Worker.runReplayHistory(
        { workflowBundle: await testWorkflowBundle() },
        await handle.fetchHistory(),
      ),
    ).resolves.toBeUndefined();
  });
});

describe('approvalGate workflow', () => {
  const taskQueue = `gate-${randomBytes(4).toString('hex')}`;
  const fake = fakeActivities();
  let worker: { stop: () => Promise<void> };

  beforeAll(async () => {
    worker = await startWorker(taskQueue, fake.activities);
  });

  afterAll(async () => {
    await worker.stop();
  });

  const startGate = (expiresAt: string | null) =>
    client.workflow.start(approvalGate, {
      taskQueue,
      workflowId: `gate-test-${randomUUID()}`,
      args: [{ tenantId: randomUUID(), approvalId: randomUUID(), expiresAt }],
    });

  it('reports pending, then completes with the first decision; later signals are ignored', async () => {
    const handle = await startGate(null);
    expect(await handle.query(approvalStatusQuery)).toBe('pending');

    await handle.signal(approvalDecidedSignal, { decision: 'reject', decidedBy: 'user-a' });
    await handle.signal(approvalDecidedSignal, { decision: 'approve', decidedBy: 'user-b' });
    expect(await handle.result()).toEqual({ status: 'rejected', decidedBy: 'user-a' });
    expect(await handle.query(approvalStatusQuery)).toBe('rejected');
  });

  it('expires through the activity when the deadline passes', async () => {
    fake.expireApproval.mockClear();
    const handle = await startGate(new Date(Date.now() + 1_500).toISOString());
    expect(await handle.result()).toEqual({ status: 'expired' });
    expect(fake.expireApproval).toHaveBeenCalledTimes(1);
  });

  it('expires immediately when the deadline is already in the past', async () => {
    const handle = await startGate(new Date(Date.now() - 60_000).toISOString());
    expect(await handle.result()).toEqual({ status: 'expired' });
  });

  it('is deterministic: its recorded history replays without divergence', async () => {
    const handle = await startGate(null);
    await handle.signal(approvalDecidedSignal, { decision: 'approve', decidedBy: 'user-c' });
    await handle.result();
    const history = await handle.fetchHistory();
    await expect(
      Worker.runReplayHistory({ workflowBundle: await testWorkflowBundle() }, history),
    ).resolves.toBeUndefined();
  });
});

describe('approvalGate deadline race', () => {
  it('reports the decision the database recorded when it beat the deadline', async () => {
    const taskQueue = `race-${randomBytes(4).toString('hex')}`;
    const worker = await startWorker(taskQueue, fakeActivities('approved').activities);
    try {
      const outcome = await client.workflow.execute(approvalGate, {
        taskQueue,
        workflowId: `race-${randomUUID()}`,
        args: [
          { tenantId: randomUUID(), approvalId: randomUUID(), expiresAt: new Date().toISOString() },
        ],
      });
      expect(outcome).toEqual({ status: 'approved' });
    } finally {
      await worker.stop();
    }
  });
});

describe('createTemporalEventPublisher', () => {
  const taskQueue = `publisher-${randomBytes(4).toString('hex')}`;
  let worker: { stop: () => Promise<void> };
  const tenantId = randomUUID();

  beforeAll(async () => {
    worker = await startWorker(taskQueue, {
      ...fakeActivities().activities,
      ...fakeBrandActivities([]).activities,
      embedContentItem: () => Promise.resolve('embedded'),
      failContentItemEmbedding: () => Promise.resolve('failed'),
      measureSitePerformance: () => Promise.resolve('succeeded'),
      failSitePerformance: () => Promise.resolve('failed'),
      openReviewRequestForBooking: () => Promise.resolve('opened'),
      openReviewRequestForDeal: () => Promise.resolve('opened'),
    });
  });

  afterAll(async () => {
    await worker.stop();
  });

  const publisher = () => createTemporalEventPublisher({ workflows: client.workflow, taskQueue });
  const event = (eventType: string, payload: Record<string, unknown>): PublishedEvent => ({
    id: randomUUID() as PublishedEvent['id'],
    tenantId: tenantId as TenantId,
    aggregateType: 'approval',
    aggregateId: String(payload['approvalId']),
    eventType,
    payload: payload as PublishedEvent['payload'],
    occurredAt: new Date(),
    attempt: 1,
  });

  it('starts one gate per approval, even when the event is delivered twice', async () => {
    const approvalId = randomUUID();
    const requested = event('approval.requested', {
      approvalId,
      kind: 'content.publish',
      expiresAt: null,
    });
    await publisher().publish(requested);
    await publisher().publish(requested);

    const description = await client.workflow
      .getHandle(approvalGateWorkflowId(approvalId))
      .describe();
    expect(description.status.name).toBe('RUNNING');
  });

  it('delivers a decision to the running gate, then acknowledges redeliveries', async () => {
    const approvalId = randomUUID();
    const decidedBy = randomUUID();
    await publisher().publish(
      event('approval.requested', { approvalId, kind: 'k.k', expiresAt: null }),
    );
    const decided = event('approval.decided', {
      approvalId,
      decision: 'approve',
      decidedBy,
      kind: 'k.k',
    });
    await publisher().publish(decided);

    const handle = client.workflow.getHandle(approvalGateWorkflowId(approvalId));
    expect(await handle.result()).toEqual({ status: 'approved', decidedBy });
    await expect(publisher().publish(decided)).resolves.toBeUndefined();
  });

  it('starts and completes a gate when the decision arrives before the request event', async () => {
    const approvalId = randomUUID();
    const decidedBy = randomUUID();
    await publisher().publish(
      event('approval.decided', { approvalId, decision: 'reject', decidedBy }),
    );
    const handle = client.workflow.getHandle(approvalGateWorkflowId(approvalId));
    expect(await handle.result()).toEqual({ status: 'rejected', decidedBy });
  });

  it('starts one embedding per added document, even when the event is delivered twice', async () => {
    const documentId = randomUUID();
    const added = { ...event('brand_document.added', { documentId, brandId: randomUUID() }) };
    await publisher().publish(added);
    await publisher().publish(added);
    const description = await client.workflow
      .getHandle(brandDocumentEmbeddingWorkflowId(documentId))
      .describe();
    expect(description.workflowId).toBe(`brand-document-embedding-${documentId}`);
  });

  it('starts one embedding per published content item, even when the event is delivered twice', async () => {
    const itemId = randomUUID();
    const published = event('content.published', { itemId, brandId: randomUUID() });
    await publisher().publish(published);
    await publisher().publish(published);
    const handle = client.workflow.getHandle(contentItemEmbeddingWorkflowId(itemId));
    expect((await handle.describe()).type).toBe('contentItemEmbedding');
    expect(await handle.result()).toBe('embedded');
  });

  it('reads an asked-for Instagram post once, even when the event is delivered twice', async () => {
    const readId = randomUUID();
    const asked = event('content.instagram_post_requested', { readId, brandId: randomUUID() });
    await publisher().publish(asked);
    await publisher().publish(asked);
    const handle = client.workflow.getHandle(instagramPostWorkflowId(readId));
    expect((await handle.describe()).type).toBe('instagramPostRead');
    // It would wait an hour to empty what was read.
    await handle.terminate();
  });

  it('starts one extraction per request, even when the event is delivered twice', async () => {
    const extractionId = randomUUID();
    const requested = event('brand_profile.extraction_requested', {
      extractionId,
      brandId: randomUUID(),
    });
    await publisher().publish(requested);
    await publisher().publish(requested);
    const description = await client.workflow
      .getHandle(brandProfileExtractionWorkflowId(extractionId))
      .describe();
    expect(description.workflowId).toBe(`brand-profile-extraction-${extractionId}`);
    expect(description.type).toBe('brandProfileExtraction');
  });

  it('starts one measurement per requested performance run, even when delivered twice', async () => {
    const runId = randomUUID();
    const requested = event('web.performance_run_requested', {
      runId,
      programId: randomUUID(),
      brandId: randomUUID(),
    });
    await publisher().publish(requested);
    await publisher().publish(requested);
    const handle = client.workflow.getHandle(sitePerformanceWorkflowId(runId));
    expect((await handle.describe()).type).toBe('sitePerformanceMeasurement');
    expect(await handle.result()).toBe('succeeded');
  });

  it('still starts a measurement requested before ADR 0047 (projectId in the payload)', async () => {
    const runId = randomUUID();
    await publisher().publish(
      event('web.performance_run_requested', {
        runId,
        projectId: randomUUID(),
        brandId: randomUUID(),
      }),
    );
    const handle = client.workflow.getHandle(sitePerformanceWorkflowId(runId));
    expect((await handle.describe()).type).toBe('sitePerformanceMeasurement');
  });

  it('opens one review request trigger per completed booking, even when delivered twice', async () => {
    const bookingId = randomUUID();
    const completed = event('booking.completed', { bookingId, brandId: randomUUID() });
    await publisher().publish(completed);
    await publisher().publish(completed);
    const handle = client.workflow.getHandle(bookingReviewRequestWorkflowId(bookingId));
    expect((await handle.describe()).type).toBe('reviewRequestForBooking');
    expect(await handle.result()).toBe('opened');
  });

  it('opens one review request trigger per won deal and ignores every other stage move', async () => {
    const dealId = randomUUID();
    const moved = (to: string) =>
      event('pipeline.deal_stage_changed', {
        dealId,
        brandId: randomUUID(),
        accountId: randomUUID(),
        from: 'negotiating',
        to,
      });
    await publisher().publish(moved('lost'));
    await expect(
      client.workflow.getHandle(dealReviewRequestWorkflowId(dealId)).describe(),
    ).rejects.toThrow();
    await publisher().publish(moved('won'));
    await publisher().publish(moved('won'));
    const handle = client.workflow.getHandle(dealReviewRequestWorkflowId(dealId));
    expect((await handle.describe()).type).toBe('reviewRequestForDeal');
    expect(await handle.result()).toBe('opened');
  });

  it('acknowledges events nobody here subscribes to', async () => {
    await expect(
      publisher().publish(event('booking.created', { approvalId: 'n/a' })),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['approval.requested', { approvalId: 'not-a-uuid', expiresAt: null }],
    ['approval.decided', { approvalId: randomUUID(), decision: 'maybe', decidedBy: randomUUID() }],
    ['brand_document.added', { documentId: 'not-a-uuid', brandId: randomUUID() }],
    ['content.published', { itemId: 'not-a-uuid', brandId: randomUUID() }],
    ['brand_profile.extraction_requested', { extractionId: 'not-a-uuid', brandId: randomUUID() }],
    ['web.performance_run_requested', { runId: 'not-a-uuid', brandId: randomUUID() }],
    ['web.performance_run_requested', { runId: randomUUID() }],
    ['content.instagram_post_requested', { readId: 'not-a-uuid', brandId: randomUUID() }],
    ['booking.completed', { bookingId: 'not-a-uuid', brandId: randomUUID() }],
    ['pipeline.deal_stage_changed', { dealId: randomUUID(), brandId: randomUUID(), to: 'won' }],
  ])(
    'rejects a malformed %s payload so the relay retries and dead-letters it',
    async (type, payload) => {
      await expect(publisher().publish(event(type, payload))).rejects.toThrow();
    },
  );
});

describe('end to end: approvals service → outbox → relay → Temporal → activities → database', () => {
  const taskQueue = `e2e-${randomBytes(4).toString('hex')}`;
  let appDb: Database;
  let relayDb: Database;
  let service: ApprovalsService;
  let brandBrain: BrandBrainService;
  let relay: OutboxRelay;
  let worker: { stop: () => Promise<void> };
  let tenantId: TenantId;
  let approver: UserId;

  const dbOptions = {
    maxConnections: 4,
    connectionTimeoutMs: 5_000,
    idleTimeoutMs: 1_000,
    statementTimeoutMs: 10_000,
    lockTimeoutMs: 5_000,
    idleInTransactionTimeoutMs: 10_000,
    tls: 'disabled' as const,
  };

  beforeAll(async () => {
    appDb = createDatabase({
      ...dbOptions,
      connectionString: appUrl,
      applicationName: 'worker-e2e',
    });
    relayDb = createDatabase({
      ...dbOptions,
      connectionString: relayUrl,
      applicationName: 'worker-e2e-relay',
    });
    service = createApprovalsService({
      uow: createKyselyApprovalsUnitOfWork(appDb, uuidV7Generator),
      ids: uuidV7Generator,
      clock: systemClock,
    });
    relay = createOutboxRelay({
      db: relayDb,
      publisher: createTemporalEventPublisher({ workflows: client.workflow, taskQueue }),
      policy: { baseDelayMs: 1_000, maxDelayMs: 10_000, maxAttempts: 5 },
      random: () => 0.5,
      logger: { warn: vi.fn() },
      batchSize: 100,
      leaseMs: 30_000,
    });
    // A deterministic embedder: unit vectors, no network, no spend.
    const embedder: Embedder = {
      embed: (call) =>
        Promise.resolve(
          ok({
            model: 'voyage-4',
            dimensions: 1024,
            vectors: call.texts.map(() =>
              Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0)),
            ),
            totalTokens: call.texts.length,
            costMicros: 1n,
          }),
        ),
    };
    brandBrain = createBrandBrainService({
      uow: createKyselyBrandBrainUnitOfWork(appDb, uuidV7Generator),
      embedder,
      ids: uuidV7Generator,
      clock: systemClock,
    });
    worker = await startWorker(taskQueue, {
      ...createApprovalActivities({ approvals: service }),
      ...createBrandBrainActivities({ brandBrain }),
    });

    tenantId = uuidV7Generator.next<'TenantId'>();
    approver = uuidV7Generator.next<'UserId'>();
    const suffix = randomBytes(5).toString('hex');
    await withClient(adminUrl, async (pg) => {
      await pg.query('INSERT INTO core.tenants (id, slug, name) VALUES ($1, $2, $3)', [
        tenantId,
        `w-${suffix}`,
        'W',
      ]);
      await pg.query(
        'INSERT INTO core.users (id, idp_subject, email, display_name) VALUES ($1, $2, $3, $4)',
        [approver, `idp|${suffix}`, `${suffix}@example.com`, 'Approver'],
      );
      // Other test files share this database; publish only this tenant's events.
      await pg.query(
        'UPDATE core.outbox_events SET published_at = now() WHERE published_at IS NULL',
      );
    });
  });

  afterAll(async () => {
    await worker.stop();
    await Promise.all([appDb.destroy(), relayDb.destroy()]);
  });

  const statusInDb = async (approvalId: string) =>
    withClient(adminUrl, async (pg) => {
      const result = await pg.query<{ status: string }>(
        'SELECT status FROM core.approval_requests WHERE id = $1',
        [approvalId],
      );
      return result.rows[0]?.status;
    });

  it('a human decision recorded through the service completes the workflow', async () => {
    const opened = await service.request({
      tenantId,
      kind: 'content.publish',
      subject: { type: 'content_item', id: 'post-1' },
      requestedBy: { type: 'agent', id: 'content-agent' },
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    const approvalId = opened.ok ? opened.value.id : ('' as ApprovalId);
    expect((await relay.runOnce()).published).toBeGreaterThanOrEqual(1);

    const handle = client.workflow.getHandle(approvalGateWorkflowId(approvalId));
    expect(await handle.query(approvalStatusQuery)).toBe('pending');

    await service.decide({ tenantId, approvalId, decision: 'approve', decidedBy: approver });
    await relay.runOnce();
    expect(await handle.result()).toEqual({ status: 'approved', decidedBy: approver });
  });

  it('a missed deadline expires the request in the database through the activity', async () => {
    const opened = await service.request({
      tenantId,
      kind: 'content.publish',
      subject: { type: 'content_item', id: 'post-2' },
      requestedBy: { type: 'agent', id: 'content-agent' },
      expiresAt: new Date(Date.now() + 2_000),
    });
    const approvalId = opened.ok ? opened.value.id : ('' as ApprovalId);
    await relay.runOnce();

    const handle = client.workflow.getHandle(approvalGateWorkflowId(approvalId));
    expect(await handle.result()).toEqual({ status: 'expired' });
    expect(await statusInDb(approvalId)).toBe('expired');
  });

  it('an added Brand Brain document is embedded by the worker', async () => {
    const brand = await brandBrain.createBrand({
      tenantId,
      actor: { type: 'user', id: approver },
      name: `Brand ${randomBytes(3).toString('hex')}`,
    });
    const brandId = brand.ok ? brand.value.id : ('' as BrandId);
    const added = await brandBrain.addDocument({
      tenantId,
      brandId,
      actor: { type: 'user', id: approver },
      document: { kind: 'faq', title: 'FAQ', text: 'Sound bath for teams' },
    });
    const documentId = added.ok ? added.value.document.id : '';
    await relay.runOnce();

    const handle = client.workflow.getHandle(brandDocumentEmbeddingWorkflowId(documentId));
    expect(await handle.result()).toBe('embedded');
    const status = await withClient(adminUrl, async (pg) => {
      const result = await pg.query<{ status: string }>(
        'SELECT status FROM brand_brain.documents WHERE id = $1',
        [documentId],
      );
      return result.rows[0]?.status;
    });
    expect(status).toBe('embedded');
  });
});

describe('instagramPostRead', () => {
  async function readPost(readInstagramPost: () => Promise<string>) {
    const taskQueue = `instagram-${randomUUID()}`;
    const input = { tenantId: randomUUID(), readId: randomUUID() };
    const forgetInstagramPost = vi.fn(() => Promise.resolve());
    const worker = await startWorker(taskQueue, { readInstagramPost, forgetInstagramPost });
    try {
      const outcome = await client.workflow.execute(instagramPostRead, {
        taskQueue,
        workflowId: taskQueue,
        args: [input, 10],
      });
      return { input, outcome, forgetInstagramPost };
    } finally {
      await worker.stop();
    }
  }

  it('reads the post, then empties it', async () => {
    const read = vi.fn(() => Promise.resolve('found'));
    const { input, outcome, forgetInstagramPost } = await readPost(read);
    expect(outcome).toBe('found');
    expect(read).toHaveBeenCalledWith(input);
    expect(forgetInstagramPost).toHaveBeenCalledWith(input);
  });

  it('empties a request it could not finish, too', async () => {
    const read = vi.fn(() => Promise.reject(ApplicationFailure.nonRetryable('database away')));
    const { outcome, forgetInstagramPost } = await readPost(read);
    expect(outcome).toBe('unfinished');
    expect(forgetInstagramPost).toHaveBeenCalledTimes(1);
  });
});
