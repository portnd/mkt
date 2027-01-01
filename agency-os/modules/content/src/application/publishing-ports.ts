import type { Secret } from '@agency-os/config';
import type { AppError, Result, TenantId } from '@agency-os/kernel';
import type { Actor, BrandId, ContentItemId } from '../domain/content-item.js';
import type { PostNumbers } from '../domain/post-insights.js';
import type {
  ChannelAccount,
  ChannelAccountId,
  PostingChannel,
  PostingError,
  PostingFailure,
  PostKind,
  PostPlan,
  PreparedPost,
  Publication,
} from '../domain/publishing.js';

/** A Page a token can post to, with the Instagram account linked to it. */
export interface ReachablePage {
  readonly id: string;
  readonly name: string;
  /** The Page's own token: the only one that is kept. */
  readonly token: Secret;
  readonly instagram: { readonly id: string; readonly name: string } | null;
}

/** Asks the platform which Pages a token reaches. */
export interface ChannelDirectory {
  pages(token: Secret): Promise<Result<readonly ReachablePage[], AppError>>;
}

/** Seals and revokes the accounts' tokens in the caller's transaction (platform/vault). */
export interface ChannelCredentials {
  store(token: Secret, label: string, by: Actor): Promise<Result<string, AppError>>;
  revoke(credentialId: string, reason: string, by: Actor): Promise<Result<void, AppError>>;
}

export interface StoredChannelAccount extends ChannelAccount {
  readonly credentialId: string;
}

export interface PublicationProblem {
  readonly itemId: ContentItemId;
  readonly title: string;
  readonly channel: PostingChannel;
  readonly status: 'failed' | 'needs_check';
  readonly error: string;
  readonly plannedAt: Date;
}

/** Accounts and publications of the transaction's tenant (RLS). */
export interface PublishingStore {
  accounts(brandId: BrandId): Promise<StoredChannelAccount[]>;
  account(brandId: BrandId, channel: PostingChannel): Promise<StoredChannelAccount | undefined>;
  /** Inserts the brand's account for the channel, or replaces the one it has. */
  saveAccount(account: StoredChannelAccount, by: Actor): Promise<void>;
  setAccountError(id: ChannelAccountId, error: string): Promise<void>;
  /** Calls back the account's posts that nobody has seen yet. */
  cancelPreparing(id: ChannelAccountId): Promise<void>;

  /** The item's latest publication. */
  latest(brandId: BrandId, itemId: ContentItemId): Promise<Publication | undefined>;
  /** The item's open publication, locked; at most one exists. */
  openForUpdate(itemId: ContentItemId): Promise<Publication | undefined>;
  insert(publication: Publication): Promise<void>;
  update(publication: Publication): Promise<void>;
  /**
   * Items to work on now: scheduled, due, on an active account with auto-posting on since before
   * their time, and not tried at that time yet; plus posts left open. Earliest first.
   */
  due(now: Date, limit: number): Promise<{ brandId: BrandId; itemId: ContentItemId }[]>;
  /** Posts of the brand that wait for a person, newest first. */
  problems(brandId: BrandId, limit: number): Promise<PublicationProblem[]>;
  /**
   * Posts that went out between `from` and `to`, on accounts that are active, oldest first: the
   * ones the worker reads numbers for (ADR 0075).
   */
  publishedBetween(from: Date, to: Date, limit: number): Promise<PublishedPost[]>;
}

/** Opens an account's token; only the worker can (ADR 0028 §4). */
export interface ChannelTokenReader {
  reveal(account: StoredChannelAccount, reason: string): Promise<Result<Secret, AppError>>;
}

export interface PostTarget {
  readonly channel: PostingChannel;
  readonly externalId: string;
  readonly token: Secret;
}

/**
 * One platform's publishing calls. `send` is the only one that makes a post public; everything
 * before it can be repeated without anyone seeing it.
 */
export interface ChannelPublisher {
  /** Uploads the files; nothing is public yet. */
  prepare(target: PostTarget, plan: PostPlan): Promise<Result<PreparedPost, PostingFailure>>;
  /** Whether the platform has finished with the files. */
  isReady(target: PostTarget, prepared: PreparedPost): Promise<Result<boolean, PostingFailure>>;
  /** Makes the post public and returns the platform's id for it. */
  send(
    target: PostTarget,
    plan: PostPlan,
    prepared: PreparedPost,
  ): Promise<Result<string, PostingFailure>>;
  /** The public https link of a post that is out. */
  link(
    target: PostTarget,
    plan: PostPlan,
    externalId: string,
  ): Promise<Result<string, PostingError>>;
}

/** Tenants with auto-posting on (the worker's scheduler role), by id. */
export interface PostingTenantDirectory {
  withAutoPosting(page: {
    readonly after?: TenantId | undefined;
    readonly limit: number;
  }): Promise<TenantId[]>;
}

/** A post that is out and that the worker reads the platform's numbers for (ADR 0075). */
export interface PublishedPost {
  readonly brandId: BrandId;
  readonly itemId: ContentItemId;
  readonly account: StoredChannelAccount;
  readonly kind: PostKind;
  readonly externalId: string;
  readonly sentAt: Date;
  /** When the numbers were last read; null when never. */
  readonly collectedAt: Date | null;
}

/** Reads what the platform reports for a post that is out. */
export interface PostInsightsReader {
  /**
   * The post's numbers, or why they cannot be read: `retry` for a refusal a person may fix (a
   * token or a permission) or a platform that did not answer, `stop` for a post that has none.
   * When only some of the numbers are refused, those are null and the others are answered.
   */
  read(
    target: PostTarget,
    post: { readonly kind: PostKind; readonly externalId: string },
  ): Promise<Result<PostNumbers, PostingFailure>>;
}

/** Tenants with a post out lately (the worker's scheduler role), by id. */
export interface InsightsTenantDirectory {
  withRecentPosts(page: {
    readonly after?: TenantId | undefined;
    readonly limit: number;
  }): Promise<TenantId[]>;
}
