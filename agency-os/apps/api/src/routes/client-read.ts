import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { access, requireTenantScope } from '../http/access.js';
import type { ClientReadPort } from '../ports.js';
import {
  clientReadBody,
  clientReadDto,
  clientReadViewDto,
  designCheckBody,
  designCheckDto,
  recordedStatementsDto,
  shownDesignBody,
  shownDesignDto,
  statementParams,
  statementsBody,
} from './client-read-schemas.js';
import { brandParams } from './research-schemas.js';

/**
 * The client read (ADR 0079): what a client said about their website's design, our understanding
 * of it, and the check of a design before the client sees it. Agency roles only: the read is our
 * private understanding, not a page for the client. No model calls.
 */
export const clientReadRoutes: FastifyPluginCallbackZod<{ clientRead: ClientReadPort }> = (
  app,
  options,
  done,
) => {
  const clientRead = options.clientRead;
  const base = '/v1/tenants/:tenantId/brands/:brandId/client-read';
  const unwrap = <T>(result: { ok: true; value: T } | { ok: false; error: Error }): T => {
    if (!result.ok) throw result.error;
    return result.value;
  };
  const tags = ['client read'];
  const read = { access: access.tenant('web.client_read.read') };
  const write = { access: access.tenant('web.client_read.write') };

  app.get(
    base,
    {
      config: read,
      schema: {
        summary: 'What the client said, our read of it, designs shown and the newest checks',
        description:
          'Read before any design work. `state`: `empty` (nothing recorded), `unread` (words but ' +
          'no read), `stale` (words the read has not taken in, or corrected or erased since) or ' +
          '`ready`. A brand without records answers `empty`, not 404.',
        tags,
        params: brandParams,
        response: { 200: clientReadViewDto },
      },
    },
    async (request) =>
      unwrap(await clientRead.view(requireTenantScope(request.principal), request.params.brandId)),
  );

  app.put(
    base,
    {
      config: write,
      schema: {
        summary: 'Save the read of the client (a new version)',
        description:
          'Every current statement has its meaning or a reason to be set aside (409 ' +
          '`statements_unaccounted`); rules and tensions cite statements with a meaning (409 ' +
          '`ungrounded_rule`).',
        tags,
        params: brandParams,
        body: clientReadBody,
        response: { 200: clientReadDto },
      },
    },
    async (request) =>
      unwrap(
        await clientRead.save(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body,
        ),
      ),
  );

  app.post(
    `${base}/statements`,
    {
      config: write,
      schema: {
        summary: 'Record exact words, with whose they are',
        description:
          'All or nothing. The same words of the same voice and day are kept once and counted in ' +
          '`duplicates`. Contact details are replaced before storage; leave names out. A ' +
          'correction names the statement it replaces.',
        tags,
        params: brandParams,
        body: statementsBody,
        response: { 200: recordedStatementsDto },
      },
    },
    async (request) =>
      unwrap(
        await clientRead.recordStatements(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body.items,
        ),
      ),
  );

  app.post(
    `${base}/statements/:statementId/erase`,
    {
      config: write,
      schema: {
        summary: 'Erase a statement’s words for good; its voice, day and verdict stay',
        tags,
        params: statementParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      unwrap(
        await clientRead.eraseStatement(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.statementId,
        ),
      );
      return reply.code(204).send(null);
    },
  );

  app.post(
    `${base}/designs`,
    {
      config: write,
      schema: {
        summary: 'Record a design the client was shown',
        description:
          'Once the brand has a read, a design needs its check against the newest read. Without ' +
          'one (409 `design_not_checked`), with an outdated one (`design_check_outdated`) or one ' +
          'that contradicts the client (`design_not_ready`), a person’s `shownReason` is needed.',
        tags,
        params: brandParams,
        body: shownDesignBody,
        response: { 200: shownDesignDto },
      },
    },
    async (request) =>
      unwrap(
        await clientRead.recordShownDesign(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body,
        ),
      ),
  );

  app.post(
    `${base}/checks`,
    {
      config: write,
      schema: {
        summary: 'Check a design against the read before the client sees it',
        description:
          'Answers every statement with a meaning except the team’s own, and says how the design ' +
          'differs from each rejected one. The outcome is computed: contradicting the client’s ' +
          'words gives `not_ready`, contradicting forwarded advice `warning`. 409 ' +
          '`client_read_missing` or `client_read_stale` until the read holds everything said.',
        tags,
        params: brandParams,
        body: designCheckBody,
        response: { 200: designCheckDto },
      },
    },
    async (request) =>
      unwrap(
        await clientRead.checkDesign(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body,
        ),
      ),
  );

  done();
};
