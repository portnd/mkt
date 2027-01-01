import type { Client } from 'openapi-fetch';
import { ApiProblem } from './problem';
import type { paths } from './schema';

/** The Growth Content Loop API (ADR 0040) as the console uses it. */

type Json<P extends keyof paths, M extends keyof paths[P], S extends number> = paths[P][M] extends {
  responses: Record<S, { content: { 'application/json': infer T } }>;
}
  ? T
  : never;

type Body<P extends keyof paths, M extends keyof paths[P]> = paths[P][M] extends {
  requestBody?: { content: { 'application/json': infer T } };
}
  ? T
  : never;

const G = '/v1/tenants/{tenantId}/brands/{brandId}/growth' as const;

export type TrendSignal = Json<`${typeof G}/trends`, 'get', 200>['items'][number];
export type TrendState = TrendSignal['state'];
export type TrendStatus = TrendSignal['status'];
export type SourceType = TrendSignal['sourceType'];
export type GrowthScorecard = Json<`${typeof G}/scorecard`, 'get', 200>;
export type ScorecardWeek = GrowthScorecard['weeks'][number];
export type ScorecardItem = GrowthScorecard['topItems'][number];
export type WorkingNow = GrowthScorecard['workingNow'][number];
export type FatigueFlag = GrowthScorecard['stoppedWorking']['fatigued'][number];
export type TrendRef = GrowthScorecard['stoppedWorking']['fadingTrends'][number];
export type AbTest = GrowthScorecard['abTests'][number];
export type FlaggedItem = GrowthScorecard['itemsOnFadingTrends'][number];
export type Quality = GrowthScorecard['quality'];
export type InspirationLink = Json<`${typeof G}/inspiration`, 'get', 200>['items'][number];
export type InspirationStatus = InspirationLink['status'];
export type InspirationPlatform = InspirationLink['platform'];
export type InspirationAdded = Json<`${typeof G}/inspiration`, 'post', 200>;
export type InspirationReading = Json<`${typeof G}/inspiration/reading`, 'post', 200>;
export type InspirationKey = Json<`${typeof G}/inspiration/keys`, 'get', 200>['items'][number];
export type InboxQuestion = Json<`${typeof G}/inspiration/questions`, 'get', 200>['items'][number];
export type MadeInspirationKey = Json<`${typeof G}/inspiration/keys`, 'post', 201>;
export type Lesson = Json<`${typeof G}/lessons`, 'get', 200>['items'][number];
export type LessonStatus = Lesson['status'];
export type GrowthSettings = Json<`${typeof G}/settings`, 'get', 200>;
export type GrowthSettingsInput = Body<`${typeof G}/settings`, 'put'>;
export type NextTests = Json<`${typeof G}/recommendations`, 'get', 200>;
export type BanditArm = NextTests['families']['format']['arms'][number];
export type NextTestSlot = NextTests['slots'][number];
export type ExampleBrief = Body<`${typeof G}/examples`, 'post'>;
export type WinningExamples = Json<`${typeof G}/examples`, 'post', 200>;
export type WinningExample = WinningExamples['examples'][number];

/** Lists show the first page only; the API caps a page at 200 items. */
const PAGE_SIZE = 200;

interface Outcome<T> {
  readonly data?: T;
  readonly error?: unknown;
  readonly response: Response;
}

function unwrap<T>(outcome: Outcome<T>): T {
  if (outcome.response.ok && outcome.data !== undefined) return outcome.data;
  throw ApiProblem.from(outcome.response, outcome.error);
}

export interface GrowthClient {
  /** The trend board, highest momentum first (dismissed signals left out). */
  readonly listTrends: (tenantId: string, brandId: string) => Promise<readonly TrendSignal[]>;
  readonly setTrendStatus: (
    tenantId: string,
    brandId: string,
    signalId: string,
    status: TrendStatus,
  ) => Promise<TrendSignal>;
  /** The inspiration board, newest first, dismissed links left out (ADR 0076). */
  readonly listInspiration: (
    tenantId: string,
    brandId: string,
  ) => Promise<readonly InspirationLink[]>;
  /** Adds the addresses found in `text`, each with the one `note` when there is one. */
  readonly addInspiration: (
    tenantId: string,
    brandId: string,
    text: string,
    note: string | undefined,
  ) => Promise<InspirationAdded>;
  readonly setInspirationStatus: (
    tenantId: string,
    brandId: string,
    linkId: string,
    status: 'new' | 'dismissed',
  ) => Promise<InspirationLink>;
  /** The newest order for Claude to learn from the links; null before the first (ADR 0078). */
  readonly inspirationReading: (
    tenantId: string,
    brandId: string,
  ) => Promise<InspirationReading | null>;
  readonly requestInspirationReading: (
    tenantId: string,
    brandId: string,
  ) => Promise<InspirationReading>;
  /** The brand's send-only keys that still work, never the keys themselves (ADR 0077). */
  readonly listInspirationKeys: (
    tenantId: string,
    brandId: string,
  ) => Promise<readonly InspirationKey[]>;
  /** Makes a key; its secret is in this answer only. */
  /** Questions left for the client's bot, newest first (ADR 0083). */
  readonly listInboxQuestions: (
    tenantId: string,
    brandId: string,
  ) => Promise<readonly InboxQuestion[]>;
  readonly askInboxQuestion: (
    tenantId: string,
    brandId: string,
    question: string,
  ) => Promise<InboxQuestion>;
  readonly withdrawInboxQuestion: (
    tenantId: string,
    brandId: string,
    questionId: string,
  ) => Promise<InboxQuestion>;
  readonly createInspirationKey: (
    tenantId: string,
    brandId: string,
    input: { readonly label: string; readonly answersQuestions: boolean },
  ) => Promise<MadeInspirationKey>;
  readonly revokeInspirationKey: (
    tenantId: string,
    brandId: string,
    keyId: string,
  ) => Promise<void>;
  readonly scorecard: (
    tenantId: string,
    brandId: string,
    weeks?: number,
  ) => Promise<GrowthScorecard>;
  /** Every lesson of the playbook, newest first, whatever its status. */
  readonly listLessons: (tenantId: string, brandId: string) => Promise<readonly Lesson[]>;
  readonly decideLesson: (
    tenantId: string,
    brandId: string,
    lessonId: string,
    decision: 'approve' | 'reject',
    note: string | undefined,
  ) => Promise<Lesson>;
  readonly proposeRetirement: (
    tenantId: string,
    brandId: string,
    lessonId: string,
  ) => Promise<Lesson>;
  readonly getSettings: (tenantId: string, brandId: string) => Promise<GrowthSettings>;
  readonly saveSettings: (
    tenantId: string,
    brandId: string,
    settings: GrowthSettingsInput,
  ) => Promise<GrowthSettings>;
  /** This week's suggestion of hook types and formats to use or test (ADR 0043). */
  readonly recommendations: (tenantId: string, brandId: string) => Promise<NextTests>;
  /** The brand's winning examples for a brief (a read, sent as POST for the body). */
  readonly findExamples: (
    tenantId: string,
    brandId: string,
    brief: ExampleBrief,
  ) => Promise<WinningExamples>;
}

/** Plain functions over the typed client: safe to pass around unbound. */
export function createGrowthClient(client: Client<paths>): GrowthClient {
  const brand = (tenantId: string, brandId: string) => ({ path: { tenantId, brandId } });

  return {
    async listTrends(tenantId, brandId) {
      const page = unwrap(
        await client.GET(`${G}/trends`, {
          params: { ...brand(tenantId, brandId), query: { limit: PAGE_SIZE } },
        }),
      );
      return page.items;
    },
    async setTrendStatus(tenantId, brandId, signalId, status) {
      return unwrap(
        await client.POST(`${G}/trends/{signalId}/status`, {
          params: { path: { tenantId, brandId, signalId } },
          body: { status },
        }),
      );
    },
    async listInspiration(tenantId, brandId) {
      const page = unwrap(
        await client.GET(`${G}/inspiration`, {
          params: { ...brand(tenantId, brandId), query: { limit: PAGE_SIZE } },
        }),
      );
      return page.items;
    },
    async addInspiration(tenantId, brandId, text, note) {
      return unwrap(
        await client.POST(`${G}/inspiration`, {
          params: brand(tenantId, brandId),
          body: { text, source: 'page', ...(note !== undefined && { note }) },
        }),
      );
    },
    async setInspirationStatus(tenantId, brandId, linkId, status) {
      return unwrap(
        await client.POST(`${G}/inspiration/{linkId}/status`, {
          params: { path: { tenantId, brandId, linkId } },
          body: { status },
        }),
      );
    },
    async inspirationReading(tenantId, brandId) {
      const { reading } = unwrap(
        await client.GET(`${G}/inspiration/reading`, { params: brand(tenantId, brandId) }),
      );
      return reading;
    },
    async requestInspirationReading(tenantId, brandId) {
      return unwrap(
        await client.POST(`${G}/inspiration/reading`, { params: brand(tenantId, brandId) }),
      );
    },
    async listInspirationKeys(tenantId, brandId) {
      const page = unwrap(
        await client.GET(`${G}/inspiration/keys`, { params: brand(tenantId, brandId) }),
      );
      return page.items;
    },
    async listInboxQuestions(tenantId, brandId) {
      const page = unwrap(
        await client.GET(`${G}/inspiration/questions`, {
          params: { ...brand(tenantId, brandId), query: {} },
        }),
      );
      return page.items;
    },
    async askInboxQuestion(tenantId, brandId, question) {
      return unwrap(
        await client.POST(`${G}/inspiration/questions`, {
          params: brand(tenantId, brandId),
          body: { question },
        }),
      );
    },
    async withdrawInboxQuestion(tenantId, brandId, questionId) {
      return unwrap(
        await client.POST(`${G}/inspiration/questions/{questionId}/withdraw`, {
          params: { path: { tenantId, brandId, questionId } },
        }),
      );
    },
    async createInspirationKey(tenantId, brandId, input) {
      return unwrap(
        await client.POST(`${G}/inspiration/keys`, {
          params: brand(tenantId, brandId),
          body: input,
        }),
      );
    },
    async revokeInspirationKey(tenantId, brandId, keyId) {
      const outcome = await client.POST(`${G}/inspiration/keys/{keyId}/revoke`, {
        params: { path: { tenantId, brandId, keyId } },
      });
      if (!outcome.response.ok) throw ApiProblem.from(outcome.response, outcome.error);
    },
    async scorecard(tenantId, brandId, weeks) {
      return unwrap(
        await client.GET(`${G}/scorecard`, {
          params: { ...brand(tenantId, brandId), query: weeks === undefined ? {} : { weeks } },
        }),
      );
    },
    async listLessons(tenantId, brandId) {
      const page = unwrap(
        await client.GET(`${G}/lessons`, {
          params: { ...brand(tenantId, brandId), query: { limit: PAGE_SIZE } },
        }),
      );
      return page.items;
    },
    async decideLesson(tenantId, brandId, lessonId, decision, note) {
      const options = {
        params: { path: { tenantId, brandId, lessonId } },
        body: note === undefined ? {} : { note },
      };
      return unwrap(
        decision === 'approve'
          ? await client.POST(`${G}/lessons/{lessonId}/approve`, options)
          : await client.POST(`${G}/lessons/{lessonId}/reject`, options),
      );
    },
    async proposeRetirement(tenantId, brandId, lessonId) {
      return unwrap(
        await client.POST(`${G}/lessons/{lessonId}/propose-retirement`, {
          params: { path: { tenantId, brandId, lessonId } },
        }),
      );
    },
    async getSettings(tenantId, brandId) {
      return unwrap(await client.GET(`${G}/settings`, { params: brand(tenantId, brandId) }));
    },
    async saveSettings(tenantId, brandId, settings) {
      return unwrap(
        await client.PUT(`${G}/settings`, { params: brand(tenantId, brandId), body: settings }),
      );
    },
    async recommendations(tenantId, brandId) {
      return unwrap(
        await client.GET(`${G}/recommendations`, {
          params: { ...brand(tenantId, brandId), query: {} },
        }),
      );
    },
    async findExamples(tenantId, brandId, brief) {
      return unwrap(
        await client.POST(`${G}/examples`, { params: brand(tenantId, brandId), body: brief }),
      );
    },
  };
}
