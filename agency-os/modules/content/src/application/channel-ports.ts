import type { Result, TenantId } from '@agency-os/kernel';
import type {
  ChannelPostKind,
  ChannelTotals,
  ChannelWeek,
  ListedPost,
} from '../domain/channel-results.js';
import type { BrandId } from '../domain/content-item.js';
import type { PostNumbers } from '../domain/post-insights.js';
import type { ChannelAccountId, PostingFailure } from '../domain/publishing.js';
import type { PostTarget, StoredChannelAccount } from './publishing-ports.js';

/** What was read of several posts at once; `stopped` says why the rest was not. */
export interface ManyNumbers {
  /** By the post's id. A post the platform did not list is not in it. */
  readonly found: ReadonlyMap<string, PostNumbers>;
  readonly stopped: PostingFailure | null;
}

/** Reads what a platform reports for a whole account (ADR 0081). Nothing here writes to it. */
export interface ChannelReader {
  /** How many people follow the account now; null when the platform does not say. */
  followers(target: PostTarget): Promise<Result<number | null, PostingFailure>>;
  /** The totals of a week that has ended. A number the platform has none of is null. */
  totals(target: PostTarget, week: ChannelWeek): Promise<Result<ChannelTotals, PostingFailure>>;
  /** The account's posts since then, newest first, at most `limit`, whoever posted them. */
  posts(
    target: PostTarget,
    since: Date,
    limit: number,
  ): Promise<Result<readonly ListedPost[], PostingFailure>>;
  /**
   * The numbers of the posts named, all made since `since`, in as few calls as the platform
   * allows; undefined where it only answers for one post at a time.
   */
  manyNumbers(
    target: PostTarget,
    externalIds: readonly string[],
    since: Date,
  ): Promise<ManyNumbers | undefined>;
}

/** An account, named by the platform's own id: another account connected later is another one. */
export interface AccountRef {
  readonly brandId: BrandId;
  readonly id: ChannelAccountId;
  readonly externalId: string;
}

export interface StoredWeek extends ChannelTotals {
  /** The Monday, YYYY-MM-DD. */
  readonly weekStart: string;
  readonly followers: number | null;
  readonly collectedAt: Date;
}

export interface StoredPost {
  readonly externalId: string;
  readonly kind: ChannelPostKind;
  readonly excerpt: string | null;
  readonly permalink: string | null;
  readonly postedAt: Date;
  /** Null until the platform gave the post's numbers. */
  readonly metrics: PostNumbers | null;
}

export interface PostToRead {
  readonly externalId: string;
  readonly kind: ChannelPostKind;
}

export interface AccountReading {
  readonly account: StoredChannelAccount;
  /** When its numbers were last asked for; null when never. */
  readonly readAt: Date | null;
  /** Why the last reading stopped; null when it went well. */
  readonly error: string | null;
}

/** The accounts' weeks and posts, of the transaction's tenant (RLS). */
export interface ChannelResultsStore {
  /** The tenant's active accounts, of every brand. */
  activeAccounts(): Promise<StoredChannelAccount[]>;
  /** The brand's accounts and how their last reading went. */
  readings(brandId: BrandId): Promise<AccountReading[]>;
  setReading(account: AccountRef, at: Date, error: string | null): Promise<void>;
  /** The account's weeks from `from` to `to` (Mondays, both included), oldest first. */
  weeks(account: AccountRef, from: string, to: string): Promise<StoredWeek[]>;
  /** Saves a week; a null leaves what is stored. */
  saveWeek(account: AccountRef, week: StoredWeek): Promise<void>;
  /** Adds the posts that are new and refreshes the words and links of the others. */
  savePosts(account: AccountRef, posts: readonly ListedPost[]): Promise<void>;
  /**
   * Posts since `from` whose numbers are due: never asked for; or last asked before `askedBefore`
   * and either never answered or posted since `youngFrom`. Never asked first, then newest first,
   * so posts that never get an answer cannot hold the rest back.
   */
  postsToRead(
    account: AccountRef,
    window: { readonly from: Date; readonly youngFrom: Date; readonly askedBefore: Date },
    limit: number,
  ): Promise<PostToRead[]>;
  /**
   * Notes that a post was asked for. `answer` is absent when the platform did not answer; its
   * `metrics` are null when it answered that the post has none (what was read before stays).
   */
  notePost(
    account: AccountRef,
    externalId: string,
    at: Date,
    answer?: { readonly metrics: PostNumbers | null },
  ): Promise<void>;
  /** How many posts the account made since `from`. */
  countPosts(account: AccountRef, from: Date): Promise<number>;
  /** The posts since `from` people saved and shared most, then those most people saw. */
  topPosts(account: AccountRef, from: Date, limit: number): Promise<StoredPost[]>;
}

/** Tenants with an active account (the worker's scheduler role), by id. */
export interface ChannelTenantDirectory {
  withAccounts(page: {
    readonly after?: TenantId | undefined;
    readonly limit: number;
  }): Promise<TenantId[]>;
}
