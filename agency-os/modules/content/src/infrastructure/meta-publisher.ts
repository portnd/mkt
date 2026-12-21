import { Secret } from '@agency-os/config';
import { AppError, err, ok, type Result } from '@agency-os/kernel';
import { z } from 'zod';
import type { AssetRef } from '../application/media-ports.js';
import type {
  ChannelDirectory,
  ChannelPublisher,
  PostTarget,
  ReachablePage,
} from '../application/publishing-ports.js';
import type { MediaAsset } from '../domain/media.js';
import type { PostingFailure, PostPlan } from '../domain/publishing.js';
import {
  bearer,
  failure,
  GRAPH,
  graphClient,
  noAnswer,
  PUBLISHING_GRAPH_VERSION,
  type Answer,
  type Phase,
} from './meta-graph.js';

export { PUBLISHING_GRAPH_VERSION } from './meta-graph.js';

const UPLOAD = 'https://rupload.facebook.com';
const MAX_PAGE_LISTS = 5;

const idBody = z.object({ id: z.string().regex(/^[0-9_]{1,200}$/) });
const pagesBody = z.object({
  data: z.array(
    z.object({
      id: z.string().regex(/^[0-9]{1,40}$/),
      name: z.string().trim().min(1),
      access_token: z.string().min(1).optional(),
      instagram_business_account: z
        .object({ id: z.string().regex(/^[0-9]{1,40}$/), username: z.string().min(1).optional() })
        .optional(),
    }),
  ),
  paging: z
    .object({ next: z.string().optional(), cursors: z.object({ after: z.string() }).optional() })
    .optional(),
});

/**
 * The Pages a token reaches, through `/me/accounts`: the documented way to a Page's own token.
 * Pages the token cannot act for come without one and are left out.
 */
export function createMetaChannelDirectory(
  options: { readonly fetch?: typeof fetch | undefined } = {},
): ChannelDirectory {
  const call = graphClient(options);
  return {
    async pages(token) {
      const found: ReachablePage[] = [];
      let after: string | undefined;
      for (let list = 0; list < MAX_PAGE_LISTS; list += 1) {
        const url = new URL(`${GRAPH}/${PUBLISHING_GRAPH_VERSION}/me/accounts`);
        url.searchParams.set(
          'fields',
          'id,name,access_token,instagram_business_account{id,username}',
        );
        url.searchParams.set('limit', '100');
        if (after !== undefined) url.searchParams.set('after', after);
        const answer = await call(
          url.href,
          { headers: bearer(token), timeoutMs: 15_000 },
          'before',
        );
        if (!answer.ok) {
          const { error } = answer.error;
          return err(
            error === 'unreachable' || error === 'rate_limited'
              ? new AppError('DEPENDENCY_UNAVAILABLE', 'Meta did not answer; try again later')
              : new AppError('CONFLICT', 'Meta refused the token', { details: { reason: error } }),
          );
        }
        const body = pagesBody.safeParse(answer.value);
        if (!body.success) {
          return err(new AppError('DEPENDENCY_UNAVAILABLE', 'Meta answered in an unknown shape'));
        }
        for (const page of body.data.data) {
          if (page.access_token === undefined) continue;
          const instagram = page.instagram_business_account;
          found.push({
            id: page.id,
            name: page.name.slice(0, 200),
            token: new Secret(page.access_token),
            instagram:
              instagram === undefined
                ? null
                : { id: instagram.id, name: instagram.username ?? instagram.id },
          });
        }
        after = body.data.paging?.next === undefined ? undefined : body.data.paging.cursors?.after;
        if (after === undefined) break;
      }
      return ok(found);
    },
  };
}

const containerBody = z.object({ status_code: z.string() });
const reelStartBody = z.object({ video_id: z.string().regex(/^[0-9]{1,40}$/) });
const successBody = z.object({ success: z.literal(true) });
const videoStatusBody = z.object({ status: z.object({ video_status: z.string() }) });
const permalinkBody = z.object({ permalink: z.string() });
const permalinkUrlBody = z.object({ permalink_url: z.string() });

const VIDEO_FAILED = new Set(['error', 'upload_failed', 'expired']);

const httpsLink = (value: string): string | undefined =>
  /^https:\/\/(www\.)?(instagram|facebook)\.com\//.test(value) ? value : undefined;

/** Facebook Page posts and Reels, and Instagram photos, carousels and Reels (ADR 0053 §4). */
export function createMetaPublisher(deps: {
  readonly fetch?: typeof fetch | undefined;
  /** The bytes of a library file. */
  readonly blob: (ref: AssetRef) => Promise<Blob | undefined>;
  /** A public https address Meta can fetch the image from; undefined when none is configured. */
  readonly publicLink: (ref: AssetRef) => string | undefined;
}): ChannelPublisher {
  const call = graphClient(deps);
  const graph = (path: string) => `${GRAPH}/${PUBLISHING_GRAPH_VERSION}/${path}`;
  const refOf = (asset: MediaAsset): AssetRef => ({
    tenantId: asset.tenantId,
    brandId: asset.brandId,
    assetId: asset.id,
  });

  const post = (
    to: PostTarget,
    path: string,
    fields: Readonly<Record<string, string>>,
    phase: Phase = 'before',
  ) =>
    call(
      graph(path),
      { method: 'POST', headers: bearer(to.token), body: new URLSearchParams(fields) },
      phase,
    );
  const get = (to: PostTarget, id: string, fields: string) =>
    call(graph(`${id}?fields=${fields}`), { headers: bearer(to.token) }, 'before');

  /** A 2xx answer in a shape we do not know is no answer. */
  function read<T>(answer: Answer, schema: z.ZodType<T>, phase: Phase = 'before') {
    if (!answer.ok) return answer;
    const parsed = schema.safeParse(answer.value);
    return parsed.success ? ok(parsed.data) : err(noAnswer(phase));
  }

  async function uploadVideo(
    to: PostTarget,
    url: string,
    asset: MediaAsset,
  ): Promise<Result<undefined, PostingFailure>> {
    const file = await deps.blob(refOf(asset));
    if (file === undefined) return err(failure('stop', 'file_missing'));
    const sent = await call(
      url,
      {
        method: 'POST',
        headers: {
          authorization: `OAuth ${to.token.reveal()}`,
          offset: '0',
          file_size: String(file.size),
        },
        body: file,
        timeoutMs: 600_000,
      },
      'before',
    );
    return sent.ok ? ok(undefined) : sent;
  }

  async function instagramContainer(
    to: PostTarget,
    fields: Readonly<Record<string, string>>,
  ): Promise<Result<string, PostingFailure>> {
    const made = read(await post(to, `${to.externalId}/media`, fields), idBody);
    return made.ok ? ok(made.value.id) : made;
  }

  async function prepareInstagram(
    to: PostTarget,
    plan: PostPlan,
  ): Promise<Result<string[], PostingFailure>> {
    const shared = {
      caption: plan.text,
      ...(plan.aiGenerated && { is_ai_generated: 'true' }),
    };
    const [first] = plan.assets;
    if (plan.kind === 'reel' && first !== undefined) {
      const container = await instagramContainer(to, {
        media_type: 'REELS',
        upload_type: 'resumable',
        ...shared,
      });
      if (!container.ok) return container;
      const url = `${UPLOAD}/ig-api-upload/${PUBLISHING_GRAPH_VERSION}/${container.value}`;
      const sent = await uploadVideo(to, url, first);
      return sent.ok ? ok([container.value]) : sent;
    }
    const single = plan.assets.length === 1;
    const made: string[] = [];
    for (const asset of plan.assets) {
      const link = deps.publicLink(refOf(asset));
      if (link === undefined) return err(failure('retry', 'not_configured'));
      const container = await instagramContainer(to, {
        image_url: link,
        ...(asset.altText !== null && { alt_text: asset.altText }),
        ...(single ? shared : { is_carousel_item: 'true' }),
      });
      if (!container.ok) return container;
      made.push(container.value);
    }
    if (single) return ok(made);
    const parent = await instagramContainer(to, {
      media_type: 'CAROUSEL',
      children: made.join(','),
      ...shared,
    });
    return parent.ok ? ok([parent.value]) : parent;
  }

  async function prepareFacebook(
    to: PostTarget,
    plan: PostPlan,
  ): Promise<Result<string[], PostingFailure>> {
    const [first] = plan.assets;
    if (plan.kind === 'reel' && first !== undefined) {
      const started = read(
        await post(to, `${to.externalId}/video_reels`, { upload_phase: 'start' }),
        reelStartBody,
      );
      if (!started.ok) return started;
      const { video_id: video } = started.value;
      const sent = await uploadVideo(to, `${UPLOAD}/video-upload/${video}`, first);
      return sent.ok ? ok([video]) : sent;
    }
    const photos: string[] = [];
    for (const asset of plan.assets) {
      const file = await deps.blob(refOf(asset));
      if (file === undefined) return err(failure('stop', 'file_missing'));
      const form = new FormData();
      form.set('published', 'false');
      const name = asset.mimeType === 'image/png' ? 'photo.png' : 'photo.jpg';
      form.set('source', new File([file], name, { type: asset.mimeType }));
      const answer = await call(
        graph(`${to.externalId}/photos`),
        { method: 'POST', headers: bearer(to.token), body: form, timeoutMs: 120_000 },
        'before',
      );
      const photo = read(answer, idBody);
      if (!photo.ok) return photo;
      photos.push(photo.value.id);
    }
    return ok(photos);
  }

  return {
    async prepare(to, plan) {
      const made = await (to.channel === 'instagram'
        ? prepareInstagram(to, plan)
        : prepareFacebook(to, plan));
      return made.ok ? ok({ kind: plan.kind, ids: made.value }) : made;
    },

    async isReady(to, prepared) {
      const [id] = prepared.ids;
      if (id === undefined || (to.channel === 'facebook' && prepared.kind !== 'reel')) {
        return ok(true);
      }
      if (to.channel === 'facebook') {
        const video = read(await get(to, id, 'status'), videoStatusBody);
        if (!video.ok) return video;
        return VIDEO_FAILED.has(video.value.status.video_status)
          ? err(failure('stop', 'processing_failed'))
          : ok(true);
      }
      const container = read(await get(to, id, 'status_code'), containerBody);
      if (!container.ok) return container;
      switch (container.value.status_code) {
        case 'FINISHED':
          return ok(true);
        case 'IN_PROGRESS':
          return ok(false);
        case 'PUBLISHED':
          return err(failure('unknown', 'possible_duplicate'));
        case 'EXPIRED':
          return err(failure('retry', 'unreachable'));
        default:
          return err(failure('stop', 'processing_failed'));
      }
    },

    async send(to, plan, prepared) {
      const [id = ''] = prepared.ids;
      if (to.channel === 'instagram') {
        const path = `${to.externalId}/media_publish`;
        const out = read(
          await post(to, path, { creation_id: id }, 'publishing'),
          idBody,
          'publishing',
        );
        return out.ok ? ok(out.value.id) : out;
      }
      if (prepared.kind === 'reel') {
        const fields = {
          upload_phase: 'finish',
          video_id: id,
          video_state: 'PUBLISHED',
          description: plan.text,
          ...(plan.aiGenerated && { is_ai_generated: 'true' }),
        };
        const path = `${to.externalId}/video_reels`;
        const out = read(await post(to, path, fields, 'publishing'), successBody, 'publishing');
        return out.ok ? ok(id) : out;
      }
      const attached = Object.fromEntries(
        prepared.ids.map((photo, index) => [
          `attached_media[${String(index)}]`,
          JSON.stringify({ media_fbid: photo }),
        ]),
      );
      const fields = { message: plan.text, ...attached };
      const out = read(
        await post(to, `${to.externalId}/feed`, fields, 'publishing'),
        idBody,
        'publishing',
      );
      return out.ok ? ok(out.value.id) : out;
    },

    async link(to, plan, externalId) {
      if (to.channel === 'instagram') {
        const media = read(await get(to, externalId, 'permalink'), permalinkBody);
        const link = media.ok ? httpsLink(media.value.permalink) : undefined;
        return link === undefined ? err('no_link') : ok(link);
      }
      if (plan.kind === 'reel') {
        const video = read(await get(to, externalId, 'status'), videoStatusBody);
        return video.ok && VIDEO_FAILED.has(video.value.status.video_status)
          ? err('processing_failed')
          : ok(`https://www.facebook.com/reel/${externalId}`);
      }
      const page = read(await get(to, externalId, 'permalink_url'), permalinkUrlBody);
      const link = page.ok ? httpsLink(page.value.permalink_url) : undefined;
      // Meta documents this address for every Page post.
      return ok(link ?? `https://www.facebook.com/${externalId}`);
    },
  };
}
