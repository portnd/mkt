import type { Result } from '@agency-os/kernel';
import type { BrandId } from '../domain/content-item.js';
import type {
  InstagramPost,
  InstagramPostRead,
  InstagramPostReadId,
  PostToFind,
} from '../domain/instagram-post.js';
import type { PostingFailure } from '../domain/publishing.js';
import type { PostTarget } from './publishing-ports.js';

/** Requests to see a post, of the transaction's tenant (RLS). */
export interface InstagramPostReadStore {
  insert(read: InstagramPostRead): Promise<void>;
  find(brandId: BrandId, id: InstagramPostReadId): Promise<InstagramPostRead | undefined>;
  /** By id alone, locked: for the worker, which is told only the id. */
  findForUpdate(id: InstagramPostReadId): Promise<InstagramPostRead | undefined>;
  /** Requests of the brand since `from`. */
  countSince(brandId: BrandId, from: Date): Promise<number>;
  /** Writes how the request ended. */
  settle(read: InstagramPostRead): Promise<void>;
}

/** Looks for one public post of another account; `target` is the brand's own account. */
export interface InstagramPostFinder {
  /** Undefined when the account can be read and the post is not among its posts. */
  find(
    target: PostTarget,
    wanted: PostToFind,
  ): Promise<Result<InstagramPost | undefined, PostingFailure>>;
}
