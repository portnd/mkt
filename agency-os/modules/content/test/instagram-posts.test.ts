/** Seeing a public Instagram post, against PostgreSQL 17 and a pretend Meta (ADR 0084). */
import { Secret } from '@agency-os/config';
import { createDatabase, type Database } from '@agency-os/db';
import { AppError, err, ok, uuidV7Generator, type Result } from '@agency-os/kernel';
import { ManualClock, withClient } from '@agency-os/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import type { InstagramPostFinder } from '../src/application/instagram-post-ports.js';
import { createInstagramPostRunner } from '../src/application/instagram-post-runner.js';
import {
  createInstagramPostService,
  type InstagramPostService,
} from '../src/application/instagram-post-service.js';
import type { BrandRef, ContentUnitOfWork } from '../src/application/ports.js';
import type { ChannelTokenReader } from '../src/application/publishing-ports.js';
import { MAX_POST_READS_PER_HOUR, type InstagramPost } from '../src/domain/instagram-post.js';
import { createKyselyContentUnitOfWork } from '../src/infrastructure/kysely-content.js';

const { adminUrl, appUrl } = inject('postgres');
const ids = uuidV7Generator;
const NOW = '2027-01-02T03:00:00.000Z';
const ACTOR = { type: 'agent', id: 'claude' } as const;
const CODE = 'DhjFkxNDylL';
const URL_ = `https://www.instagram.com/p/${CODE}/`;
const POST: InstagramPost = {
  permalink: URL_,
  kind: 'carousel',
  caption: 'เทรนด์เล็บปี 2026',
  likes: 11195,
  comments: null,
  postedAt: new Date('2026-12-29T21:54:00Z'),
  pictures: [{ url: 'https://a.cdninstagram.com/1.jpg', of: 'image' }],
};

function value<T>(result: Result<T, AppError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}
const query = <T>(sql: string, params: unknown[] = []) =>
  withClient(adminUrl, async (client) => (await client.query<T & object>(sql, params)).rows);

describe('Instagram posts asked for (PostgreSQL)', () => {
  let db: Database;
  let uow: ContentUnitOfWork;
  let service: InstagramPostService;
  const clock = new ManualClock(NOW);
  const known = new Set<string>();
  const reveal = vi.fn<ChannelTokenReader['reveal']>();
  const find = vi.fn<InstagramPostFinder['find']>();
  const runner = (vault = true) =>
    createInstagramPostRunner({
      uow,
      tokens: vault ? { reveal } : undefined,
      finder: { find },
      clock,
    });

  beforeAll(() => {
    db = createDatabase({
      connectionString: appUrl,
      applicationName: 'instagram-post-tests',
      maxConnections: 4,
      connectionTimeoutMs: 5_000,
      idleTimeoutMs: 1_000,
      statementTimeoutMs: 10_000,
      lockTimeoutMs: 5_000,
      idleInTransactionTimeoutMs: 10_000,
      tls: 'disabled',
    });
    uow = createKyselyContentUnitOfWork({ db, ids, clock });
    service = createInstagramPostService({
      uow,
      brands: { brandExists: (ref) => Promise.resolve(known.has(`${ref.tenantId}${ref.brandId}`)) },
      ids,
      clock,
    });
  });
  afterAll(async () => {
    await db.destroy();
  });
  beforeEach(() => {
    clock.set(NOW);
    reveal.mockReset().mockResolvedValue(ok(new Secret('page-token')));
    find.mockReset().mockResolvedValue(ok(POST));
  });

  async function brand(
    status: 'active' | 'needs_attention' | 'none' = 'active',
  ): Promise<BrandRef> {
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
    if (status === 'none') return { tenantId, brandId };
    const credentialId = ids.next();
    await query(
      `INSERT INTO vault.credentials (id, tenant_id, provider, purpose, label, key_id, wrapped_key, iv,
         ciphertext, auth_tag, rotate_after, created_by_type, created_by_id)
       VALUES ($1, $2, 'meta_page', 'write', $3, 'seed-key', decode(repeat('01', 384), 'hex'),
         decode(repeat('02', 12), 'hex'), decode(repeat('03', 32), 'hex'),
         decode(repeat('04', 16), 'hex'), now() + interval '90 days', 'system', 'seed')`,
      [credentialId, tenantId, `Page ${credentialId}`],
    );
    await query(
      `INSERT INTO content.channel_accounts
         (id, tenant_id, brand_id, channel, external_id, display_name, credential_id, created_by_type, created_by_id)
       VALUES ($1, $2, $3, 'instagram', '100', 'facultynails', $4, 'system', 'seed')`,
      [ids.next(), tenantId, brandId, credentialId],
    );
    if (status === 'needs_attention') {
      await query(
        `UPDATE content.channel_accounts SET status = 'needs_attention', last_error = 'token_refused'
          WHERE tenant_id = $1`,
        [tenantId],
      );
    }
    return { tenantId, brandId };
  }
  const ask = (ref: BrandRef, over: { url?: string; account?: string } = {}) =>
    service.request({ ...ref, url: URL_, account: '@SomeOne', actor: ACTOR, ...over });
  const asked = async () => {
    const ref = await brand();
    return { ref, id: value(await ask(ref)).id };
  };

  it('asks, reads through the brand’s own account, and empties it again', async () => {
    const { ref, id } = await asked();
    expect(value(await service.get({ ...ref, readId: id }))).toMatchObject({
      status: 'waiting',
      shortcode: CODE,
      account: 'someone',
      requestedBy: ACTOR,
      post: null,
    });
    const events = await query<{ payload: object }>(
      `SELECT payload FROM core.outbox_events WHERE tenant_id = $1
          AND event_type = 'content.instagram_post_requested'`,
      [ref.tenantId],
    );
    expect(events).toEqual([{ payload: { brandId: ref.brandId, readId: id } }]);

    expect(await runner().read(ref.tenantId, id)).toBe('found');
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'instagram', externalId: '100' }),
      { shortcode: CODE, account: 'someone' },
    );
    const found = value(await service.get({ ...ref, readId: id }));
    expect(found).toMatchObject({ status: 'found', error: null, finishedAt: clock.now() });
    expect(found.post).toEqual(POST);
    // Delivered twice: what is there stays, and Meta is not asked again.
    expect(await runner().read(ref.tenantId, id)).toBe('found');
    expect(find).toHaveBeenCalledTimes(1);

    await runner().forget(ref.tenantId, id);
    await runner().forget(ref.tenantId, id);
    expect(value(await service.get({ ...ref, readId: id }))).toMatchObject({
      status: 'forgotten',
      account: null,
      post: null,
    });
    expect(await runner().read(ref.tenantId, id)).toBe('forgotten');
  });

  it('refuses a bad address, an unknown brand and a brand without a working account', async () => {
    const ref = await brand();
    expect(await ask(ref, { url: 'https://example.com/a' })).toMatchObject({
      error: { code: 'VALIDATION_FAILED' },
    });
    expect(await ask({ ...ref, brandId: ids.next<'BrandId'>() })).toMatchObject({
      error: { code: 'NOT_FOUND' },
    });
    for (const status of ['none', 'needs_attention'] as const) {
      expect(await ask(await brand(status))).toMatchObject({
        error: { code: 'CONFLICT', details: { reason: 'instagram_not_connected' } },
      });
    }
  });

  it('limits how many one brand asks for in an hour', async () => {
    const ref = await brand();
    await query(
      `INSERT INTO content.instagram_post_reads
         (id, tenant_id, brand_id, shortcode, account_name, requested_by_type, requested_by_id, requested_at)
       SELECT gen_random_uuid(), $1, $2, 'AAAAA', 'someone', 'system', 'seed', $3::timestamptz
         FROM generate_series(1, $4)`,
      [ref.tenantId, ref.brandId, NOW, MAX_POST_READS_PER_HOUR],
    );
    expect(await ask(ref)).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    clock.set('2027-01-02T04:00:01.000Z');
    expect((await ask(ref)).ok).toBe(true);
  });

  it('keeps one tenant’s request from another, and from another brand', async () => {
    const { ref, id } = await asked();
    const other = await brand();
    for (const look of [other, { ...ref, brandId: other.brandId }]) {
      expect(await service.get({ ...look, readId: id })).toMatchObject({
        error: { code: 'NOT_FOUND' },
      });
    }
    expect(await runner().read(other.tenantId, id)).toBe('missing');
    await runner().forget(other.tenantId, id);
    expect(value(await service.get({ ...ref, readId: id })).status).toBe('waiting');
  });

  it('says why there is no post', async () => {
    const stop = (error: 'rejected' | 'rate_limited') => err({ outcome: 'stop' as const, error });
    const cases: [() => void, string, string, boolean?][] = [
      [() => find.mockResolvedValue(ok(undefined)), 'not_found', 'post_not_there'],
      [() => find.mockResolvedValue(stop('rejected')), 'not_found', 'account_unreadable'],
      [() => find.mockResolvedValue(stop('rate_limited')), 'failed', 'rate_limited'],
      [
        () => reveal.mockResolvedValue(err(new AppError('NOT_FOUND', 'gone'))),
        'failed',
        'token_refused',
      ],
      [() => undefined, 'failed', 'not_connected', false],
    ];
    for (const [arrange, status, error, vault] of cases) {
      const { ref, id } = await asked();
      arrange();
      expect(await runner(vault).read(ref.tenantId, id)).toBe(status);
      expect(value(await service.get({ ...ref, readId: id }))).toMatchObject({
        status,
        error,
        post: null,
      });
    }
  });

  it('does not write over a request that ended while Meta was asked', async () => {
    const { ref, id } = await asked();
    find.mockImplementation(async () => {
      await runner().forget(ref.tenantId, id);
      return ok(POST);
    });
    expect(await runner().read(ref.tenantId, id)).toBe('forgotten');
    expect(value(await service.get({ ...ref, readId: id })).post).toBeNull();
    expect(await runner().read(ref.tenantId, ids.next<'InstagramPostReadId'>())).toBe(
      'missing' satisfies string,
    );
  });
});
