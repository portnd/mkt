import { MAX_WORKSHOP_FILES, MAX_WORKSHOP_PATH_CHARS } from '@agency-os/content';
import { AppError } from '@agency-os/kernel';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { access, HELPER, requireTenantScope } from '../http/access.js';
import { parseByteRange } from '../http/byte-range.js';
import { WORKSHOP_PATH } from '../http/upload-path.js';
import type { ContentWorkshopPort } from '../ports.js';

const brandParams = z.object({ tenantId: z.uuid(), brandId: z.uuid() });
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const path = z
  .string()
  .min(1)
  .max(MAX_WORKSHOP_PATH_CHARS)
  .describe('Where the file lies in the folder, e.g. `pictures/hand.jpg`');
const fileView = z.object({ path: z.string(), byteSize: z.number().int(), sha256: z.string() });
const ticketParams = z.object({ ticket: z.string().regex(/^[A-Za-z0-9_-]{100,400}$/) });
/** A page of a workshop shows hundreds of pictures, so they have a budget of their own. */
const FILE_READS_PER_MINUTE = 1_500;

/**
 * A brand's workshop (ADR 0063): the folder every worker starts from. The signed-in person gets
 * short-lived addresses; the bytes go to and from those, so no credential meets a command line.
 */
export const contentWorkshopRoutes: FastifyPluginCallbackZod<{
  workshop: ContentWorkshopPort;
}> = (app, { workshop }, done) => {
  const base = '/v1/tenants/:tenantId/brands/:brandId/content/workshop';
  const unwrap = <T>(result: { ok: true; value: T } | { ok: false; error: Error }): T => {
    if (!result.ok) throw result.error;
    return result.value;
  };

  app.get(
    base,
    {
      config: { access: access.tenant('content.draft.read') },
      schema: {
        summary: "What a brand's workshop holds",
        description: "The brand's own files, without those of the house studio.",
        tags: ['content'],
        params: brandParams,
        response: {
          200: z.object({
            version: z.string(),
            byteSize: z.number().int(),
            files: z.array(fileView),
          }),
        },
      },
    },
    async (request) =>
      unwrap(
        await workshop.describe(requireTenantScope(request.principal), request.params.brandId),
      ),
  );

  app.post(
    `${base}/downloads`,
    {
      config: { access: access.tenant('content.write', HELPER) },
      schema: {
        summary: "Get an address to download a brand's workshop from",
        description:
          'A ZIP with the house studio (`guide/`, `engine/`) and the files of the brand. The ' +
          'address opens for 15 minutes. The same `version` is the same folder.',
        tags: ['content'],
        params: brandParams,
        response: {
          201: z.object({
            downloadUrl: z.string(),
            expiresAt: z.iso.datetime(),
            version: z.string(),
            byteSize: z.number().int(),
            files: z.number().int().describe("The brand's own files; 0 before it has a workshop"),
          }),
        },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(
          unwrap(
            await workshop.createDownload(
              requireTenantScope(request.principal),
              request.params.brandId,
            ),
          ),
        ),
  );

  app.post(
    `${base}/uploads`,
    {
      config: { access: access.tenant('content.write', HELPER) },
      schema: {
        summary: "Get an address that puts one file in a brand's workshop",
        description:
          'The address takes a `PUT` of exactly the file with this SHA-256 ' +
          '(`application/octet-stream`, at most 50 MB) for 15 minutes and puts it at `path`, over ' +
          'the file that was there. With `replaces` (the SHA-256 of the file as the sender last ' +
          'read it, or `new`), 409 `workshop_file_changed` when another worker saved it ' +
          'meanwhile, here or at the PUT. 400 `path_invalid`, `path_reserved` (`engine/` and ' +
          '`guide/` belong to the house) or `type_not_allowed`.',
        tags: ['content'],
        params: brandParams,
        body: z.strictObject({
          path,
          sha256,
          replaces: z.union([sha256, z.literal('new')]).optional(),
        }),
        response: { 201: z.object({ uploadUrl: z.string(), expiresAt: z.iso.datetime() }) },
      },
    },
    async (request, reply) =>
      reply.code(201).send(
        unwrap(
          await workshop.createUpload(
            requireTenantScope(request.principal),
            request.params.brandId,
            {
              path: request.body.path,
              sha256: request.body.sha256,
              ...(request.body.replaces !== undefined && { replaces: request.body.replaces }),
            },
          ),
        ),
      ),
  );

  app.get(
    `${base}/file`,
    {
      config: { access: access.tenant('content.draft.read') },
      schema: {
        summary: "Read a text file of a brand's workshop as it is now",
        description:
          'For a worker that adds lines to a file others change too (`STANDARD.md`, ' +
          '`pictures/library.json`): read it, add, and save it with `replaces` set to this ' +
          '`sha256`. Text files (md, txt, json, js, mjs) up to 1 MB; 400 `not_text`, 404 when ' +
          'there is no such file.',
        tags: ['content'],
        params: brandParams,
        querystring: z.object({ path }),
        response: {
          200: z.object({ path: z.string(), sha256: z.string(), text: z.string() }),
        },
      },
    },
    async (request) =>
      unwrap(
        await workshop.readText(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.query.path,
        ),
      ),
  );

  app.get(
    `${base}/file/bytes`,
    {
      config: {
        access: access.tenant('content.draft.read'),
        rateLimit: { max: FILE_READS_PER_MINUTE, timeWindow: 60_000 },
      },
      schema: {
        summary: "A picture, clip or song of a brand's workshop",
        description:
          'For the team to see or hear what the workshop holds: pictures (jpg, png), clips (mp4, ' +
          'mov) and songs (mp3, m4a), each at most 50 MB. Supports one `Range`, which players ' +
          'need. With `sha256`, 409 `workshop_file_changed` when the file is no longer that one, ' +
          'and the browser may keep the answer. 400 `not_media` for any other file.',
        tags: ['content'],
        params: brandParams,
        querystring: z.object({ path, sha256: sha256.optional() }),
        response: { 200: z.unknown(), 206: z.unknown(), 304: z.unknown(), 416: z.unknown() },
      },
    },
    async (request, reply) => {
      const { path: wanted, sha256: seen } = request.query;
      const file = unwrap(
        await workshop.media(requireTenantScope(request.principal), request.params.brandId, wanted),
      );
      if (seen !== undefined && seen !== file.sha256) {
        throw new AppError('CONFLICT', 'The file changed since the page was opened', {
          details: { reason: 'workshop_file_changed', path: wanted, current: file.sha256 },
        });
      }
      const tag = `"${file.sha256}"`;
      if (request.headers['if-none-match'] === tag) {
        return reply.code(304).header('etag', tag).send();
      }
      const range = parseByteRange(request.headers.range, file.byteSize);
      void reply.header('accept-ranges', 'bytes');
      if (range.kind === 'unsatisfiable') {
        return reply
          .code(416)
          .header('content-range', `bytes */${String(file.byteSize)}`)
          .send();
      }
      const part = range.kind === 'part' ? { start: range.start, end: range.end } : undefined;
      const body = await file.open(part);
      if (body === undefined) {
        throw new AppError('INTERNAL', 'The stored file is missing; save it again');
      }
      if (part !== undefined) {
        void reply
          .code(206)
          .header(
            'content-range',
            `bytes ${String(part.start)}-${String(part.end)}/${String(file.byteSize)}`,
          );
      }
      return (
        reply
          .type(file.contentType)
          .header('content-length', part === undefined ? file.byteSize : part.end - part.start + 1)
          .header('etag', tag)
          // Asked by its SHA-256 the bytes never change; by their place alone they may.
          .header(
            'cache-control',
            seen === undefined ? 'private, no-cache' : 'private, max-age=86400, immutable',
          )
          .send(Readable.from(body))
      );
    },
  );

  app.delete(
    `${base}/file`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: "Take a file out of a brand's workshop for good",
        description:
          'Its bytes go too, and it cannot be undone. `sha256` is the file as the person last ' +
          'saw it: 409 `workshop_file_changed` when it changed meanwhile, 404 when it is gone. ' +
          'Only the named file goes: a picture and its cut-out are two calls. 400 `path_reserved` ' +
          'for `engine/` and `guide/`.',
        tags: ['content'],
        params: brandParams,
        querystring: z.strictObject({ path, sha256 }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      unwrap(
        await workshop.remove(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.query,
        ),
      );
      return reply.code(204).send(null);
    },
  );

  app.post(
    `${base}/file/move`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: "Put a file of a brand's workshop in another place",
        description:
          'Without sending its bytes again, e.g. a template the team switched off, from ' +
          '`templates/` to `templates-off/`, where no worker uses it. The file keeps its type. ' +
          '409 `workshop_file_changed` when it is no longer the file with `sha256`, ' +
          '`workshop_file_exists` when another file is at `to`; 400 `same_place`, ' +
          '`type_changed`, `path_invalid` or `path_reserved`.',
        tags: ['content'],
        params: brandParams,
        body: z.strictObject({ from: path, to: path, sha256 }),
        response: { 200: fileView },
      },
    },
    async (request) =>
      unwrap(
        await workshop.move(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body,
        ),
      ),
  );

  // The signed ticket is the authorization of the public routes: one brand, a quarter of an hour.
  const send = async (
    reply: FastifyReply,
    opened: Awaited<ReturnType<ContentWorkshopPort['open']>>,
  ) => {
    if (opened === undefined) throw new AppError('NOT_FOUND', 'No such download');
    const archive = unwrap(opened);
    return reply
      .type('application/zip')
      .header('content-length', archive.byteSize)
      .header('content-disposition', 'attachment; filename="workshop.zip"')
      .header('cache-control', 'private, no-store')
      .send(Readable.from(archive.body));
  };
  app.get(
    `${WORKSHOP_PATH}/:ticket`,
    { config: { access: access.public() }, schema: { hide: true, params: ticketParams } },
    async (request, reply) => send(reply, await workshop.open(request.params.ticket)),
  );
  // The same folder without the files a worker already keeps (engine/fetch.mjs): the ZIP's
  // `.workshop.json` lists every file, so the worker lays out the rest from its own copies.
  app.post(
    `${WORKSHOP_PATH}/:ticket`,
    {
      config: { access: access.public() },
      schema: {
        hide: true,
        params: ticketParams,
        // the house's files and the brand's, each at most once
        body: z.strictObject({ have: z.array(sha256).max(MAX_WORKSHOP_FILES * 2) }),
      },
    },
    async (request, reply) =>
      send(reply, await workshop.open(request.params.ticket, request.body.have)),
  );

  const uploads: FastifyPluginCallbackZod = (upload, _options, registered) => {
    upload.removeAllContentTypeParsers();
    upload.addContentTypeParser('application/octet-stream', (_request, payload, parsed) => {
      parsed(null, payload);
    });
    upload.put(
      `${WORKSHOP_PATH}/:ticket`,
      {
        config: { access: access.public() },
        schema: { hide: true, params: ticketParams, response: { 201: fileView } },
      },
      async (request, reply) => {
        const saved = await workshop.acceptUpload(
          request.params.ticket,
          (request.body as Readable | undefined) ?? Readable.from([]),
        );
        if (saved === undefined) throw new AppError('NOT_FOUND', 'No such upload');
        return reply.code(201).send(unwrap(saved));
      },
    );
    registered();
  };
  void app.register(uploads);

  done();
};
