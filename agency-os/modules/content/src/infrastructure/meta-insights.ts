import { err, ok, type Result } from '@agency-os/kernel';
import { z } from 'zod';
import type { PostInsightsReader, PostTarget } from '../application/publishing-ports.js';
import type { PostNumbers } from '../domain/post-insights.js';
import type { PostingFailure } from '../domain/publishing.js';
import {
  bearer,
  failure,
  GRAPH,
  graphClient,
  noAnswer,
  PUBLISHING_GRAPH_VERSION,
  type Answer,
  type GraphOptions,
} from './meta-graph.js';

/**
 * Instagram's media insights: `reach`, `saved`, `shares` and `total_interactions` (likes, comments,
 * saves and shares). `impressions` is not asked for: Meta stopped it for media made after
 * 2024-07-02. Read against Meta's documentation on 2026-12-21 (ADR 0075); not yet tried on a real
 * account.
 */
const INSTAGRAM_METRICS = 'reach,saved,shares,total_interactions';

/** One row of an insights answer: a value under `values`, or under `total_value`. */
const insightRow = z.object({
  name: z.string(),
  values: z.array(z.object({ value: z.number() })).optional(),
  total_value: z.object({ value: z.number() }).optional(),
});
export const insightsBody = z.object({ data: z.array(insightRow) });

export const facebookPost = z.object({
  reactions: z.object({ summary: z.object({ total_count: z.number() }) }).optional(),
  comments: z.object({ summary: z.object({ total_count: z.number() }) }).optional(),
  shares: z.object({ count: z.number() }).optional(),
});

export const FACEBOOK_FIELDS = {
  reactions: 'reactions.summary(total_count).limit(0)',
  comments: 'comments.summary(total_count).limit(0)',
  shares: 'shares',
} as const;
/** People a Page post reached. */
export const FACEBOOK_REACH = 'post_total_media_view_unique';
type FacebookField = keyof typeof FACEBOOK_FIELDS;

/** A refusal of what was asked for, not of the token or the moment: the rest may still answer. */
export const withheld = (refusal: PostingFailure): boolean =>
  refusal.error === 'permission_missing' || refusal.error === 'rejected';

/** The numbers of an insights answer by metric name; a metric Meta left out is absent. */
export function valuesOf(body: z.infer<typeof insightsBody>): ReadonlyMap<string, number> {
  const found = new Map<string, number>();
  for (const row of body.data) {
    const value = row.total_value?.value ?? row.values?.[0]?.value;
    if (value !== undefined) found.set(row.name, value);
  }
  return found;
}

export const whole = (value: number | undefined): number =>
  value === undefined || !Number.isFinite(value) ? 0 : Math.max(0, Math.round(value));

/**
 * How many people a Page post reached; null when Meta gives no number. It gave 0 for every post of
 * a real Page, also shared ones, while the Page itself reached thousands (2 January 2027). So a 0
 * says nothing and is not taken as one (ADR 0081).
 */
export function facebookReach(body: z.infer<typeof insightsBody>): number | null {
  const reach = whole(valuesOf(body).get(FACEBOOK_REACH));
  return reach === 0 ? null : reach;
}

/** Reads the numbers Facebook and Instagram report for a post that is out (ADR 0075). */
export function createMetaInsightsReader(options: GraphOptions = {}): PostInsightsReader {
  const call = graphClient(options);
  const get = (to: PostTarget, path: string, query: Readonly<Record<string, string>>) => {
    const url = new URL(`${GRAPH}/${PUBLISHING_GRAPH_VERSION}/${path}`);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    return call(url.href, { headers: bearer(to.token), timeoutMs: 20_000 }, 'before');
  };

  function parse<T>(answer: Answer, schema: z.ZodType<T>): Result<T, PostingFailure> {
    if (!answer.ok) return answer;
    const parsed = schema.safeParse(answer.value);
    return parsed.success ? ok(parsed.data) : err(noAnswer('before'));
  }

  async function instagram(
    to: PostTarget,
    externalId: string,
  ): Promise<Result<PostNumbers, PostingFailure>> {
    const body = parse(
      await get(to, `${externalId}/insights`, { metric: INSTAGRAM_METRICS }),
      insightsBody,
    );
    if (!body.ok) return body;
    const found = valuesOf(body.value);
    // A post with no reach row has nothing to report yet; a later read may have it.
    if (!found.has('reach')) return err(failure('retry', 'unreachable'));
    return ok({
      reach: whole(found.get('reach')),
      engagements: whole(found.get('total_interactions')),
      saves: whole(found.get('saved')),
      shares: whole(found.get('shares')),
    });
  }

  /**
   * Reactions, comments and shares, asked together. Meta refuses the whole call when the token may
   * not read one of them (people's comments need a permission of their own), so then each is asked
   * alone and a refused one is missing.
   */
  async function facebookCounts(
    to: PostTarget,
    externalId: string,
  ): Promise<Result<Partial<Record<FacebookField, number>>, PostingFailure>> {
    const ask = async (names: readonly FacebookField[]) =>
      parse(
        await get(to, externalId, { fields: names.map((name) => FACEBOOK_FIELDS[name]).join() }),
        facebookPost,
      );
    const countsOf = (post: z.infer<typeof facebookPost>): Record<FacebookField, number> => ({
      reactions: whole(post.reactions?.summary.total_count),
      comments: whole(post.comments?.summary.total_count),
      shares: whole(post.shares?.count),
    });
    const names = ['reactions', 'comments', 'shares'] as const;
    const all = await ask(names);
    if (all.ok) return ok(countsOf(all.value));
    if (!withheld(all.error)) return all;
    const found: Partial<Record<FacebookField, number>> = {};
    for (const name of names) {
      const one = await ask([name]);
      if (one.ok) found[name] = countsOf(one.value)[name];
      else if (!withheld(one.error)) return one;
    }
    return Object.keys(found).length === 0 ? all : ok(found);
  }

  async function facebook(
    to: PostTarget,
    externalId: string,
  ): Promise<Result<PostNumbers, PostingFailure>> {
    const counts = await facebookCounts(to, externalId);
    if (!counts.ok && !withheld(counts.error)) return counts;
    const reached = parse(
      await get(to, `${externalId}/insights`, { metric: FACEBOOK_REACH }),
      insightsBody,
    );
    if (!reached.ok && (!counts.ok || !withheld(reached.error))) return reached;
    const reach = reached.ok ? facebookReach(reached.value) : null;
    // Nothing to report yet; a later read may have it.
    if (reached.ok && reach === null) return err(failure('retry', 'unreachable'));
    const { reactions, comments, shares } = counts.ok ? counts.value : {};
    return ok({
      reach,
      // Without one of the three the sum would read as fewer people than there were.
      engagements:
        reactions === undefined || comments === undefined || shares === undefined
          ? null
          : reactions + comments + shares,
      // Facebook reports no saves for a post.
      saves: 0,
      shares: shares ?? null,
    });
  }

  return {
    async read(to, post) {
      // A Reel's id is a video's, whose numbers come from another endpoint (not read yet).
      if (to.channel === 'facebook' && post.kind === 'reel') {
        return err(failure('stop', 'not_configured'));
      }
      return to.channel === 'instagram'
        ? instagram(to, post.externalId)
        : facebook(to, post.externalId);
    },
  };
}
