import { err, ok, type Result } from '@agency-os/kernel';
import { z } from 'zod';
import type { PostInsightsReader, PostTarget } from '../application/publishing-ports.js';
import type { PlatformMetrics } from '../domain/post-insights.js';
import type { PostingFailure } from '../domain/publishing.js';
import {
  bearer,
  failure,
  GRAPH,
  graphClient,
  noAnswer,
  PUBLISHING_GRAPH_VERSION,
  type Answer,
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
const insightsBody = z.object({ data: z.array(insightRow) });

const facebookPost = z.object({
  reactions: z.object({ summary: z.object({ total_count: z.number() }) }).optional(),
  comments: z.object({ summary: z.object({ total_count: z.number() }) }).optional(),
  shares: z.object({ count: z.number() }).optional(),
});

/** The numbers of an insights answer by metric name; a metric Meta left out is absent. */
function valuesOf(body: z.infer<typeof insightsBody>): ReadonlyMap<string, number> {
  const found = new Map<string, number>();
  for (const row of body.data) {
    const value = row.total_value?.value ?? row.values?.[0]?.value;
    if (value !== undefined) found.set(row.name, value);
  }
  return found;
}

const whole = (value: number | undefined): number =>
  value === undefined || !Number.isFinite(value) ? 0 : Math.max(0, Math.round(value));

/** Reads the numbers Facebook and Instagram report for a post that is out (ADR 0075). */
export function createMetaInsightsReader(
  options: { readonly fetch?: typeof fetch | undefined } = {},
): PostInsightsReader {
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
  ): Promise<Result<PlatformMetrics, PostingFailure>> {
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

  async function facebook(
    to: PostTarget,
    externalId: string,
  ): Promise<Result<PlatformMetrics, PostingFailure>> {
    const post = parse(
      await get(to, externalId, {
        fields:
          'reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares',
      }),
      facebookPost,
    );
    if (!post.ok) return post;
    const reached = parse(
      await get(to, `${externalId}/insights`, { metric: 'post_total_media_view_unique' }),
      insightsBody,
    );
    if (!reached.ok) return reached;
    const reach = valuesOf(reached.value).get('post_total_media_view_unique');
    if (reach === undefined) return err(failure('retry', 'unreachable'));
    const reactions = whole(post.value.reactions?.summary.total_count);
    const comments = whole(post.value.comments?.summary.total_count);
    const shares = whole(post.value.shares?.count);
    // Facebook reports no saves for a post.
    return ok({
      reach: whole(reach),
      engagements: reactions + comments + shares,
      saves: 0,
      shares,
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
