import { assetView } from './content-media.js';
import {
  CALENDAR_PERIODS,
  CHECKED_FIELDS,
  CONTENT_ACTIONS,
  CONTENT_AUDIENCES,
  CONTENT_CHANNELS,
  CONTENT_FORMATS,
  CONTENT_GOALS,
  CONTENT_LANGUAGES,
  CONTENT_STATUSES,
  FINDING_KINDS,
  HOOK_TYPES,
  MAX_COMMENT_CHARS,
  MAX_HASHTAG_CHARS,
  MAX_HOOK_CHARS,
  MAX_TREND_SIGNALS,
  MAX_HASHTAGS,
  MAX_LIST_LIMIT,
  MAX_MEDIA_LINKS,
  MAX_MEDIA_NOTES_CHARS,
  MAX_METRIC_VALUE,
  MAX_TITLE_CHARS,
  MAX_URL_LENGTH,
  REVIEW_SIDES,
} from '@agency-os/content';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { access, HELPER, requireContentScope, requireTenantScope } from '../http/access.js';
import { decodeIdCursor, encodeIdCursor } from '../http/cursor.js';
import type {
  ContentAccessScope,
  ContentItemDto,
  ContentPort,
  SimpleContentAction,
} from '../ports.js';
import type { Permission } from '../auth/permissions.js';

/** The longest body any format allows (a blog post); the module checks the per-format cap. */
const MAX_BODY_CHARS = 50_000;

const brandParams = z.object({ tenantId: z.uuid(), brandId: z.uuid() });
const itemParams = brandParams.extend({ itemId: z.uuid() });

const actor = z.object({ type: z.enum(['user', 'agent', 'system']), id: z.string() });
const isoTime = z.iso.datetime({ offset: true });

const guardrailCheckView = z.object({
  profileVersion: z.number().int(),
  checkedAt: z.iso.datetime(),
  findings: z.array(
    z.object({
      kind: z.enum(FINDING_KINDS),
      term: z.string(),
      field: z.enum(CHECKED_FIELDS),
      index: z.number().int().optional(),
      start: z.number().int(),
      end: z.number().int(),
    }),
  ),
  missingDisclaimers: z.array(z.string()),
  truncated: z.boolean(),
});

const itemView = z.object({
  id: z.uuid(),
  brandId: z.uuid(),
  format: z.enum(CONTENT_FORMATS),
  channel: z.enum(CONTENT_CHANNELS),
  audience: z.enum(CONTENT_AUDIENCES),
  language: z.enum(CONTENT_LANGUAGES),
  title: z.string(),
  body: z.string(),
  hashtags: z.array(z.string()),
  mediaNotes: z.string().optional(),
  mediaLinks: z.array(z.string()),
  status: z.enum(CONTENT_STATUSES),
  plannedAt: z.iso.datetime().optional(),
  liveUrl: z.string().optional(),
  publishedAt: z.iso.datetime().optional(),
  guardrailCheck: guardrailCheckView.optional(),
  review: z
    .object({ approvalId: z.uuid(), submittedAt: z.iso.datetime(), submittedBy: actor })
    .optional(),
  teamPass: z
    .object({ by: z.uuid(), at: z.iso.datetime() })
    .optional()
    .describe('Who of the team let the client see the item'),
  decision: z
    .object({
      outcome: z.enum(['approved', 'changes_requested']),
      by: z.uuid(),
      side: z.enum(REVIEW_SIDES).optional(),
      at: z.iso.datetime(),
      comment: z.string().optional(),
    })
    .optional(),
  allowedActions: z.array(z.enum(CONTENT_ACTIONS)),
  goal: z.enum(CONTENT_GOALS).optional(),
  hook: z.string().optional(),
  hookType: z.enum(HOOK_TYPES).optional(),
  trendSignalIds: z.array(z.uuid()),
  variantGroup: z.string().optional(),
  variantLabel: z.string().optional(),
  personaId: z.uuid().optional(),
  campaign: z.string().describe('The UTM campaign results are attributed by: ct-<12 hex>'),
  trackingLink: z
    .string()
    .optional()
    .describe("The brand's landing page tagged with UTM parameters (absent for website items)"),
  createdBy: actor,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

const listItemView = itemView.extend({
  media: z
    .object({
      coverId: z.uuid().optional(),
      storyId: z.uuid().optional(),
      clipId: z.uuid().optional(),
      clips: z.number().int(),
      feed: z.number().int(),
      stories: z.number().int(),
      bytes: z.number().int(),
    })
    .optional()
    .describe(
      "The item's files in short: the first image, story and clip, and how many of each use",
    ),
});

const metricsBody = z.strictObject({
  reach: z.int().min(0).max(MAX_METRIC_VALUE),
  engagements: z.int().min(0).max(MAX_METRIC_VALUE),
  linkClicks: z.int().min(0).max(MAX_METRIC_VALUE),
  bookings: z.int().min(0).max(MAX_METRIC_VALUE),
});

const recordedMetricsView = metricsBody.extend({
  saves: z.int().min(0).max(MAX_METRIC_VALUE),
  shares: z.int().min(0).max(MAX_METRIC_VALUE),
  source: z.enum(['manual', 'platform']),
  collectedAt: z.iso.datetime().nullable(),
  recordedAt: z.iso.datetime(),
  recordedBy: actor,
});

const httpsUrl = z.url({ protocol: /^https$/ }).max(MAX_URL_LENGTH);

/** Shared by create and update; the module normalises and checks the per-format rules. */
const fields = {
  title: z.string().max(MAX_TITLE_CHARS * 2),
  body: z.string().max(MAX_BODY_CHARS),
  hashtags: z.array(z.string().max(MAX_HASHTAG_CHARS + 10)).max(MAX_HASHTAGS * 2),
  mediaNotes: z.string().max(MAX_MEDIA_NOTES_CHARS).nullable(),
  mediaLinks: z.array(httpsUrl).max(MAX_MEDIA_LINKS),
  plannedAt: isoTime.nullable(),
  goal: z.enum(CONTENT_GOALS).nullable(),
  hook: z
    .string()
    .max(MAX_HOOK_CHARS * 2)
    .nullable(),
  hookType: z.enum(HOOK_TYPES).nullable(),
  trendSignalIds: z.array(z.uuid()).max(MAX_TREND_SIGNALS),
  variantGroup: z.string().max(60).nullable(),
  variantLabel: z.string().max(20).nullable(),
  personaId: z.uuid().nullable(),
};

/** The creator brief (ADR 0040), the same on create and update. */
const briefFields = {
  goal: fields.goal.optional(),
  hook: fields.hook.optional(),
  hookType: fields.hookType.optional(),
  trendSignalIds: fields.trendSignalIds.optional(),
  variantGroup: fields.variantGroup.optional(),
  variantLabel: fields.variantLabel.optional(),
  personaId: fields.personaId.optional(),
};

const FIELDS_DESCRIPTION =
  'Body is Markdown, capped per format (caption 2,200, story 1,000, gbp_post 1,500, ' +
  'linkedin_post 3,000, media_set 2,200, carousel and reel_script 5,000, blog_post 50,000 ' +
  'characters). ' +
  'Hashtags are stored without # and unique ignoring case (at most 30); media links are https. ' +
  'The brief (ADR 0040): a lead goal, a hook (at most 300 characters) and its type, up to 5 ' +
  'trend signal ids of the brand (400 when one is unknown) and an A/B variant group (lower-case ' +
  'letters, digits and hyphens) with a label. A persona (ADR 0035) must be confirmed and for the ' +
  "item's audience (409 otherwise; 400 when unknown); an item keeps it after the persona ages.";

/**
 * Content Engine v1 (ADR 0037): content items per brand, their review (autonomy L1: a person
 * approves everything before it goes out), the calendar in Bangkok time and recorded results.
 * Nothing is posted to a platform: a person marks an item published with its live URL. The team
 * looks first and the client only at what the team let through (ADR 0055): a client role gets
 * NOT_FOUND for anything else.
 */
export const contentRoutes: FastifyPluginCallbackZod<{ content: ContentPort }> = (
  app,
  options,
  done,
) => {
  const content = options.content;
  const base = '/v1/tenants/:tenantId/brands/:brandId/content';
  const unwrap = <T>(result: { ok: true; value: T } | { ok: false; error: Error }): T => {
    if (!result.ok) throw result.error;
    return result.value;
  };

  app.get(
    `${base}/items`,
    {
      config: { access: access.tenant('content.read') },
      schema: {
        summary: 'Content items of a brand, newest first',
        description:
          'Without `status`, every item except archived ones. Client roles get only items the ' +
          'team has let through (client_review, approved, scheduled, published).',
        tags: ['content'],
        params: brandParams,
        querystring: z.object({
          status: z.enum(CONTENT_STATUSES).optional(),
          limit: z.coerce.number().int().min(1).max(MAX_LIST_LIMIT).default(50),
          cursor: z.string().max(256).optional(),
        }),
        response: {
          200: z.object({ items: z.array(listItemView), nextCursor: z.string().optional() }),
        },
      },
    },
    async (request) => {
      const before =
        request.query.cursor === undefined ? undefined : decodeIdCursor(request.query.cursor);
      if (before && !before.ok) throw before.error;
      const page = unwrap(
        await content.listItems(requireContentScope(request.principal), request.params.brandId, {
          status: request.query.status,
          limit: request.query.limit,
          before: before?.ok === true ? before.value : undefined,
        }),
      );
      return {
        items: [...page.items],
        ...(page.nextBefore !== undefined && { nextCursor: encodeIdCursor(page.nextBefore) }),
      };
    },
  );

  app.post(
    `${base}/items`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: 'Create a content item (an idea or a draft)',
        description: `Credited to the caller and audited as \`content.item_created\`. ${FIELDS_DESCRIPTION}`,
        tags: ['content'],
        params: brandParams,
        body: z.strictObject({
          status: z.enum(['idea', 'draft']).default('draft'),
          format: z.enum(CONTENT_FORMATS),
          channel: z.enum(CONTENT_CHANNELS),
          audience: z.enum(CONTENT_AUDIENCES),
          language: z.enum(CONTENT_LANGUAGES),
          title: fields.title,
          body: fields.body.optional(),
          hashtags: fields.hashtags.optional(),
          mediaNotes: fields.mediaNotes.optional(),
          mediaLinks: fields.mediaLinks.optional(),
          plannedAt: fields.plannedAt.optional(),
          ...briefFields,
        }),
        response: { 201: itemView },
      },
    },
    async (request, reply) => {
      const item = unwrap(
        await content.createItem(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body,
        ),
      );
      return reply.code(201).send(item);
    },
  );

  app.get(
    `${base}/items/:itemId`,
    {
      config: { access: access.tenant('content.read') },
      schema: {
        summary: 'One content item, with its guardrail findings, review and recorded results',
        tags: ['content'],
        params: itemParams,
        response: { 200: itemView.extend({ metrics: recordedMetricsView.optional() }) },
      },
    },
    async (request) =>
      unwrap(
        await content.getItem(
          requireContentScope(request.principal),
          request.params.brandId,
          request.params.itemId,
        ),
      ),
  );

  app.get(
    `${base}/items/:itemId/rounds`,
    {
      config: { access: access.tenant('content.read') },
      schema: {
        summary: "An item's closed review rounds, newest first",
        description:
          'Who decided each round, what they wrote, and the caption and files the round showed, ' +
          'so a reviewer can see what changed since. Client roles get only the rounds the client ' +
          'decided: the team keeps its own notes. Rounds decided before these were kept have no ' +
          '`side`, `comment` or `shown`. 404 for an item the caller may not see.',
        tags: ['content'],
        params: itemParams,
        response: {
          200: z.object({
            items: z.array(
              z.object({
                round: z.number().int().min(1),
                outcome: z.enum(['approved', 'changes_requested']),
                decidedAt: z.iso.datetime(),
                side: z.enum(['team', 'client']).optional(),
                comment: z.string().optional(),
                shown: z
                  .object({
                    body: z.string(),
                    hashtags: z.array(z.string()),
                    files: z.array(assetView),
                  })
                  .optional(),
              }),
            ),
          }),
        },
      },
    },
    async (request) => ({
      items: unwrap(
        await content.reviewRounds(
          requireContentScope(request.principal),
          request.params.brandId,
          request.params.itemId,
        ),
      ),
    }),
  );

  app.patch(
    `${base}/items/:itemId`,
    {
      config: { access: access.tenant('content.write', HELPER) },
      schema: {
        summary: 'Change the words or the plan of an item that is still being written',
        description:
          'Only for idea, draft and changes_requested items (409 otherwise). Fields left out ' +
          'stay; null clears mediaNotes or plannedAt. Drops the last guardrail check. ' +
          FIELDS_DESCRIPTION,
        tags: ['content'],
        params: itemParams,
        body: z.strictObject({
          format: z.enum(CONTENT_FORMATS).optional(),
          channel: z.enum(CONTENT_CHANNELS).optional(),
          audience: z.enum(CONTENT_AUDIENCES).optional(),
          language: z.enum(CONTENT_LANGUAGES).optional(),
          title: fields.title.optional(),
          body: fields.body.optional(),
          hashtags: fields.hashtags.optional(),
          mediaNotes: fields.mediaNotes.optional(),
          mediaLinks: fields.mediaLinks.optional(),
          plannedAt: fields.plannedAt.optional(),
          ...briefFields,
        }),
        response: { 200: itemView },
      },
    },
    async (request) =>
      unwrap(
        await content.updateItem(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.itemId,
          request.body,
        ),
      ),
  );

  app.post(
    `${base}/items/:itemId/guardrail-check`,
    {
      config: { access: access.tenant('content.write', HELPER) },
      schema: {
        summary: "Check an item against the approved profile's guardrails and store the findings",
        description:
          'Deterministic: finds the prohibited claims and avoided terms the approved Brand ' +
          'Profile lists (Thai and English, normalised) and the required disclaimers the title ' +
          'and body lack. A safety net under the human review, not a claims checker. 409 ' +
          'without an approved profile or once the item is in review.',
        tags: ['content'],
        params: itemParams,
        response: { 200: guardrailCheckView },
      },
    },
    async (request) =>
      unwrap(
        await content.checkGuardrails(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.itemId,
        ),
      ),
  );

  const simple: readonly {
    readonly path: string;
    readonly action: SimpleContentAction;
    readonly summary: string;
    readonly description: string;
  }[] = [
    {
      path: 'draft',
      action: 'start_draft',
      summary: 'Start writing an idea (idea → draft)',
      description: 'Audited as `content.draft_started`.',
    },
    {
      path: 'submit',
      action: 'submit',
      summary: 'Submit an item for review (draft or changes_requested → in_review)',
      description:
        'Runs the guardrail check, stores its findings (they never block: the reviewer sees ' +
        'them), opens a `content.review` approval request and emits `content.submitted`, all ' +
        'in one transaction. 409 without an approved profile; 400 with an empty body.',
    },
    {
      path: 'unschedule',
      action: 'unschedule',
      summary: 'Take an item off the schedule (scheduled → approved)',
      description: 'The planned time stays as a plan. Audited as `content.unscheduled`.',
    },
    {
      path: 'archive',
      action: 'archive',
      summary: 'Archive an item',
      description: 'From any status but a review (decide first) and archived.',
    },
    {
      path: 'revise',
      action: 'revise',
      summary: 'Take approved words back to a draft (approved or scheduled → draft)',
      description: 'The approval no longer applies: the item needs a new review.',
    },
  ];

  const transitionRoute = <B extends z.ZodType>(
    path: string,
    permission: Permission,
    summary: string,
    description: string,
    body: B | undefined,
    handle: (
      scope: ContentAccessScope,
      brandId: string,
      itemId: string,
      body: z.output<B>,
    ) => Promise<ContentItemDto>,
  ) => {
    app.post(
      `${base}/items/:itemId/${path}`,
      {
        // Claude on a connected computer hands a finished piece in for review (ADR 0069).
        config: {
          access: path === 'submit' ? access.tenant(permission, HELPER) : access.tenant(permission),
        },
        schema: {
          summary,
          description: `${description} 409 when the item's status does not allow it.`,
          tags: ['content'],
          params: itemParams,
          ...(body !== undefined && { body }),
          response: { 200: itemView },
        },
      },
      async (request) =>
        handle(
          requireContentScope(request.principal),
          request.params.brandId,
          request.params.itemId,
          request.body as z.output<B>,
        ),
    );
  };

  for (const route of simple) {
    transitionRoute(
      route.path,
      'content.write',
      route.summary,
      route.description,
      undefined,
      async (scope, brandId, itemId) =>
        unwrap(await content.act(scope, brandId, itemId, route.action)),
    );
  }

  const soundHeard = z
    .boolean()
    .optional()
    .describe('The person listened to the clip to the end and calls its sound good');
  const SOUND_NOTE =
    '409 `sound_not_heard` when only the sound of a clip is left to judge and `soundHeard` is ' +
    "not true; when it is, it is kept as the person's own review of the files.";

  transitionRoute(
    'pass-to-client',
    'content.review',
    'Let the client see an item (in_review → client_review)',
    `The team's look before the client's (ADR 0055). Audited as \`content.passed_to_client\`. ${SOUND_NOTE}`,
    z.strictObject({ soundHeard }),
    async (scope, brandId, itemId, body) =>
      unwrap(await content.passToClient(scope, brandId, itemId, body.soundHeard)),
  );

  transitionRoute(
    'approve',
    'content.approve',
    'Approve an item (client_review → approved; for the team also in_review → approved)',
    'Decides its `content.review` approval in the same transaction, records whether the team or ' +
      `the client decided, and emits \`content.approved\`. ${SOUND_NOTE}`,
    z.strictObject({ comment: z.string().max(MAX_COMMENT_CHARS).optional(), soundHeard }),
    async (scope, brandId, itemId, body) =>
      unwrap(
        await content.decide(scope, brandId, itemId, {
          outcome: 'approve',
          comment: body.comment,
          soundHeard: body.soundHeard,
        }),
      ),
  );

  transitionRoute(
    'request-changes',
    'content.approve',
    'Send an item back with what to change (in_review or client_review → changes_requested)',
    'The comment is required; the `content.review` approval is rejected in the same transaction.',
    z.strictObject({ comment: z.string().min(1).max(MAX_COMMENT_CHARS) }),
    async (scope, brandId, itemId, body) =>
      unwrap(
        await content.decide(scope, brandId, itemId, {
          outcome: 'request_changes',
          comment: body.comment,
        }),
      ),
  );

  transitionRoute(
    'schedule',
    'content.write',
    'Schedule an approved item (approved or scheduled → scheduled)',
    'The time must be in the future. Nothing is posted automatically: the calendar shows it.',
    z.strictObject({ plannedAt: isoTime }),
    async (scope, brandId, itemId, body) =>
      unwrap(await content.schedule(scope, brandId, itemId, body.plannedAt)),
  );

  transitionRoute(
    'publish',
    'content.write',
    'Mark an approved item as published, with its live URL',
    'publishedAt defaults to now and may not be in the future. Emits `content.published`.',
    z.strictObject({ liveUrl: httpsUrl, publishedAt: isoTime.optional() }),
    async (scope, brandId, itemId, body) =>
      unwrap(
        await content.publish(scope, brandId, itemId, {
          liveUrl: body.liveUrl,
          publishedAt: body.publishedAt,
        }),
      ),
  );

  app.put(
    `${base}/items/:itemId/metrics`,
    {
      config: { access: access.tenant('content.write') },
      schema: {
        summary: "Record a published item's results (replaces what was recorded)",
        description:
          'Whole numbers read off the platform: reach, engagements, link clicks and bookings ' +
          'the team attributes to the item. 409 before the item is published.',
        tags: ['content'],
        params: itemParams,
        body: metricsBody,
        response: { 200: recordedMetricsView },
      },
    },
    async (request) =>
      unwrap(
        await content.recordMetrics(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.itemId,
          request.body,
        ),
      ),
  );

  app.get(
    `${base}/calendar`,
    {
      config: { access: access.tenant('content.read') },
      schema: {
        summary: 'Items planned in a week (Monday to Sunday) or a month, in Bangkok time',
        description: '`from` is the first day shown and `to` the day after the last.',
        tags: ['content'],
        params: brandParams,
        querystring: z.object({
          period: z.enum(CALENDAR_PERIODS).default('week'),
          date: z.iso.date(),
        }),
        response: {
          200: z.object({
            period: z.enum(CALENDAR_PERIODS),
            from: z.iso.date(),
            to: z.iso.date(),
            items: z.array(itemView),
          }),
        },
      },
    },
    async (request) =>
      unwrap(
        await content.calendar(requireContentScope(request.principal), request.params.brandId, {
          period: request.query.period,
          date: request.query.date,
        }),
      ),
  );

  app.get(
    `${base}/metrics/summary`,
    {
      config: { access: access.tenant('content.read') },
      schema: {
        summary: 'Results per format and channel for items published in a period',
        description:
          'Bangkok days `from` to `to`, both included, at most 366 days. `published` counts the ' +
          'items, `measured` those with recorded results; the totals cover the measured ones.',
        tags: ['content'],
        params: brandParams,
        querystring: z.object({ from: z.iso.date(), to: z.iso.date() }),
        response: {
          200: z.object({
            items: z.array(
              metricsBody.extend({
                format: z.enum(CONTENT_FORMATS),
                channel: z.enum(CONTENT_CHANNELS),
                published: z.number().int(),
                measured: z.number().int(),
                saves: z.number().int().min(0),
                shares: z.number().int().min(0),
              }),
            ),
          }),
        },
      },
    },
    async (request) => ({
      items: [
        ...unwrap(
          await content.metricsSummary(
            requireTenantScope(request.principal),
            request.params.brandId,
            request.query,
          ),
        ),
      ],
    }),
  );

  done();
};
