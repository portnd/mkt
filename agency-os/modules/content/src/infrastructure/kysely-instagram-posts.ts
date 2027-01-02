import type { ContentInstagramPostReads, ScopedTransaction } from '@agency-os/db';
import type { TenantId } from '@agency-os/kernel';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import type { InstagramPostReadStore } from '../application/instagram-post-ports.js';
import type { ActorType, BrandId } from '../domain/content-item.js';
import {
  INSTAGRAM_POST_KINDS,
  INSTAGRAM_READ_STATUSES,
  type InstagramPost,
  type InstagramPostRead,
  type InstagramPostReadId,
} from '../domain/instagram-post.js';
import { narrow } from './narrow.js';

const COLUMNS = [
  'id',
  'tenant_id',
  'brand_id',
  'shortcode',
  'account_name',
  'status',
  'error',
  'post',
  'requested_by_type',
  'requested_by_id',
  'requested_at',
  'finished_at',
] as const;
type Row = Pick<Selectable<ContentInstagramPostReads>, (typeof COLUMNS)[number]>;

const ACTOR_TYPES: readonly ActorType[] = ['user', 'agent', 'system'];

const storedPost = z.object({
  permalink: z.string(),
  kind: z.enum(INSTAGRAM_POST_KINDS),
  caption: z.string().nullable(),
  likes: z.number().nullable(),
  comments: z.number().nullable(),
  postedAt: z.iso.datetime().transform((value) => new Date(value)),
  pictures: z.array(z.object({ url: z.string(), of: z.enum(['image', 'video']) })),
});

const toStored = (post: InstagramPost): string =>
  JSON.stringify({ ...post, postedAt: post.postedAt.toISOString() });

function toRead(row: Row): InstagramPostRead {
  return {
    id: row.id as InstagramPostReadId,
    tenantId: row.tenant_id as TenantId,
    brandId: row.brand_id as BrandId,
    shortcode: row.shortcode,
    account: row.account_name,
    status: narrow(INSTAGRAM_READ_STATUSES, row.status, 'instagram read status'),
    error: row.error,
    post: row.post === null ? null : storedPost.parse(row.post),
    requestedBy: {
      type: narrow(ACTOR_TYPES, row.requested_by_type, 'actor type'),
      id: row.requested_by_id,
    },
    requestedAt: row.requested_at,
    finishedAt: row.finished_at,
  };
}

export function instagramPostReadStore(
  trx: ScopedTransaction,
  tenantId: TenantId,
): InstagramPostReadStore {
  const reads = () =>
    trx.selectFrom('content.instagram_post_reads').where('tenant_id', '=', tenantId);
  return {
    async insert(read) {
      await trx
        .insertInto('content.instagram_post_reads')
        .values({
          id: read.id,
          tenant_id: tenantId,
          brand_id: read.brandId,
          shortcode: read.shortcode,
          account_name: read.account,
          status: read.status,
          requested_by_type: read.requestedBy.type,
          requested_by_id: read.requestedBy.id,
          requested_at: read.requestedAt,
        })
        .execute();
    },

    async find(brandId, id) {
      const row = await reads()
        .select(COLUMNS)
        .where('brand_id', '=', brandId)
        .where('id', '=', id)
        .executeTakeFirst();
      return row === undefined ? undefined : toRead(row);
    },

    async findForUpdate(id) {
      const row = await reads().select(COLUMNS).where('id', '=', id).forUpdate().executeTakeFirst();
      return row === undefined ? undefined : toRead(row);
    },

    async countSince(brandId, from) {
      const row = await reads()
        .select((eb) => eb.fn.countAll<string>().as('asked'))
        .where('brand_id', '=', brandId)
        .where('requested_at', '>=', from)
        .executeTakeFirstOrThrow();
      return Number(row.asked);
    },

    async settle(read) {
      await trx
        .updateTable('content.instagram_post_reads')
        .set({
          account_name: read.account,
          status: read.status,
          error: read.error,
          post: read.post === null ? null : toStored(read.post),
          finished_at: read.finishedAt,
        })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', read.id)
        .execute();
    },
  };
}
