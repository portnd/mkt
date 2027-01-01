import { expectOk, type Clock, type TenantId } from '@agency-os/kernel';
import type { Actor } from '../domain/content-item.js';
import {
  completeNumbers,
  INSIGHT_FIRST_AFTER_MS,
  INSIGHT_WINDOW_MS,
  insightsDue,
  validatePlatformMetrics,
  type PlatformMetrics,
} from '../domain/post-insights.js';
import { isAccountFailure } from '../domain/publishing.js';
import { target } from './item-moves.js';
import type { ContentUnitOfWork } from './ports.js';
import type { ChannelTokenReader, PostInsightsReader, PublishedPost } from './publishing-ports.js';

/** Posts one tenant gets read per run; the rest wait for the next run. */
export const INSIGHT_POSTS_PER_RUN = 200;

/** What one run for one tenant came to. */
export interface InsightsOutcome {
  /** Posts whose numbers were read and saved. */
  readonly read: number;
  /** Posts the platform gave no numbers for this time (it did not answer, or has none yet). */
  readonly unread: number;
  /** Posts left alone because their account's token or permission was refused. */
  readonly refused: number;
}

export interface InsightsRunner {
  /** Reads the numbers of the tenant's posts that are due. Safe to run again at any point. */
  collect(tenantId: TenantId): Promise<InsightsOutcome>;
}

const SYSTEM: Actor = { type: 'system', id: 'content-insights' };

/**
 * Reads what Facebook and Instagram report for the posts the worker published (ADR 0075): once a
 * day for two weeks after a post goes out. The platform is never called inside a database
 * transaction, and a refused account stops its own posts only for the rest of the run.
 */
export function createInsightsRunner(deps: {
  readonly uow: ContentUnitOfWork;
  readonly tokens: ChannelTokenReader;
  readonly reader: PostInsightsReader;
  readonly clock: Clock;
}): InsightsRunner {
  async function due(tenantId: TenantId): Promise<readonly PublishedPost[]> {
    const now = deps.clock.now();
    const posts = await deps.uow.run({ tenantId }, (tx) =>
      tx.publishing.publishedBetween(
        new Date(now.getTime() - INSIGHT_WINDOW_MS),
        new Date(now.getTime() - INSIGHT_FIRST_AFTER_MS),
        INSIGHT_POSTS_PER_RUN,
      ),
    );
    return posts.filter((post) => insightsDue(post.sentAt, post.collectedAt, now));
  }

  async function save(
    tenantId: TenantId,
    post: PublishedPost,
    metrics: PlatformMetrics,
  ): Promise<boolean> {
    const valid = validatePlatformMetrics(metrics);
    if (!valid.ok) return false;
    const collectedAt = deps.clock.now();
    return deps.uow.run({ tenantId }, async (tx) => {
      const item = await tx.items.find(post.brandId, post.itemId);
      if (item === undefined) return false;
      await tx.metrics.recordPlatform(post.brandId, post.itemId, valid.value, collectedAt, SYSTEM);
      expectOk(
        await tx.effects.audit({
          occurredAt: collectedAt,
          actor: SYSTEM,
          action: 'content.metrics_collected',
          target: target(item),
          metadata: {
            brandId: post.brandId,
            channel: post.account.channel,
            ...valid.value,
          },
        }),
      );
      return true;
    });
  }

  return {
    async collect(tenantId) {
      let read = 0;
      let unread = 0;
      let refused = 0;
      const stopped = new Set<string>();
      // A token is opened once per account and run: every opening is audited.
      const tokens = new Map<string, Awaited<ReturnType<ChannelTokenReader['reveal']>>>();
      for (const post of await due(tenantId)) {
        if (stopped.has(post.account.id)) {
          refused += 1;
          continue;
        }
        const opened =
          tokens.get(post.account.id) ??
          (await deps.tokens.reveal(post.account, `insights ${post.account.id}`));
        tokens.set(post.account.id, opened);
        const token = opened;
        if (!token.ok) {
          stopped.add(post.account.id);
          refused += 1;
          continue;
        }
        const answer = await deps.reader.read(
          {
            channel: post.account.channel,
            externalId: post.account.externalId,
            token: token.value,
          },
          { kind: post.kind, externalId: post.externalId },
        );
        if (!answer.ok) {
          if (isAccountFailure(answer.error.error)) {
            stopped.add(post.account.id);
            refused += 1;
          } else {
            unread += 1;
          }
          continue;
        }
        // An item's record holds all four numbers or none: one the token may not read stops the
        // account here, as a refusal of them all does.
        const metrics = completeNumbers(answer.value);
        if (metrics === undefined) {
          stopped.add(post.account.id);
          refused += 1;
          continue;
        }
        if (await save(tenantId, post, metrics)) read += 1;
        else unread += 1;
      }
      return { read, unread, refused };
    },
  };
}
