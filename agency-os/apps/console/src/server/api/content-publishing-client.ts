import type { Client } from 'openapi-fetch';
import { ApiProblem } from './problem';
import type { paths } from './schema';

/** Posting to a brand's channels (ADR 0053 §4) as the console uses it. */

const C = '/v1/tenants/{tenantId}/brands/{brandId}/content' as const;

type Json<
  Path extends keyof paths,
  Method extends keyof paths[Path],
> = paths[Path][Method] extends {
  responses: { 200: { content: { 'application/json': infer Body } } };
}
  ? Body
  : never;

export type Channels = Json<`${typeof C}/channels`, 'get'>;
export type ChannelAccount = Channels['accounts'][number];
export type PostingChannel = ChannelAccount['channel'];
export type PostingProblem = Channels['problems'][number];
export type ConnectOutcome = Json<`${typeof C}/channels`, 'post'>;
const RESULTS = '/v1/tenants/{tenantId}/brands/{brandId}/reports/channels' as const;
export type ChannelResults = Json<typeof RESULTS, 'get'>;
export type ChannelResult = ChannelResults['channels'][number];
export type ChannelPost = ChannelResult['topPosts'][number];
export type ItemPublishing = Json<`${typeof C}/items/{itemId}/publishing`, 'get'>;

interface Outcome<T> {
  readonly data?: T;
  readonly error?: unknown;
  readonly response: Response;
}

function unwrap<T>(outcome: Outcome<T>): T {
  if (outcome.response.ok && outcome.data !== undefined) return outcome.data;
  throw ApiProblem.from(outcome.response, outcome.error);
}

export interface ContentPublishingClient {
  readonly channels: (tenantId: string, brandId: string) => Promise<Channels>;
  /** What the accounts did in a week: the one asked for, or the last that has ended (ADR 0081). */
  readonly results: (
    tenantId: string,
    brandId: string,
    weekStart: string | undefined,
  ) => Promise<ChannelResults>;
  /** Connects the Page the token reaches, or answers which Pages there are to choose from. */
  readonly connect: (
    tenantId: string,
    brandId: string,
    token: string,
    pageId: string | undefined,
  ) => Promise<ConnectOutcome>;
  readonly setAutoPost: (
    tenantId: string,
    brandId: string,
    channel: PostingChannel,
    on: boolean,
  ) => Promise<void>;
  readonly item: (tenantId: string, brandId: string, itemId: string) => Promise<ItemPublishing>;
  readonly markNotPosted: (tenantId: string, brandId: string, itemId: string) => Promise<void>;
}

export function createContentPublishingClient(client: Client<paths>): ContentPublishingClient {
  return {
    async channels(tenantId, brandId) {
      const params = { path: { tenantId, brandId } };
      return unwrap(await client.GET(`${C}/channels`, { params }));
    },
    async results(tenantId, brandId, weekStart) {
      const query = weekStart === undefined ? {} : { weekStart };
      return unwrap(await client.GET(RESULTS, { params: { path: { tenantId, brandId }, query } }));
    },
    async connect(tenantId, brandId, token, pageId) {
      const params = { path: { tenantId, brandId } };
      const body = pageId === undefined ? { token } : { token, pageId };
      return unwrap(await client.POST(`${C}/channels`, { params, body }));
    },
    async setAutoPost(tenantId, brandId, channel, autoPost) {
      const params = { path: { tenantId, brandId, channel } };
      unwrap(await client.PATCH(`${C}/channels/{channel}`, { params, body: { autoPost } }));
    },
    async item(tenantId, brandId, itemId) {
      const params = { path: { tenantId, brandId, itemId } };
      return unwrap(await client.GET(`${C}/items/{itemId}/publishing`, { params }));
    },
    async markNotPosted(tenantId, brandId, itemId) {
      const params = { path: { tenantId, brandId, itemId } };
      unwrap(await client.POST(`${C}/items/{itemId}/publishing/not-posted`, { params }));
    },
  };
}
