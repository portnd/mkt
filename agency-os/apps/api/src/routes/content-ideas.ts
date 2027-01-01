import {
  CONTENT_AUDIENCES,
  CONTENT_GOALS,
  HOOK_TYPES,
  MAX_BATCH_IDEAS,
  MAX_BRIEF_CHARS,
  MAX_GROUP_IDEAS,
  MAX_HOOK_CHARS,
  MAX_IDEA_GROUPS,
  MAX_IDEA_SOURCES,
  MAX_LEARNED,
  MAX_LEARNED_CHARS,
  MAX_REASON_CHARS,
  MAX_TITLE_CHARS,
  MAX_URL_LENGTH,
  MIN_GROUP_IDEAS,
} from '@agency-os/content/contract';
import type { AppError, Result } from '@agency-os/kernel';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { access, HELPER, requireTenantScope } from '../http/access.js';
import type { ContentIdeasPort } from '../ports.js';
import { jobView, orderBasis, orderStyle } from './content-production.js';

const brandParams = z.object({ tenantId: z.uuid(), brandId: z.uuid() });

const ideaView = z.object({
  id: z.uuid(),
  audience: z.enum(CONTENT_AUDIENCES),
  personaId: z.uuid().optional(),
  title: z.string(),
  hook: z.string(),
  hookType: z.enum(HOOK_TYPES).optional(),
  goal: z.enum(CONTENT_GOALS).optional(),
  reason: z.string(),
  brief: z.string(),
  sources: z.array(z.string()),
  itemId: z.uuid().optional().describe('The piece it became, once ordered'),
});

const learnedView = z.object({
  worked: z.array(z.string()),
  notWorked: z.array(z.string()),
  gaps: z.array(z.string()).describe('Data that was missing, so nothing is claimed about it'),
});

const weeklyView = z.object({
  enabled: z.boolean(),
  changedAt: z.iso.datetime().optional().describe('When a person last switched it'),
  lastOrderedAt: z.iso.datetime().optional().describe('When the worker last ordered by it'),
});

const learnedLines = z.array(z.string().min(1).max(MAX_LEARNED_CHARS)).max(MAX_LEARNED);
const foundBody = z.strictObject({
  jobId: z.uuid(),
  attempt: z.number().int().min(1),
  learned: z.strictObject({
    worked: learnedLines,
    notWorked: learnedLines,
    gaps: learnedLines,
  }),
  groups: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(MAX_TITLE_CHARS),
        audience: z.enum(CONTENT_AUDIENCES),
        personaId: z.uuid().optional(),
        ideas: z
          .array(
            z.strictObject({
              title: z.string().min(1).max(MAX_TITLE_CHARS),
              hook: z.string().min(1).max(MAX_HOOK_CHARS),
              hookType: z.enum(HOOK_TYPES).optional(),
              goal: z.enum(CONTENT_GOALS).optional(),
              reason: z.string().min(1).max(MAX_REASON_CHARS),
              brief: z.string().min(1).max(MAX_BRIEF_CHARS),
              sources: z.array(z.string().max(MAX_URL_LENGTH)).max(MAX_IDEA_SOURCES).optional(),
            }),
          )
          .min(MIN_GROUP_IDEAS)
          .max(MAX_GROUP_IDEAS),
      }),
    )
    .min(1)
    .max(MAX_IDEA_GROUPS),
});

/**
 * Ideas to pick from (ADR 0062): the console asks for a round, a worker outside the system (Claude
 * on the agency's computer) researches and saves it, and picking ideas queues the pieces.
 */
export const contentIdeasRoutes: FastifyPluginCallbackZod<{ ideas: ContentIdeasPort }> = (
  app,
  options,
  done,
) => {
  const { ideas } = options;
  const base = '/v1/tenants/:tenantId/brands/:brandId/content/ideas';
  const unwrap = <T>(result: Result<T, AppError>): T => {
    if (!result.ok) throw result.error;
    return result.value;
  };

  app.get(
    base,
    {
      config: { access: access.tenant('content.draft.read') },
      schema: {
        summary: "A brand's newest ideas, per customer group",
        description:
          '`batch` is the newest round of research, `research` the newest order for one and how ' +
          'it goes. Both are null before the first.',
        tags: ['content'],
        params: brandParams,
        response: {
          200: z.object({
            batch: z
              .object({
                id: z.uuid(),
                createdAt: z.iso.datetime(),
                learned: learnedView,
                groups: z.array(z.object({ name: z.string(), ideas: z.array(ideaView) })),
              })
              .nullable(),
            research: jobView.nullable(),
          }),
        },
      },
    },
    async (request) =>
      unwrap(await ideas.board(requireTenantScope(request.principal), request.params.brandId)),
  );

  app.put(
    `${base}/research`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: 'Ask for new ideas',
        description:
          'Queues a round of research for the brand. A round that already waits or runs is kept, ' +
          'so sending this twice is safe.',
        tags: ['content'],
        params: brandParams,
        response: { 200: jobView },
      },
    },
    async (request) =>
      unwrap(await ideas.research(requireTenantScope(request.principal), request.params.brandId)),
  );

  app.post(
    `${base}/research/cancel`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: 'Take the order for ideas back',
        description: '409 `not_queued` when there is no open order.',
        tags: ['content'],
        params: brandParams,
        response: { 200: jobView },
      },
    },
    async (request) =>
      unwrap(
        await ideas.cancelResearch(requireTenantScope(request.principal), request.params.brandId),
      ),
  );

  app.get(
    `${base}/weekly`,
    {
      config: { access: access.tenant('content.draft.read') },
      schema: {
        summary: 'Whether ideas are ordered every week',
        description: 'Off until a person switches it on.',
        tags: ['content'],
        params: brandParams,
        response: { 200: weeklyView },
      },
    },
    async (request) =>
      unwrap(await ideas.weekly(requireTenantScope(request.principal), request.params.brandId)),
  );

  app.put(
    `${base}/weekly`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: 'Switch the weekly order for ideas on or off',
        description:
          'While it is on, the worker asks for new ideas every Monday at 08:00 in Bangkok, as a ' +
          'person would: an order that is still open is kept. Nothing is ordered at once.',
        tags: ['content'],
        params: brandParams,
        body: z.strictObject({ enabled: z.boolean() }),
        response: { 200: weeklyView },
      },
    },
    async (request) =>
      unwrap(
        await ideas.setWeekly(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body.enabled,
        ),
      ),
  );

  app.post(
    base,
    {
      config: { access: access.tenant('content.write', HELPER) },
      schema: {
        summary: 'Save the ideas a round of research found',
        description:
          'For the worker that holds the order; saving closes it. Every customer group the brand ' +
          'knows needs its own ideas: 400 `group_missing` otherwise. 409 `not_yours` when the ' +
          'order was cancelled or given to a later try.',
        tags: ['content'],
        params: brandParams,
        body: foundBody,
        response: { 201: z.object({ saved: z.number().int() }) },
      },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(
          unwrap(
            await ideas.save(
              requireTenantScope(request.principal),
              request.params.brandId,
              request.body,
            ),
          ),
        ),
  );

  app.post(
    `${base}/order`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: 'Order the pieces of the picked ideas',
        description:
          'Each idea becomes one media set in the production queue, all or none, made in `style` ' +
          'and starting from `basis` (each the default when missing). An idea that was ordered ' +
          'before keeps its piece, so sending this twice is safe. Answers with the new orders.',
        tags: ['content'],
        params: brandParams,
        body: z.strictObject({
          ideaIds: z.array(z.uuid()).min(1).max(MAX_BATCH_IDEAS),
          style: orderStyle.optional(),
          basis: orderBasis.optional(),
        }),
        response: { 200: z.object({ jobs: z.array(jobView) }) },
      },
    },
    async (request) => ({
      jobs: unwrap(
        await ideas.order(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body.ideaIds,
          request.body.style,
          request.body.basis,
        ),
      ),
    }),
  );

  done();
};
