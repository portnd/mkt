import type { Secret } from '@agency-os/config';
import { expectOk, type Clock, type TenantId } from '@agency-os/kernel';
import {
  BACKFILL_WEEKS,
  channelWeekOf,
  NO_TOTALS,
  POST_HISTORY_MS,
  totalsDue,
  weekBefore,
} from '../domain/channel-results.js';
import { bangkokDate } from '../domain/calendar.js';
import type { Actor } from '../domain/content-item.js';
import {
  INSIGHT_EVERY_MS,
  INSIGHT_WINDOW_MS,
  validatePlatformMetrics,
} from '../domain/post-insights.js';
import { isAccountFailure, type PostingError, type PostingFailure } from '../domain/publishing.js';
import type { ChannelReader, ManyNumbers, PostToRead } from './channel-ports.js';
import type { ContentUnitOfWork } from './ports.js';
import type {
  ChannelTokenReader,
  PostInsightsReader,
  PostTarget,
  StoredChannelAccount,
} from './publishing-ports.js';

/** Posts listed per account and run: a year of posting more than once a day. */
export const CHANNEL_POSTS_LISTED = 500;
/** Posts of one account whose numbers are read per run; the rest wait for the next run. */
export const CHANNEL_POSTS_READ = 100;

/** What one run for one tenant came to. */
export interface ChannelResultsOutcome {
  /** Accounts read to the end. */
  readonly accounts: number;
  /** Accounts whose reading stopped (a refusal, or no answer); the reason is stored with each. */
  readonly stopped: number;
  /** Weeks whose totals were read. */
  readonly weeks: number;
  /** Posts whose numbers were read. */
  readonly posts: number;
}

export interface ChannelResultsRunner {
  /** Reads the tenant's accounts. Safe to run again at any point. */
  collect(tenantId: TenantId): Promise<ChannelResultsOutcome>;
}

const SYSTEM: Actor = { type: 'system', id: 'channel-results' };

/** A reading that cannot go on for this account. */
class Stopped extends Error {
  readonly reason: PostingError;
  constructor(reason: PostingError) {
    super(reason);
    this.reason = reason;
  }
}

/** Every later call to the account would fail the same way, so the run leaves it alone. */
const stopsAccount = (failure: PostingFailure): boolean =>
  isAccountFailure(failure.error) || failure.error === 'rate_limited';

/**
 * Reads what Facebook and Instagram report for a brand's whole account (ADR 0081): followers, each
 * week's totals, and every post with its numbers, also the ones posted by hand. The platform is
 * never called inside a database transaction. What was read before a stop stays saved.
 */
export function createChannelResultsRunner(deps: {
  readonly uow: ContentUnitOfWork;
  readonly tokens: ChannelTokenReader;
  readonly channels: ChannelReader;
  readonly posts: PostInsightsReader;
  readonly clock: Clock;
}): ChannelResultsRunner {
  async function readWeeks(account: StoredChannelAccount, target: PostTarget): Promise<number> {
    const now = deps.clock.now();
    const scope = { tenantId: account.tenantId };
    const thisWeek = expectOk(channelWeekOf(bangkokDate(now)));
    const followers = await deps.channels.followers(target);
    if (!followers.ok) throw new Stopped(followers.error.error);

    const oldest = weekBefore(thisWeek, BACKFILL_WEEKS);
    const stored = await deps.uow.run(scope, async (tx) => {
      await tx.channels.saveWeek(account, {
        ...NO_TOTALS,
        weekStart: thisWeek.startDate,
        followers: followers.value,
        collectedAt: now,
      });
      return tx.channels.weeks(account, oldest.startDate, thisWeek.startDate);
    });
    const collected = new Map(stored.map((week) => [week.weekStart, week.collectedAt]));

    let read = 0;
    for (let back = 1; back <= BACKFILL_WEEKS; back += 1) {
      const week = weekBefore(thisWeek, back);
      if (!totalsDue(week, collected.get(week.startDate), now)) continue;
      const totals = await deps.channels.totals(target, week);
      if (!totals.ok) throw new Stopped(totals.error.error);
      await deps.uow.run(scope, (tx) =>
        tx.channels.saveWeek(account, {
          ...totals.value,
          weekStart: week.startDate,
          followers: null,
          collectedAt: deps.clock.now(),
        }),
      );
      read += 1;
    }
    return read;
  }

  /** Saves the numbers read together; a post that was not reached waits for the next run. */
  async function saveMany(
    account: StoredChannelAccount,
    waiting: readonly PostToRead[],
    many: ManyNumbers,
  ): Promise<number> {
    const at = deps.clock.now();
    let read = 0;
    await deps.uow.run({ tenantId: account.tenantId }, async (tx) => {
      for (const { externalId } of waiting) {
        const numbers = many.found.get(externalId);
        if (numbers === undefined && many.stopped !== null) continue;
        const valid = numbers === undefined ? undefined : validatePlatformMetrics(numbers);
        const metrics = valid?.ok === true ? valid.value : null;
        await tx.channels.notePost(
          account,
          externalId,
          at,
          numbers === undefined ? undefined : { metrics },
        );
        if (metrics !== null) read += 1;
      }
    });
    return read;
  }

  async function readPosts(
    account: StoredChannelAccount,
    target: PostTarget,
  ): Promise<{ readonly read: number; readonly stopped: PostingError | null }> {
    const now = deps.clock.now();
    const scope = { tenantId: account.tenantId };
    const from = new Date(now.getTime() - POST_HISTORY_MS);
    const listed = await deps.channels.posts(target, from, CHANNEL_POSTS_LISTED);
    if (!listed.ok) throw new Stopped(listed.error.error);
    const waiting = await deps.uow.run(scope, async (tx) => {
      await tx.channels.savePosts(account, listed.value);
      return tx.channels.postsToRead(
        account,
        {
          from,
          youngFrom: new Date(now.getTime() - INSIGHT_WINDOW_MS),
          askedBefore: new Date(now.getTime() - INSIGHT_EVERY_MS),
        },
        CHANNEL_POSTS_READ,
      );
    });

    if (waiting.length === 0) return { read: 0, stopped: null };
    const many = await deps.channels.manyNumbers(
      target,
      waiting.map((post) => post.externalId),
      from,
    );
    if (many !== undefined) {
      const read = await saveMany(account, waiting, many);
      return { read, stopped: many.stopped?.error ?? null };
    }

    let read = 0;
    for (const post of waiting) {
      const reply = await deps.posts.read(target, {
        kind: post.kind === 'reel' ? 'reel' : 'photos',
        externalId: post.externalId,
      });
      if (!reply.ok && stopsAccount(reply.error)) return { read, stopped: reply.error.error };
      const metrics = reply.ok ? validatePlatformMetrics(reply.value) : undefined;
      const numbers = metrics?.ok === true ? metrics.value : null;
      // Not answered this time: a later run asks again. Refused for good: it has no numbers.
      const answered = reply.ok || reply.error.outcome === 'stop';
      await deps.uow.run(scope, (tx) =>
        tx.channels.notePost(
          account,
          post.externalId,
          deps.clock.now(),
          answered ? { metrics: numbers } : undefined,
        ),
      );
      if (numbers !== null) read += 1;
    }
    return { read, stopped: null };
  }

  async function finish(
    account: StoredChannelAccount,
    counts: { readonly weeks: number; readonly posts: number },
    error: PostingError | null,
  ): Promise<void> {
    const at = deps.clock.now();
    await deps.uow.run({ tenantId: account.tenantId }, async (tx) => {
      await tx.channels.setReading(account, at, error);
      expectOk(
        await tx.effects.audit({
          occurredAt: at,
          actor: SYSTEM,
          action: 'content.channel_results_collected',
          target: { type: 'channel_account', id: account.id },
          metadata: { brandId: account.brandId, channel: account.channel, ...counts, error },
        }),
      );
    });
  }

  async function open(account: StoredChannelAccount): Promise<Secret> {
    const token = await deps.tokens.reveal(account, `channel results ${account.id}`);
    if (!token.ok) throw new Stopped('token_refused');
    return token.value;
  }

  return {
    async collect(tenantId) {
      const total = { accounts: 0, stopped: 0, weeks: 0, posts: 0 };
      const accounts = await deps.uow.run({ tenantId }, (tx) => tx.channels.activeAccounts());
      for (const account of accounts) {
        const counts = { weeks: 0, posts: 0 };
        let error: PostingError | null = null;
        try {
          const target: PostTarget = {
            channel: account.channel,
            externalId: account.externalId,
            token: await open(account),
          };
          counts.weeks = await readWeeks(account, target);
          const posts = await readPosts(account, target);
          counts.posts = posts.read;
          if (posts.stopped !== null) throw new Stopped(posts.stopped);
          total.accounts += 1;
        } catch (cause) {
          if (!(cause instanceof Stopped)) throw cause;
          error = cause.reason;
          total.stopped += 1;
        }
        total.weeks += counts.weeks;
        total.posts += counts.posts;
        await finish(account, counts, error);
      }
      return total;
    },
  };
}
