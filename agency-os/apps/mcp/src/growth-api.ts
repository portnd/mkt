import { z } from 'zod';
import type { Send } from './pipeline-api.js';

/**
 * The Growth Content Loop part of the Agency OS API (ADR 0040), as the MCP server reads it:
 * trend signals, the lead scorecard, the playbook and the brand's freshness settings. Every
 * response is validated; text inside it (topics, summaries, statements) was written by people,
 * the chat or strangers on public pages, and the tools say so.
 */

const uuid = z.uuid();
const isoDate = z.iso.date();
const int = z.int();

export const trendSignalSchema = z.object({
  id: uuid,
  brandId: uuid,
  sourceType: z.string(),
  topic: z.string(),
  summary: z.string(),
  sourceUrl: z.string().optional(),
  relatedOffer: z.string().optional(),
  relatedAudience: z.string().optional(),
  status: z.string(),
  state: z.string(),
  momentum: int,
  peakMomentum: int,
  stateChangedAt: z.string(),
  firstObservedOn: isoDate,
  lastObservedOn: isoDate,
  observationCount: int,
});
const trendsSchema = z.object({ items: z.array(trendSignalSchema) });
const recordedSchema = z.object({ signal: trendSignalSchema, created: z.boolean() });

export const inspirationLinkSchema = z.object({
  id: uuid,
  brandId: uuid,
  url: z.string(),
  host: z.string(),
  platform: z.string(),
  note: z.string().optional(),
  status: z.string(),
  learnedSummary: z.string().optional(),
  learnedTakeaway: z.string().optional(),
  learnedAt: z.string().optional(),
  addedVia: z.string(),
  createdAt: z.string(),
});
const inspirationListSchema = z.object({ items: z.array(inspirationLinkSchema) });
const inspirationAddedSchema = z.object({
  added: z.array(inspirationLinkSchema),
  duplicates: z.array(inspirationLinkSchema),
  restored: z.array(inspirationLinkSchema),
  rejected: z.array(z.object({ input: z.string(), reason: z.string() })),
});

export const inboxQuestionSchema = z.object({
  id: uuid,
  question: z.string(),
  status: z.string(),
  askedAt: z.string(),
  fetchedAt: z.string().optional(),
  answer: z.string().optional(),
  answeredAt: z.string().optional(),
});
const inboxQuestionsSchema = z.object({ items: z.array(inboxQuestionSchema) });

const evaluationSchema = z.object({
  outcome: z.string(),
  from: isoDate,
  to: isoDate,
  scopeItems: int,
  otherItems: int,
  scopeValue: z.number().optional(),
  otherValue: z.number().optional(),
});

export const lessonSchema = z.object({
  id: uuid,
  brandId: uuid,
  statement: z.string(),
  area: z.string(),
  metric: z.string(),
  direction: z.string(),
  scope: z.object({
    format: z.string().optional(),
    channel: z.string().optional(),
    hookType: z.string().optional(),
    audience: z.string().optional(),
    goal: z.string().optional(),
  }),
  evidence: z.object({
    itemIds: z.array(z.string()),
    metricDeltas: z.array(z.object({ label: z.string(), from: z.number(), to: z.number() })),
    reviewerComments: int,
  }),
  evidenceFrom: isoDate,
  evidenceTo: isoDate,
  evaluation: evaluationSchema,
  status: z.string(),
  pendingAction: z.string().optional(),
  lastConfirmedAt: z.string().optional(),
  lastCheckedAt: z.string().optional(),
  lastCheck: evaluationSchema.optional(),
  staleReason: z.string().optional(),
  staleSince: z.string().optional(),
  createdAt: z.string(),
});
const lessonsSchema = z.object({ items: z.array(lessonSchema) });

const qualityShape = {
  firstDecisions: int,
  firstPassRate: z.number().optional(),
  firstApprovals: int,
  revisionsPerItem: z.number().optional(),
  medianHoursToApprove: z.number().optional(),
  submissions: int,
  findingsPerSubmission: z.number().optional(),
};
const trendRefSchema = z.object({
  signalId: z.string(),
  topic: z.string(),
  state: z.string(),
  since: z.string(),
  lastObservedOn: isoDate,
});

export const scorecardSchema = z.object({
  today: isoDate,
  halfLifeWeeks: int,
  attributionDays: int,
  weeks: z.array(
    z.object({
      week: isoDate,
      published: int,
      sessions: int,
      leads: int,
      leadsPerPublished: z.number().optional(),
      ...qualityShape,
    }),
  ),
  topItems: z.array(
    z.object({
      itemId: z.string(),
      title: z.string(),
      format: z.string(),
      channel: z.string(),
      hookType: z.string().optional(),
      goal: z.string().optional(),
      variantGroup: z.string().optional(),
      variantLabel: z.string().optional(),
      publishedOn: isoDate,
      sessions: int,
      keyEvents: int,
      metaLeads: int,
      leads: int,
      score: z.number(),
    }),
  ),
  workingNow: z.array(
    z.object({
      dimension: z.string(),
      value: z.string(),
      items: int,
      leads: int,
      score: z.number(),
      latestPublishedOn: isoDate,
    }),
  ),
  stoppedWorking: z.object({
    fatigued: z.array(
      z.object({
        dimension: z.string(),
        value: z.string(),
        recentItems: int,
        baselineItems: int,
        recentLeadsPerItem: z.number(),
        baselineLeadsPerItem: z.number(),
        since: isoDate,
      }),
    ),
    fadingTrends: z.array(trendRefSchema),
  }),
  abTests: z.array(
    z.object({
      variantGroup: z.string(),
      window: z.object({ from: isoDate, to: isoDate }).optional(),
      variants: z.array(
        z.object({
          label: z.string(),
          itemId: z.string(),
          sessions: int,
          leads: int,
          rate: z.number(),
        }),
      ),
      status: z.string(),
      winner: z.string().optional(),
      reason: z.string(),
    }),
  ),
  itemsOnFadingTrends: z.array(
    z.object({
      itemId: z.string(),
      title: z.string(),
      status: z.string(),
      trends: z.array(trendRefSchema),
    }),
  ),
  quality: z.object(qualityShape),
});

export const growthSettingsSchema = z.object({
  landingPages: z.object({
    default: z.string().nullable(),
    line_add: z.string().nullable(),
    booking_request: z.string().nullable(),
    quote_request: z.string().nullable(),
    b2b_quote: z.string().nullable(),
    phone_call: z.string().nullable(),
    form_lead: z.string().nullable(),
    purchase: z.string().nullable(),
  }),
  halfLifeWeeks: int,
  staleAfterWeeks: int,
});

export const winningExamplesSchema = z.object({
  status: z.string(),
  rankedBy: z.string(),
  note: z.string(),
  halfLifeWeeks: int,
  includeComebacks: z.boolean(),
  sample: z.object({
    publishedItems: int,
    embeddedItems: int,
    attributedItems: int,
    minAttributedItems: int,
    candidates: int,
    excludedAsStale: int,
  }),
  examples: z.array(
    z.object({
      itemId: uuid,
      title: z.string(),
      hook: z.string().optional(),
      hookType: z.string().optional(),
      format: z.string(),
      channel: z.string(),
      audience: z.string(),
      goal: z.string().optional(),
      bodyExcerpt: z.string(),
      bodyTruncated: z.boolean(),
      publishedOn: isoDate,
      similarity: z.number(),
      leads: int,
      sessions: int,
      decayedLeads: z.number(),
      score: z.number(),
      comeback: z.boolean(),
      fatigued: z.array(z.object({ dimension: z.string(), value: z.string() })),
      fadedTrends: z.array(z.object({ signalId: z.string(), topic: z.string() })),
    }),
  ),
});

const armSchema = z.object({
  value: z.string(),
  items: int,
  leadItems: int,
  effectiveTrials: z.number(),
  posteriorMean: z.number(),
  probabilityBest: z.number(),
  lowData: z.boolean(),
  fatigued: z.boolean(),
});
const pickSchema = z.object({ value: z.string(), mode: z.string() });
const familySchema = z.object({
  trials: int,
  effectiveTrials: z.number(),
  arms: z.array(armSchema),
});

export const nextTestsSchema = z.object({
  status: z.string(),
  note: z.string(),
  week: isoDate,
  halfLifeWeeks: int,
  channel: z.string().optional(),
  rule: z.object({
    explorationShare: z.number(),
    lowDataTrials: z.number(),
    minTrials: int,
    maturityDays: int,
  }),
  trials: int,
  slots: z.array(z.object({ slot: int, format: pickSchema, hookType: pickSchema })),
  families: z.object({ format: familySchema, hookType: familySchema }),
});

export type TrendSignal = z.output<typeof trendSignalSchema>;
export type Lesson = z.output<typeof lessonSchema>;
export type GrowthScorecard = z.output<typeof scorecardSchema>;
export type GrowthSettings = z.output<typeof growthSettingsSchema>;
export type WinningExamples = z.output<typeof winningExamplesSchema>;
export type NextTests = z.output<typeof nextTestsSchema>;

export interface ExampleBrief {
  readonly topic: string;
  readonly format?: string | undefined;
  readonly channel?: string | undefined;
  readonly audience?: string | undefined;
  readonly goal?: string | undefined;
  readonly limit?: number | undefined;
  readonly includeComebacks?: boolean | undefined;
}

export interface NewTrendSignal {
  readonly topic: string;
  readonly summary: string;
  readonly sourceType: string;
  readonly sourceUrl: string;
  readonly metricText: string;
  readonly observedOn: string;
  readonly growthPct?: number | undefined;
  readonly relatedOffer?: string | undefined;
  readonly relatedAudience?: string | undefined;
}

export interface NewLesson {
  readonly statement: string;
  readonly area: string;
  readonly metric: string;
  readonly direction: string;
  readonly scope: {
    readonly format?: string | undefined;
    readonly channel?: string | undefined;
    readonly hookType?: string | undefined;
    readonly audience?: string | undefined;
    readonly goal?: string | undefined;
  };
  readonly evidence: {
    readonly itemIds?: readonly string[] | undefined;
    readonly metricDeltas?:
      readonly { readonly label: string; readonly from: number; readonly to: number }[] | undefined;
    readonly reviewerComments?: number | undefined;
  };
  readonly evidenceFrom: string;
  readonly evidenceTo: string;
}

export type InspirationLink = z.infer<typeof inspirationLinkSchema>;
export type InboxQuestion = z.infer<typeof inboxQuestionSchema>;
export type InspirationAdded = z.infer<typeof inspirationAddedSchema>;

export interface GrowthApi {
  trends(
    token: string,
    tenantId: string,
    brandId: string,
    query: {
      readonly status?: string | undefined;
      readonly state?: string | undefined;
      readonly limit: number;
    },
  ): Promise<readonly TrendSignal[]>;
  /** A new signal (`created`), or a new sighting of a topic already on the board. */
  recordTrendSignal(
    token: string,
    tenantId: string,
    brandId: string,
    signal: NewTrendSignal,
  ): Promise<{ readonly signal: TrendSignal; readonly created: boolean }>;
  inspirationLinks(
    token: string,
    tenantId: string,
    brandId: string,
    query: { readonly status?: string | undefined; readonly limit: number },
  ): Promise<readonly InspirationLink[]>;
  addInspirationLinks(
    token: string,
    tenantId: string,
    brandId: string,
    input: {
      readonly links?:
        readonly { readonly url: string; readonly note?: string | undefined }[] | undefined;
      readonly text?: string | undefined;
      readonly note?: string | undefined;
    },
  ): Promise<InspirationAdded>;
  learnInspirationLink(
    token: string,
    tenantId: string,
    brandId: string,
    linkId: string,
    learning: { readonly summary: string; readonly takeaway: string },
  ): Promise<InspirationLink>;
  setInspirationLinkStatus(
    token: string,
    tenantId: string,
    brandId: string,
    linkId: string,
    status: 'new' | 'unreadable' | 'dismissed',
  ): Promise<InspirationLink>;
  inboxQuestions(
    token: string,
    tenantId: string,
    brandId: string,
    limit: number,
  ): Promise<readonly InboxQuestion[]>;
  askInboxQuestion(
    token: string,
    tenantId: string,
    brandId: string,
    question: string,
  ): Promise<InboxQuestion>;
  withdrawInboxQuestion(
    token: string,
    tenantId: string,
    brandId: string,
    questionId: string,
  ): Promise<InboxQuestion>;
  growthScorecard(
    token: string,
    tenantId: string,
    brandId: string,
    weeks: number,
  ): Promise<GrowthScorecard>;
  lessons(
    token: string,
    tenantId: string,
    brandId: string,
    query: { readonly status?: string | undefined; readonly limit: number },
  ): Promise<readonly Lesson[]>;
  proposeLesson(
    token: string,
    tenantId: string,
    brandId: string,
    lesson: NewLesson,
  ): Promise<Lesson>;
  proposeLessonRetirement(
    token: string,
    tenantId: string,
    brandId: string,
    lessonId: string,
  ): Promise<Lesson>;
  growthSettings(token: string, tenantId: string, brandId: string): Promise<GrowthSettings>;
  /** The brand's winning examples for a brief (ADR 0043); a read sent as POST for its body. */
  winningExamples(
    token: string,
    tenantId: string,
    brandId: string,
    brief: ExampleBrief,
  ): Promise<WinningExamples>;
  /** The bandit's hook types and formats for the next slots (a suggestion). */
  nextTests(
    token: string,
    tenantId: string,
    brandId: string,
    query: { readonly slots: number; readonly channel?: string | undefined },
  ): Promise<NextTests>;
}

/** Drops absent fields so the API's strict bodies see only what was given. */
function defined(fields: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

export function createGrowthApi(send: Send): GrowthApi {
  const id = (value: string) => encodeURIComponent(uuid.parse(value));
  const base = (tenantId: string, brandId: string) =>
    `/v1/tenants/${id(tenantId)}/brands/${id(brandId)}/growth`;

  return {
    async trends(token, tenantId, brandId, query) {
      const page = await send(
        token,
        {
          method: 'GET',
          path: `${base(tenantId, brandId)}/trends`,
          query: {
            limit: String(query.limit),
            ...(query.status !== undefined && { status: query.status }),
            ...(query.state !== undefined && { state: query.state }),
          },
        },
        trendsSchema,
      );
      return page.items;
    },

    recordTrendSignal: async (token, tenantId, brandId, signal) =>
      send(
        token,
        { method: 'POST', path: `${base(tenantId, brandId)}/trends`, body: defined(signal) },
        recordedSchema,
      ),

    async inspirationLinks(token, tenantId, brandId, query) {
      const page = await send(
        token,
        {
          method: 'GET',
          path: `${base(tenantId, brandId)}/inspiration`,
          query: {
            limit: String(query.limit),
            ...(query.status !== undefined && { status: query.status }),
          },
        },
        inspirationListSchema,
      );
      return page.items;
    },

    addInspirationLinks: async (token, tenantId, brandId, input) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/inspiration`,
          // Links added by a chat are marked as such; the API never accepts `inbox` here.
          body: { ...defined(input), source: 'chat' },
        },
        inspirationAddedSchema,
      ),

    learnInspirationLink: async (token, tenantId, brandId, linkId, learning) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/inspiration/${id(linkId)}/learned`,
          body: { summary: learning.summary, takeaway: learning.takeaway },
        },
        inspirationLinkSchema,
      ),

    setInspirationLinkStatus: async (token, tenantId, brandId, linkId, status) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/inspiration/${id(linkId)}/status`,
          body: { status },
        },
        inspirationLinkSchema,
      ),

    inboxQuestions: async (token, tenantId, brandId, limit) =>
      (
        await send(
          token,
          {
            method: 'GET',
            path: `${base(tenantId, brandId)}/inspiration/questions`,
            query: { limit: String(limit) },
          },
          inboxQuestionsSchema,
        )
      ).items,

    askInboxQuestion: async (token, tenantId, brandId, question) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/inspiration/questions`,
          body: { question },
        },
        inboxQuestionSchema,
      ),

    withdrawInboxQuestion: async (token, tenantId, brandId, questionId) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/inspiration/questions/${id(questionId)}/withdraw`,
        },
        inboxQuestionSchema,
      ),

    growthScorecard: async (token, tenantId, brandId, weeks) =>
      send(
        token,
        {
          method: 'GET',
          path: `${base(tenantId, brandId)}/scorecard`,
          query: { weeks: String(weeks) },
        },
        scorecardSchema,
      ),

    async lessons(token, tenantId, brandId, query) {
      const page = await send(
        token,
        {
          method: 'GET',
          path: `${base(tenantId, brandId)}/lessons`,
          query: {
            limit: String(query.limit),
            ...(query.status !== undefined && { status: query.status }),
          },
        },
        lessonsSchema,
      );
      return page.items;
    },

    proposeLesson: async (token, tenantId, brandId, lesson) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/lessons`,
          body: {
            ...defined(lesson),
            scope: defined(lesson.scope),
            evidence: defined(lesson.evidence),
          },
        },
        lessonSchema,
      ),

    proposeLessonRetirement: async (token, tenantId, brandId, lessonId) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/lessons/${id(lessonId)}/propose-retirement`,
        },
        lessonSchema,
      ),

    growthSettings: async (token, tenantId, brandId) =>
      send(
        token,
        { method: 'GET', path: `${base(tenantId, brandId)}/settings` },
        growthSettingsSchema,
      ),

    winningExamples: async (token, tenantId, brandId, brief) =>
      send(
        token,
        { method: 'POST', path: `${base(tenantId, brandId)}/examples`, body: defined(brief) },
        winningExamplesSchema,
      ),

    nextTests: async (token, tenantId, brandId, query) =>
      send(
        token,
        {
          method: 'GET',
          path: `${base(tenantId, brandId)}/recommendations`,
          query: {
            slots: String(query.slots),
            ...(query.channel !== undefined && { channel: query.channel }),
          },
        },
        nextTestsSchema,
      ),
  };
}
