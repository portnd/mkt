/** What whole accounts did, against PostgreSQL 17 and a pretend platform (ADR 0081). */
import { readFile } from 'node:fs/promises';
import { Secret } from '@agency-os/config';
import { createDatabase, type Database } from '@agency-os/db';
import { AppError, err, ok, uuidV7Generator, type Result, type TenantId } from '@agency-os/kernel';
import { ManualClock, withClient } from '@agency-os/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import type { ChannelReader } from '../src/application/channel-ports.js';
import {
  createChannelResultsRunner,
  type ChannelResultsRunner,
} from '../src/application/channel-results-runner.js';
import {
  createChannelResultsService,
  type ChannelResultsService,
} from '../src/application/channel-results-service.js';
import type { BrandRef } from '../src/application/ports.js';
import type {
  ChannelTokenReader,
  PostInsightsReader,
} from '../src/application/publishing-ports.js';
import type { ListedPost } from '../src/domain/channel-results.js';
import type { PostingChannel, PostingError } from '../src/domain/publishing.js';
import { createChannelTenantDirectory } from '../src/infrastructure/kysely-channel-results.js';
import { createKyselyContentUnitOfWork } from '../src/infrastructure/kysely-content.js';

const { adminUrl, appUrl, relayUrl } = inject('postgres');
const ids = uuidV7Generator;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Wednesday 30 December 2026, 10:00 in Bangkok: the last ended week began on the 21st. */
const NOW = new Date('2026-12-30T03:00:00.000Z');
const TOTALS = { reach: 1200, views: 3000, engagements: 90, profileViews: 60, linkClicks: 12 };
const NUMBERS = { reach: 400, engagements: 52, saves: 21, shares: 6 };

function value<T>(result: Result<T, AppError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}
const query = <T>(sql: string, params: unknown[] = []) =>
  withClient(adminUrl, async (client) => (await client.query<T & object>(sql, params)).rows);
const refusal = (error: PostingError, outcome: 'retry' | 'stop' = 'retry') =>
  err({ outcome, error });

const post = (externalId: string, daysAgo: number, over: Partial<ListedPost> = {}): ListedPost => ({
  externalId,
  kind: 'image',
  excerpt: `โพสต์ ${externalId}`,
  permalink: `https://www.instagram.com/p/${externalId}/`,
  postedAt: new Date(NOW.getTime() - daysAgo * DAY),
  ...over,
});

describe('channel results (PostgreSQL)', () => {
  let db: Database;
  let relay: Database;
  let runner: ChannelResultsRunner;
  let service: ChannelResultsService;
  const clock = new ManualClock(NOW.toISOString());
  const known = new Set<string>();
  const tokens = { reveal: vi.fn<ChannelTokenReader['reveal']>() };
  const channels = {
    followers: vi.fn<ChannelReader['followers']>(),
    totals: vi.fn<ChannelReader['totals']>(),
    posts: vi.fn<ChannelReader['posts']>(),
    manyNumbers: vi.fn<ChannelReader['manyNumbers']>(),
  };
  const posts = { read: vi.fn<PostInsightsReader['read']>() };

  beforeAll(() => {
    const open = (connectionString: string) =>
      createDatabase({
        connectionString,
        applicationName: 'channel-results-tests',
        maxConnections: 4,
        connectionTimeoutMs: 5_000,
        idleTimeoutMs: 1_000,
        statementTimeoutMs: 10_000,
        lockTimeoutMs: 5_000,
        idleInTransactionTimeoutMs: 10_000,
        tls: 'disabled',
      });
    db = open(appUrl);
    relay = open(relayUrl);
    const uow = createKyselyContentUnitOfWork({ db, ids, clock });
    runner = createChannelResultsRunner({ uow, tokens, channels, posts, clock });
    service = createChannelResultsService({
      uow,
      brands: { brandExists: (ref) => Promise.resolve(known.has(`${ref.tenantId}${ref.brandId}`)) },
      clock,
    });
  });
  afterAll(async () => {
    await Promise.all([db.destroy(), relay.destroy()]);
  });
  beforeEach(() => {
    clock.set(NOW.toISOString());
    for (const mock of [tokens.reveal, posts.read, ...Object.values(channels)]) mock.mockReset();
    tokens.reveal.mockResolvedValue(ok(new Secret('page-token')));
    channels.followers.mockResolvedValue(ok(785));
    channels.totals.mockResolvedValue(ok(TOTALS));
    channels.posts.mockResolvedValue(ok([]));
    channels.manyNumbers.mockResolvedValue(undefined);
    posts.read.mockResolvedValue(ok(NUMBERS));
  });

  async function brand(): Promise<BrandRef> {
    const tenantId = ids.next<'TenantId'>();
    const brandId = ids.next<'BrandId'>();
    await query('INSERT INTO core.tenants (id, name, slug) VALUES ($1, $2, $3)', [
      tenantId,
      'ร้าน',
      `t-${tenantId}`,
    ]);
    await query('INSERT INTO brand_brain.brands (id, tenant_id, name) VALUES ($1, $2, $3)', [
      brandId,
      tenantId,
      'ร้าน',
    ]);
    known.add(`${tenantId}${brandId}`);
    return { tenantId, brandId };
  }
  async function account(ref: BrandRef, channel: PostingChannel = 'instagram'): Promise<string> {
    const credentialId = ids.next();
    await query(
      `INSERT INTO vault.credentials (id, tenant_id, provider, purpose, label, key_id, wrapped_key, iv,
         ciphertext, auth_tag, rotate_after, created_by_type, created_by_id)
       VALUES ($1, $2, 'meta_page', 'write', $3, 'seed-key', decode(repeat('01', 384), 'hex'),
         decode(repeat('02', 12), 'hex'), decode(repeat('03', 32), 'hex'),
         decode(repeat('04', 16), 'hex'), now() + interval '90 days', 'system', 'seed')`,
      [credentialId, ref.tenantId, `Page ${credentialId}`],
    );
    const id = ids.next();
    await query(
      `INSERT INTO content.channel_accounts
         (id, tenant_id, brand_id, channel, external_id, display_name, credential_id, created_by_type, created_by_id)
       VALUES ($1, $2, $3, $4, '100', 'facultynails', $5, 'system', 'seed')`,
      [id, ref.tenantId, ref.brandId, channel, credentialId],
    );
    return id;
  }
  const connected = async (channel?: PostingChannel) => {
    const ref = await brand();
    return { ref, id: await account(ref, channel) };
  };
  const only = async (ref: BrandRef, weekStart?: string) => {
    const [result] = value(await service.results({ ...ref, weekStart })).channels;
    if (result === undefined) throw new Error('expected a channel');
    return result;
  };

  it('fills in twelve weeks and the followers of this one, then only what is due', async () => {
    const { ref } = await connected();
    expect(await runner.collect(ref.tenantId)).toEqual({
      accounts: 1,
      stopped: 0,
      weeks: 12,
      posts: 0,
    });
    expect(channels.totals.mock.calls[0]?.[1]).toMatchObject({ startDate: '2026-12-21' });
    expect(channels.totals.mock.calls.at(-1)?.[1]).toMatchObject({ startDate: '2026-10-05' });
    // The last week has not settled yet, so it is read again a day later; the others are not.
    clock.advance(6 * HOUR);
    expect(await runner.collect(ref.tenantId)).toMatchObject({ weeks: 0 });
    clock.advance(20 * HOUR);
    expect(await runner.collect(ref.tenantId)).toMatchObject({ weeks: 1 });
    clock.advance(2 * DAY);
    expect(await runner.collect(ref.tenantId)).toMatchObject({ weeks: 0 });
  });

  it('shows a week against the one before, and keeps the followers of each', async () => {
    const { ref } = await connected();
    await runner.collect(ref.tenantId);
    expect(value(await service.results(ref))).toMatchObject({
      week: { start: '2026-12-21', end: '2026-12-27' },
      previousWeek: { start: '2026-12-14', end: '2026-12-20' },
      postDays: 90,
    });
    expect(await only(ref)).toMatchObject({
      channel: 'instagram',
      name: 'facultynails',
      status: 'active',
      readAt: NOW,
      error: null,
      thisWeek: { ...TOTALS, followers: null },
      lastWeek: { ...TOTALS, followers: null },
      postCount: 0,
      topPosts: [],
    });
    // A week later the followers seen during the week stand beside its totals.
    clock.advance(7 * DAY);
    channels.followers.mockResolvedValue(ok(801));
    await runner.collect(ref.tenantId);
    expect(await only(ref)).toMatchObject({ thisWeek: { ...TOTALS, followers: 785 } });
    expect(await only(ref, '2027-01-04')).toMatchObject({
      thisWeek: { followers: 801, reach: null },
      lastWeek: { followers: 785 },
    });
  });

  it('never turns a number that is not there into 0, nor loses one it had', async () => {
    // The Monday right after the week, so it is still read again on the days that follow.
    clock.set('2026-12-28T03:00:00.000Z');
    const { ref } = await connected();
    channels.totals.mockResolvedValue(
      ok({ reach: null, views: null, engagements: null, profileViews: null, linkClicks: null }),
    );
    await runner.collect(ref.tenantId);
    expect(await only(ref)).toMatchObject({ thisWeek: null, lastWeek: null });
    channels.totals.mockResolvedValue(ok(TOTALS));
    clock.advance(DAY);
    await runner.collect(ref.tenantId);
    channels.totals.mockResolvedValue(ok({ ...TOTALS, reach: null, linkClicks: 15 }));
    clock.advance(DAY);
    await runner.collect(ref.tenantId);
    expect(await only(ref)).toMatchObject({ thisWeek: { reach: 1200, linkClicks: 15 } });
  });

  it('keeps every post, reads its numbers and ranks by saves and shares', async () => {
    const { ref } = await connected();
    channels.posts.mockResolvedValue(
      ok([
        post('1', 1),
        post('2', 30, { kind: 'reel', excerpt: null, permalink: null }),
        post('3', 40),
        // Listed twice by the platform, and older than the report's 90 days.
        post('4', 200),
        post('4', 200),
      ]),
    );
    posts.read.mockImplementation((_to, asked) =>
      Promise.resolve(
        asked.externalId === '2'
          ? ok({ ...NUMBERS, saves: 60 })
          : asked.externalId === '3'
            ? ok({ ...NUMBERS, reach: 9_000 })
            : ok(NUMBERS),
      ),
    );
    expect(await runner.collect(ref.tenantId)).toMatchObject({ posts: 4 });
    expect(posts.read).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'instagram', externalId: '100' }),
      { kind: 'reel', externalId: '2' },
    );
    const shown = await only(ref);
    expect(shown.postCount).toBe(3);
    expect(shown.topPosts.map((row) => row.externalId)).toEqual(['2', '3', '1']);
    expect(shown.topPosts[0]).toEqual({
      externalId: '2',
      kind: 'reel',
      excerpt: null,
      permalink: null,
      postedAt: new Date(NOW.getTime() - 30 * DAY),
      metrics: { ...NUMBERS, saves: 60 },
    });
    // Next day: only the post younger than two weeks is read again, and an edit shows.
    clock.advance(DAY);
    channels.posts.mockResolvedValue(ok([post('1', 1, { excerpt: 'แก้คำแล้ว' })]));
    posts.read.mockClear();
    expect(await runner.collect(ref.tenantId)).toMatchObject({ posts: 1 });
    expect(posts.read).toHaveBeenCalledTimes(1);
    expect((await only(ref)).topPosts.at(-1)).toMatchObject({ excerpt: 'แก้คำแล้ว' });
  });

  it('keeps the numbers it got when one is refused, and never loses one it had', async () => {
    const { ref } = await connected('facebook');
    channels.posts.mockResolvedValue(ok([post('1', 1), post('2', 2)]));
    const partly = { reach: 400, engagements: null, saves: 0, shares: 6 };
    posts.read.mockImplementation((_to, asked) =>
      Promise.resolve(ok(asked.externalId === '1' ? partly : { ...partly, shares: null })),
    );
    expect(await runner.collect(ref.tenantId)).toMatchObject({ accounts: 1, posts: 2 });
    expect((await only(ref)).topPosts.map((row) => row.metrics)).toEqual([
      partly,
      { ...partly, shares: null },
    ]);
    // With the permission added the number appears; taken away again, the last one stays.
    clock.advance(DAY);
    posts.read.mockResolvedValue(ok({ ...partly, engagements: 30 }));
    await runner.collect(ref.tenantId);
    clock.advance(DAY);
    posts.read.mockResolvedValue(ok({ ...partly, reach: 410 }));
    await runner.collect(ref.tenantId);
    expect((await only(ref)).topPosts[0]?.metrics).toEqual({
      ...partly,
      reach: 410,
      engagements: 30,
    });
  });

  it('saves numbers read together, and a stop keeps them and leaves the rest waiting', async () => {
    const { ref } = await connected('facebook');
    channels.posts.mockResolvedValue(
      ok([post('1', 30), post('2', 31), post('3', 32), post('4', 33)]),
    );
    channels.manyNumbers.mockResolvedValue({
      found: new Map([
        ['1', NUMBERS],
        ['2', { ...NUMBERS, reach: -1 }],
      ]),
      stopped: { outcome: 'retry', error: 'rate_limited' },
    });
    expect(await runner.collect(ref.tenantId)).toMatchObject({ stopped: 1, posts: 1 });
    expect(await only(ref)).toMatchObject({ error: 'rate_limited' });
    expect((await only(ref)).topPosts[0]).toMatchObject({ externalId: '1', metrics: NUMBERS });

    // The next run asks for what is left at once; a post that is not listed waits a day.
    clock.advance(6 * HOUR);
    channels.manyNumbers.mockResolvedValue({ found: new Map([['3', NUMBERS]]), stopped: null });
    expect(await runner.collect(ref.tenantId)).toMatchObject({ accounts: 1, posts: 1 });
    expect(channels.manyNumbers.mock.lastCall?.[1]).toEqual(['3', '4']);
    expect(await only(ref)).toMatchObject({ error: null });
    channels.manyNumbers.mockClear();
    clock.advance(HOUR);
    await runner.collect(ref.tenantId);
    expect(channels.manyNumbers).not.toHaveBeenCalled();
    clock.advance(DAY);
    await runner.collect(ref.tenantId);
    expect(channels.manyNumbers.mock.lastCall?.[1]).toEqual(['4']);
    expect(posts.read).not.toHaveBeenCalled();
  });

  it('clears the 0s stored as the reach of Facebook posts, and nothing else (0097)', async () => {
    const shown = async (ref: BrandRef) =>
      Object.fromEntries(
        (await only(ref)).topPosts.map((row) => [row.externalId, row.metrics?.reach]),
      );
    const { ref: facebook } = await connected('facebook');
    const { ref: instagram } = await connected('instagram');
    channels.posts.mockResolvedValue(ok([post('1', 1), post('2', 2)]));
    posts.read.mockImplementation((_to, asked) =>
      Promise.resolve(ok({ ...NUMBERS, reach: asked.externalId === '1' ? 0 : 5 })),
    );
    await runner.collect(facebook.tenantId);
    await runner.collect(instagram.tenantId);
    const file = '../../../platform/db/migrations/0097_content_facebook_reach_unknown.sql';
    const sql = await readFile(new URL(file, import.meta.url), 'utf8');
    await withClient(adminUrl, (client) => client.query(sql));
    expect(await shown(facebook)).toEqual({ '1': null, '2': 5 });
    expect(await shown(instagram)).toEqual({ '1': 0, '2': 5 });
  });

  it('asks again for a post that was not answered, not for one that has no numbers', async () => {
    const { ref } = await connected();
    channels.posts.mockResolvedValue(ok([post('1', 30), post('2', 31), post('3', 32)]));
    posts.read.mockImplementation((_to, asked) =>
      Promise.resolve(
        asked.externalId === '1'
          ? refusal('unreachable')
          : asked.externalId === '2'
            ? refusal('rejected', 'stop')
            : ok({ ...NUMBERS, reach: -1 }),
      ),
    );
    expect(await runner.collect(ref.tenantId)).toMatchObject({ accounts: 1, posts: 0 });
    expect((await only(ref)).topPosts.map((row) => row.metrics)).toEqual([null, null, null]);
    posts.read.mockReset();
    posts.read.mockResolvedValue(ok(NUMBERS));
    clock.advance(HOUR);
    expect(await runner.collect(ref.tenantId)).toMatchObject({ posts: 0 });
    clock.advance(DAY);
    expect(await runner.collect(ref.tenantId)).toMatchObject({ posts: 1 });
    expect(posts.read).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['token', () => tokens.reveal.mockResolvedValue(err(new AppError('NOT_FOUND', 'gone')))],
    ['followers', () => channels.followers.mockResolvedValue(refusal('token_refused'))],
    ['totals', () => channels.totals.mockResolvedValue(refusal('token_refused'))],
    ['posts', () => channels.posts.mockResolvedValue(refusal('token_refused'))],
    [
      'numbers',
      () => {
        channels.posts.mockResolvedValue(ok([post('1', 1), post('2', 2)]));
        posts.read.mockResolvedValue(refusal('token_refused'));
      },
    ],
  ])('stops at a refused %s, says why, and clears it when it works again', async (_at, refuse) => {
    const { ref } = await connected();
    refuse();
    expect(await runner.collect(ref.tenantId)).toMatchObject({ accounts: 0, stopped: 1 });
    expect(posts.read.mock.calls.length).toBeLessThanOrEqual(1);
    expect(await only(ref)).toMatchObject({ error: 'token_refused', readAt: NOW });
    tokens.reveal.mockResolvedValue(ok(new Secret('page-token')));
    channels.followers.mockResolvedValue(ok(785));
    channels.totals.mockResolvedValue(ok(TOTALS));
    channels.posts.mockResolvedValue(ok([]));
    posts.read.mockResolvedValue(ok(NUMBERS));
    expect(await runner.collect(ref.tenantId)).toMatchObject({ accounts: 1, stopped: 0 });
    expect(await only(ref)).toMatchObject({ error: null });
  });

  it('goes on with the other account when one is refused, and audits both', async () => {
    const { ref } = await connected('facebook');
    await account(ref, 'instagram');
    channels.followers.mockImplementation((to) =>
      Promise.resolve(to.channel === 'facebook' ? refusal('permission_missing') : ok(785)),
    );
    expect(await runner.collect(ref.tenantId)).toMatchObject({ accounts: 1, stopped: 1 });
    const audit = await query<{ metadata: { channel: string; error: string | null } }>(
      `SELECT metadata FROM core.audit_events
        WHERE tenant_id = $1 AND action = 'content.channel_results_collected' ORDER BY seq`,
      [ref.tenantId],
    );
    expect(audit.map((row) => [row.metadata.channel, row.metadata.error])).toEqual([
      ['facebook', 'permission_missing'],
      ['instagram', null],
    ]);
  });

  it('lets a fault in our own code surface', async () => {
    const { ref } = await connected();
    channels.followers.mockRejectedValue(new Error('bug'));
    await expect(runner.collect(ref.tenantId)).rejects.toThrow('bug');
  });

  it('does not mix the numbers of an account connected later', async () => {
    const { ref, id } = await connected();
    channels.posts.mockResolvedValue(ok([post('1', 1)]));
    await runner.collect(ref.tenantId);
    await query(`UPDATE content.channel_accounts SET external_id = '200' WHERE id = $1`, [id]);
    expect(await only(ref)).toMatchObject({ thisWeek: null, postCount: 0, topPosts: [] });
  });

  it('answers a brand of the tenant only, for a Monday only', async () => {
    const { ref } = await connected();
    const other = await brand();
    expect(value(await service.results(other)).channels).toEqual([]);
    expect(await service.results({ ...ref, tenantId: other.tenantId })).toMatchObject({
      error: { code: 'NOT_FOUND' },
    });
    for (const weekStart of ['2026-12-22', 'x']) {
      expect(await service.results({ ...ref, weekStart })).toMatchObject({
        error: { code: 'VALIDATION_FAILED' },
      });
    }
  });

  it('lists the tenants with an active account, as the scheduler role', async () => {
    const { ref } = await connected();
    const idle = await brand();
    const { ref: broken, id } = await connected();
    await query(
      `UPDATE content.channel_accounts SET status = 'needs_attention', last_error = 'token_refused' WHERE id = $1`,
      [id],
    );
    const directory = createChannelTenantDirectory(relay);
    const listed = await directory.withAccounts({ limit: 1_000 });
    expect(listed).toContain(ref.tenantId);
    expect(listed).not.toContain(idle.tenantId);
    expect(listed).not.toContain(broken.tenantId);
    expect(await directory.withAccounts({ after: ref.tenantId, limit: 1 })).not.toContain(
      ref.tenantId satisfies TenantId,
    );
    expect(await runner.collect(broken.tenantId)).toMatchObject({ accounts: 0, stopped: 0 });
  });
});
