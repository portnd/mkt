import { err, ok, type Clock, type Result } from '@agency-os/kernel';
import { z } from 'zod';
import type { InstagramPostFinder } from '../application/instagram-post-ports.js';
import {
  instagramCode,
  MAX_CAPTION_CHARS,
  MAX_POST_PICTURES,
  notPostedBefore,
  type InstagramPost,
  type InstagramPostKind,
  type PostPicture,
} from '../domain/instagram-post.js';
import type { PostingFailure } from '../domain/publishing.js';
import {
  bearer,
  GRAPH,
  graphClient,
  noAnswer,
  PUBLISHING_GRAPH_VERSION,
  type GraphOptions,
} from './meta-graph.js';

/** Posts asked for at once, with every slide's address. Tried on 2027-01-02: 50 took 2 seconds. */
const PAGE = 50;
/** Pages looked through at most: 500 posts of one account. */
export const MAX_PAGES = 10;

const picture = z.object({
  media_type: z.string().optional(),
  media_url: z.string().optional(),
  thumbnail_url: z.string().optional(),
});
const media = picture.extend({
  caption: z.string().optional(),
  permalink: z.string().optional(),
  media_product_type: z.string().optional(),
  like_count: z.number().optional(),
  comments_count: z.number().optional(),
  timestamp: z.string(),
  children: z.object({ data: z.array(picture) }).optional(),
});
type Media = z.infer<typeof media>;
const answer = z.object({
  business_discovery: z.object({
    media: z
      .object({
        data: z.array(media),
        paging: z
          .object({ cursors: z.object({ after: z.string().optional() }).optional() })
          .optional(),
      })
      .optional(),
  }),
});

const SLIDE = 'media_type,media_url,thumbnail_url';
const FIELDS = `caption,permalink,media_product_type,like_count,comments_count,timestamp,${SLIDE},children{${SLIDE}}`;
/** A cursor goes into the field list itself, so nothing but its own letters may be in it. */
const CURSOR = /^[A-Za-z0-9_=-]{1,500}$/;

/** Meta writes `+0000`; undefined when unreadable. */
function instant(value: string): Date | undefined {
  const at = new Date(value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(at.getTime()) ? undefined : at;
}

function pictureOf(item: z.infer<typeof picture>): PostPicture[] {
  const video = item.media_type === 'VIDEO';
  const url = video ? item.thumbnail_url : item.media_url;
  return url?.startsWith('https://') === true && url.length <= 4_096
    ? [{ url, of: video ? 'video' : 'image' }]
    : [];
}

function kindOf(item: Media): InstagramPostKind {
  if (item.media_product_type === 'REELS') return 'reel';
  if (item.media_type === 'CAROUSEL_ALBUM') return 'carousel';
  return item.media_type === 'VIDEO' ? 'video' : 'image';
}

const count = (value: number | undefined): number | null =>
  value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : null;

function toPost(item: Media, permalink: string, postedAt: Date): InstagramPost {
  const caption = Array.from(item.caption ?? '')
    .slice(0, MAX_CAPTION_CHARS)
    .join('')
    // PostgreSQL stores no NUL in jsonb.
    .replaceAll('\u0000', '')
    .trim();
  const slides = item.children?.data ?? [];
  return {
    permalink,
    kind: kindOf(item),
    caption: caption === '' ? null : caption,
    likes: count(item.like_count),
    comments: count(item.comments_count),
    postedAt,
    pictures: (slides.length > 0 ? slides : [item]).flatMap(pictureOf).slice(0, MAX_POST_PICTURES),
  };
}

/**
 * Finds a public post with Meta's Business Discovery API (ADR 0084): it lists the posts of a
 * business or creator account by the account's name, newest first. There is no lookup by address,
 * so the post is matched by its code. Nothing here can post or change anything.
 */
export function createMetaInstagramPostFinder(
  options: GraphOptions & { readonly clock: Clock },
): InstagramPostFinder {
  const call = graphClient(options);
  return {
    async find(target, wanted): Promise<Result<InstagramPost | undefined, PostingFailure>> {
      const oldest = notPostedBefore(wanted.shortcode, options.clock.now());
      let after: string | undefined;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const from = after === undefined ? '' : `.after(${after})`;
        const url = new URL(`${GRAPH}/${PUBLISHING_GRAPH_VERSION}/${target.externalId}`);
        url.searchParams.set(
          'fields',
          `business_discovery.username(${wanted.account}){media.limit(${String(PAGE)})${from}{${FIELDS}}}`,
        );
        const reply = await call(
          url.href,
          { headers: bearer(target.token), timeoutMs: 20_000 },
          'before',
        );
        if (!reply.ok) return reply;
        const parsed = answer.safeParse(reply.value);
        if (!parsed.success) return err(noAnswer('before'));
        const posts = parsed.data.business_discovery.media;
        for (const item of posts?.data ?? []) {
          const permalink = item.permalink ?? '';
          const postedAt = instant(item.timestamp);
          if (instagramCode(permalink)?.shortcode === wanted.shortcode && postedAt !== undefined) {
            return ok(toPost(item, permalink, postedAt));
          }
        }
        const last = posts?.data.at(-1);
        const lastAt = last === undefined ? undefined : instant(last.timestamp);
        const past = oldest !== undefined && lastAt !== undefined && lastAt < oldest;
        const next = posts?.paging?.cursors?.after;
        if (last === undefined || past || next === undefined || !CURSOR.test(next)) break;
        after = next;
      }
      return ok(undefined);
    },
  };
}
