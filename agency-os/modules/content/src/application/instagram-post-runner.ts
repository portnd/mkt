import type { Clock, TenantId } from '@agency-os/kernel';
import type {
  InstagramPost,
  InstagramPostReadId,
  InstagramReadError,
  InstagramReadStatus,
} from '../domain/instagram-post.js';
import type { InstagramPostFinder } from './instagram-post-ports.js';
import type { ContentUnitOfWork } from './ports.js';
import type { ChannelTokenReader } from './publishing-ports.js';

export interface InstagramPostRunner {
  /** Reads the post that was asked for. A request that has ended is left as it is. */
  read(tenantId: TenantId, readId: InstagramPostReadId): Promise<InstagramReadStatus | 'missing'>;
  /** Empties what was read, and the account's name; also of a request nobody could finish. */
  forget(tenantId: TenantId, readId: InstagramPostReadId): Promise<void>;
}

interface Ending {
  readonly status: 'found' | 'not_found' | 'failed';
  readonly error: InstagramReadError | null;
  readonly post: InstagramPost | null;
}

const ended = (status: 'not_found' | 'failed', error: InstagramReadError): Ending => ({
  status,
  error,
  post: null,
});

/**
 * Reads a public post through Meta with the token the brand's Instagram account already has (ADR
 * 0084). Meta is never called inside a database transaction.
 */
export function createInstagramPostRunner(deps: {
  readonly uow: ContentUnitOfWork;
  /** Undefined where the worker has no vault key: every request then ends as not connected. */
  readonly tokens: ChannelTokenReader | undefined;
  readonly finder: InstagramPostFinder;
  readonly clock: Clock;
}): InstagramPostRunner {
  return {
    async read(tenantId, readId) {
      const start = await deps.uow.run({ tenantId }, async (tx) => {
        const read = await tx.instagramPosts.findForUpdate(readId);
        return read === undefined
          ? undefined
          : { read, own: await tx.publishing.account(read.brandId, 'instagram') };
      });
      if (start === undefined) return 'missing';
      const { read, own } = start;
      if (read.status !== 'waiting' || read.account === null) return read.status;
      const wanted = { shortcode: read.shortcode, account: read.account };

      const look = async (): Promise<Ending> => {
        if (own?.status !== 'active' || deps.tokens === undefined)
          return ended('failed', 'not_connected');
        const token = await deps.tokens.reveal(own, `instagram post ${read.id}`);
        if (!token.ok) return ended('failed', 'token_refused');
        const target = { channel: own.channel, externalId: own.externalId, token: token.value };
        const reply = await deps.finder.find(target, wanted);
        if (!reply.ok) {
          // Meta refuses a name that is no business or creator account; it says so with no more.
          return reply.error.error === 'rejected'
            ? ended('not_found', 'account_unreadable')
            : ended('failed', reply.error.error);
        }
        return reply.value === undefined
          ? ended('not_found', 'post_not_there')
          : { status: 'found', error: null, post: reply.value };
      };
      const ending = await look();
      return deps.uow.run({ tenantId }, async (tx) => {
        const current = await tx.instagramPosts.findForUpdate(readId);
        if (current?.status !== 'waiting') return current?.status ?? 'missing';
        await tx.instagramPosts.settle({ ...current, ...ending, finishedAt: deps.clock.now() });
        return ending.status;
      });
    },

    async forget(tenantId, readId) {
      await deps.uow.run({ tenantId }, async (tx) => {
        const read = await tx.instagramPosts.findForUpdate(readId);
        if (read === undefined || read.status === 'forgotten') return;
        await tx.instagramPosts.settle({
          ...read,
          status: 'forgotten',
          account: null,
          error: null,
          post: null,
          finishedAt: read.finishedAt ?? deps.clock.now(),
        });
      });
    },
  };
}
