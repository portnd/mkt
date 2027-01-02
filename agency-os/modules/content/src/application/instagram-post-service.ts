import {
  AppError,
  err,
  expectOk,
  ok,
  type Clock,
  type IdGenerator,
  type Result,
} from '@agency-os/kernel';
import type { Actor } from '../domain/content-item.js';
import {
  MAX_POST_READS_PER_HOUR,
  POST_READ_WINDOW_MS,
  postToFind,
  type InstagramPostRead,
  type InstagramPostReadId,
} from '../domain/instagram-post.js';
import type { BrandRef, BrandSource, ContentUnitOfWork } from './ports.js';

/**
 * Asks to see one public Instagram post through the brand's own connected account (ADR 0084). The
 * worker reads it a moment later; nobody opens Instagram's pages.
 */
export interface InstagramPostService {
  request(
    command: BrandRef & {
      readonly url: string;
      readonly account?: string | undefined;
      readonly actor: Actor;
    },
  ): Promise<Result<InstagramPostRead, AppError>>;
  get(
    query: BrandRef & { readonly readId: InstagramPostReadId },
  ): Promise<Result<InstagramPostRead, AppError>>;
}

export function createInstagramPostService(deps: {
  readonly uow: ContentUnitOfWork;
  readonly brands: Pick<BrandSource, 'brandExists'>;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}): InstagramPostService {
  return {
    async request({ tenantId, brandId, url, account, actor }) {
      const wanted = postToFind(url, account);
      if (!wanted.ok) return wanted;
      if (!(await deps.brands.brandExists({ tenantId, brandId }))) {
        return err(new AppError('NOT_FOUND', 'Brand not found'));
      }
      const now = deps.clock.now();
      return deps.uow.run({ tenantId }, async (tx) => {
        const own = await tx.publishing.account(brandId, 'instagram');
        if (own?.status !== 'active') {
          return err(
            new AppError('CONFLICT', 'The brand has no connected Instagram account to read with', {
              details: { reason: 'instagram_not_connected' },
            }),
          );
        }
        const since = new Date(now.getTime() - POST_READ_WINDOW_MS);
        if ((await tx.instagramPosts.countSince(brandId, since)) >= MAX_POST_READS_PER_HOUR) {
          return err(new AppError('RATE_LIMITED', 'Too many Instagram posts asked for this hour'));
        }
        const read: InstagramPostRead = {
          id: deps.ids.next<'InstagramPostReadId'>(),
          tenantId,
          brandId,
          ...wanted.value,
          status: 'waiting',
          error: null,
          post: null,
          requestedBy: actor,
          requestedAt: now,
          finishedAt: null,
        };
        await tx.instagramPosts.insert(read);
        // Ids only: an account's name may be a person's.
        const metadata = { brandId, readId: read.id };
        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor,
            action: 'content.instagram_post_requested',
            target: { type: 'instagram_post_read', id: read.id },
            metadata,
          }),
        );
        expectOk(
          await tx.effects.publish({
            aggregateType: 'instagram_post_read',
            aggregateId: read.id,
            eventType: 'content.instagram_post_requested',
            payload: metadata,
            occurredAt: now,
          }),
        );
        return ok(read);
      });
    },

    async get({ tenantId, brandId, readId }) {
      const read = await deps.uow.run({ tenantId }, (tx) =>
        tx.instagramPosts.find(brandId, readId),
      );
      return read === undefined
        ? err(new AppError('NOT_FOUND', 'Instagram post request not found'))
        : ok(read);
    },
  };
}
