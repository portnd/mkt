/** Posting approved items, against PostgreSQL 17 and a pretend platform (ADR 0053 §4). */
import { Secret } from '@agency-os/config';
import { createDatabase, type Database } from '@agency-os/db';
import { AppError, err, ok, uuidV7Generator, type Result } from '@agency-os/kernel';
import { ManualClock, withClient } from '@agency-os/testing';
import {
  activePublicKey,
  generateVaultKey,
  parsePrivateKeys,
  parsePublicKeys,
} from '@agency-os/vault';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { createContentService, type ContentService } from '../src/application/content-service.js';
import { createPostingRunner, type PostingRunner } from '../src/application/posting-runner.js';
import { createInsightsRunner, type InsightsRunner } from '../src/application/insights-runner.js';
import type {
  ChannelDirectory,
  ChannelPublisher,
  PostInsightsReader,
  ReachablePage,
} from '../src/application/publishing-ports.js';
import {
  createPublishingService,
  type PublishingService,
} from '../src/application/publishing-service.js';
import type { BrandRef, BrandSource, ItemRef } from '../src/application/ports.js';
import type { ContentChannel } from '../src/domain/content-item.js';
import type { PostingFailure } from '../src/domain/publishing.js';
import { createKyselyContentUnitOfWork } from '../src/infrastructure/kysely-content.js';
import {
  createChannelTokenReader,
  createInsightsTenantDirectory,
  createPostingTenantDirectory,
  toPrepared,
} from '../src/infrastructure/kysely-publishing.js';

const { adminUrl, appUrl, relayUrl } = inject('postgres');
const ids = uuidV7Generator;
const USER = { type: 'user' as const, id: 'user-1' };
const MINUTE = 60_000;
const START = new Date('2026-12-17T03:00:00.000Z');
const LINK = 'https://www.facebook.com/100/posts/9';

function value<T>(result: Result<T, AppError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}
const reason = (result: Result<unknown, AppError>) =>
  result.ok ? 'ok' : (result.error.details?.['reason'] ?? result.error.code);
const query = <T>(sql: string, params: unknown[] = []) =>
  withClient(adminUrl, async (client) => (await client.query<T & object>(sql, params)).rows);

describe('posting (PostgreSQL)', () => {
  let db: Database;
  let relay: Database;
  let content: ContentService;
  let publishing: PublishingService;
  let runner: PostingRunner;
  let keyless: PostingRunner;
  const clock = new ManualClock(START.toISOString());
  const known = new Set<string>();
  const directory = { pages: vi.fn<ChannelDirectory['pages']>() };
  const platform = {
    prepare: vi.fn<ChannelPublisher['prepare']>(),
    isReady: vi.fn<ChannelPublisher['isReady']>(),
    send: vi.fn<ChannelPublisher['send']>(),
    link: vi.fn<ChannelPublisher['link']>(),
  };
  const sleep = vi.fn(() => Promise.resolve());
  const insights = { read: vi.fn<PostInsightsReader['read']>() };
  let collector: InsightsRunner;
  const brands: BrandSource = {
    brandExists: (ref) => Promise.resolve(known.has(ref.brandId)),
    approvedGuardrails: () =>
      Promise.resolve({
        profileVersion: 1,
        prohibitedClaims: [],
        avoidTerms: [],
        requiredDisclaimers: [],
      }),
    businessModel: () => Promise.resolve({ businessModel: null, claimPacks: [] }),
  };

  beforeAll(() => {
    const open = (connectionString: string) =>
      createDatabase({
        connectionString,
        applicationName: 'content-publishing-tests',
        maxConnections: 6,
        connectionTimeoutMs: 5_000,
        idleTimeoutMs: 1_000,
        statementTimeoutMs: 10_000,
        lockTimeoutMs: 5_000,
        idleInTransactionTimeoutMs: 10_000,
        tls: 'disabled',
      });
    db = open(appUrl);
    relay = open(relayUrl);
    const key = generateVaultKey('test');
    const publicKeys = value(parsePublicKeys(`test:${key.publicKey}`));
    const vaultKey = value(activePublicKey(publicKeys, 'test'));
    const keys = value(parsePrivateKeys(`test:${key.privateKey}`));
    const uow = createKyselyContentUnitOfWork({ db, ids, clock, vaultKey });
    const deps = { uow, brands, ids, clock };
    content = createContentService(deps);
    publishing = createPublishingService({ ...deps, directory });
    const run = { uow, publisher: platform, ids, clock, sleep, poll: { everyMs: 1, times: 3 } };
    runner = createPostingRunner({
      ...run,
      tokens: createChannelTokenReader({ db, keys, ids, clock }),
    });
    collector = createInsightsRunner({
      uow,
      reader: insights,
      clock,
      tokens: createChannelTokenReader({ db, keys, ids, clock }),
    });
    keyless = createPostingRunner({
      ...run,
      tokens: createChannelTokenReader({ db, keys: undefined, ids, clock }),
    });
  });
  afterAll(async () => {
    await Promise.all([db.destroy(), relay.destroy()]);
  });

  beforeEach(() => {
    clock.set(START.toISOString());
    for (const mock of [...Object.values(platform), directory.pages, sleep]) mock.mockClear();
    platform.prepare.mockImplementation((_to, plan) =>
      Promise.resolve(ok({ kind: plan.kind, ids: [] })),
    );
    platform.isReady.mockResolvedValue(ok(true));
    platform.send.mockResolvedValue(ok('100_9'));
    platform.link.mockResolvedValue(ok(LINK));
    insights.read.mockReset();
    insights.read.mockResolvedValue(ok({ reach: 400, engagements: 52, saves: 21, shares: 6 }));
  });

  async function brand(): Promise<BrandRef> {
    const tenantId = ids.next<'TenantId'>();
    const brandId = ids.next<'BrandId'>();
    await withClient(adminUrl, async (client) => {
      await client.query('INSERT INTO core.tenants (id, slug, name) VALUES ($1, $2, $2)', [
        tenantId,
        `pb-${randomBytes(5).toString('hex')}`,
      ]);
      await client.query(
        'INSERT INTO brand_brain.brands (id, tenant_id, name) VALUES ($1, $2, $3)',
        [brandId, tenantId, `Brand ${brandId}`],
      );
    });
    known.add(brandId);
    return { tenantId, brandId };
  }

  const page = (id: string, over: Partial<ReachablePage> = {}): ReachablePage => ({
    id,
    name: `เพจ ${id}`,
    token: new Secret(`page-token-${id}`),
    instagram: { id: `9${id}`, name: `brand${id}` },
    ...over,
  });
  const connect = (ref: BrandRef, pages: ReachablePage[] = [page('100')], pageId?: string) => {
    directory.pages.mockResolvedValueOnce(ok(pages));
    return publishing.connect({ ...ref, actor: USER, token: new Secret('user-token'), pageId });
  };
  const connected = async (...args: Parameters<typeof connect>) => {
    const outcome = value(await connect(...args));
    if (outcome.kind !== 'connected') throw new Error('expected a connected account');
    return outcome.accounts;
  };
  const autoPost = (ref: BrandRef, on = true) =>
    publishing.setAutoPost({ ...ref, actor: USER, channel: 'facebook', on });

  /** An approved caption planned `inMinutes` from now. */
  async function scheduled(
    ref: BrandRef,
    inMinutes = 5,
    channel: ContentChannel = 'facebook',
  ): Promise<ItemRef> {
    const userId = ids.next<'UserId'>();
    await query(
      'INSERT INTO core.users (id, idp_subject, email, display_name) VALUES ($1,$2,$3,$2)',
      [userId, `sub-${userId}`, `${userId}@example.com`],
    );
    const item = value(
      await content.createItem({
        ...ref,
        status: 'draft',
        actor: USER,
        input: {
          format: 'caption',
          channel,
          audience: 'b2c',
          language: 'th',
          title: 'ราคาหลังคา',
          body: 'ดูงานจริงก่อนตัดสินใจ',
        },
      }),
    );
    const target = { ...ref, itemId: item.id };
    value(await content.submit({ ...target, actor: USER }));
    value(await content.approve({ ...target, userId, side: 'team' }));
    const plannedAt = new Date(clock.now().getTime() + inMinutes * MINUTE);
    value(await content.schedule({ ...target, actor: USER, plannedAt }));
    return target;
  }
  /** A brand that posts by itself, with one item whose time has just come. */
  async function dueItem(): Promise<ItemRef> {
    const ref = await brand();
    value(await connect(ref));
    value(await autoPost(ref));
    const target = await scheduled(ref);
    clock.advance(6 * MINUTE);
    return target;
  }
  const status = async (ref: ItemRef) => {
    const { item } = value(await content.getItem({ ...ref, side: 'team' }));
    const { publication } = value(await publishing.itemPublishing(ref));
    return [item.status, publication?.status, publication?.error ?? null];
  };
  const fails = (outcome: PostingFailure['outcome'], error: PostingFailure['error']) =>
    Promise.resolve(err({ outcome, error }));

  describe('connecting', () => {
    it("keeps the Page's own token sealed and starts switched off", async () => {
      const ref = await brand();
      const accounts = await connected(ref);
      expect(accounts.map((a) => [a.channel, a.externalId, a.autoPostSince])).toEqual([
        ['facebook', '100', null],
        ['instagram', '9100', null],
      ]);
      expect(JSON.stringify(accounts)).not.toContain('credential');
      const stored = await query<{ provider: string; purpose: string; ciphertext: Buffer }>(
        'SELECT provider, purpose, ciphertext FROM vault.credentials WHERE tenant_id = $1',
        [ref.tenantId],
      );
      expect(stored).toMatchObject([{ provider: 'meta_page', purpose: 'write' }]);
      expect(stored[0]?.ciphertext.toString()).not.toContain('page-token');
      const listed = value(await publishing.listChannels(ref));
      expect(listed).toEqual({ accounts, problems: [] });
    });

    it('asks which Page when the token reaches several', async () => {
      const ref = await brand();
      const pages = [page('1', { instagram: null }), page('2', { instagram: null })];
      expect(value(await connect(ref, pages))).toEqual({
        kind: 'choose_page',
        pages: [
          { id: '1', name: 'เพจ 1' },
          { id: '2', name: 'เพจ 2' },
        ],
      });
      expect(reason(await connect(ref, pages, '3'))).toBe('page_not_reached');
      expect(reason(await connect(ref, []))).toBe('no_pages');
      expect((await connected(ref, pages, '2')).map((a) => a.externalId)).toEqual(['2']);
    });

    it('passes on a refusal and an unknown brand', async () => {
      const ref = await brand();
      directory.pages.mockResolvedValueOnce(err(new AppError('CONFLICT', 'no')));
      const command = { ...ref, actor: USER, token: new Secret('x') };
      expect(reason(await publishing.connect(command))).toBe('CONFLICT');
      const stranger = { ...ref, brandId: ids.next<'BrandId'>() };
      expect(reason(await publishing.connect({ ...command, ...stranger }))).toBe('NOT_FOUND');
      expect(reason(await publishing.listChannels(stranger))).toBe('NOT_FOUND');
      expect(reason(await autoPost(ref))).toBe('NOT_FOUND');
      const ghost = { ...ref, itemId: ids.next<'ContentItemId'>() };
      expect(reason(await publishing.itemPublishing(ghost))).toBe('NOT_FOUND');
      expect(reason(await publishing.markNotPosted({ ...ghost, actor: USER }))).toBe('NOT_FOUND');
      expect(await runner.advance(ghost)).toBe('skipped');
    });

    it('replaces the token, revokes the old one and keeps the switch of the same Page', async () => {
      const ref = await brand();
      value(await connect(ref));
      value(await autoPost(ref));
      const same = await connected(ref);
      expect(same[0]?.autoPostSince).toEqual(START);
      const live = () =>
        query('SELECT id FROM vault.credentials WHERE tenant_id = $1 AND revoked_at IS NULL', [
          ref.tenantId,
        ]);
      expect(await live()).toHaveLength(1);
      // Another Page: nobody agreed to post there yet.
      const other = await connected(ref, [page('200', { instagram: null })]);
      expect(other.map((a) => [a.externalId, a.autoPostSince])).toEqual([
        ['200', null],
        ['9100', null],
      ]);
      // Instagram still uses the previous one.
      expect(await live()).toHaveLength(2);
    });

    it('cannot connect without the vault key', async () => {
      const ref = await brand();
      const bare = createPublishingService({
        uow: createKyselyContentUnitOfWork({ db, ids, clock }),
        brands,
        directory,
        ids,
        clock,
      });
      directory.pages.mockResolvedValueOnce(ok([page('100')]));
      const command = { ...ref, actor: USER, token: new Secret('x') };
      expect(reason(await bare.connect(command))).toBe('CONFIG_INVALID');
    });
  });

  describe('what is posted', () => {
    it('posts a due item once, with its link, audit and event', async () => {
      const target = await dueItem();
      expect(await runner.due(target.tenantId, 10)).toEqual([target]);
      expect(value(await publishing.itemPublishing(target))).toMatchObject({
        text: 'ดูงานจริงก่อนตัดสินใจ',
        problem: null,
        willPost: true,
        publication: null,
      });
      expect(await runner.advance(target)).toBe('published');
      const [to, plan] = platform.send.mock.calls[0] ?? [];
      expect(to?.token.reveal()).toBe('page-token-100');
      expect(plan).toMatchObject({ channel: 'facebook', kind: 'text' });
      expect(value(await content.getItem({ ...target, side: 'team' })).item).toMatchObject({
        status: 'published',
        liveUrl: LINK,
        publishedAt: clock.now(),
      });
      expect(value(await publishing.itemPublishing(target))).toMatchObject({
        willPost: false,
        publication: { status: 'published', externalId: '100_9', liveUrl: LINK },
      });
      const audited = await query<{ action: string; actor_id: string }>(
        `SELECT action, actor_id FROM core.audit_events
         WHERE tenant_id = $1 AND actor_type = 'system' ORDER BY seq`,
        [target.tenantId],
      );
      expect(audited).toEqual([
        { action: 'vault.credential_decrypted', actor_id: 'content-posting' },
        { action: 'content.published', actor_id: 'content-posting' },
      ]);

      expect(await runner.due(target.tenantId, 10)).toEqual([]);
      expect(await runner.advance(target)).toBe('skipped');
      expect(platform.send).toHaveBeenCalledTimes(1);
    });

    it('posts nothing without the switch, before its time, or planned before the switch', async () => {
      const ref = await brand();
      value(await connect(ref));
      const early = await scheduled(ref);
      clock.advance(6 * MINUTE);
      expect(await runner.advance(early)).toBe('skipped');
      value(await autoPost(ref));
      expect(value(await autoPost(ref)).autoPostSince).toEqual(clock.now());
      const later = await scheduled(ref, 60);
      const manual = await scheduled(ref, 1, 'line').catch(() => undefined);
      expect(manual).toBeDefined();
      clock.advance(10 * MINUTE);
      for (const target of [early, later, ...(manual === undefined ? [] : [manual])]) {
        expect(await runner.advance(target)).toBe('skipped');
      }
      expect(await runner.due(ref.tenantId, 10)).toEqual([]);
      expect(value(await publishing.itemPublishing(early)).willPost).toBe(false);
      expect(platform.prepare).not.toHaveBeenCalled();
    });

    it('stops with the reason when the post does not fit the channel or is too late', async () => {
      const late = await dueItem();
      clock.advance(6 * 60 * MINUTE);
      expect(await runner.advance(late)).toBe('failed');
      expect(await status(late)).toEqual(['scheduled', 'failed', 'too_late']);
      expect(value(await publishing.listChannels(late)).problems).toMatchObject([
        { itemId: late.itemId, title: 'ราคาหลังคา', status: 'failed', error: 'too_late' },
      ]);
      expect(await runner.due(late.tenantId, 10)).toEqual([]);
      expect(await runner.advance(late)).toBe('skipped');

      // A new time from a person is a new try.
      const plannedAt = new Date(clock.now().getTime() + MINUTE);
      value(await content.schedule({ ...late, actor: USER, plannedAt }));
      expect(value(await publishing.listChannels(late)).problems).toEqual([]);
      clock.advance(2 * MINUTE);
      expect(await runner.advance(late)).toBe('published');

      const ref = await brand();
      value(await connect(ref));
      value(await publishing.setAutoPost({ ...ref, actor: USER, channel: 'instagram', on: true }));
      const wordsOnly = await scheduled(ref, 5, 'instagram');
      expect(value(await publishing.itemPublishing(wordsOnly))).toMatchObject({
        problem: 'needs_media',
        willPost: false,
      });
      clock.advance(6 * MINUTE);
      expect(await runner.advance(wordsOnly)).toBe('failed');
      expect(await status(wordsOnly)).toEqual(['scheduled', 'failed', 'needs_media']);
    });

    it('lists tenants that post by themselves, as the scheduler role', async () => {
      const target = await dueItem();
      const quiet = await brand();
      value(await connect(quiet));
      const tenants = createPostingTenantDirectory(relay);
      const all = await tenants.withAutoPosting({ limit: 500 });
      expect(all).toContain(target.tenantId);
      expect(all).not.toContain(quiet.tenantId);
      const rest = await tenants.withAutoPosting({ limit: 500, after: target.tenantId });
      expect(rest).not.toContain(target.tenantId);
    });
  });

  describe('never twice', () => {
    it('waits for a person when the answer never came', async () => {
      const target = await dueItem();
      platform.send.mockReturnValueOnce(fails('unknown', 'unknown_outcome'));
      expect(await runner.advance(target)).toBe('needs_check');
      clock.advance(30 * MINUTE);
      expect(await runner.due(target.tenantId, 10)).toEqual([]);
      expect(await runner.advance(target)).toBe('needs_check');
      const plannedAt = new Date(clock.now().getTime() + MINUTE);
      for (const move of [
        content.schedule({ ...target, actor: USER, plannedAt }),
        content.unschedule({ ...target, actor: USER }),
        content.revise({ ...target, actor: USER }),
      ]) {
        expect(reason(await move)).toBe('post_needs_check');
      }
      expect(platform.send).toHaveBeenCalledTimes(1);
      expect(value(await publishing.listChannels(target)).problems).toMatchObject([
        { status: 'needs_check', error: 'unknown_outcome' },
      ]);

      // It was there: the person gives its link.
      value(await content.publish({ ...target, actor: USER, liveUrl: LINK }));
      expect(await status(target)).toEqual(['published', 'published', null]);
    });

    it('lets a person say it is not there and choose a new time', async () => {
      const target = await dueItem();
      platform.send.mockReturnValueOnce(fails('unknown', 'unknown_outcome'));
      await runner.advance(target);
      const marked = value(await publishing.markNotPosted({ ...target, actor: USER }));
      expect(marked).toMatchObject({ status: 'failed', error: 'not_posted' });
      const again = await publishing.markNotPosted({ ...target, actor: USER });
      expect(reason(again)).toBe('nothing_to_check');
      expect(await runner.due(target.tenantId, 10)).toEqual([]);
      const plannedAt = new Date(clock.now().getTime() + MINUTE);
      value(await content.schedule({ ...target, actor: USER, plannedAt }));
      clock.advance(2 * MINUTE);
      expect(await runner.advance(target)).toBe('published');
    });

    it('asks a person after a worker died while sending', async () => {
      const target = await dueItem();
      platform.send.mockRejectedValueOnce(new Error('worker killed'));
      await expect(runner.advance(target)).rejects.toThrow('worker killed');
      expect(await status(target)).toEqual(['scheduled', 'sending', null]);
      expect(reason(await content.unschedule({ ...target, actor: USER }))).toBe('posting_now');
      expect(await runner.advance(target)).toBe('processing');
      clock.advance(11 * MINUTE);
      expect(await runner.due(target.tenantId, 10)).toEqual([target]);
      expect(await runner.advance(target)).toBe('needs_check');
      expect(platform.send).toHaveBeenCalledTimes(1);
    });

    it('publishes once when two runs work on the same item', async () => {
      const target = await dueItem();
      const outcomes = await Promise.all([runner.advance(target), runner.advance(target)]);
      expect(outcomes).toContain('published');
      expect(platform.send).toHaveBeenCalledTimes(1);
    });

    it('does not send what a person called back during the upload', async () => {
      const callBacks: ((target: ItemRef) => Promise<unknown>)[] = [
        (target) => content.unschedule({ ...target, actor: USER }),
        (target) => content.publish({ ...target, actor: USER, liveUrl: LINK }),
        (target) => autoPost(target, false),
        (target) => connect(target, [page('200')]),
      ];
      for (const callBack of callBacks) {
        const target = await dueItem();
        platform.isReady.mockImplementationOnce(async () => {
          await callBack(target);
          return ok(true);
        });
        expect(await runner.advance(target)).toBe('skipped');
        expect((await status(target))[1]).toBe('cancelled');
      }
      const target = await dueItem();
      platform.prepare.mockImplementationOnce(async () => {
        await content.unschedule({ ...target, actor: USER });
        return ok({ kind: 'text', ids: [] });
      });
      expect(await runner.advance(target)).toBe('skipped');
      expect(platform.send).not.toHaveBeenCalled();
    });

    it('asks for the link when the post is out but its address is not known', async () => {
      const target = await dueItem();
      platform.link.mockResolvedValueOnce(err('no_link'));
      expect(await runner.advance(target)).toBe('needs_check');
      const { publication } = value(await publishing.itemPublishing(target));
      expect(publication).toMatchObject({ error: 'no_link', externalId: '100_9' });
    });
  });

  describe('waiting and trying again', () => {
    it('comes back for a video the platform is still processing, without sending it again', async () => {
      const target = await dueItem();
      platform.prepare.mockResolvedValueOnce(ok({ kind: 'reel', ids: ['77'] }));
      platform.isReady.mockResolvedValue(ok(false));
      expect(await runner.advance(target)).toBe('processing');
      expect(platform.isReady).toHaveBeenCalledTimes(3);
      expect(sleep).toHaveBeenCalledTimes(2);
      platform.isReady.mockResolvedValue(ok(true));
      expect(await runner.due(target.tenantId, 10)).toEqual([target]);
      expect(await runner.advance(target)).toBe('published');
      expect(platform.prepare).toHaveBeenCalledTimes(1);
      expect(platform.send.mock.calls[0]?.[2]).toEqual({ kind: 'reel', ids: ['77'] });
    });

    it('waits longer after each failure that published nothing', async () => {
      const target = await dueItem();
      platform.prepare.mockReturnValueOnce(fails('retry', 'unreachable'));
      expect(await runner.advance(target)).toBe('will_retry');
      expect(await runner.due(target.tenantId, 10)).toEqual([]);
      expect(await runner.advance(target)).toBe('skipped');
      clock.advance(5 * MINUTE);
      expect(await runner.due(target.tenantId, 10)).toEqual([target]);
      platform.send.mockReturnValueOnce(fails('retry', 'rate_limited'));
      expect(await runner.advance(target)).toBe('will_retry');
      clock.advance(9 * MINUTE);
      expect(await runner.advance(target)).toBe('skipped');
      clock.advance(MINUTE);
      // The platform only asked for patience, so the uploads are still good.
      expect(await runner.advance(target)).toBe('published');
      expect(platform.prepare).toHaveBeenCalledTimes(2);
    });

    it('stops when trying again cannot help', async () => {
      const target = await dueItem();
      platform.isReady.mockReturnValueOnce(fails('stop', 'processing_failed'));
      expect(await runner.advance(target)).toBe('failed');
      expect(await status(target)).toEqual(['scheduled', 'failed', 'processing_failed']);
    });

    it('holds every post of an account the platform refuses until it is connected again', async () => {
      const target = await dueItem();
      platform.send.mockReturnValueOnce(fails('retry', 'token_refused'));
      expect(await runner.advance(target)).toBe('will_retry');
      const [account] = value(await publishing.listChannels(target)).accounts;
      expect(account).toMatchObject({ status: 'needs_attention', lastError: 'token_refused' });
      clock.advance(10 * MINUTE);
      expect(await runner.due(target.tenantId, 10)).toEqual([]);
      value(await connect(target));
      expect(await runner.advance(target)).toBe('published');
    });

    it('holds the account when its token was revoked, and waits when the key is missing', async () => {
      const target = await dueItem();
      expect(await keyless.advance(target)).toBe('will_retry');
      expect(await status(target)).toEqual(['scheduled', 'preparing', 'not_configured']);
      await query(
        `UPDATE vault.credentials SET revoked_at = now(), revoked_reason = 'x' WHERE tenant_id = $1`,
        [target.tenantId],
      );
      clock.advance(5 * MINUTE);
      expect(await runner.advance(target)).toBe('will_retry');
      const [account] = value(await publishing.listChannels(target)).accounts;
      expect(account?.lastError).toBe('token_refused');
      expect(platform.prepare).not.toHaveBeenCalled();
    });
  });

  describe('reading the numbers of a post (ADR 0075)', () => {
    const metrics = (ref: ItemRef) =>
      query<{
        reach: string;
        engagements: string;
        saves: string;
        shares: string;
        link_clicks: string;
        bookings: string;
        source: string;
        collected_at: Date | null;
      }>(
        `SELECT reach, engagements, saves, shares, link_clicks, bookings, source, collected_at
           FROM content.item_metrics WHERE tenant_id = $1 AND item_id = $2`,
        [ref.tenantId, ref.itemId],
      );
    /** A post that is out, one hour old. */
    async function postedHourAgo(): Promise<ItemRef> {
      const ref = await dueItem();
      expect(await runner.advance(ref)).toBe('published');
      clock.advance(60 * MINUTE);
      return ref;
    }

    it('saves what the platform reports, keeping link clicks and bookings', async () => {
      const ref = await postedHourAgo();
      value(
        await content.recordMetrics({
          ...ref,
          actor: USER,
          metrics: { reach: 1, engagements: 1, linkClicks: 9, bookings: 3 },
        }),
      );
      expect(await collector.collect(ref.tenantId)).toEqual({ read: 1, unread: 0, refused: 0 });
      expect(insights.read).toHaveBeenCalledWith(
        expect.objectContaining({ channel: 'facebook', externalId: '100' }),
        { kind: 'text', externalId: '100_9' },
      );
      expect(await metrics(ref)).toMatchObject([
        {
          reach: '400',
          engagements: '52',
          saves: '21',
          shares: '6',
          link_clicks: '9',
          bookings: '3',
          source: 'platform',
          collected_at: clock.now(),
        },
      ]);
      const audit = await query<{ action: string }>(
        `SELECT action FROM core.audit_events WHERE tenant_id = $1 AND action = 'content.metrics_collected'`,
        [ref.tenantId],
      );
      expect(audit).toHaveLength(1);
    });

    it('reads a post once a day for two weeks, then stops', async () => {
      const ref = await postedHourAgo();
      await collector.collect(ref.tenantId);
      clock.advance(3 * 60 * MINUTE);
      expect(await collector.collect(ref.tenantId)).toEqual({ read: 0, unread: 0, refused: 0 });
      clock.advance(24 * 60 * MINUTE);
      expect(await collector.collect(ref.tenantId)).toMatchObject({ read: 1 });
      clock.advance(15 * 24 * 60 * MINUTE);
      expect(await collector.collect(ref.tenantId)).toEqual({ read: 0, unread: 0, refused: 0 });
      expect(insights.read).toHaveBeenCalledTimes(2);
    });

    it('waits an hour after the post for the first read', async () => {
      const ref = await dueItem();
      await runner.advance(ref);
      clock.advance(30 * MINUTE);
      expect(await collector.collect(ref.tenantId)).toEqual({ read: 0, unread: 0, refused: 0 });
      expect(insights.read).not.toHaveBeenCalled();
    });

    it('leaves a post alone that the platform has no numbers for yet', async () => {
      const ref = await postedHourAgo();
      insights.read.mockResolvedValueOnce(err({ outcome: 'retry', error: 'unreachable' }));
      expect(await collector.collect(ref.tenantId)).toEqual({ read: 0, unread: 1, refused: 0 });
      expect(await metrics(ref)).toEqual([]);
      expect(await collector.collect(ref.tenantId)).toMatchObject({ read: 1 });
    });

    it('stops asking for an account whose token is refused', async () => {
      const ref = await postedHourAgo();
      insights.read.mockResolvedValue(err({ outcome: 'retry', error: 'token_refused' }));
      expect(await collector.collect(ref.tenantId)).toEqual({ read: 0, unread: 0, refused: 1 });
      expect(await metrics(ref)).toEqual([]);
    });

    it('saves nothing for an item when one of its numbers is not known', async () => {
      const ref = await postedHourAgo();
      insights.read.mockResolvedValue(ok({ reach: 400, engagements: null, saves: 0, shares: 6 }));
      expect(await collector.collect(ref.tenantId)).toEqual({ read: 0, unread: 0, refused: 1 });
      expect(await metrics(ref)).toEqual([]);
    });

    it('does not save numbers that are not whole', async () => {
      const ref = await postedHourAgo();
      insights.read.mockResolvedValueOnce(ok({ reach: -1, engagements: 0, saves: 0, shares: 0 }));
      expect(await collector.collect(ref.tenantId)).toEqual({ read: 0, unread: 1, refused: 0 });
      expect(await metrics(ref)).toEqual([]);
    });

    it('does nothing for a brand whose account was disconnected', async () => {
      const ref = await postedHourAgo();
      await query(
        `UPDATE content.channel_accounts SET status = 'needs_attention', last_error = 'token_refused' WHERE tenant_id = $1`,
        [ref.tenantId],
      );
      expect(await collector.collect(ref.tenantId)).toEqual({ read: 0, unread: 0, refused: 0 });
    });

    it('lists the tenants with a post out lately, as the scheduler role', async () => {
      const ref = await postedHourAgo();
      const idle = await brand();
      const listed = await createInsightsTenantDirectory(relay, clock).withRecentPosts({
        limit: 1_000,
      });
      expect(listed).toContain(ref.tenantId);
      expect(listed).not.toContain(idle.tenantId);
      clock.advance(16 * 24 * 60 * MINUTE);
      expect(
        await createInsightsTenantDirectory(relay, clock).withRecentPosts({ limit: 1_000 }),
      ).not.toContain(ref.tenantId);
      expect(
        await createInsightsTenantDirectory(relay, clock).withRecentPosts({
          after: ref.tenantId,
          limit: 1,
        }),
      ).not.toContain(ref.tenantId);
    });

    it('shows the new numbers with the item and in the summary', async () => {
      const ref = await postedHourAgo();
      await collector.collect(ref.tenantId);
      const { metrics: shown } = value(await content.getItem({ ...ref, side: 'team' }));
      expect(shown).toMatchObject({ saves: 21, shares: 6, source: 'platform' });
      const rows = value(
        await content.metricsSummary({
          tenantId: ref.tenantId,
          brandId: ref.brandId,
          from: '2026-12-01',
          to: '2026-12-31',
        }),
      );
      expect(rows).toMatchObject([{ saves: 21, shares: 6, measured: 1 }]);
    });
  });

  it('keeps one brand and one tenant out of another', async () => {
    const target = await dueItem();
    const other = await brand();
    expect(await runner.due(other.tenantId, 10)).toEqual([]);
    expect(value(await publishing.listChannels(other))).toEqual({ accounts: [], problems: [] });
    const foreign = { ...other, itemId: target.itemId };
    expect(await runner.advance(foreign)).toBe('skipped');
    expect(reason(await publishing.itemPublishing(foreign))).toBe('NOT_FOUND');
  });

  it('reads a stored upload defensively', () => {
    expect(toPrepared(null)).toBeNull();
    expect(() => toPrepared({ kind: 'reel', ids: [1] })).toThrow('prepared post');
    expect(() => toPrepared({ kind: 'song', ids: [] })).toThrow();
  });
});
