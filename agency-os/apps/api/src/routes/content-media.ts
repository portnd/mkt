import {
  MAX_ALT_TEXT_CHARS,
  MAX_ITEM_MEDIA,
  MAX_MEDIA_LIST_LIMIT,
  MAX_REVIEW_FIX_CHARS,
  MAX_REVIEW_FIXES,
  MAX_REVIEW_NOTE_CHARS,
  MAX_RIGHTS_NOTE_CHARS,
  MAX_SCORE,
  MAX_URL_LENGTH,
  MEDIA_ORIGINS,
  MEDIA_REVIEW_STATUSES,
  MEDIA_REVIEWERS,
  MEDIA_SOUNDS,
  MEDIA_SOURCES,
  MEDIA_USES,
} from '@agency-os/content';
import { AppError } from '@agency-os/kernel';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { access, HELPER, requireContentScope, requireTenantScope } from '../http/access.js';
import { UPLOAD_PATH } from '../http/upload-path.js';
import { attachment } from '../http/attachment.js';
import { parseByteRange } from '../http/byte-range.js';
import { decodeIdCursor, encodeIdCursor } from '../http/cursor.js';
import type { ContentMediaPort } from '../ports.js';

const brandParams = z.object({ tenantId: z.uuid(), brandId: z.uuid() });
const assetParams = brandParams.extend({ assetId: z.uuid() });
const itemParams = brandParams.extend({ itemId: z.uuid() });

/** Bytes of files one person may open a minute: pictures on a page, and the ranges a player asks. */
const FILE_READS_PER_MINUTE = 1_500;

export const assetView = z.object({
  id: z.uuid(),
  brandId: z.uuid(),
  kind: z.enum(['image', 'video']),
  use: z
    .enum(MEDIA_USES)
    .describe('A video is a clip, a tall image a story, any other for the feed'),
  mimeType: z.enum(['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime']),
  byteSize: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
  durationMs: z.number().int().optional(),
  hasSound: z.boolean().optional(),
  source: z.enum(MEDIA_SOURCES),
  origin: z.enum(MEDIA_ORIGINS),
  altText: z.string().optional(),
  rightsNote: z.string().optional(),
  createdBy: z.object({ type: z.enum(['user', 'agent', 'system']), id: z.string() }),
  createdAt: z.iso.datetime(),
});
const assetList = z.object({ items: z.array(assetView) });

const origin = z.enum(MEDIA_ORIGINS);
const altText = z.string().max(MAX_ALT_TEXT_CHARS).nullable().optional();
const rightsNote = z.string().max(MAX_RIGHTS_NOTE_CHARS).nullable().optional();

const score = z.number().int().min(1).max(MAX_SCORE);
const scores = z.strictObject({
  idea: score,
  composition: score,
  typography: score,
  colour: score,
  finish: score,
  brand_fit: score,
  pacing: score.optional(),
});
const remarks = {
  sound: z.enum(MEDIA_SOUNDS),
  fixes: z.array(z.string().min(1).max(MAX_REVIEW_FIX_CHARS)).max(MAX_REVIEW_FIXES),
  note: z.string().max(MAX_REVIEW_NOTE_CHARS).nullable().optional(),
};
const reviewBody = z.discriminatedUnion('reviewer', [
  z.strictObject({ reviewer: z.literal('agent'), scores, ...remarks }),
  z.strictObject({ reviewer: z.literal('person'), ...remarks }),
]);
const reviewState = z.object({
  status: z.enum(MEDIA_REVIEW_STATUSES),
  hasSound: z.boolean(),
  latest: z
    .object({
      id: z.uuid(),
      assetIds: z.array(z.uuid()),
      reviewer: z.enum(MEDIA_REVIEWERS),
      scores: scores.partial().optional(),
      sound: z.enum(MEDIA_SOUNDS),
      passed: z.boolean(),
      fixes: z.array(z.string()),
      note: z.string().optional(),
      createdAt: z.iso.datetime(),
    })
    .optional(),
});

const ORIGIN_NOTE =
  '`origin` says what the file shows: `real` (photographed or filmed), `design` (layout or ' +
  'graphics) or `ai_generated` (labelled as such when posted; never an invented customer, D16).';

/**
 * The media library (ADR 0053): files of a brand and the files of its content items. They change
 * only while the item's words may change, so an approval covers the exact files that go out.
 */
export const contentMediaRoutes: FastifyPluginCallbackZod<{ media: ContentMediaPort }> = (
  app,
  options,
  done,
) => {
  const media = options.media;
  const base = '/v1/tenants/:tenantId/brands/:brandId/content';
  const unwrap = <T>(result: { ok: true; value: T } | { ok: false; error: Error }): T => {
    if (!result.ok) throw result.error;
    return result.value;
  };

  app.get(
    `${base}/media`,
    {
      config: { access: access.tenant('content.draft.read') },
      schema: {
        summary: "A brand's media files, newest first",
        tags: ['content'],
        params: brandParams,
        querystring: z.object({
          limit: z.coerce.number().int().min(1).max(MAX_MEDIA_LIST_LIMIT).default(50),
          cursor: z.string().max(256).optional(),
        }),
        response: { 200: assetList.extend({ nextCursor: z.string().optional() }) },
      },
    },
    async (request) => {
      const { cursor, limit } = request.query;
      const page = unwrap(
        await media.listAssets(requireTenantScope(request.principal), request.params.brandId, {
          limit,
          before: cursor === undefined ? undefined : unwrap(decodeIdCursor(cursor)),
        }),
      );
      return {
        items: page.items,
        ...(page.nextBefore !== undefined && { nextCursor: encodeIdCursor(page.nextBefore) }),
      };
    },
  );

  // Uploads live in their own scope: the body is streamed to the library, which stops at its own
  // size limit, and never held in memory. Any other content type is refused.
  const uploads: FastifyPluginCallbackZod = (upload, _options, registered) => {
    upload.removeAllContentTypeParsers();
    upload.addContentTypeParser('application/octet-stream', (_request, payload, parsed) => {
      parsed(null, payload);
    });
    upload.post(
      `${base}/media/files`,
      {
        config: { access: access.tenant('content.write') },
        schema: {
          summary: 'Upload a file to the media library',
          description:
            'The body is the file itself (`application/octet-stream`): JPEG or PNG up to 8 MB, MP4 ' +
            'or MOV up to 200 MB. Type, size and length are read from the bytes. Sending the same ' +
            `bytes again returns the stored file. 409 when the workspace is full. ${ORIGIN_NOTE}`,
          tags: ['content'],
          consumes: ['application/octet-stream'],
          params: brandParams,
          querystring: z.object({ origin }),
          response: { 201: assetView },
        },
      },
      async (request, reply) => {
        const asset = unwrap(
          await media.addAsset(requireTenantScope(request.principal), request.params.brandId, {
            origin: request.query.origin,
            // Undefined when the request has no body at all: an empty file, refused by the library.
            body: (request.body as Readable | undefined) ?? Readable.from([]),
          }),
        );
        return reply.code(201).send(asset);
      },
    );
    upload.put(
      `${UPLOAD_PATH}/:ticket`,
      {
        config: { access: access.public() },
        schema: {
          // The signed ticket is the authorization: one file, one brand, a quarter of an hour.
          hide: true,
          params: z.object({ ticket: z.string().regex(/^[A-Za-z0-9_-]{100,200}$/) }),
          response: {
            201: assetView.pick({
              id: true,
              kind: true,
              use: true,
              width: true,
              height: true,
              durationMs: true,
              hasSound: true,
            }),
          },
        },
      },
      async (request, reply) => {
        const stored = await media.acceptUpload(
          request.params.ticket,
          (request.body as Readable | undefined) ?? Readable.from([]),
        );
        if (stored === undefined) throw new AppError('NOT_FOUND', 'No such upload');
        return reply.code(201).send(unwrap(stored));
      },
    );
    registered();
  };
  void app.register(uploads);

  app.post(
    `${base}/media/uploads`,
    {
      config: { access: access.tenant('content.write', HELPER) },
      schema: {
        summary: 'Get an address that takes one file',
        description:
          'For a client that cannot send its token with the bytes, such as a chat. The address ' +
          'takes a `PUT` of exactly the file with this SHA-256 (`application/octet-stream`) for ' +
          `15 minutes and stores it as an upload by the caller. ${ORIGIN_NOTE}`,
        tags: ['content'],
        params: brandParams,
        body: z.strictObject({ sha256: z.string().regex(/^[0-9a-f]{64}$/), origin }),
        response: { 201: z.object({ uploadUrl: z.string(), expiresAt: z.iso.datetime() }) },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(
          unwrap(
            await media.createUpload(
              requireTenantScope(request.principal),
              request.params.brandId,
              request.body,
            ),
          ),
        ),
  );

  app.get(
    `${base}/items/:itemId/media/archive`,
    {
      config: { access: access.tenant('content.read') },
      schema: {
        summary: "An approved item's files and caption in one ZIP",
        description:
          'Named by use (`clip-1.mp4`, `feed-1.jpg`, `story-1.jpg`, `caption.txt`). 409 ' +
          '`not_ready` before the item is approved, `no_media` without files.',
        tags: ['content'],
        params: itemParams,
        response: { 200: z.unknown() },
      },
    },
    async (request, reply) => {
      const archive = unwrap(
        await media.openArchive(
          requireContentScope(request.principal),
          request.params.brandId,
          request.params.itemId,
        ),
      );
      return reply
        .type('application/zip')
        .header('content-length', archive.byteSize)
        .header('content-disposition', attachment(`${archive.title}.zip`))
        .header('cache-control', 'private, no-store')
        .send(Readable.from(archive.body));
    },
  );

  app.post(
    `${base}/media/imports`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: 'Copy a Canva export into the media library',
        description:
          'Fetches the export link and stores the bytes, because the link expires after a day. ' +
          `Only Canva's own export host is accepted. ${ORIGIN_NOTE}`,
        tags: ['content'],
        params: brandParams,
        body: z.strictObject({
          url: z.url({ protocol: /^https$/ }).max(MAX_URL_LENGTH * 2),
          origin,
          altText,
          rightsNote,
        }),
        response: { 201: assetView },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(
          unwrap(
            await media.importAsset(
              requireTenantScope(request.principal),
              request.params.brandId,
              request.body,
            ),
          ),
        ),
  );

  app.get(
    `${base}/media/:assetId`,
    {
      config: { access: access.tenant('content.read') },
      schema: {
        summary: 'One media file, described',
        description: 'Client roles get only files of items they may see (404 otherwise).',
        tags: ['content'],
        params: assetParams,
        response: { 200: assetView },
      },
    },
    async (request) =>
      unwrap(
        await media.getAsset(
          requireContentScope(request.principal),
          request.params.brandId,
          request.params.assetId,
        ),
      ),
  );

  app.patch(
    `${base}/media/:assetId`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: "Change a file's alt text, rights note or origin",
        description:
          'Fields left out stay; null clears. 409 for the alt text and the origin once an item in ' +
          `review or later uses the file. ${ORIGIN_NOTE}`,
        tags: ['content'],
        params: assetParams,
        body: z.strictObject({ origin: origin.optional(), altText, rightsNote }),
        response: { 200: assetView },
      },
    },
    async (request) =>
      unwrap(
        await media.describeAsset(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.assetId,
          request.body,
        ),
      ),
  );

  app.get(
    `${base}/media/:assetId/content`,
    {
      config: {
        access: access.tenant('content.read'),
        // One page of finished work shows dozens of files, so they have a budget of their own.
        rateLimit: { max: FILE_READS_PER_MINUTE, timeWindow: 60_000 },
      },
      schema: {
        summary: 'The bytes of a media file',
        description: 'Supports one `Range`, which video players need.',
        tags: ['content'],
        params: assetParams,
        response: { 200: z.unknown(), 206: z.unknown(), 416: z.unknown() },
      },
    },
    async (request, reply) => {
      const scope = requireContentScope(request.principal);
      const { brandId, assetId } = request.params;
      const asset = unwrap(await media.getAsset(scope, brandId, assetId));
      const range = parseByteRange(request.headers.range, asset.byteSize);
      void reply.header('accept-ranges', 'bytes');
      if (range.kind === 'unsatisfiable') {
        return reply
          .code(416)
          .header('content-range', `bytes */${String(asset.byteSize)}`)
          .send();
      }
      const part = range.kind === 'part' ? { start: range.start, end: range.end } : undefined;
      const body = unwrap(await media.openAsset(scope, brandId, assetId, part));
      if (part !== undefined) {
        void reply
          .code(206)
          .header(
            'content-range',
            `bytes ${String(part.start)}-${String(part.end)}/${String(asset.byteSize)}`,
          );
      }
      const length = part === undefined ? asset.byteSize : part.end - part.start + 1;
      return (
        reply
          .type(asset.mimeType)
          .header('content-length', length)
          // The bytes behind an id never change; only this reader's browser may keep them.
          .header('cache-control', 'private, max-age=3600, immutable')
          .send(Readable.from(body))
      );
    },
  );

  app.get(
    `${base}/items/:itemId/media`,
    {
      config: { access: access.tenant('content.read') },
      schema: {
        summary: "A content item's files, in order",
        tags: ['content'],
        params: itemParams,
        response: { 200: assetList },
      },
    },
    async (request) => ({
      items: unwrap(
        await media.itemMedia(
          requireContentScope(request.principal),
          request.params.brandId,
          request.params.itemId,
        ),
      ),
    }),
  );

  app.put(
    `${base}/items/:itemId/media`,
    {
      config: { access: access.tenant('content.write', HELPER) },
      schema: {
        summary: "Replace a content item's files, in this order",
        description:
          'Only while the item is an idea, a draft or has changes requested (409 otherwise): an ' +
          'approval covers the exact files that go out. 409 when the files do not fit the format ' +
          '(a reel takes one video, a carousel images, a media set up to 30 files with at most ' +
          '3 clips) or the channel (Instagram takes JPEG).',
        tags: ['content'],
        params: itemParams,
        body: z.strictObject({ assetIds: z.array(z.uuid()).max(MAX_ITEM_MEDIA) }),
        response: { 200: assetList },
      },
    },
    async (request) => ({
      items: unwrap(
        await media.setItemMedia(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.itemId,
          request.body.assetIds,
        ),
      ),
    }),
  );

  app.get(
    `${base}/items/:itemId/media-review`,
    {
      config: { access: access.tenant('content.draft.read') },
      schema: {
        summary: "Where the quality review of an item's files stands",
        description:
          '`not_needed` for real photos alone, `missing`, `outdated` (the files changed since), ' +
          '`needs_work`, `awaiting_listener` (good to the eye, but nobody has heard the sound: it ' +
          'may go to the team, who listens) or `passed`. `latest` is the newest review.',
        tags: ['content'],
        params: itemParams,
        response: { 200: reviewState },
      },
    },
    async (request) =>
      unwrap(
        await media.itemReview(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.itemId,
        ),
      ),
  );

  app.post(
    `${base}/items/:itemId/media-review`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: "Record a quality review of an item's files",
        description:
          'Covers the exact files the item holds now. The server works out the verdict: every ' +
          'score at least 4, nothing left to fix, and a person called the sound good when there ' +
          'is any. The item goes to review once it passes, or when only the sound is left for the ' +
          'team to hear (409 otherwise). 409 once it is in review.',
        tags: ['content'],
        params: itemParams,
        body: reviewBody,
        response: { 201: reviewState },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(
          unwrap(
            await media.recordReview(
              requireTenantScope(request.principal),
              request.params.brandId,
              request.params.itemId,
              request.body,
            ),
          ),
        ),
  );

  done();
};
