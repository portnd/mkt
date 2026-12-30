import type { Secret } from '@agency-os/config';
import { withAccessScope, type Database, type ScopedTransaction } from '@agency-os/db';
import {
  AppError,
  err,
  map,
  type Clock,
  type IdGenerator,
  type Result,
  type TenantId,
} from '@agency-os/kernel';
import {
  revealCredential,
  revokeCredential,
  storeCredential,
  type CredentialId,
  type VaultPrivateKeys,
  type VaultPublicKey,
} from '@agency-os/vault';
import type {
  ChannelCredentials,
  ChannelTokenReader,
  InsightsTenantDirectory,
  PostingTenantDirectory,
  PublishingStore,
  StoredChannelAccount,
} from '../application/publishing-ports.js';
import type { BrandId, ContentItemId } from '../domain/content-item.js';
import {
  POST_KINDS,
  POSTING_CHANNELS,
  PUBLICATION_STATUSES,
  type ChannelAccountId,
  type PreparedPost,
  type Publication,
  type PublicationId,
} from '../domain/publishing.js';
import { narrow } from './narrow.js';

/** The vault's name for a Page token. */
export const PAGE_CREDENTIAL_PROVIDER = 'meta_page';

export const ACCOUNT_COLUMNS = [
  'id',
  'tenant_id',
  'brand_id',
  'channel',
  'external_id',
  'display_name',
  'credential_id',
  'status',
  'last_error',
  'auto_post_since',
] as const;

interface AccountRow {
  id: string;
  tenant_id: string;
  brand_id: string;
  channel: string;
  external_id: string;
  display_name: string;
  credential_id: string;
  status: string;
  last_error: string | null;
  auto_post_since: Date | null;
}

export const toAccount = (row: AccountRow): StoredChannelAccount => ({
  id: row.id as ChannelAccountId,
  tenantId: row.tenant_id as TenantId,
  brandId: row.brand_id as BrandId,
  channel: narrow(POSTING_CHANNELS, row.channel, 'posting channel'),
  externalId: row.external_id,
  displayName: row.display_name,
  credentialId: row.credential_id,
  status: narrow(['active', 'needs_attention'] as const, row.status, 'account status'),
  lastError: row.last_error,
  autoPostSince: row.auto_post_since,
});

const PUBLICATION_COLUMNS = [
  'id',
  'tenant_id',
  'brand_id',
  'item_id',
  'account_id',
  'planned_at',
  'status',
  'prepared',
  'attempts',
  'retry_at',
  'sent_at',
  'external_id',
  'live_url',
  'error',
] as const;

interface PublicationRow {
  id: string;
  tenant_id: string;
  brand_id: string;
  item_id: string;
  account_id: string;
  planned_at: Date;
  status: string;
  prepared: unknown;
  attempts: string;
  retry_at: Date | null;
  sent_at: Date | null;
  external_id: string | null;
  live_url: string | null;
  error: string | null;
}

/** Written by {@link publishingStore} only; read back defensively all the same. */
export function toPrepared(value: unknown): PreparedPost | null {
  if (value === null) return null;
  const { kind, ids } = value as { readonly kind?: unknown; readonly ids?: unknown };
  if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === 'string')) {
    throw new Error('Unexpected prepared post shape from database');
  }
  return { kind: narrow(POST_KINDS, kind, 'post kind'), ids };
}

const toPublication = (row: PublicationRow): Publication => ({
  id: row.id as PublicationId,
  tenantId: row.tenant_id as TenantId,
  brandId: row.brand_id as BrandId,
  itemId: row.item_id as ContentItemId,
  accountId: row.account_id as ChannelAccountId,
  plannedAt: row.planned_at,
  status: narrow(PUBLICATION_STATUSES, row.status, 'publication status'),
  prepared: toPrepared(row.prepared),
  attempts: Number(row.attempts),
  retryAt: row.retry_at,
  sentAt: row.sent_at,
  externalId: row.external_id,
  liveUrl: row.live_url,
  error: row.error,
});

const OPEN = ['preparing', 'sending', 'needs_check'] as const;

const progress = (publication: Publication) => ({
  status: publication.status,
  prepared: publication.prepared === null ? null : JSON.stringify(publication.prepared),
  attempts: publication.attempts,
  retry_at: publication.retryAt,
  sent_at: publication.sentAt,
  external_id: publication.externalId,
  live_url: publication.liveUrl,
  error: publication.error,
});

export function publishingStore(trx: ScopedTransaction, tenantId: TenantId): PublishingStore {
  const accounts = (brandId: BrandId) =>
    trx
      .selectFrom('content.channel_accounts')
      .select(ACCOUNT_COLUMNS)
      .where('tenant_id', '=', tenantId)
      .where('brand_id', '=', brandId);
  const publications = (itemId: ContentItemId) =>
    trx
      .selectFrom('content.publications')
      .select(PUBLICATION_COLUMNS)
      .where('tenant_id', '=', tenantId)
      .where('item_id', '=', itemId);

  return {
    async accounts(brandId) {
      return (await accounts(brandId).orderBy('channel').execute()).map(toAccount);
    },

    async account(brandId, channel) {
      const row = await accounts(brandId).where('channel', '=', channel).executeTakeFirst();
      return row === undefined ? undefined : toAccount(row);
    },

    async saveAccount(account, by) {
      const values = {
        external_id: account.externalId,
        display_name: account.displayName,
        credential_id: account.credentialId,
        status: account.status,
        last_error: account.lastError,
        auto_post_since: account.autoPostSince,
      };
      await trx
        .insertInto('content.channel_accounts')
        .values({
          id: account.id,
          tenant_id: tenantId,
          brand_id: account.brandId,
          channel: account.channel,
          ...values,
          created_by_type: by.type,
          created_by_id: by.id,
        })
        .onConflict((conflict) =>
          conflict.columns(['tenant_id', 'brand_id', 'channel']).doUpdateSet(values),
        )
        .execute();
    },

    async setAccountError(id, error) {
      await trx
        .updateTable('content.channel_accounts')
        .set({ status: 'needs_attention', last_error: error })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', id)
        .execute();
    },

    async cancelPreparing(id) {
      await trx
        .updateTable('content.publications')
        .set({ status: 'cancelled' })
        .where('tenant_id', '=', tenantId)
        .where('account_id', '=', id)
        .where('status', '=', 'preparing')
        .execute();
    },

    async latest(brandId, itemId) {
      const row = await publications(itemId)
        .where('brand_id', '=', brandId)
        .orderBy('planned_at', 'desc')
        .limit(1)
        .executeTakeFirst();
      return row === undefined ? undefined : toPublication(row);
    },

    async openForUpdate(itemId) {
      const row = await publications(itemId)
        .where('status', 'in', OPEN)
        .forUpdate()
        .executeTakeFirst();
      return row === undefined ? undefined : toPublication(row);
    },

    async insert(publication) {
      await trx
        .insertInto('content.publications')
        .values({
          id: publication.id,
          tenant_id: tenantId,
          brand_id: publication.brandId,
          item_id: publication.itemId,
          account_id: publication.accountId,
          planned_at: publication.plannedAt,
          ...progress(publication),
        })
        .execute();
    },

    async update(publication) {
      await trx
        .updateTable('content.publications')
        .set(progress(publication))
        .where('tenant_id', '=', tenantId)
        .where('id', '=', publication.id)
        .execute();
    },

    async publishedBetween(from, to, limit) {
      const rows = await trx
        .selectFrom('content.publications as p')
        .innerJoin('content.channel_accounts as a', (join) =>
          join.onRef('a.tenant_id', '=', 'p.tenant_id').onRef('a.id', '=', 'p.account_id'),
        )
        .leftJoin('content.item_metrics as m', (join) =>
          join.onRef('m.tenant_id', '=', 'p.tenant_id').onRef('m.item_id', '=', 'p.item_id'),
        )
        .select([
          'p.brand_id as brand_id',
          'p.item_id as item_id',
          'p.prepared as prepared',
          'p.external_id as post_external_id',
          'p.sent_at as sent_at',
          'm.collected_at as collected_at',
          ...ACCOUNT_COLUMNS.map((column) => `a.${column}` as const),
        ])
        .where('p.tenant_id', '=', tenantId)
        .where('p.status', '=', 'published')
        .where('p.sent_at', '>=', from)
        .where('p.sent_at', '<=', to)
        .where('p.external_id', 'is not', null)
        .where('a.status', '=', 'active')
        .orderBy('p.sent_at')
        .orderBy('p.id')
        .limit(limit)
        .execute();
      return rows.flatMap((row) => {
        const prepared = toPrepared(row.prepared);
        if (row.post_external_id === null || row.sent_at === null || prepared === null) return [];
        return [
          {
            brandId: row.brand_id as BrandId,
            itemId: row.item_id as ContentItemId,
            account: toAccount(row),
            kind: prepared.kind,
            externalId: row.post_external_id,
            sentAt: row.sent_at,
            collectedAt: row.collected_at,
          },
        ];
      });
    },

    async due(now, limit) {
      const rows = await trx
        .selectFrom('content.items as i')
        .innerJoin('content.channel_accounts as a', (join) =>
          join
            .onRef('a.tenant_id', '=', 'i.tenant_id')
            .onRef('a.brand_id', '=', 'i.brand_id')
            .onRef('a.channel', '=', 'i.channel'),
        )
        .leftJoin('content.publications as p', (join) =>
          join
            .onRef('p.tenant_id', '=', 'i.tenant_id')
            .onRef('p.item_id', '=', 'i.id')
            .onRef('p.planned_at', '=', 'i.planned_at'),
        )
        .select(['i.brand_id', 'i.id'])
        .where('i.tenant_id', '=', tenantId)
        .where('i.status', '=', 'scheduled')
        .where('i.planned_at', '<=', now)
        .where((eb) =>
          eb.or([
            // A post whose worker was lost is settled whatever became of the account.
            eb('p.status', '=', 'sending'),
            eb.and([
              eb('a.status', '=', 'active'),
              eb('a.auto_post_since', '<=', eb.ref('i.planned_at')),
              eb.or([
                eb('p.id', 'is', null),
                eb.and([
                  eb('p.status', '=', 'preparing'),
                  eb.or([eb('p.retry_at', 'is', null), eb('p.retry_at', '<=', now)]),
                ]),
              ]),
            ]),
          ]),
        )
        .orderBy('i.planned_at')
        .orderBy('i.id')
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        brandId: row.brand_id as BrandId,
        itemId: row.id as ContentItemId,
      }));
    },

    async problems(brandId, limit) {
      const rows = await trx
        .selectFrom('content.publications as p')
        .innerJoin('content.items as i', (join) =>
          join.onRef('i.tenant_id', '=', 'p.tenant_id').onRef('i.id', '=', 'p.item_id'),
        )
        .select(['p.item_id', 'i.title', 'i.channel', 'p.status', 'p.error', 'p.planned_at'])
        .where('p.tenant_id', '=', tenantId)
        .where('p.brand_id', '=', brandId)
        .where('i.status', '=', 'scheduled')
        .where((eb) =>
          eb.or([
            eb('p.status', '=', 'needs_check'),
            // A failure stops mattering once the item has a new time.
            eb.and([
              eb('p.status', '=', 'failed'),
              eb('p.planned_at', '=', eb.ref('i.planned_at')),
            ]),
          ]),
        )
        .orderBy('p.planned_at', 'desc')
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        itemId: row.item_id as ContentItemId,
        title: row.title,
        channel: narrow(POSTING_CHANNELS, row.channel, 'posting channel'),
        status: narrow(['failed', 'needs_check'] as const, row.status, 'publication problem'),
        error: row.error ?? '',
        plannedAt: row.planned_at,
      }));
    },
  };
}

/** Seals and revokes Page tokens inside the caller's transaction (ADR 0028 §4). */
export function channelCredentials(
  trx: ScopedTransaction,
  tenantId: TenantId,
  deps: {
    readonly ids: IdGenerator;
    readonly clock: Clock;
    readonly vaultKey?: VaultPublicKey | undefined;
  },
): ChannelCredentials {
  return {
    async store(token, label, by) {
      if (deps.vaultKey === undefined) {
        return err(new AppError('CONFIG_INVALID', 'The vault public key is not configured'));
      }
      return storeCredential(
        trx,
        {
          tenantId,
          provider: PAGE_CREDENTIAL_PROVIDER,
          purpose: 'write',
          label,
          secret: token,
          createdBy: by,
        },
        { ids: deps.ids, clock: deps.clock, key: deps.vaultKey },
      );
    },
    revoke: (credentialId, reason, by) =>
      revokeCredential(
        trx,
        { tenantId, credentialId: credentialId as CredentialId },
        { actor: by, reason },
        deps,
      ),
  };
}

/** Opens Page tokens in the worker; every reveal is audited with the post it was for. */
export function createChannelTokenReader(deps: {
  readonly db: Database;
  readonly keys: VaultPrivateKeys | undefined;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}): ChannelTokenReader {
  return {
    async reveal(account, reason): Promise<Result<Secret, AppError>> {
      const { keys } = deps;
      if (keys === undefined) {
        return err(new AppError('CONFIG_INVALID', 'The vault private key is not configured'));
      }
      return withAccessScope(deps.db, { tenantId: account.tenantId }, async (trx) =>
        map(
          await revealCredential(
            trx,
            {
              tenantId: account.tenantId,
              credentialId: account.credentialId as CredentialId,
            },
            { actor: { type: 'system', id: 'content-posting' }, reason },
            { ids: deps.ids, clock: deps.clock, keys },
          ),
          (credential) => credential.secret,
        ),
      );
    },
  };
}

/** Tenants with a post out in the last 15 days, as the scheduler role sees them (ADR 0075). */
export function createInsightsTenantDirectory(
  scheduler: Database,
  clock: Clock,
): InsightsTenantDirectory {
  return {
    async withRecentPosts(page) {
      const since = new Date(clock.now().getTime() - 15 * 24 * 3_600_000);
      let query = scheduler
        .selectFrom('content.publications')
        .select('tenant_id')
        .distinct()
        .where('status', '=', 'published')
        .where('sent_at', '>=', since)
        .orderBy('tenant_id')
        .limit(page.limit);
      if (page.after !== undefined) query = query.where('tenant_id', '>', page.after);
      return (await query.execute()).map((row) => row.tenant_id as TenantId);
    },
  };
}

/** Tenants with auto-posting on, read as the scheduler role, which sees nothing else. */
export function createPostingTenantDirectory(scheduler: Database): PostingTenantDirectory {
  return {
    async withAutoPosting(page) {
      let query = scheduler
        .selectFrom('content.channel_accounts')
        .select('tenant_id')
        .distinct()
        .where('auto_post_since', 'is not', null)
        .orderBy('tenant_id')
        .limit(page.limit);
      if (page.after !== undefined) query = query.where('tenant_id', '>', page.after);
      return (await query.execute()).map((row) => row.tenant_id as TenantId);
    },
  };
}
