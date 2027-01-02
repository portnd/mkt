import { AppError, err, ok, type Id, type Result, type TenantId } from '@agency-os/kernel';
import type { Actor, BrandId } from './content-item.js';
import type { PostingError } from './publishing.js';

export type InstagramPostReadId = Id<'InstagramPostReadId'>;

/**
 * `waiting` for the worker; `found`; `not_found` under that account; `failed` when Meta or the
 * connection did not answer; `forgotten` once what was read has been emptied.
 */
export const INSTAGRAM_READ_STATUSES = [
  'waiting',
  'found',
  'not_found',
  'failed',
  'forgotten',
] as const;
export type InstagramReadStatus = (typeof INSTAGRAM_READ_STATUSES)[number];

/**
 * Why a post was not read. `account_unreadable`: no business or creator account of that name that
 * Meta shows; `post_not_there`: the account is readable and this post is not among its posts.
 */
export type InstagramReadError =
  'account_unreadable' | 'post_not_there' | 'not_connected' | PostingError;

export const INSTAGRAM_POST_KINDS = ['image', 'carousel', 'video', 'reel'] as const;
export type InstagramPostKind = (typeof INSTAGRAM_POST_KINDS)[number];

/** Instagram's own limits: 2,200 characters and 20 slides. */
export const MAX_CAPTION_CHARS = 2_200;
export const MAX_POST_PICTURES = 20;
/** Posts one brand may ask for in an hour: every one spends calls its own reports need too. */
export const MAX_POST_READS_PER_HOUR = 60;
export const POST_READ_WINDOW_MS = 3_600_000;

/** A picture's address at Meta: it works for a few days and is never kept longer than an hour. */
export interface PostPicture {
  readonly url: string;
  /** `video`: the address is its cover picture. */
  readonly of: 'image' | 'video';
}

/** A public post as Meta gives it; a stranger's words and pictures, so data and nothing more. */
export interface InstagramPost {
  readonly permalink: string;
  readonly kind: InstagramPostKind;
  readonly caption: string | null;
  /** Null when the owner hides it. */
  readonly likes: number | null;
  readonly comments: number | null;
  readonly postedAt: Date;
  readonly pictures: readonly PostPicture[];
}

export interface InstagramPostRead {
  readonly id: InstagramPostReadId;
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly shortcode: string;
  readonly account: string | null;
  readonly status: InstagramReadStatus;
  readonly error: string | null;
  readonly post: InstagramPost | null;
  readonly requestedBy: Actor;
  readonly requestedAt: Date;
  readonly finishedAt: Date | null;
}

/** What to look for: the post's code, under the account that posted it. */
export interface PostToFind {
  readonly shortcode: string;
  readonly account: string;
}

const invalid = (field: string, message: string) =>
  new AppError('VALIDATION_FAILED', `Invalid Instagram post: ${message}`, { details: { field } });

const HOST = /^(?:www\.|m\.)?instagram\.com$/;
const PATH = /^\/(?:([A-Za-z0-9._]{1,30})\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})\/?$/;
const ACCOUNT = /^[a-z0-9._]{1,30}$/;

/** The post's code in an Instagram address, and its account when the address names it. */
export function instagramCode(
  url: string,
): { readonly shortcode: string; readonly account: string | undefined } | undefined {
  if (!URL.canParse(url)) return undefined;
  const { protocol, hostname, pathname } = new URL(url);
  if (protocol !== 'https:' || !HOST.test(hostname)) return undefined;
  const [, account, shortcode] = PATH.exec(pathname) ?? [];
  return shortcode === undefined ? undefined : { shortcode, account: account?.toLowerCase() };
}

/** The account given wins over the one in the address; one of them is needed. */
export function postToFind(url: string, account: string | undefined): Result<PostToFind, AppError> {
  const found = instagramCode(url);
  if (found === undefined) {
    return err(invalid('url', 'give the https address of one Instagram post or reel'));
  }
  const name = (account ?? found.account ?? '').trim().replace(/^@/, '').toLowerCase();
  if (!ACCOUNT.test(name)) {
    return err(invalid('account', "give the account that posted it, such as 'facultynails'"));
  }
  return ok({ shortcode: found.shortcode, account: name });
}

const CODE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Instagram's ids count milliseconds from this moment in everything above their low 23 bits. */
const ID_EPOCH_MS = 1_314_220_021_721;
const INSTAGRAM_OPENED_MS = Date.UTC(2010, 9, 6);
const DAY_MS = 86_400_000;

/**
 * A moment the post cannot be older than, read from its code, so that looking for it under the
 * wrong account stops early. A post gets its code when it is uploaded, never after it is out; a
 * day is taken off all the same. Undefined when the code gives no sensible moment: Instagram does
 * not document this, and a code we cannot read must only cost calls, never hide a post.
 */
export function notPostedBefore(shortcode: string, now: Date): Date | undefined {
  // Private posts have a longer code; only the first 11 letters are the id.
  let id = 0n;
  for (const letter of shortcode.slice(0, 11)) {
    const value = CODE_LETTERS.indexOf(letter);
    if (value < 0) return undefined;
    id = id * 64n + BigInt(value);
  }
  const at = Number(id >> 23n) + ID_EPOCH_MS;
  return at < INSTAGRAM_OPENED_MS || at > now.getTime() + DAY_MS
    ? undefined
    : new Date(at - DAY_MS);
}
