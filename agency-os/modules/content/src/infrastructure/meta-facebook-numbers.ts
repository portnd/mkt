import type { Result } from '@agency-os/kernel';
import { z } from 'zod';
import type { ManyNumbers } from '../application/channel-ports.js';
import type { PostTarget } from '../application/publishing-ports.js';
import type { PostNumbers } from '../domain/post-insights.js';
import type { PostingFailure } from '../domain/publishing.js';
import {
  FACEBOOK_FIELDS,
  FACEBOOK_REACH,
  facebookPost,
  insightsBody,
  valuesOf,
  whole,
  withheld,
} from './meta-insights.js';

const FIELDS = { ...FACEBOOK_FIELDS, reach: `insights.metric(${FACEBOOK_REACH})` } as const;
type Field = keyof typeof FIELDS;
type Counts = Partial<Record<Field, number | null>>;

/** Posts per call. Meta refuses an answer it finds too large, and each post brings four numbers. */
const PAGE = 25;
/** A year of posting more than once a day. */
const MAX_PAGES = 20;

const page = z.object({
  data: z.array(
    facebookPost.extend({
      id: z.string(),
      insights: insightsBody.optional(),
    }),
  ),
  paging: z
    .object({
      cursors: z.object({ after: z.string().optional() }).optional(),
      next: z.string().optional(),
    })
    .optional(),
});
type Page = z.infer<typeof page>;
type Row = Page['data'][number];

const READ: Readonly<Record<Field, (row: Row) => number | null>> = {
  reactions: (row) => whole(row.reactions?.summary.total_count),
  comments: (row) => whole(row.comments?.summary.total_count),
  // Meta leaves the field out of a post nobody shared.
  shares: (row) => whole(row.shares?.count),
  // No row means no number yet, which is not 0.
  reach: (row) => {
    const value = row.insights && valuesOf(row.insights).get(FACEBOOK_REACH);
    return value === undefined ? null : whole(value);
  },
};

function numbersOf({ reactions, comments, shares, reach }: Counts): PostNumbers {
  const known = typeof reactions === 'number' && typeof comments === 'number';
  return {
    reach: reach ?? null,
    // Without one of the three the sum would read as fewer people than there were.
    engagements: known && typeof shares === 'number' ? reactions + comments + shares : null,
    // Facebook reports no saves for a post.
    saves: 0,
    shares: shares ?? null,
  };
}

export type GraphGet = <T>(
  to: PostTarget,
  path: string,
  query: Readonly<Record<string, string>>,
  schema: z.ZodType<T>,
) => Promise<Result<T, PostingFailure>>;

/**
 * Reads the numbers of a Page's posts from its list of posts, 25 to a call. Asking post by post
 * took up to five calls each, and Meta stopped the reading (ADR 0081).
 */
export function createFacebookNumbers(get: GraphGet) {
  return async (
    to: PostTarget,
    externalIds: readonly string[],
    since: Date,
  ): Promise<ManyNumbers> => {
    const missing = new Set(externalIds);
    const found = new Map<string, PostNumbers>();
    let allowed = Object.keys(FIELDS) as Field[];
    let after: string | undefined;

    const ask = (names: readonly Field[]) =>
      get(
        to,
        `${to.externalId}/published_posts`,
        {
          fields: ['id', ...names.map((name) => FIELDS[name])].join(),
          since: String(Math.floor(since.getTime() / 1000)),
          limit: String(PAGE),
          ...(after !== undefined && { after }),
        },
        page,
      );

    for (let asked = 0; asked < MAX_PAGES && missing.size > 0; asked += 1) {
      const counts = new Map<string, Counts>();
      const keep = (body: Page, names: readonly Field[]) => {
        for (const row of body.data) {
          const read = names.map((name) => [name, READ[name](row)] as const);
          counts.set(row.id, { ...counts.get(row.id), ...Object.fromEntries(read) });
        }
      };
      const all = await ask(allowed);
      let body: Page | undefined;
      if (all.ok) {
        body = all.value;
        keep(body, allowed);
      } else {
        if (!withheld(all.error)) return { found, stopped: all.error };
        // One number the token may not read spoils the whole call: each is asked alone once, and
        // the refused ones are left out of the pages that follow.
        const answered: Field[] = [];
        for (const name of allowed) {
          const one = await ask([name]);
          if (one.ok) {
            body = one.value;
            keep(body, [name]);
            answered.push(name);
          } else if (!withheld(one.error)) {
            return { found, stopped: one.error };
          }
        }
        if (body === undefined) return { found, stopped: all.error };
        allowed = answered;
      }
      for (const [id, read] of counts) {
        if (missing.delete(id)) found.set(id, numbersOf(read));
      }
      after = body.paging?.next === undefined ? undefined : body.paging.cursors?.after;
      if (after === undefined) break;
    }
    return { found, stopped: null };
  };
}
