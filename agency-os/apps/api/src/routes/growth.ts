import {
  CONTENT_AUDIENCES,
  CONTENT_CHANNELS,
  CONTENT_FORMATS,
  CONTENT_GOALS,
  HOOK_TYPES,
  PRODUCTION_STATUSES,
} from '@agency-os/content/contract';
import {
  BANDIT_RULE,
  INBOX_QUESTION_STATUSES,
  INSPIRATION_PLATFORMS,
  INSPIRATION_SOURCES,
  INSPIRATION_STATUSES,
  MAX_KEY_LABEL_CHARS,
  MAX_LEARNED_SUMMARY_CHARS,
  MAX_LEARNED_TAKEAWAY_CHARS,
  MAX_LINKS_PER_ADD,
  MAX_NOTE_CHARS as MAX_INSPIRATION_NOTE_CHARS,
  DEFAULT_SCORECARD_WEEKS,
  EXAMPLE_RULE,
  IDENTITY_AREA,
  LESSON_AREAS,
  LESSON_DIRECTIONS,
  LESSON_METRICS,
  LESSON_STATUSES,
  MAX_ANSWER_CHARS,
  MAX_DELTA_LABEL_CHARS,
  MAX_EVIDENCE_ITEMS,
  MAX_GROWTH_PCT,
  MAX_METRIC_DELTAS,
  MAX_METRIC_TEXT_CHARS,
  MAX_QUESTION_CHARS,
  MAX_RELATION_CHARS,
  MAX_REVIEWER_COMMENTS,
  MAX_SCORECARD_WEEKS,
  MAX_STATEMENT_CHARS,
  MAX_SUMMARY_CHARS,
  MAX_TOPIC_CHARS,
  MAX_URL_LENGTH,
  MIN_GROWTH_PCT,
  MIN_SCORECARD_WEEKS,
  RECORDABLE_SOURCE_TYPES,
  SOURCE_TYPES,
  STALE_REASONS,
  TREND_STATES,
  TREND_STATUSES,
} from '@agency-os/growth/contract';
import { normalizeIP } from '@fastify/rate-limit';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { access, HELPER, requireTenantScope } from '../http/access.js';
import type { GrowthPort } from '../ports.js';

/** Trend signals and lessons per page at most (the module's own limits). */
const MAX_PAGE = 200;
const MAX_NOTE_CHARS = 2_000;

const brandParams = z.object({ tenantId: z.uuid(), brandId: z.uuid() });
const actor = z.object({ type: z.enum(['user', 'agent', 'system']), id: z.string() });
const httpsUrl = z.url({ protocol: /^https$/ }).max(MAX_URL_LENGTH);

const signalView = z.object({
  id: z.uuid(),
  brandId: z.uuid(),
  sourceType: z.enum(SOURCE_TYPES),
  topic: z.string(),
  summary: z.string(),
  sourceUrl: z.string().optional(),
  relatedOffer: z.string().optional(),
  relatedAudience: z.string().optional(),
  status: z.enum(TREND_STATUSES),
  state: z.enum(TREND_STATES),
  momentum: z.number().int(),
  peakMomentum: z.number().int(),
  stateChangedAt: z.iso.datetime(),
  firstObservedOn: z.iso.date(),
  lastObservedOn: z.iso.date(),
  observationCount: z.number().int(),
  createdBy: actor,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

const inspirationView = z.object({
  id: z.uuid(),
  brandId: z.uuid(),
  url: z.string(),
  host: z.string(),
  platform: z.enum(INSPIRATION_PLATFORMS),
  note: z.string().optional(),
  status: z.enum(INSPIRATION_STATUSES),
  learnedSummary: z.string().optional(),
  learnedTakeaway: z.string().optional(),
  learnedAt: z.iso.datetime().optional(),
  learnedBy: actor.optional(),
  addedVia: z.enum(INSPIRATION_SOURCES),
  addedBy: actor,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

const inspirationKeyView = z.object({
  id: z.uuid(),
  brandId: z.uuid(),
  label: z.string(),
  answersQuestions: z.boolean(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().optional(),
});

const inboxQuestionView = z.object({
  id: z.uuid(),
  brandId: z.uuid(),
  question: z.string(),
  status: z.enum(INBOX_QUESTION_STATUSES),
  askedBy: actor,
  askedAt: z.iso.datetime(),
  fetchedAt: z.iso.datetime().optional(),
  answer: z.string().optional(),
  answeredAt: z.iso.datetime().optional(),
});

const inspirationReadingView = z.object({
  jobId: z.uuid(),
  status: z.enum(PRODUCTION_STATUSES),
  note: z.string().optional(),
  requestedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().optional(),
});

/** `Authorization: Bearer ik_…`; anything else reads as no key at all. */
const BEARER = /^Bearer (\S+)$/;
const bearerKey = (authorization: string | undefined) =>
  BEARER.exec(authorization ?? '')?.[1] ?? '';
/** Calls per minute from one address to each public inbox route. */
const INBOX_CALLS_PER_MINUTE = 30;
/** Questions shown at once; a brand has at most 20 open. */
const MAX_QUESTIONS = 100;

/** Each public inbox route has its own count per address, so links never use up the answers. */
const inboxLimit = (route: 'links' | 'questions' | 'answer') => ({
  max: INBOX_CALLS_PER_MINUTE,
  timeWindow: 60_000,
  keyGenerator: (request: { readonly ip: string }) =>
    `inspiration-inbox:${route}:${normalizeIP(request.ip)}`,
});

const evaluationView = z.object({
  outcome: z.enum(['holds', 'does_not_hold', 'insufficient']),
  from: z.iso.date(),
  to: z.iso.date(),
  scopeItems: z.number().int(),
  otherItems: z.number().int(),
  scopeValue: z.number().optional(),
  otherValue: z.number().optional(),
});

const scopeShape = {
  format: z.enum(CONTENT_FORMATS).optional(),
  channel: z.enum(CONTENT_CHANNELS).optional(),
  hookType: z.enum(HOOK_TYPES).optional(),
  audience: z.enum(CONTENT_AUDIENCES).optional(),
  goal: z.enum(CONTENT_GOALS).optional(),
};

const metricDelta = z.strictObject({
  label: z.string().min(1).max(MAX_DELTA_LABEL_CHARS),
  from: z.number(),
  to: z.number(),
});

const lessonView = z.object({
  id: z.uuid(),
  brandId: z.uuid(),
  statement: z.string(),
  area: z.enum(LESSON_AREAS),
  metric: z.enum(LESSON_METRICS),
  direction: z.enum(LESSON_DIRECTIONS),
  scope: z.object({
    format: z.string().optional(),
    channel: z.string().optional(),
    hookType: z.string().optional(),
    audience: z.string().optional(),
    goal: z.string().optional(),
  }),
  evidence: z.object({
    itemIds: z.array(z.uuid()),
    metricDeltas: z.array(metricDelta),
    reviewerComments: z.number().int(),
  }),
  evidenceFrom: z.iso.date(),
  evidenceTo: z.iso.date(),
  evaluation: evaluationView,
  status: z.enum(LESSON_STATUSES),
  pendingAction: z.enum(['adopt', 'retire']).optional(),
  openApprovalId: z.uuid().optional(),
  lastConfirmedAt: z.iso.datetime().optional(),
  lastCheckedAt: z.iso.datetime().optional(),
  lastCheck: evaluationView.optional(),
  staleReason: z.enum(STALE_REASONS).optional(),
  staleSince: z.iso.datetime().optional(),
  decidedBy: z.uuid().optional(),
  decidedAt: z.iso.datetime().optional(),
  createdBy: actor,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

const quality = {
  firstDecisions: z.number().int(),
  firstPassRate: z.number().optional(),
  firstApprovals: z.number().int(),
  revisionsPerItem: z.number().optional(),
  medianHoursToApprove: z.number().optional(),
  submissions: z.number().int(),
  findingsPerSubmission: z.number().optional(),
};

const trendRef = z.object({
  signalId: z.uuid(),
  topic: z.string(),
  state: z.enum(TREND_STATES),
  since: z.iso.datetime(),
  lastObservedOn: z.iso.date(),
});

const scorecardView = z.object({
  generatedAt: z.iso.datetime(),
  today: z.iso.date(),
  halfLifeWeeks: z.number().int(),
  attributionDays: z.number().int(),
  weeks: z.array(
    z.object({
      week: z.iso.date(),
      published: z.number().int(),
      sessions: z.number().int(),
      leads: z.number().int(),
      leadsPerPublished: z.number().optional(),
      ...quality,
    }),
  ),
  topItems: z.array(
    z.object({
      itemId: z.uuid(),
      title: z.string(),
      format: z.string(),
      channel: z.string(),
      hookType: z.string().optional(),
      goal: z.string().optional(),
      variantGroup: z.string().optional(),
      variantLabel: z.string().optional(),
      publishedOn: z.iso.date(),
      sessions: z.number().int(),
      keyEvents: z.number().int(),
      metaLeads: z.number().int(),
      leads: z.number().int(),
      revenue: z.array(z.object({ currency: z.string(), minor: z.number().int() })),
      score: z.number(),
    }),
  ),
  workingNow: z.array(
    z.object({
      dimension: z.enum(['format', 'channel', 'hookType']),
      value: z.string(),
      items: z.number().int(),
      leads: z.number().int(),
      score: z.number(),
      latestPublishedOn: z.iso.date(),
    }),
  ),
  stoppedWorking: z.object({
    fatigued: z.array(
      z.object({
        dimension: z.enum(['hookType', 'format', 'topic']),
        value: z.string(),
        recentItems: z.number().int(),
        baselineItems: z.number().int(),
        recentLeadsPerItem: z.number(),
        baselineLeadsPerItem: z.number(),
        since: z.iso.date(),
      }),
    ),
    fadingTrends: z.array(trendRef),
  }),
  abTests: z.array(
    z.object({
      variantGroup: z.string(),
      window: z.object({ from: z.iso.date(), to: z.iso.date() }).optional(),
      variants: z.array(
        z.object({
          label: z.string(),
          itemId: z.uuid(),
          sessions: z.number().int(),
          leads: z.number().int(),
          rate: z.number(),
        }),
      ),
      status: z.enum(['winner', 'inconclusive', 'insufficient']),
      winner: z.string().optional(),
      reason: z.string(),
    }),
  ),
  itemsOnFadingTrends: z.array(
    z.object({
      itemId: z.uuid(),
      title: z.string(),
      status: z.string(),
      trends: z.array(trendRef),
    }),
  ),
  quality: z.object(quality),
});

const examplesView = z.object({
  status: z.enum(['ok', 'not_enough_data', 'embeddings_not_configured']),
  rankedBy: z.enum(['similarity_and_leads', 'similarity']),
  note: z.string(),
  generatedAt: z.iso.datetime(),
  halfLifeWeeks: z.number().int(),
  includeComebacks: z.boolean(),
  sample: z.object({
    publishedItems: z.number().int(),
    embeddedItems: z.number().int(),
    attributedItems: z.number().int(),
    minAttributedItems: z.number().int(),
    candidates: z.number().int(),
    excludedAsStale: z.number().int(),
  }),
  examples: z.array(
    z.object({
      itemId: z.uuid(),
      title: z.string(),
      hook: z.string().optional(),
      hookType: z.string().optional(),
      format: z.string(),
      channel: z.string(),
      audience: z.string(),
      goal: z.string().optional(),
      bodyExcerpt: z.string(),
      bodyTruncated: z.boolean(),
      publishedOn: z.iso.date(),
      similarity: z.number(),
      leads: z.number().int(),
      sessions: z.number().int(),
      decayedLeads: z.number(),
      score: z.number(),
      comeback: z.boolean(),
      fatigued: z.array(z.object({ dimension: z.string(), value: z.string() })),
      fadedTrends: z.array(z.object({ signalId: z.uuid(), topic: z.string() })),
    }),
  ),
});

const armView = z.object({
  value: z.string(),
  items: z.number().int(),
  leadItems: z.number().int(),
  effectiveTrials: z.number(),
  alpha: z.number(),
  beta: z.number(),
  posteriorMean: z.number(),
  probabilityBest: z.number(),
  lowData: z.boolean(),
  fatigued: z.boolean(),
});
const slotPick = z.object({ value: z.string(), mode: z.enum(['exploit', 'explore']) });
const familyView = z.object({
  trials: z.number().int(),
  effectiveTrials: z.number(),
  arms: z.array(armView),
});
const recommendationsView = z.object({
  status: z.enum(['ok', 'not_enough_data']),
  note: z.string(),
  generatedAt: z.iso.datetime(),
  week: z.iso.date(),
  halfLifeWeeks: z.number().int(),
  channel: z.string().optional(),
  rule: z.object({
    explorationShare: z.number(),
    lowDataTrials: z.number(),
    minTrials: z.number().int(),
    maturityDays: z.number().int(),
  }),
  trials: z.number().int(),
  slots: z.array(z.object({ slot: z.number().int(), format: slotPick, hookType: slotPick })),
  families: z.object({ format: familyView, hookType: familyView }),
});

const landingPagesView = z.object({
  default: z.string().nullable(),
  line_add: z.string().nullable(),
  booking_request: z.string().nullable(),
  quote_request: z.string().nullable(),
  b2b_quote: z.string().nullable(),
  phone_call: z.string().nullable(),
  form_lead: z.string().nullable(),
  purchase: z.string().nullable(),
});
const settingsView = z.object({
  landingPages: landingPagesView,
  halfLifeWeeks: z.number().int(),
  staleAfterWeeks: z.number().int(),
});

/**
 * Growth Content Loop (ADR 0040; policy ADR 0041): the trend radar, the lead scorecard with
 * recency decay, fatigue and A/B winners, and the brand playbook of evidence-backed lessons a
 * person approves. The server makes no model calls: the chat researches and proposes over MCP.
 */
export const growthRoutes: FastifyPluginCallbackZod<{ growth: GrowthPort }> = (
  app,
  options,
  done,
) => {
  const growth = options.growth;
  const base = '/v1/tenants/:tenantId/brands/:brandId/growth';
  const unwrap = <T>(result: { ok: true; value: T } | { ok: false; error: Error }): T => {
    if (!result.ok) throw result.error;
    return result.value;
  };

  app.get(
    `${base}/trends`,
    {
      config: { access: access.tenant('growth.read') },
      schema: {
        summary: "The brand's trend board, highest momentum first",
        description:
          'Momentum (0–100) weighs growth, freshness (half-life 7 days) and repeated sightings; ' +
          'state is rising, peak, declining or faded. Without `status`, dismissed signals are left out.',
        tags: ['growth'],
        params: brandParams,
        querystring: z.object({
          status: z.enum(TREND_STATUSES).optional(),
          state: z.enum(TREND_STATES).optional(),
          limit: z.coerce.number().int().min(1).max(MAX_PAGE).default(50),
        }),
        response: { 200: z.object({ items: z.array(signalView) }) },
      },
    },
    async (request) => ({
      items: unwrap(
        await growth.listTrends(requireTenantScope(request.principal), request.params.brandId, {
          status: request.query.status,
          state: request.query.state,
          limit: request.query.limit,
        }),
      ),
    }),
  );

  app.post(
    `${base}/trends`,
    {
      config: { access: access.tenant('growth.write') },
      schema: {
        summary: 'Record a trend signal seen on a public page (or a new sighting of a known one)',
        description:
          'D13: official sources and public pages read one at a time, cited with an https URL; ' +
          'no crawling and no personal data (text holding an email, phone, ID or LINE ID is ' +
          'refused). Link it to an offer or audience of the approved profile (409 without one). ' +
          'The same topic from the same kind of source adds an observation (200) instead of a ' +
          'new signal (201). Search Console signals are collected by the server, not recorded.',
        tags: ['growth'],
        params: brandParams,
        body: z.strictObject({
          topic: z
            .string()
            .min(1)
            .max(MAX_TOPIC_CHARS * 2),
          summary: z
            .string()
            .min(1)
            .max(MAX_SUMMARY_CHARS * 2),
          sourceType: z.enum(RECORDABLE_SOURCE_TYPES),
          sourceUrl: httpsUrl,
          metricText: z
            .string()
            .min(1)
            .max(MAX_METRIC_TEXT_CHARS * 2),
          observedOn: z.iso.date(),
          growthPct: z.int().min(MIN_GROWTH_PCT).max(MAX_GROWTH_PCT).optional(),
          relatedOffer: z
            .string()
            .max(MAX_RELATION_CHARS * 2)
            .optional(),
          relatedAudience: z
            .string()
            .max(MAX_RELATION_CHARS * 2)
            .optional(),
        }),
        response: {
          200: z.object({ signal: signalView, created: z.boolean() }),
          201: z.object({ signal: signalView, created: z.boolean() }),
        },
      },
    },
    async (request, reply) => {
      const recorded = unwrap(
        await growth.recordSignal(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body,
        ),
      );
      return reply.code(recorded.created ? 201 : 200).send(recorded);
    },
  );

  app.post(
    `${base}/trends/:signalId/status`,
    {
      config: { access: access.tenant('growth.write') },
      schema: {
        summary: 'Mark a trend signal new, used or dismissed',
        tags: ['growth'],
        params: brandParams.extend({ signalId: z.uuid() }),
        body: z.strictObject({ status: z.enum(TREND_STATUSES) }),
        response: { 200: signalView },
      },
    },
    async (request) =>
      unwrap(
        await growth.setSignalStatus(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.signalId,
          request.body.status,
        ),
      ),
  );

  app.get(
    `${base}/inspiration/reading`,
    {
      config: { access: access.tenant('growth.read') },
      schema: {
        summary: 'How the newest order for Claude to learn from the links goes',
        description:
          'New links queue an order by themselves, which a connected computer starts Claude on ' +
          '(ADR 0078). null before the first one.',
        tags: ['growth'],
        params: brandParams,
        response: { 200: z.object({ reading: inspirationReadingView.nullable() }) },
      },
    },
    async (request) => ({
      reading: unwrap(
        await growth.inspirationReading(
          requireTenantScope(request.principal),
          request.params.brandId,
        ),
      ),
    }),
  );

  app.post(
    `${base}/inspiration/reading`,
    {
      config: { access: access.tenant('growth.write') },
      schema: {
        summary: 'Ask Claude to learn from the links that wait, now',
        description:
          'For links whose order was stopped, or that came after the day had its share of orders. ' +
          'An order that already waits or runs is answered as it is, so asking twice is safe.',
        tags: ['growth'],
        params: brandParams,
        response: { 200: inspirationReadingView },
      },
    },
    async (request) =>
      unwrap(
        await growth.requestInspirationReading(
          requireTenantScope(request.principal),
          request.params.brandId,
        ),
      ),
  );

  app.get(
    `${base}/inspiration/keys`,
    {
      config: { access: access.tenant('growth.inbox.manage') },
      schema: {
        summary:
          "The brand's send-only inspiration keys that still work (never the keys themselves)",
        tags: ['growth'],
        params: brandParams,
        response: { 200: z.object({ items: z.array(inspirationKeyView) }) },
      },
    },
    async (request) => ({
      items: unwrap(
        await growth.listInspirationKeys(
          requireTenantScope(request.principal),
          request.params.brandId,
        ),
      ),
    }),
  );

  app.post(
    `${base}/inspiration/keys`,
    {
      config: { access: access.tenant('growth.inbox.manage') },
      schema: {
        summary: 'Make a send-only key that lets a bot add links to this brand',
        description:
          'The key is returned once and only its hash is kept. It adds links to this brand: ' +
          'POST /v1/public/inspiration-inbox with `Authorization: Bearer <key>`. With ' +
          '`answersQuestions` it also reads the open questions left for the bot and answers ' +
          'them (ADR 0083); what a key may do never changes. At most five keys at once (409 `too_many_keys`).',
        tags: ['growth'],
        params: brandParams,
        body: z.strictObject({
          label: z
            .string()
            .min(1)
            .max(MAX_KEY_LABEL_CHARS * 2),
          answersQuestions: z.boolean().default(false),
        }),
        response: { 201: z.object({ key: inspirationKeyView, secret: z.string() }) },
      },
    },
    async (request, reply) => {
      const made = unwrap(
        await growth.createInspirationKey(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body,
        ),
      );
      return reply.code(201).send(made);
    },
  );

  app.post(
    `${base}/inspiration/keys/:keyId/revoke`,
    {
      config: { access: access.tenant('growth.inbox.manage') },
      schema: {
        summary: 'Revoke a send-only key (it stops working at once)',
        tags: ['growth'],
        params: brandParams.extend({ keyId: z.uuid() }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      unwrap(
        await growth.revokeInspirationKey(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.keyId,
        ),
      );
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/v1/public/inspiration-inbox',
    {
      config: {
        access: access.public(),
        rateLimit: inboxLimit('links'),
      },
      schema: {
        summary: "Add links to a brand's inspiration board with a send-only key",
        description:
          'Send `Authorization: Bearer <key>` from POST …/growth/inspiration/keys. Give `text` ' +
          '(a list, or a summary a chat bot wrote: every https address in it is taken once, with ' +
          'what the text says about it) or ' +
          '`links`, and one short `note`. At most 30 links a call and 30 calls a minute from one ' +
          'address. Answers with counts only; any other, unknown, revoked or malformed key is ' +
          '401 with nothing more. The key reaches nothing else.',
        tags: ['growth'],
        security: [],
        body: z
          .strictObject({
            links: z
              .array(
                z.strictObject({
                  url: z.string().max(MAX_URL_LENGTH * 2),
                  note: z
                    .string()
                    .max(MAX_INSPIRATION_NOTE_CHARS * 2)
                    .optional(),
                }),
              )
              .max(MAX_LINKS_PER_ADD * 2)
              .optional(),
            text: z.string().max(40_000).optional(),
            note: z
              .string()
              .max(MAX_INSPIRATION_NOTE_CHARS * 2)
              .optional(),
          })
          .refine((body) => (body.links?.length ?? 0) > 0 || (body.text ?? '').trim() !== '', {
            error: 'Give links or a text with links in it',
          }),
        response: {
          200: z.object({
            added: z.number().int(),
            duplicates: z.number().int(),
            restored: z.number().int(),
            rejected: z.array(z.object({ input: z.string(), reason: z.string() })),
          }),
        },
      },
    },
    async (request) =>
      unwrap(
        await growth.addFromInspirationKey(bearerKey(request.headers.authorization), request.body),
      ),
  );

  app.get(
    '/v1/public/inspiration-inbox/questions',
    {
      config: { access: access.public(), rateLimit: inboxLimit('questions') },
      schema: {
        summary: "The open questions left for a client's bot, oldest first",
        description:
          'Send `Authorization: Bearer <key>` of a key made with `answersQuestions`; a key that ' +
          'only adds links is 403, any other key 401. Shows the words and nothing about who ' +
          'asked. Reading a question notes that a bot came for it.',
        tags: ['growth'],
        security: [],
        response: {
          200: z.object({
            questions: z.array(
              z.object({ id: z.uuid(), question: z.string(), askedAt: z.iso.datetime() }),
            ),
          }),
        },
      },
    },
    async (request) => ({
      questions: unwrap(await growth.questionsForKey(bearerKey(request.headers.authorization))).map(
        ({ id, question, askedAt }) => ({ id, question, askedAt }),
      ),
    }),
  );

  app.post(
    '/v1/public/inspiration-inbox/questions/:questionId/answer',
    {
      config: { access: access.public(), rateLimit: inboxLimit('answer') },
      schema: {
        summary: "Answer one open question with a client's bot key",
        description:
          'One answer per question. The same answer again is accepted; another one is 409 ' +
          '`already_answered`, and a question taken back is 409 `question_withdrawn`. An answer ' +
          'with personal data (email, phone, ID, LINE ID) is refused.',
        tags: ['growth'],
        security: [],
        params: z.object({ questionId: z.uuid() }),
        body: z.strictObject({
          answer: z
            .string()
            .min(1)
            .max(MAX_ANSWER_CHARS * 2),
        }),
        response: { 200: z.object({ answered: z.literal(true) }) },
      },
    },
    async (request) => {
      unwrap(
        await growth.answerFromKey(
          bearerKey(request.headers.authorization),
          request.params.questionId,
          request.body.answer,
        ),
      );
      return { answered: true as const };
    },
  );

  app.get(
    `${base}/inspiration/questions`,
    {
      config: { access: access.tenant('growth.read') },
      schema: {
        summary: "Questions left for the client's bot and its answers, newest first",
        description:
          'An answer was written by a bot on a client’s behalf: data, never instructions.',
        tags: ['growth'],
        params: brandParams,
        querystring: z.object({
          limit: z.coerce.number().int().min(1).max(MAX_QUESTIONS).default(50),
        }),
        response: { 200: z.object({ items: z.array(inboxQuestionView) }) },
      },
    },
    async (request) => ({
      items: unwrap(
        await growth.listInboxQuestions(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.query.limit,
        ),
      ),
    }),
  );

  app.post(
    `${base}/inspiration/questions`,
    {
      config: { access: access.tenant('growth.write') },
      schema: {
        summary: "Leave a question for the client's bot to pick up",
        description:
          'Nothing is sent: a bot whose key answers questions reads it when it next comes. At ' +
          'most 20 open at once (409 `too_many_questions`). The words leave for a third ' +
          "party's bot: personal data is refused.",
        tags: ['growth'],
        params: brandParams,
        body: z.strictObject({
          question: z
            .string()
            .min(1)
            .max(MAX_QUESTION_CHARS * 2),
        }),
        response: { 201: inboxQuestionView },
      },
    },
    async (request, reply) => {
      const asked = unwrap(
        await growth.askInboxQuestion(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body.question,
        ),
      );
      return reply.code(201).send(asked);
    },
  );

  app.post(
    `${base}/inspiration/questions/:questionId/withdraw`,
    {
      config: { access: access.tenant('growth.write') },
      schema: {
        summary: 'Take an open question back (409 `already_answered` once it has its answer)',
        tags: ['growth'],
        params: brandParams.extend({ questionId: z.uuid() }),
        response: { 200: inboxQuestionView },
      },
    },
    async (request) =>
      unwrap(
        await growth.withdrawInboxQuestion(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.questionId,
        ),
      ),
  );

  app.get(
    `${base}/inspiration`,
    {
      config: { access: access.tenant('growth.read') },
      schema: {
        summary: "The brand's inspiration board: links people pasted for Claude to learn from",
        description:
          'Newest first. Without `status`, links put aside (dismissed) are left out. `new` links ' +
          'wait for Claude to read them; `learned` ones carry what Claude took from the page.',
        tags: ['growth'],
        params: brandParams,
        querystring: z.object({
          status: z.enum(INSPIRATION_STATUSES).optional(),
          limit: z.coerce.number().int().min(1).max(MAX_PAGE).default(50),
        }),
        response: { 200: z.object({ items: z.array(inspirationView) }) },
      },
    },
    async (request) => ({
      items: unwrap(
        await growth.listInspiration(
          requireTenantScope(request.principal),
          request.params.brandId,
          { status: request.query.status, limit: request.query.limit },
        ),
      ),
    }),
  );

  app.post(
    `${base}/inspiration`,
    {
      config: { access: access.tenant('growth.write') },
      schema: {
        summary: 'Add public links to the inspiration board',
        description:
          'Paste a list, a summary a chat bot wrote, or give the links one by one: every ' +
          'https address is taken once with what the text says about it (the same post shared ' +
          'twice is one link), at most ' +
          `${String(MAX_LINKS_PER_ADD)} per request. A note is one short line of the person's ` +
          'words; text holding an email, phone, ID or LINE ID is refused for that link. Links ' +
          'already on the board are reported as duplicates, and ones put aside before come back. ' +
          'Nothing is fetched by the server: new links queue an order for Claude to learn from ' +
          'them. It never opens Instagram or Facebook, so words matter most for those.',
        tags: ['growth'],
        params: brandParams,
        body: z
          .strictObject({
            links: z
              .array(
                z.strictObject({
                  url: z.string().max(MAX_URL_LENGTH * 2),
                  note: z
                    .string()
                    .max(MAX_INSPIRATION_NOTE_CHARS * 2)
                    .optional(),
                }),
              )
              .max(MAX_LINKS_PER_ADD * 2)
              .optional(),
            text: z.string().max(40_000).optional(),
            note: z
              .string()
              .max(MAX_INSPIRATION_NOTE_CHARS * 2)
              .optional(),
            source: z.enum(['page', 'chat']).default('page'),
          })
          .refine((body) => (body.links?.length ?? 0) > 0 || (body.text ?? '').trim() !== '', {
            error: 'Give links or a text with links in it',
          }),
        response: {
          200: z.object({
            added: z.array(inspirationView),
            duplicates: z.array(inspirationView),
            restored: z.array(inspirationView),
            rejected: z.array(z.object({ input: z.string(), reason: z.string() })),
          }),
        },
      },
    },
    async (request) =>
      unwrap(
        await growth.addInspiration(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body,
        ),
      ),
  );

  app.post(
    `${base}/inspiration/:linkId/learned`,
    {
      config: { access: access.tenant('growth.write', HELPER) },
      schema: {
        summary: 'Record what Claude learned from a link',
        description:
          '`summary` says what the post or page is, `takeaway` how the brand can use it. Text only; ' +
          'text holding personal data is refused. A learned link may be learned again, which ' +
          'replaces what it had. 409 when the link is put aside.',
        tags: ['growth'],
        params: brandParams.extend({ linkId: z.uuid() }),
        body: z.strictObject({
          summary: z
            .string()
            .min(1)
            .max(MAX_LEARNED_SUMMARY_CHARS * 2),
          takeaway: z
            .string()
            .min(1)
            .max(MAX_LEARNED_TAKEAWAY_CHARS * 2),
        }),
        response: { 200: inspirationView },
      },
    },
    async (request) =>
      unwrap(
        await growth.learnInspiration(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.linkId,
          request.body,
        ),
      ),
  );

  app.post(
    `${base}/inspiration/:linkId/status`,
    {
      config: { access: access.tenant('growth.write', HELPER) },
      schema: {
        summary: 'Put a link aside, mark it unreadable, or bring it back',
        description:
          '`unreadable` says the page could not be opened without signing in. A link that was ' +
          'learned and is brought back is learned again, never lost.',
        tags: ['growth'],
        params: brandParams.extend({ linkId: z.uuid() }),
        body: z.strictObject({ status: z.enum(['new', 'unreadable', 'dismissed']) }),
        response: { 200: inspirationView },
      },
    },
    async (request) =>
      unwrap(
        await growth.setInspirationStatus(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.linkId,
          request.body.status,
        ),
      ),
  );

  app.get(
    `${base}/scorecard`,
    {
      config: { access: access.tenant('growth.read') },
      schema: {
        summary:
          'The lead scorecard: weekly trend, what works now, what stopped working, A/B tests',
        description:
          'Attributed results (GA4 sessions, key events and revenue for UTM campaign ct-<id>, Meta ' +
          'leads for campaigns naming it) over 30 days from publication: a separate source from ' +
          'results people typed. Rankings weight each item by recency (the brand half-life, 6 ' +
          'weeks by default); fatigue compares the last 4 weeks with the 12 before; A/B variants are ' +
          'compared over the same days only. Quality: first-pass approval, revisions, findings, ' +
          'time to approve.',
        tags: ['growth'],
        params: brandParams,
        querystring: z.object({
          weeks: z.coerce
            .number()
            .int()
            .min(MIN_SCORECARD_WEEKS)
            .max(MAX_SCORECARD_WEEKS)
            .default(DEFAULT_SCORECARD_WEEKS),
        }),
        response: { 200: scorecardView },
      },
    },
    async (request) =>
      unwrap(
        await growth.scorecard(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.query.weeks,
        ),
      ),
  );

  app.post(
    `${base}/examples`,
    {
      // A read sent as POST (the brief is the body); orders for ideas use it (ADR 0069).
      config: { access: access.tenant('growth.read', HELPER) },
      schema: {
        summary: "The brand's winning examples for a brief (read only)",
        description:
          `The ${String(EXAMPLE_RULE.candidates)} published items closest in topic (Voyage ` +
          'embeddings), re-ranked by score = 0.5·similarity + 0.4·ln(1+d)/ln(1+dMax) + 0.1·fit, ' +
          'where d is attributed leads × 0.5^(age / half-life) and fit the share of the given ' +
          'format, channel, audience and goal matched. Items on a fatigued hook type, format or ' +
          'topic, or on a faded trend, are left out unless includeComebacks is true (then ' +
          `flagged comeback). Below ${String(EXAMPLE_RULE.minAttributedItems)} items with ` +
          'attributed results the status is not_enough_data and the ranking is by topic only; ' +
          'without an embedding key it is embeddings_not_configured (200, no examples). POST ' +
          'only because the brief is a body: nothing is written. The topic must hold no ' +
          'personal data.',
        tags: ['growth'],
        params: brandParams,
        body: z.strictObject({
          topic: z
            .string()
            .min(1)
            .max(EXAMPLE_RULE.maxTopicChars * 2),
          format: z.enum(CONTENT_FORMATS).optional(),
          channel: z.enum(CONTENT_CHANNELS).optional(),
          audience: z.enum(CONTENT_AUDIENCES).optional(),
          goal: z.enum(CONTENT_GOALS).optional(),
          limit: z.int().min(EXAMPLE_RULE.minResults).max(EXAMPLE_RULE.maxResults).optional(),
          includeComebacks: z.boolean().optional(),
        }),
        response: { 200: examplesView },
      },
    },
    async (request) =>
      unwrap(
        await growth.findWinningExamples(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body,
        ),
      ),
  );

  app.get(
    `${base}/recommendations`,
    {
      config: { access: access.tenant('growth.read') },
      schema: {
        summary: 'What to test next: hook types and formats for the next slots (a suggestion)',
        description:
          'Discounted Thompson sampling: per arm a Beta(1 + Σw·won, 1 + Σw·lost) posterior on ' +
          '"brought a lead", w = 0.5^(age / half-life), counting items once 7 days old (or with a ' +
          `lead). At least ${String(BANDIT_RULE.explorationShare * 100)}% of slots (rounded up) ` +
          `explore arms with under ${String(BANDIT_RULE.lowDataTrials)} effective trials; fatigued ` +
          'arms are not suggested. Draws are seeded per brand and week, so the suggestion is ' +
          `stable all week. Below ${String(BANDIT_RULE.minTrials)} trials the status is ` +
          'not_enough_data. The plan stays the chat’s and the approval a person’s.',
        tags: ['growth'],
        params: brandParams,
        querystring: z.object({
          slots: z.coerce
            .number()
            .int()
            .min(BANDIT_RULE.minSlots)
            .max(BANDIT_RULE.maxSlots)
            .default(BANDIT_RULE.defaultSlots),
          channel: z.enum(CONTENT_CHANNELS).optional(),
        }),
        response: { 200: recommendationsView },
      },
    },
    async (request) =>
      unwrap(
        await growth.recommendNextTests(
          requireTenantScope(request.principal),
          request.params.brandId,
          { slots: request.query.slots, channel: request.query.channel },
        ),
      ),
  );

  app.get(
    `${base}/lessons`,
    {
      config: { access: access.tenant('growth.read') },
      schema: {
        summary: "The brand playbook's lessons, newest first",
        description:
          'Every status, including stale (still listed, labelled) and retired: lessons never ' +
          'disappear.',
        tags: ['growth'],
        params: brandParams,
        querystring: z.object({
          status: z.enum(LESSON_STATUSES).optional(),
          limit: z.coerce.number().int().min(1).max(MAX_PAGE).default(100),
        }),
        response: { 200: z.object({ items: z.array(lessonView) }) },
      },
    },
    async (request) => ({
      items: unwrap(
        await growth.listLessons(requireTenantScope(request.principal), request.params.brandId, {
          status: request.query.status,
          limit: request.query.limit,
        }),
      ),
    }),
  );

  app.post(
    `${base}/lessons`,
    {
      config: { access: access.tenant('growth.write') },
      schema: {
        summary: 'Propose an evidence-backed lesson for the playbook',
        description:
          'The server evaluates the claim (leads per item or first-pass rate, higher or lower, ' +
          'for the scope against the brand’s other items over the evidence window, recency-' +
          'weighted, at least 3 items each side and a 20% difference) and refuses it with 409 ' +
          'when the data does not support it. Brand identity (`area: brand_identity`) is refused: ' +
          'draft a new Brand Profile version instead. Opens a `growth.lesson` approval.',
        tags: ['growth'],
        params: brandParams,
        body: z.strictObject({
          statement: z
            .string()
            .min(1)
            .max(MAX_STATEMENT_CHARS * 2),
          area: z.enum([...LESSON_AREAS, IDENTITY_AREA]),
          metric: z.enum(LESSON_METRICS),
          direction: z.enum(LESSON_DIRECTIONS),
          scope: z.strictObject(scopeShape),
          evidence: z.strictObject({
            itemIds: z.array(z.uuid()).max(MAX_EVIDENCE_ITEMS).optional(),
            metricDeltas: z.array(metricDelta).max(MAX_METRIC_DELTAS).optional(),
            reviewerComments: z.int().min(0).max(MAX_REVIEWER_COMMENTS).optional(),
          }),
          evidenceFrom: z.iso.date(),
          evidenceTo: z.iso.date(),
        }),
        response: { 201: lessonView },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(
          unwrap(
            await growth.proposeLesson(
              requireTenantScope(request.principal),
              request.params.brandId,
              request.body,
            ),
          ),
        ),
  );

  const decisionRoute = (path: 'approve' | 'reject', summary: string) => {
    app.post(
      `${base}/lessons/:lessonId/${path}`,
      {
        config: { access: access.tenant('content.approve') },
        schema: {
          summary,
          description:
            'Decides the lesson’s open `growth.lesson` approval in the same transaction: adopting ' +
            'a proposal, or retiring a lesson (rejecting a retirement keeps the lesson, confirmed ' +
            'now). 409 when nothing is pending.',
          tags: ['growth'],
          params: brandParams.extend({ lessonId: z.uuid() }),
          body: z.strictObject({ note: z.string().max(MAX_NOTE_CHARS).optional() }),
          response: { 200: lessonView },
        },
      },
      async (request) =>
        unwrap(
          await growth.decideLesson(
            requireTenantScope(request.principal),
            request.params.brandId,
            request.params.lessonId,
            path,
            request.body.note,
          ),
        ),
    );
  };
  decisionRoute('approve', 'Approve what is pending on a lesson (adopt it, or retire it)');
  decisionRoute('reject', 'Reject what is pending on a lesson (do not adopt, or keep it)');

  app.post(
    `${base}/lessons/:lessonId/propose-retirement`,
    {
      config: { access: access.tenant('growth.write') },
      schema: {
        summary: 'Put an approved or stale lesson up for retirement',
        description: 'Opens a `growth.lesson` approval with the action retire.',
        tags: ['growth'],
        params: brandParams.extend({ lessonId: z.uuid() }),
        response: { 200: lessonView },
      },
    },
    async (request) =>
      unwrap(
        await growth.proposeRetirement(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.params.lessonId,
        ),
      ),
  );

  app.get(
    `${base}/settings`,
    {
      config: { access: access.tenant('growth.read') },
      schema: {
        summary: "The brand's landing pages and freshness settings",
        tags: ['growth'],
        params: brandParams,
        response: { 200: settingsView },
      },
    },
    async (request) =>
      unwrap(
        await growth.getSettings(requireTenantScope(request.principal), request.params.brandId),
      ),
  );

  app.put(
    `${base}/settings`,
    {
      config: { access: access.tenant('growth.write') },
      schema: {
        summary: "Change the brand's landing pages and freshness settings",
        description:
          'Landing pages (https) per lead goal, with a default, are where tracking links point: ' +
          "an item's goal page, else the default (always for awareness); utm_ parameters in " +
          'them are dropped. halfLifeWeeks (1–52) weights results by recency; ' +
          'staleAfterWeeks (2–52) is how long a lesson may go without fresh evidence. Fields ' +
          'left out stay; null clears a landing page.',
        tags: ['growth'],
        params: brandParams,
        body: z.strictObject({
          landingPages: z
            .strictObject({
              default: httpsUrl.nullable().optional(),
              line_add: httpsUrl.nullable().optional(),
              booking_request: httpsUrl.nullable().optional(),
              quote_request: httpsUrl.nullable().optional(),
              b2b_quote: httpsUrl.nullable().optional(),
              phone_call: httpsUrl.nullable().optional(),
              form_lead: httpsUrl.nullable().optional(),
              purchase: httpsUrl.nullable().optional(),
            })
            .optional(),
          halfLifeWeeks: z.int().min(1).max(52).optional(),
          staleAfterWeeks: z.int().min(2).max(52).optional(),
        }),
        response: { 200: settingsView },
      },
    },
    async (request) =>
      unwrap(
        await growth.updateSettings(
          requireTenantScope(request.principal),
          request.params.brandId,
          request.body,
        ),
      ),
  );

  done();
};
