import { AppError, err, ok, type Clock, type Result } from '@agency-os/kernel';
import { bangkokDate } from '../domain/calendar.js';
import {
  CHANNEL_TOTAL_NAMES,
  channelWeekOf,
  TOP_POSTS_DAYS,
  weekBefore,
  type ChannelTotals,
} from '../domain/channel-results.js';
import type { ChannelAccount, PostingChannel } from '../domain/publishing.js';
import type { StoredPost, StoredWeek } from './channel-ports.js';
import type { BrandRef, BrandSource, ContentUnitOfWork } from './ports.js';

/** Posts shown per channel: enough to see what lands, short enough to read. */
export const TOP_POSTS = 6;

export type ChannelFigures = ChannelTotals & { readonly followers: number | null };

export interface ChannelResult {
  readonly channel: PostingChannel;
  readonly name: string;
  readonly status: ChannelAccount['status'];
  /** When the account's numbers were last asked for; null when never. */
  readonly readAt: Date | null;
  /** Why the last reading stopped, as a code; null when it went well. */
  readonly error: string | null;
  /** Null when the week has no numbers. */
  readonly thisWeek: ChannelFigures | null;
  readonly lastWeek: ChannelFigures | null;
  /** Posts of the last {@link TOP_POSTS_DAYS} days, by hand or by the worker. */
  readonly postCount: number;
  readonly topPosts: readonly StoredPost[];
}

export interface ChannelResults {
  readonly week: { readonly start: string; readonly end: string };
  readonly previousWeek: { readonly start: string; readonly end: string };
  readonly postDays: number;
  /** One per connected account; a channel that is not here is not connected. */
  readonly channels: readonly ChannelResult[];
}

/** What a brand's Facebook Page and Instagram account did (ADR 0081), from what the worker read. */
export interface ChannelResultsService {
  /** Without `weekStart` (a Monday), the last week that has ended, Bangkok time. */
  results(
    query: BrandRef & { readonly weekStart?: string | undefined },
  ): Promise<Result<ChannelResults, AppError>>;
}

const figures = (week: StoredWeek | undefined): ChannelFigures | null => {
  if (week === undefined) return null;
  const { followers, reach, views, engagements, profileViews, linkClicks } = week;
  const shown = { followers, reach, views, engagements, profileViews, linkClicks };
  return followers === null && CHANNEL_TOTAL_NAMES.every((name) => shown[name] === null)
    ? null
    : shown;
};

export function createChannelResultsService(deps: {
  readonly uow: ContentUnitOfWork;
  readonly brands: Pick<BrandSource, 'brandExists'>;
  readonly clock: Clock;
}): ChannelResultsService {
  return {
    async results({ tenantId, brandId, weekStart }) {
      const now = deps.clock.now();
      const asked = channelWeekOf(weekStart ?? bangkokDate(now));
      if (!asked.ok) return asked;
      if (weekStart !== undefined && asked.value.startDate !== weekStart) {
        return err(
          new AppError('VALIDATION_FAILED', 'weekStart must be a Monday', {
            details: { field: 'weekStart' },
          }),
        );
      }
      const week = weekStart === undefined ? weekBefore(asked.value) : asked.value;
      const previous = weekBefore(week);
      if (!(await deps.brands.brandExists({ tenantId, brandId }))) {
        return err(new AppError('NOT_FOUND', 'Brand not found'));
      }
      const since = new Date(now.getTime() - TOP_POSTS_DAYS * 86_400_000);
      return deps.uow.run({ tenantId }, async (tx) => {
        const channels: ChannelResult[] = [];
        // At most two accounts per brand: one Page and one Instagram account.
        for (const { account, readAt, error } of await tx.channels.readings(brandId)) {
          const weeks = await tx.channels.weeks(account, previous.startDate, week.startDate);
          const at = (start: string) => weeks.find((row) => row.weekStart === start);
          channels.push({
            channel: account.channel,
            name: account.displayName,
            status: account.status,
            readAt,
            error,
            thisWeek: figures(at(week.startDate)),
            lastWeek: figures(at(previous.startDate)),
            postCount: await tx.channels.countPosts(account, since),
            topPosts: await tx.channels.topPosts(account, since, TOP_POSTS),
          });
        }
        return ok({
          week: { start: week.startDate, end: week.endDate },
          previousWeek: { start: previous.startDate, end: previous.endDate },
          postDays: TOP_POSTS_DAYS,
          channels,
        });
      });
    },
  };
}
