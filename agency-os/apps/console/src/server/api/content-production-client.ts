import type { Client } from 'openapi-fetch';
import { ApiProblem } from './problem';
import type { paths } from './schema';

/** The production queue and the ideas to pick from (ADR 0062) as the console uses them. */

const C = '/v1/tenants/{tenantId}/brands/{brandId}/content' as const;

export type IdeaBoard =
  paths[`${typeof C}/ideas`]['get']['responses'][200]['content']['application/json'];
export type IdeaBatch = NonNullable<IdeaBoard['batch']>;
export type IdeaGroup = IdeaBatch['groups'][number];
export type ContentIdea = IdeaGroup['ideas'][number];
export type ProductionJob =
  paths[`${typeof C}/production`]['get']['responses'][200]['content']['application/json']['jobs'][number];

const P = '/v1/tenants/{tenantId}/content/production' as const;

/** Whether a computer that starts Claude is on, and where the workspace's waiting orders stand. */
export type HelperPresence =
  paths[`${typeof P}/helper`]['get']['responses'][200]['content']['application/json'];
/** A computer connected to start Claude when an order waits. */
export type ProductionHelper =
  paths[`${typeof P}/helpers`]['get']['responses'][200]['content']['application/json']['helpers'][number];
/** A newly connected computer, with the key that is shown only this once. */
export type ConnectedHelper =
  paths[`${typeof P}/helpers`]['post']['responses'][201]['content']['application/json'];

/** How a piece is arranged and paced, as a job names it; ideas have none. */
export type ProductionStyle = NonNullable<ProductionJob['style']>;
/** A style a piece may be ordered in now. */
export type OrderStyle = NonNullable<
  NonNullable<
    paths[`${typeof C}/ideas/order`]['post']['requestBody']
  >['content']['application/json']['style']
>;

/** What a piece starts from, as a job names it: a template, or new; ideas have none. */
export type ProductionBasis = NonNullable<ProductionJob['basis']>;
/** What a piece may be ordered to start from. */
export type OrderBasis = NonNullable<
  NonNullable<
    paths[`${typeof C}/ideas/order`]['post']['requestBody']
  >['content']['application/json']['basis']
>;

interface Outcome<T> {
  readonly data?: T;
  readonly error?: unknown;
  readonly response: Response;
}

function unwrap<T>(outcome: Outcome<T>): T {
  if (outcome.response.ok && outcome.data !== undefined) return outcome.data;
  throw ApiProblem.from(outcome.response, outcome.error);
}

/** What the team says when it keeps a piece as a template. */
export type TemplateKeep =
  paths[`${typeof C}/items/{itemId}/production/template`]['put']['requestBody']['content']['application/json'];
export type TemplateGroup = TemplateKeep['group'];

export interface ContentProductionClient {
  /** Orders that still matter: waiting, being worked on, or stuck. */
  readonly queue: (tenantId: string, brandId: string) => Promise<readonly ProductionJob[]>;
  readonly job: (
    tenantId: string,
    brandId: string,
    itemId: string,
  ) => Promise<ProductionJob | null>;
  /** Without `making`, the piece is made again as its last order was. */
  readonly order: (
    tenantId: string,
    brandId: string,
    itemId: string,
    making?: { readonly style: OrderStyle; readonly basis: OrderBasis },
    /** What the team tells Claude with this order, in their words (ADR 0073). */
    instruction?: string,
  ) => Promise<void>;
  /** Orders the approved piece kept as a template (ADR 0068). */
  readonly keepAsTemplate: (
    tenantId: string,
    brandId: string,
    itemId: string,
    keep: TemplateKeep,
  ) => Promise<ProductionJob>;
  readonly cancel: (tenantId: string, brandId: string, itemId: string) => Promise<void>;
  readonly ideas: (tenantId: string, brandId: string) => Promise<IdeaBoard>;
  readonly askForIdeas: (tenantId: string, brandId: string) => Promise<void>;
  readonly cancelIdeas: (tenantId: string, brandId: string) => Promise<void>;
  /**
   * Every new piece is made in `style` and starts from `basis`; each the API's default when it is
   * missing.
   */
  readonly orderIdeas: (
    tenantId: string,
    brandId: string,
    ideaIds: readonly string[],
    style?: OrderStyle,
    basis?: OrderBasis,
  ) => Promise<void>;
  readonly presence: (tenantId: string) => Promise<HelperPresence>;
  readonly helpers: (tenantId: string) => Promise<readonly ProductionHelper[]>;
  readonly connectHelper: (tenantId: string, name: string) => Promise<ConnectedHelper>;
  readonly disconnectHelper: (tenantId: string, helperId: string) => Promise<void>;
}

export function createContentProductionClient(client: Client<paths>): ContentProductionClient {
  const brand = (tenantId: string, brandId: string) => ({
    params: { path: { tenantId, brandId } },
  });
  const item = (tenantId: string, brandId: string, itemId: string) => ({
    params: { path: { tenantId, brandId, itemId } },
  });
  const tenant = (tenantId: string) => ({ params: { path: { tenantId } } });
  return {
    async presence(tenantId) {
      return unwrap(await client.GET(`${P}/helper`, tenant(tenantId)));
    },
    async helpers(tenantId) {
      return unwrap(await client.GET(`${P}/helpers`, tenant(tenantId))).helpers;
    },
    async connectHelper(tenantId, name) {
      return unwrap(await client.POST(`${P}/helpers`, { ...tenant(tenantId), body: { name } }));
    },
    async disconnectHelper(tenantId, helperId) {
      const path = { params: { path: { tenantId, helperId } } };
      const { response, error } = await client.DELETE(`${P}/helpers/{helperId}`, path);
      if (!response.ok) throw ApiProblem.from(response, error);
    },
    async queue(tenantId, brandId) {
      return unwrap(await client.GET(`${C}/production`, brand(tenantId, brandId))).jobs;
    },
    async job(tenantId, brandId, itemId) {
      const path = item(tenantId, brandId, itemId);
      return unwrap(await client.GET(`${C}/items/{itemId}/production`, path)).job;
    },
    async order(tenantId, brandId, itemId, making, instruction) {
      // No style or basis: the piece is made again as its last order was.
      const path = item(tenantId, brandId, itemId);
      unwrap(
        await client.PUT(`${C}/items/{itemId}/production`, {
          ...path,
          body: { ...making, ...(instruction !== undefined && { instruction }) },
        }),
      );
    },
    async keepAsTemplate(tenantId, brandId, itemId, keep) {
      const path = item(tenantId, brandId, itemId);
      return unwrap(
        await client.PUT(`${C}/items/{itemId}/production/template`, { ...path, body: keep }),
      );
    },
    async cancel(tenantId, brandId, itemId) {
      const path = item(tenantId, brandId, itemId);
      unwrap(await client.POST(`${C}/items/{itemId}/production/cancel`, path));
    },
    async ideas(tenantId, brandId) {
      return unwrap(await client.GET(`${C}/ideas`, brand(tenantId, brandId)));
    },
    async askForIdeas(tenantId, brandId) {
      unwrap(await client.PUT(`${C}/ideas/research`, brand(tenantId, brandId)));
    },
    async cancelIdeas(tenantId, brandId) {
      unwrap(await client.POST(`${C}/ideas/research/cancel`, brand(tenantId, brandId)));
    },
    async orderIdeas(tenantId, brandId, ideaIds, style, basis) {
      unwrap(
        await client.POST(`${C}/ideas/order`, {
          ...brand(tenantId, brandId),
          body: {
            ideaIds: [...ideaIds],
            ...(style !== undefined && { style }),
            ...(basis !== undefined && { basis }),
          },
        }),
      );
    },
  };
}
