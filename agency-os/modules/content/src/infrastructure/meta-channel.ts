import { err, ok, type Result } from '@agency-os/kernel';
import { z } from 'zod';
import type { ChannelReader } from '../application/channel-ports.js';
import type { PostTarget } from '../application/publishing-ports.js';
import {
  countOf,
  excerptOf,
  type ChannelPostKind,
  type ChannelTotals,
  type ChannelWeek,
  type ListedPost,
} from '../domain/channel-results.js';
import type { PostingFailure } from '../domain/publishing.js';
import { createFacebookNumbers } from './meta-facebook-numbers.js';
import {
  bearer,
  GRAPH,
  graphClient,
  noAnswer,
  PUBLISHING_GRAPH_VERSION,
  type Answer,
  type GraphOptions,
} from './meta-graph.js';

/**
 * Account insights of Facebook Pages and Instagram accounts (ADR 0081). Read against Meta's
 * documentation on 2026-12-30; not yet tried on a real account.
 */
type MetricNames = Readonly<Record<keyof ChannelTotals, string>>;

const INSTAGRAM: MetricNames = {
  reach: 'reach',
  views: 'views',
  engagements: 'total_interactions',
  profileViews: 'profile_views',
  linkClicks: 'website_clicks',
};
const FACEBOOK: MetricNames = {
  reach: 'page_total_media_view_unique',
  views: 'page_media_view',
  engagements: 'page_post_engagements',
  profileViews: 'page_views_total',
  linkClicks: 'page_total_actions',
};

/** Meta's largest page of posts. */
const PAGE = 100;
const DAY_MS = 86_400_000;

const insights = z.object({
  data: z.array(
    z.object({
      name: z.string(),
      total_value: z.object({ value: z.number() }).optional(),
      values: z.array(z.object({ value: z.number(), end_time: z.string().optional() })).optional(),
    }),
  ),
});
type Insights = z.infer<typeof insights>;

const profile = z.object({ followers_count: z.number().optional() });
const cursors = z
  .object({
    cursors: z.object({ after: z.string().optional() }).optional(),
    next: z.string().optional(),
  })
  .optional();
const instagramMedia = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      caption: z.string().optional(),
      media_type: z.string().optional(),
      media_product_type: z.string().optional(),
      permalink: z.string().optional(),
      timestamp: z.string(),
    }),
  ),
  paging: cursors,
});
const facebookPosts = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      message: z.string().optional(),
      status_type: z.string().optional(),
      permalink_url: z.string().optional(),
      created_time: z.union([z.string(), z.number()]),
    }),
  ),
  paging: cursors,
});

/** Meta writes `+0000`, and a Page post's time may be Unix seconds; undefined when unreadable. */
function instant(value: string | number): Date | undefined {
  const at =
    typeof value === 'number'
      ? new Date(value * 1000)
      : new Date(value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(at.getTime()) ? undefined : at;
}

const link = (url: string | undefined): string | null =>
  url?.startsWith('https://') === true && url.length <= 2048 ? url : null;

function instagramKind(type: string | undefined, product: string | undefined): ChannelPostKind {
  if (product === 'REELS') return 'reel';
  if (type === 'CAROUSEL_ALBUM') return 'carousel';
  if (type === 'IMAGE') return 'image';
  return type === 'VIDEO' ? 'video' : 'post';
}

function facebookKind(status: string | undefined): ChannelPostKind {
  if (status === 'added_photos') return 'image';
  return status === 'added_video' ? 'video' : 'post';
}

interface PostPage {
  readonly posts: readonly ListedPost[];
  readonly after: string | undefined;
}

/** Reads a whole account from the Graph API; nothing here can post or change anything. */
export function createMetaChannelReader(options: GraphOptions = {}): ChannelReader {
  const call = graphClient(options);
  async function get<T>(
    to: PostTarget,
    path: string,
    query: Readonly<Record<string, string>>,
    schema: z.ZodType<T>,
  ): Promise<Result<T, PostingFailure>> {
    const url = new URL(`${GRAPH}/${PUBLISHING_GRAPH_VERSION}/${path}`);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const answer: Answer = await call(
      url.href,
      { headers: bearer(to.token), timeoutMs: 20_000 },
      'before',
    );
    if (!answer.ok) return answer;
    const parsed = schema.safeParse(answer.value);
    return parsed.success ? ok(parsed.data) : err(noAnswer('before'));
  }

  /**
   * Asks for every metric at once. Meta refuses the whole call when it dislikes one name (a metric
   * it retired, or one this account does not have), so then each is asked alone and a refused one
   * has no number.
   */
  async function totals(
    to: PostTarget,
    names: MetricNames,
    query: Readonly<Record<string, string>>,
    pick: (row: Insights['data'][number]) => number | undefined,
  ): Promise<Result<ChannelTotals, PostingFailure>> {
    const path = `${to.externalId}/insights`;
    const found = new Map<string, number>();
    const keep = (body: Insights) => {
      for (const row of body.data) {
        const value = pick(row);
        if (value !== undefined) found.set(row.name, value);
      }
    };
    const all = await get(to, path, { ...query, metric: Object.values(names).join(',') }, insights);
    if (all.ok) {
      keep(all.value);
    } else if (all.error.error === 'rejected') {
      for (const metric of Object.values(names)) {
        const one = await get(to, path, { ...query, metric }, insights);
        if (one.ok) keep(one.value);
        else if (one.error.error !== 'rejected') return one;
      }
    } else {
      return all;
    }
    const of = (name: keyof ChannelTotals) => countOf(found.get(names[name]));
    return ok({
      reach: of('reach'),
      views: of('views'),
      engagements: of('engagements'),
      profileViews: of('profileViews'),
      linkClicks: of('linkClicks'),
    });
  }

  const seconds = (at: Date) => String(Math.floor(at.getTime() / 1000));

  /** One total over the week's seven days; both ends count, so it stops a second before Monday. */
  const instagramTotals = (to: PostTarget, week: ChannelWeek) =>
    totals(
      to,
      INSTAGRAM,
      {
        period: 'day',
        metric_type: 'total_value',
        since: seconds(week.start),
        until: seconds(new Date(week.end.getTime() - 1000)),
      },
      (row) => row.total_value?.value,
    );

  /**
   * A Page's `week` is the seven days up to `end_time`, and Meta's day starts at midnight Pacific
   * time. The value that ends on the Monday after the week covers its Monday to Sunday there.
   */
  function facebookTotals(to: PostTarget, week: ChannelWeek) {
    const sunday = new Date(`${week.endDate}T00:00:00.000Z`);
    const monday = new Date(sunday.getTime() + DAY_MS).toISOString().slice(0, 10);
    return totals(
      to,
      FACEBOOK,
      {
        period: 'week',
        since: week.endDate,
        until: new Date(sunday.getTime() + 2 * DAY_MS).toISOString().slice(0, 10),
      },
      (row) => row.values?.find((value) => value.end_time?.startsWith(monday) === true)?.value,
    );
  }

  const paged = (after: string | undefined) => ({
    limit: String(PAGE),
    ...(after !== undefined && { after }),
  });
  /** The cursor of the next page. Meta's own `next` address is not used: it carries the token. */
  const nextOf = (paging: z.infer<typeof cursors>) =>
    paging?.next === undefined ? undefined : paging.cursors?.after;

  async function instagramPage(
    to: PostTarget,
    after: string | undefined,
  ): Promise<Result<PostPage, PostingFailure>> {
    const fields = 'id,caption,media_type,media_product_type,permalink,timestamp';
    const body = await get(
      to,
      `${to.externalId}/media`,
      { fields, ...paged(after) },
      instagramMedia,
    );
    if (!body.ok) return body;
    const posts = body.value.data.flatMap((media): ListedPost[] => {
      const postedAt = instant(media.timestamp);
      if (postedAt === undefined) return [];
      return [
        {
          externalId: media.id,
          kind: instagramKind(media.media_type, media.media_product_type),
          excerpt: excerptOf(media.caption),
          permalink: link(media.permalink),
          postedAt,
        },
      ];
    });
    return ok({ posts, after: nextOf(body.value.paging) });
  }

  async function facebookPage(
    to: PostTarget,
    after: string | undefined,
  ): Promise<Result<PostPage, PostingFailure>> {
    const fields = 'id,message,status_type,permalink_url,created_time';
    const body = await get(
      to,
      `${to.externalId}/published_posts`,
      { fields, ...paged(after) },
      facebookPosts,
    );
    if (!body.ok) return body;
    const posts = body.value.data.flatMap((post): ListedPost[] => {
      const postedAt = instant(post.created_time);
      if (postedAt === undefined) return [];
      return [
        {
          externalId: post.id,
          kind: facebookKind(post.status_type),
          excerpt: excerptOf(post.message),
          permalink: link(post.permalink_url),
          postedAt,
        },
      ];
    });
    return ok({ posts, after: nextOf(body.value.paging) });
  }

  const facebookNumbers = createFacebookNumbers(get);

  return {
    async manyNumbers(to, externalIds, since) {
      return to.channel === 'facebook' ? facebookNumbers(to, externalIds, since) : undefined;
    },

    async followers(to) {
      const body = await get(to, to.externalId, { fields: 'followers_count' }, profile);
      return body.ok ? ok(countOf(body.value.followers_count)) : body;
    },

    totals: (to, week) =>
      to.channel === 'instagram' ? instagramTotals(to, week) : facebookTotals(to, week),

    async posts(to, since, limit) {
      const page = to.channel === 'instagram' ? instagramPage : facebookPage;
      const found: ListedPost[] = [];
      let after: string | undefined;
      // Never more pages than the limit needs, whatever cursor comes back.
      for (let asked = 0; asked < Math.ceil(limit / PAGE); asked += 1) {
        const body = await page(to, after);
        if (!body.ok) return body;
        found.push(...body.value.posts.filter((post) => post.postedAt >= since));
        // Newest first: a page that ends before `since` is the last one that matters.
        const last = body.value.posts.at(-1);
        after = body.value.after;
        if (after === undefined || (last !== undefined && last.postedAt < since)) break;
      }
      return ok(found.slice(0, limit));
    },
  };
}
