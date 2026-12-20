/** The computers that start Claude when an order waits, against PostgreSQL 17 (ADR 0062). */
import { createDatabase, withAccessScope, type Database } from '@agency-os/db';
import {
  uuidV7Generator,
  type AppError,
  type Result,
  type TenantId,
  type UserId,
} from '@agency-os/kernel';
import { ManualClock, withClient } from '@agency-os/testing';
import { createHash, randomBytes } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { createContentService, type ContentService } from '../src/application/content-service.js';
import type { BrandRef, BrandSource, ItemRef } from '../src/application/ports.js';
import {
  createProductionHelperService,
  MAX_CONNECTED_HELPERS,
  type HelperIdentity,
  type ProductionHelperService,
} from '../src/application/production-helper-service.js';
import type { Pause } from '../src/application/production-ports.js';
import {
  createProductionService,
  type ProductionService,
} from '../src/application/production-service.js';
import {
  HELPER_QUIET_MS,
  helperNote,
  PRODUCTION_LEASE_MS,
  type ProductionJob,
} from '../src/domain/production.js';
import type { HelperToken, ProductionHelperId } from '../src/domain/production-helper.js';
import { createKyselyContentUnitOfWork } from '../src/infrastructure/kysely-content.js';
import { createKyselyHelperKeys } from '../src/infrastructure/kysely-production-helpers.js';

const { adminUrl, appUrl } = inject('postgres');
const ids = uuidV7Generator;
const TEAM = { type: 'user' as const, id: 'team' };
const WORKER = { type: 'user' as const, id: 'worker' };
const BEAT = { running: 1, diskFreeGb: 80.25 };

function value<T>(result: Result<T, AppError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}
const code = (result: Result<unknown, AppError>) =>
  result.ok ? 'ok' : [result.error.code, result.error.details?.['reason']];

describe('production helpers (PostgreSQL)', () => {
  let db: Database;
  let content: ContentService;
  let production: ProductionService;
  let helpers: ProductionHelperService;
  let ref: BrandRef;
  let owner: UserId;
  /** Runs before each pause of a held question: the test's chance to change the world. */
  let duringPause: (round: number) => Promise<void>;
  let pauses: number;
  const clock = new ManualClock('2026-12-19T03:00:00.000Z');
  const brands: BrandSource = {
    brandExists: () => Promise.resolve(true),
    approvedGuardrails: () =>
      Promise.resolve({
        profileVersion: 1,
        prohibitedClaims: [],
        avoidTerms: [],
        requiredDisclaimers: [],
      }),
    businessModel: () => Promise.resolve({ businessModel: null, claimPacks: [] }),
  };
  const pause: Pause = async (ms, signal) => {
    pauses += 1;
    await duringPause(pauses);
    clock.advance(ms);
    return !signal.aborted;
  };

  beforeAll(() => {
    db = createDatabase({
      connectionString: appUrl,
      applicationName: 'content-helper-tests',
      maxConnections: 6,
      connectionTimeoutMs: 5_000,
      idleTimeoutMs: 1_000,
      statementTimeoutMs: 10_000,
      lockTimeoutMs: 5_000,
      idleInTransactionTimeoutMs: 10_000,
      tls: 'disabled',
    });
    const uow = createKyselyContentUnitOfWork({ db, ids, clock });
    content = createContentService({ uow, brands, ids, clock });
    production = createProductionService({ uow, brands, ids, clock });
    helpers = createProductionHelperService({
      uow,
      keys: createKyselyHelperKeys(db),
      ids,
      clock,
      random: { bytes: (length) => new Uint8Array(randomBytes(length)) },
      pause,
    });
  });
  afterAll(() => db.destroy());

  async function workspace(): Promise<{ ref: BrandRef; owner: UserId }> {
    const tenantId = ids.next<'TenantId'>();
    const brandId = ids.next<'BrandId'>();
    const userId = ids.next<'UserId'>();
    await withClient(adminUrl, async (client) => {
      await client.query('INSERT INTO core.tenants (id, slug, name) VALUES ($1, $2, $2)', [
        tenantId,
        `ph-${randomBytes(5).toString('hex')}`,
      ]);
      await client.query(
        'INSERT INTO brand_brain.brands (id, tenant_id, name) VALUES ($1, $2, $3)',
        [brandId, tenantId, `Brand ${brandId}`],
      );
      await client.query(
        `INSERT INTO core.users (id, idp_subject, email, display_name)
         VALUES ($1, $2, $3, 'Owner')`,
        [userId, `idp|${userId}`, `${userId}@example.com`],
      );
    });
    return { ref: { tenantId, brandId }, owner: userId };
  }

  beforeEach(async () => {
    ({ ref, owner } = await workspace());
    duringPause = () => Promise.resolve();
    pauses = 0;
  });

  async function piece(of: BrandRef = ref): Promise<ItemRef> {
    const input = {
      format: 'caption',
      channel: 'facebook',
      audience: 'b2c',
      language: 'th',
      title: 'เซ็ตใหม่',
      body: 'ทำเล็บเจล',
    } as const;
    const item = value(await content.createItem({ ...of, input, status: 'draft', actor: TEAM }));
    return { ...of, itemId: item.id };
  }
  const order = async (of: BrandRef = ref): Promise<ProductionJob> => {
    const job = value(await production.order({ ...(await piece(of)), actor: TEAM }));
    clock.advance(1_000);
    return job;
  };
  const connect = async (name = 'Mac ที่ออฟฟิศ', tenantId: TenantId = ref.tenantId) =>
    value(await helpers.connect({ tenantId, name, by: owner }));
  const identity = async (token: HelperToken): Promise<HelperIdentity> =>
    value(await helpers.authenticate(token));
  const wait = (helper: HelperIdentity, signal = new AbortController().signal) =>
    helpers.wait({ helper, heartbeat: BEAT, signal, holdMs: 3_000, intervalMs: 1_000 });
  const row = (id: string) =>
    withClient(adminUrl, async (client) => {
      const { rows } = await client.query<{
        token_sha256: Buffer;
        last_seen_at: Date | null;
        disk_free_gb: string | null;
        running: string | null;
        revoked_at: Date | null;
      }>(
        `SELECT token_sha256, last_seen_at, disk_free_gb, running, revoked_at
           FROM content.production_helpers WHERE id = $1`,
        [id],
      );
      return rows[0];
    });
  const audited = (tenantId: TenantId) =>
    withClient(adminUrl, async (client) => {
      const { rows } = await client.query<{ action: string; metadata: unknown }>(
        `SELECT action, metadata FROM core.audit_events
          WHERE tenant_id = $1 AND action LIKE 'content.production_helper_%' ORDER BY seq`,
        [tenantId],
      );
      return rows;
    });

  it('shows the key once and keeps only its hash, with a record that never holds it', async () => {
    const { helper, token } = await connect('  Mac ที่ออฟฟิศ ');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(helper).toMatchObject({ name: 'Mac ที่ออฟฟิศ', createdBy: owner, lastSeenAt: null });
    const stored = await row(helper.id);
    expect(stored?.token_sha256.toString('hex')).toBe(
      createHash('sha256').update(token).digest('hex'),
    );
    const records = await audited(ref.tenantId);
    expect(records).toEqual([
      { action: 'content.production_helper_connected', metadata: { helperId: helper.id } },
    ]);
    expect(JSON.stringify(records)).not.toContain(token);
  });

  it('refuses a name nobody can read', async () => {
    expect(code(await helpers.connect({ tenantId: ref.tenantId, name: ' ', by: owner }))).toEqual([
      'VALIDATION_FAILED',
      'helper_name_invalid',
    ]);
  });

  it(`connects at most ${String(MAX_CONNECTED_HELPERS)} computers at once`, async () => {
    const connected = [];
    for (let n = 0; n < MAX_CONNECTED_HELPERS; n += 1)
      connected.push(await connect(`Mac ${String(n)}`));
    expect(
      code(await helpers.connect({ tenantId: ref.tenantId, name: 'one more', by: owner })),
    ).toEqual(['CONFLICT', 'too_many_helpers']);
    const first = connected[0];
    if (first === undefined) throw new Error('nothing connected');
    value(await helpers.revoke({ tenantId: ref.tenantId, helperId: first.helper.id, by: owner }));
    expect((await connect('in its place')).helper.name).toBe('in its place');
  });

  it('knows a key, and refuses a malformed, unknown or revoked one alike', async () => {
    const { helper, token } = await connect();
    expect(await identity(token)).toEqual({
      id: helper.id,
      tenantId: ref.tenantId,
      connectedBy: owner,
    });
    const unknown = randomBytes(32).toString('base64url');
    for (const raw of ['nope', unknown, `${token.slice(0, 42)}=`]) {
      expect(code(await helpers.authenticate(raw))).toEqual(['UNAUTHENTICATED', undefined]);
    }
    value(await helpers.revoke({ tenantId: ref.tenantId, helperId: helper.id, by: owner }));
    expect(code(await helpers.authenticate(token))).toEqual(['UNAUTHENTICATED', undefined]);
  });

  it('finds a key only by its own hash: no other row is visible outside a tenant', async () => {
    const { token } = await connect();
    await connect('second');
    const visible = await withAccessScope(db, {}, async (trx) => {
      const hash = createHash('sha256').update(token).digest('hex');
      await sql`SELECT set_config('app.production_helper_token_sha256', ${hash}, true)`.execute(
        trx,
      );
      const result = await sql<{ count: number }>`
        SELECT count(*)::int AS count FROM content.production_helpers`.execute(trx);
      return result.rows[0]?.count;
    });
    expect(visible).toBe(1);
  });

  it('revokes once, says so twice, and never reaches another workspace', async () => {
    const { helper } = await connect();
    const other = await workspace();
    const elsewhere = { tenantId: other.ref.tenantId, helperId: helper.id, by: other.owner };
    expect(code(await helpers.revoke(elsewhere))).toEqual(['NOT_FOUND', undefined]);
    const revoke = { tenantId: ref.tenantId, helperId: helper.id, by: owner };
    value(await helpers.revoke(revoke));
    clock.advance(1_000);
    value(await helpers.revoke(revoke));
    expect((await row(helper.id))?.revoked_at).toEqual(new Date(clock.now().getTime() - 1_000));
    expect((await audited(ref.tenantId)).map(({ action }) => action)).toEqual([
      'content.production_helper_connected',
      'content.production_helper_revoked',
    ]);
    const missing = ids.next<'ProductionHelperId'>() as ProductionHelperId;
    expect(code(await helpers.revoke({ ...revoke, helperId: missing }))).toEqual([
      'NOT_FOUND',
      undefined,
    ]);
    expect(value(await helpers.connected(ref.tenantId))).toEqual([]);
  });

  it('answers at once when an order waits, oldest first, at most five', async () => {
    const jobs = [];
    for (let n = 0; n < 6; n += 1) jobs.push(await order());
    const helper = await identity((await connect()).token);
    const seenAt = clock.now();
    const answer = value(await wait(helper));
    expect(answer.map((job) => job.id)).toEqual(jobs.slice(0, 5).map((job) => job.id));
    expect(pauses).toBe(0);
    expect(await row(helper.id)).toMatchObject({
      last_seen_at: seenAt,
      disk_free_gb: '80.3',
      running: '1',
    });
  });

  it('holds the question and answers as soon as an order arrives', async () => {
    const helper = await identity((await connect()).token);
    let ordered: ProductionJob | undefined;
    duringPause = async (round) => {
      if (round === 2) ordered = await order();
    };
    const answer = value(await wait(helper));
    expect(pauses).toBe(2);
    expect(answer.map((job) => job.id)).toEqual([ordered?.id]);
    // Asked again before answering, at the service's time.
    expect((await row(helper.id))?.last_seen_at).toEqual(clock.now());
  });

  it('holds for the whole time when nothing comes, and says it was there again', async () => {
    const helper = await identity((await connect()).token);
    const started = clock.now();
    expect(value(await wait(helper))).toEqual([]);
    expect(pauses).toBe(3);
    expect((await row(helper.id))?.last_seen_at).toEqual(new Date(started.getTime() + 3_000));
  });

  it('stops looking when the helper goes away', async () => {
    const helper = await identity((await connect()).token);
    const leaving = new AbortController();
    duringPause = () => {
      leaving.abort();
      return Promise.resolve();
    };
    expect(value(await wait(helper, leaving.signal))).toEqual([]);
    expect(pauses).toBe(1);
  });

  it('tells a worker about an order whose worker went silent, not one in hand', async () => {
    const job = await order();
    value(await production.take({ tenantId: ref.tenantId, actor: WORKER }));
    const helper = await identity((await connect()).token);
    expect(
      value(await helpers.wait({ helper, heartbeat: BEAT, signal: AbortSignal.abort() })),
    ).toEqual([]);
    clock.advance(PRODUCTION_LEASE_MS);
    expect(value(await wait(helper)).map(({ id }) => id)).toEqual([job.id]);
  });

  it("never tells one workspace about another's orders", async () => {
    const other = await workspace();
    await order(other.ref);
    const helper = await identity((await connect()).token);
    expect(value(await wait(helper))).toEqual([]);
  });

  it('stops a key revoked while it waits, and one revoked before it asked', async () => {
    const { helper: connected, token } = await connect();
    const helper = await identity(token);
    duringPause = async (round) => {
      if (round === 1) {
        value(await helpers.revoke({ tenantId: ref.tenantId, helperId: helper.id, by: owner }));
      }
    };
    expect(code(await wait(helper))).toEqual(['UNAUTHENTICATED', undefined]);
    expect(code(await wait(helper))).toEqual(['UNAUTHENTICATED', undefined]);
    expect((await row(connected.id))?.revoked_at).not.toBeNull();
  });

  it('refuses a report out of range before writing anything', async () => {
    const { helper: connected, token } = await connect();
    const helper = await identity(token);
    const signal = new AbortController().signal;
    const answer = await helpers.wait({ helper, heartbeat: { running: 9, diskFreeGb: 1 }, signal });
    expect(code(answer)).toEqual(['VALIDATION_FAILED', 'heartbeat_invalid']);
    expect((await row(connected.id))?.last_seen_at).toBeNull();
  });

  describe('saying that Claude still runs', () => {
    const jobRow = (id: string) =>
      withClient(adminUrl, async (client) => {
        const { rows } = await client.query<{
          steps: { at: string; note: string }[];
          note: string | null;
          lease_expires_at: Date | null;
        }>('SELECT steps, note, lease_expires_at FROM content.production_jobs WHERE id = $1', [id]);
        return rows[0];
      });
    const progressRecords = (tenantId: TenantId) =>
      withClient(adminUrl, async (client) => {
        const { rows } = await client.query<{
          action: string;
          actor_type: string;
          actor_id: string;
          metadata: unknown;
        }>(
          `SELECT action, actor_type, actor_id, metadata FROM core.audit_events
            WHERE tenant_id = $1 AND action = 'content.production_helper_progress' ORDER BY seq`,
          [tenantId],
        );
        return rows;
      });

    async function taken() {
      await order();
      const held = value(await production.take({ tenantId: ref.tenantId, actor: WORKER }));
      if (held === null) throw new Error('nothing taken');
      const helper = await identity((await connect()).token);
      const say = (attempt = held.attempts, of: Pick<ProductionJob, 'brandId' | 'id'> = held) =>
        helpers.progress({ helper, brandId: of.brandId, jobId: of.id, attempt });
      return { held, helper, say };
    }

    it('keeps the job, and writes a line only after a silence, recorded once', async () => {
      const { held, helper, say } = await taken();
      clock.advance(60_000);
      expect(value(await say())).toEqual({ added: false });
      expect(await jobRow(held.id)).toMatchObject({
        steps: [],
        lease_expires_at: new Date(clock.now().getTime() + PRODUCTION_LEASE_MS),
      });
      clock.advance(HELPER_QUIET_MS);
      expect(value(await say())).toEqual({ added: true });
      const row = await jobRow(held.id);
      expect(row?.note).toBe(helperNote(5));
      expect(row?.steps.map(({ note }) => note)).toEqual([helperNote(5)]);
      clock.advance(HELPER_QUIET_MS);
      expect(value(await say())).toEqual({ added: true });
      expect((await jobRow(held.id))?.steps.map(({ note }) => note)).toEqual([helperNote(9)]);
      expect(await progressRecords(ref.tenantId)).toEqual([
        {
          action: 'content.production_helper_progress',
          actor_type: 'agent',
          actor_id: helper.id,
          metadata: { helperId: helper.id, jobId: held.id, brandId: ref.brandId, attempts: 1 },
        },
        expect.objectContaining({ actor_id: helper.id }) as unknown,
      ]);
    });

    it('never writes to a job of another try, brand or workspace', async () => {
      const { held, say } = await taken();
      clock.advance(HELPER_QUIET_MS);
      expect(code(await say(held.attempts + 1))).toEqual(['CONFLICT', 'not_taken']);
      // The lease ran out and a later worker took it: the helper of the first try is stale.
      clock.advance(PRODUCTION_LEASE_MS);
      value(await production.take({ tenantId: ref.tenantId, actor: WORKER }));
      expect(code(await say())).toEqual(['CONFLICT', 'not_yours']);
      const strange = ids.next<'BrandId'>();
      expect(code(await say(held.attempts, { brandId: strange, id: held.id }))).toEqual([
        'NOT_FOUND',
        undefined,
      ]);
      const other = await workspace();
      const elsewhere = await identity((await connect('elsewhere', other.ref.tenantId)).token);
      expect(
        code(
          await helpers.progress({
            helper: elsewhere,
            brandId: held.brandId,
            jobId: held.id,
            attempt: 2,
          }),
        ),
      ).toEqual(['NOT_FOUND', undefined]);
      expect((await jobRow(held.id))?.steps).toEqual([]);
    });

    it('stops a key revoked since it was checked', async () => {
      const { held, helper, say } = await taken();
      value(await helpers.revoke({ tenantId: ref.tenantId, helperId: helper.id, by: owner }));
      clock.advance(HELPER_QUIET_MS);
      expect(code(await say())).toEqual(['UNAUTHENTICATED', undefined]);
      expect((await jobRow(held.id))?.steps).toEqual([]);
    });
  });

  it('says whether a computer is on, how it is, and where each order stands', async () => {
    expect(value(await helpers.presence(ref.tenantId))).toEqual({
      presence: { online: false, seen: null },
      waiting: [],
    });
    const { helper: connected, token } = await connect();
    const first = await order();
    const second = await order();
    value(await wait(await identity(token)));
    const seenAt = (await row(connected.id))?.last_seen_at;
    const now = value(await helpers.presence(ref.tenantId));
    expect(now.presence).toEqual({
      online: true,
      seen: { at: seenAt, diskFreeGb: 80.3, running: 1 },
    });
    expect(now.waiting.map(({ id }) => id)).toEqual([first.id, second.id]);
    expect(value(await helpers.connected(ref.tenantId))).toEqual([
      {
        helper: expect.objectContaining({ id: connected.id, diskFreeGb: 80.3 }) as unknown,
        online: true,
      },
    ]);

    clock.advance(46_000);
    expect(value(await helpers.presence(ref.tenantId)).presence.online).toBe(false);
    expect(value(await helpers.connected(ref.tenantId))[0]?.online).toBe(false);
  });
});
