import {
  MAX_INSTRUCTION_CHARS,
  MAX_PLAN_FORMAT_CHARS,
  MAX_PLAN_IDEA_CHARS,
  MAX_PLAN_LINE_CHARS,
  MAX_PLAN_LINES,
  MAX_PLAN_MESSAGE_CHARS,
  MAX_PRODUCTION_NOTE_CHARS,
  MAX_TEMPLATE_NAME_CHARS,
  MAX_TEMPLATE_TITLE_CHARS,
  MAX_TEMPLATE_USE_CHARS,
  MIN_PLAN_REJECTED,
  PRODUCTION_BASIS_IDS,
  PRODUCTION_KINDS,
  PRODUCTION_STATUSES,
  PRODUCTION_STYLE_IDS,
  READY_PRODUCTION_STYLES,
  TEMPLATE_GROUP_IDS,
} from '@agency-os/content';
import type { AppError, Result } from '@agency-os/kernel';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { access, HELPER, requireTenantScope } from '../http/access.js';
import type { ContentProductionPort } from '../ports.js';

const tenantParams = z.object({ tenantId: z.uuid() });
const brandParams = tenantParams.extend({ brandId: z.uuid() });
const itemParams = brandParams.extend({ itemId: z.uuid() });

const planLine = z.string().min(1).max(MAX_PLAN_LINE_CHARS);
const look = z.strictObject({
  ground: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .describe('The main ground colour'),
  typeface: planLine.describe('The headline face'),
  motion: planLine.describe('The one way it moves'),
  opening: planLine.describe('What the first picture shows'),
});
const plan = z.strictObject({
  format: z
    .string()
    .min(1)
    .max(MAX_PLAN_FORMAT_CHARS)
    .describe('The kind of piece, such as a thing from life or the work up close'),
  message: z.string().min(1).max(MAX_PLAN_MESSAGE_CHARS),
  idea: z.string().min(1).max(MAX_PLAN_IDEA_CHARS),
  rejected: z.array(planLine).min(MIN_PLAN_REJECTED).max(MAX_PLAN_LINES),
  look,
  material: z.array(planLine).min(1).max(MAX_PLAN_LINES),
  facts: z.array(z.strictObject({ says: planLine, source: planLine })).max(MAX_PLAN_LINES),
});

/** A style a piece may be ordered in now (modules/content PRODUCTION_STYLES). */
export const orderStyle = z
  .enum(READY_PRODUCTION_STYLES)
  .describe('How the piece is arranged and paced, such as cutout-poster');

/** What a piece starts from (modules/content PRODUCTION_BASES). */
const basis = z.enum(PRODUCTION_BASIS_IDS);
export const orderBasis = basis.describe(
  "template: start from one of the brand's approved templates, made new when none fits the " +
    'message; new: made new without a template',
);

/** An order as every route of the queue answers it. */
export const jobView = z.object({
  id: z.uuid(),
  brandId: z.uuid(),
  itemId: z.uuid().optional().describe('Missing on an order for ideas'),
  kind: z.enum(PRODUCTION_KINDS),
  style: z
    .enum(PRODUCTION_STYLE_IDS)
    .optional()
    .describe('How the piece is arranged and paced; missing on an order for ideas'),
  basis: basis
    .optional()
    .describe('template or new: what the piece starts from; missing on an order for ideas'),
  instruction: z
    .string()
    .optional()
    .describe('What the team told the worker when they ordered, in their words (ADR 0073)'),
  status: z.enum(PRODUCTION_STATUSES),
  attempt: z.number().int().describe('Which try this is; 0 before anyone took it'),
  note: z.string().optional(),
  steps: z
    .array(z.object({ at: z.iso.datetime(), note: z.string() }))
    .describe('What the worker said it was doing, oldest first'),
  plan: plan
    .extend({ format: z.string().max(MAX_PLAN_FORMAT_CHARS) })
    .optional()
    .describe('What the piece is going to be, once its worker wrote it down'),
  template: z
    .object({
      title: z.string(),
      use: z.string(),
      group: z.enum(TEMPLATE_GROUP_IDS),
      name: z.string().optional().describe('The file it was saved as, templates/<name>.json'),
    })
    .optional()
    .describe('On an order to keep a piece as a template: what the team asked for'),
  requestedAt: z.iso.datetime(),
  takenAt: z.iso.datetime().optional(),
  finishedAt: z.iso.datetime().optional(),
});
const maybeJob = z.object({ job: jobView.nullable() });

/**
 * The production queue (ADR 0062): the console orders a piece, a worker outside the system (Claude
 * on the agency's computer) takes it, and submitting the piece for review closes the order.
 */
export const contentProductionRoutes: FastifyPluginCallbackZod<{
  production: ContentProductionPort;
}> = (app, options, done) => {
  const production = options.production;
  const brand = '/v1/tenants/:tenantId/brands/:brandId/content';
  const unwrap = <T>(result: Result<T, AppError>): T => {
    if (!result.ok) throw result.error;
    return result.value;
  };

  app.get(
    `${brand}/production`,
    {
      config: { access: access.tenant('content.draft.read') },
      schema: {
        summary: "A brand's production orders that still matter",
        description:
          'The newest order of each item, and the newest order for ideas, when it waits, is being ' +
          'worked on or is blocked; oldest order first, at most 100.',
        tags: ['content'],
        params: brandParams,
        response: { 200: z.object({ jobs: z.array(jobView) }) },
      },
    },
    async (request) => ({
      jobs: unwrap(
        await production.queue(requireTenantScope(request.principal), request.params.brandId),
      ),
    }),
  );

  app.get(
    `${brand}/items/:itemId/production`,
    {
      config: { access: access.tenant('content.draft.read') },
      schema: {
        summary: "An item's newest production order",
        description: '`job` is null when the item was never ordered.',
        tags: ['content'],
        params: itemParams,
        response: { 200: maybeJob },
      },
    },
    async (request) => ({
      job: unwrap(
        await production.state(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.itemId,
        ),
      ),
    }),
  );

  app.put(
    `${brand}/items/:itemId/production`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: 'Order an item to be made or fixed',
        description:
          'An item that already waits or is being made keeps its order, so sending this twice is ' +
          'safe. Without `style` or `basis` the piece is made in the style and from the basis of ' +
          'its last order, else the default. 409 once the item is in review or later.',
        tags: ['content'],
        params: itemParams,
        body: z
          .strictObject({
            style: orderStyle.optional(),
            basis: orderBasis.optional(),
            instruction: z
              .string()
              .max(2400)
              .optional()
              .describe(
                `What the team tells the worker with this order, in their words: up to ${String(MAX_INSTRUCTION_CHARS)} characters, or nothing. The worker reads it first; it changes none of the workshop's rules. Ignored when the item already has an open order.`,
              ),
          })
          .nullish(),
        response: { 200: jobView },
      },
    },
    async (request) =>
      unwrap(
        await production.order(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.itemId,
          request.body?.style,
          request.body?.basis,
          request.body?.instruction,
        ),
      ),
  );

  app.post(
    `${brand}/items/:itemId/production/cancel`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: "Take an item's production order back",
        description:
          'Also while someone works on it: they learn it at their next report. 409 `not_queued` ' +
          'when there is no open order.',
        tags: ['content'],
        params: itemParams,
        response: { 200: jobView },
      },
    },
    async (request) =>
      unwrap(
        await production.cancel(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.itemId,
        ),
      ),
  );

  app.put(
    `${brand}/items/:itemId/production/template`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: 'Keep an approved piece as a template',
        description:
          'Queues an order for a worker to turn the piece into a template of the brand, in the ' +
          'style it was made in (ADR 0068). A piece that already waits keeps its order, so ' +
          'sending this twice is safe. 409 `not_approved` unless the piece is approved, ' +
          'scheduled or published; 409 `already_kept` once it is a template.',
        tags: ['content'],
        params: itemParams,
        body: z.strictObject({
          title: z.string().min(1).max(MAX_TEMPLATE_TITLE_CHARS).describe('The name, in Thai'),
          use: z
            .string()
            .min(1)
            .max(MAX_TEMPLATE_USE_CHARS)
            .describe('When to start from it: the message it fits'),
          group: z.enum(TEMPLATE_GROUP_IDS),
        }),
        response: { 200: jobView },
      },
    },
    async (request) =>
      unwrap(
        await production.keepAsTemplate(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.itemId,
          request.body,
        ),
      ),
  );

  app.post(
    `${brand}/production/:jobId/template`,
    {
      config: { access: access.tenant('content.write', HELPER) },
      schema: {
        summary: 'Say a template order is saved',
        description:
          'For the worker of an order of kind template, once templates/<name>.json is in the ' +
          'workshop: closes the order. 400 for a name that is not lower-case words joined by ' +
          'dashes; 409 `not_a_template` for another order, `not_yours` when it was cancelled or ' +
          'given to a later try.',
        tags: ['content'],
        params: brandParams.extend({ jobId: z.uuid() }),
        body: z.strictObject({
          attempt: z.number().int().min(1),
          name: z.string().min(1).max(MAX_TEMPLATE_NAME_CHARS),
        }),
        response: { 200: jobView },
      },
    },
    async (request) =>
      unwrap(
        await production.finishTemplate(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.jobId,
          request.body,
        ),
      ),
  );

  app.post(
    `${brand}/production/:jobId/learned`,
    {
      config: { access: access.tenant('content.write', HELPER) },
      schema: {
        summary: 'Say an order to learn is done',
        description:
          'For the worker of an order of kind learn, once every link that waited on the ' +
          'inspiration board was learned from or marked unreadable (ADR 0078): closes the order. ' +
          '409 `not_learning` for another order, `not_yours` when it was given to a later try.',
        tags: ['content'],
        params: brandParams.extend({ jobId: z.uuid() }),
        body: z.strictObject({ attempt: z.number().int().min(1) }),
        response: { 200: jobView },
      },
    },
    async (request) =>
      unwrap(
        await production.finishLearning(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.jobId,
          request.body,
        ),
      ),
  );

  app.put(
    `${brand}/production/:jobId/plan`,
    {
      config: { access: access.tenant('content.write', HELPER) },
      schema: {
        summary: 'Write down what a taken piece is going to be',
        description:
          'Needed before the worker of a new piece can submit it. The look is recorded, never ' +
          'compared: pieces of a brand may share it. 400 `plan_incomplete` when a part is ' +
          'missing; 409 `not_yours` when the order was given to somebody else. Sending it again ' +
          'replaces it.',
        tags: ['content'],
        params: brandParams.extend({ jobId: z.uuid() }),
        body: z.strictObject({ attempt: z.number().int().min(1), plan }),
        response: { 200: jobView },
      },
    },
    async (request) =>
      unwrap(
        await production.plan(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.jobId,
          request.body,
        ),
      ),
  );

  app.post(
    `${brand}/production/:jobId/report`,
    {
      config: { access: access.tenant('content.write', HELPER) },
      schema: {
        summary: 'Say how a taken order goes',
        description:
          '`working` keeps the order for two more hours; `blocked` gives it back to a person with ' +
          'what is missing. There is no "done": submitting the item for review, or saving the ' +
          'ideas, closes the order. 409 `not_yours` when the order was cancelled or given to a later try: stop then.',
        tags: ['content'],
        params: brandParams.extend({ jobId: z.uuid() }),
        body: z.strictObject({
          attempt: z.number().int().min(1),
          outcome: z.enum(['working', 'blocked']),
          note: z.string().min(1).max(MAX_PRODUCTION_NOTE_CHARS),
        }),
        response: { 200: jobView },
      },
    },
    async (request) =>
      unwrap(
        await production.report(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.jobId,
          request.body,
        ),
      ),
  );

  app.post(
    '/v1/tenants/:tenantId/content/production/take',
    {
      config: { access: access.tenant('content.write', HELPER) },
      schema: {
        summary: "Take the workspace's oldest waiting production order",
        description:
          'The order is the caller’s for two hours; every report starts them again. An order ' +
          'whose worker went silent is handed out again, three times at most. `kinds` keeps to ' +
          'orders of those kinds, so a shift can cap how many clips render at once. `job` is null ' +
          'when nothing waits.',
        tags: ['content'],
        params: tenantParams,
        body: z
          .strictObject({
            kinds: z.array(z.enum(PRODUCTION_KINDS)).min(1).max(PRODUCTION_KINDS.length),
          })
          .nullish(),
        response: { 200: maybeJob },
      },
    },
    async (request) => ({
      job: unwrap(
        await production.take(requireTenantScope(request.principal), request.body?.kinds),
      ),
    }),
  );

  done();
};
