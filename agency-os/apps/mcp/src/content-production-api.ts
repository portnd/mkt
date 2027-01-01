import type {
  IdeaGroupInput,
  Learned,
  ProductionKind,
  ProductionPlan,
  ProductionReport,
} from '@agency-os/content/contract';
import { z } from 'zod';

/** The production queue in the Agency OS API (ADR 0062), as the MCP server uses it. */

const uuid = z.uuid();

const lookSchema = z
  .object({ ground: z.string(), typeface: z.string(), motion: z.string(), opening: z.string() })
  .strip();

const planSchema = z
  .object({
    format: z.string(),
    message: z.string(),
    idea: z.string(),
    rejected: z.array(z.string()),
    look: lookSchema,
    material: z.array(z.string()),
    facts: z.array(z.object({ says: z.string(), source: z.string() }).strip()),
  })
  .strip();

const productionJobSchema = z
  .object({
    id: uuid,
    brandId: uuid,
    itemId: uuid.optional(),
    kind: z.string(),
    style: z.string().optional(),
    basis: z.string().optional(),
    instruction: z.string().optional(),
    status: z.string(),
    attempt: z.int(),
    note: z.string().optional(),
    plan: planSchema.optional(),
    template: z
      .object({
        title: z.string(),
        use: z.string(),
        group: z.string(),
        name: z.string().optional(),
      })
      .strip()
      .optional(),
    requestedAt: z.string(),
  })
  .strip();
export type ProductionJob = z.output<typeof productionJobSchema>;

const weeklyIdeasSchema = z
  .object({
    enabled: z.boolean(),
    changedAt: z.string().optional(),
    lastOrderedAt: z.string().optional(),
  })
  .strip();
export type WeeklyIdeas = z.output<typeof weeklyIdeasSchema>;

const savedSchema = z.object({ saved: z.int() }).strip();
const maybeJobSchema = z.object({ job: productionJobSchema.nullable() }).strip();

const workshopSchema = z
  .object({
    downloadUrl: z.url(),
    expiresAt: z.string(),
    version: z.string(),
    byteSize: z.int(),
    files: z.int(),
  })
  .strip();
export type WorkshopDownload = z.output<typeof workshopSchema>;
const workshopUploadSchema = z.object({ uploadUrl: z.url(), expiresAt: z.string() }).strip();
export type WorkshopUpload = z.output<typeof workshopUploadSchema>;
const workshopTextSchema = z
  .object({ path: z.string(), sha256: z.string(), text: z.string() })
  .strip();
export type WorkshopText = z.output<typeof workshopTextSchema>;

export interface ContentProductionApi {
  /** The workspace's oldest waiting order, now the caller's; null when nothing waits. */
  takeProductionJob(
    token: string,
    tenantId: string,
    kinds?: readonly ProductionKind[],
  ): Promise<ProductionJob | null>;
  /** The worker of a template order saved `templates/<name>.json` (ADR 0068). */
  finishTemplateJob(
    token: string,
    tenantId: string,
    brandId: string,
    jobId: string,
    finished: { readonly attempt: number; readonly name: string },
  ): Promise<ProductionJob>;
  /** The worker went through the links that waited on the inspiration board (ADR 0078). */
  finishLearningJob(
    token: string,
    tenantId: string,
    brandId: string,
    jobId: string,
    finished: { readonly attempt: number },
  ): Promise<ProductionJob>;
  reportProductionJob(
    token: string,
    tenantId: string,
    brandId: string,
    jobId: string,
    report: ProductionReport & { readonly attempt: number },
  ): Promise<ProductionJob>;
  saveProductionPlan(
    token: string,
    tenantId: string,
    brandId: string,
    jobId: string,
    planned: { readonly attempt: number; readonly plan: ProductionPlan },
  ): Promise<ProductionJob>;
  /** An address that gives out the brand's workshop (ADR 0063) for a quarter of an hour. */
  workshopDownload(token: string, tenantId: string, brandId: string): Promise<WorkshopDownload>;
  createWorkshopUpload(
    token: string,
    tenantId: string,
    brandId: string,
    file: { readonly path: string; readonly sha256: string; readonly replaces: string },
  ): Promise<WorkshopUpload>;
  /** A text file of the brand's workshop as it is now, with its SHA-256. */
  readWorkshopFile(
    token: string,
    tenantId: string,
    brandId: string,
    path: string,
  ): Promise<WorkshopText>;
  /** Switches the brand's weekly order for ideas on or off (ADR 0082). */
  setWeeklyIdeas(
    token: string,
    tenantId: string,
    brandId: string,
    enabled: boolean,
  ): Promise<WeeklyIdeas>;
  /** Saves what an order for ideas found, and closes the order. */
  saveContentIdeas(
    token: string,
    tenantId: string,
    brandId: string,
    found: {
      readonly jobId: string;
      readonly attempt: number;
      readonly learned: Learned;
      readonly groups: readonly IdeaGroupInput[];
    },
  ): Promise<{ readonly saved: number }>;
}

type Send = <S extends z.ZodType>(
  token: string,
  request: {
    readonly method: 'GET' | 'POST' | 'PUT';
    readonly path: string;
    readonly query?: Record<string, string>;
    readonly body?: unknown;
  },
  schema: S,
) => Promise<z.output<S>>;

export function createContentProductionApi(send: Send): ContentProductionApi {
  const id = (value: string) => encodeURIComponent(uuid.parse(value));
  const brand = (tenantId: string, brandId: string) =>
    `/v1/tenants/${id(tenantId)}/brands/${id(brandId)}/content`;
  return {
    finishTemplateJob: async (token, tenantId, brandId, jobId, finished) =>
      send(
        token,
        {
          method: 'POST',
          path: `${brand(tenantId, brandId)}/production/${id(jobId)}/template`,
          body: finished,
        },
        productionJobSchema,
      ),

    finishLearningJob: async (token, tenantId, brandId, jobId, finished) =>
      send(
        token,
        {
          method: 'POST',
          path: `${brand(tenantId, brandId)}/production/${id(jobId)}/learned`,
          body: finished,
        },
        productionJobSchema,
      ),

    saveProductionPlan: async (token, tenantId, brandId, jobId, planned) =>
      send(
        token,
        {
          method: 'PUT',
          path: `${brand(tenantId, brandId)}/production/${id(jobId)}/plan`,
          body: planned,
        },
        productionJobSchema,
      ),

    workshopDownload: async (token, tenantId, brandId) =>
      send(
        token,
        { method: 'POST', path: `${brand(tenantId, brandId)}/workshop/downloads` },
        workshopSchema,
      ),

    createWorkshopUpload: async (token, tenantId, brandId, file) =>
      send(
        token,
        { method: 'POST', path: `${brand(tenantId, brandId)}/workshop/uploads`, body: file },
        workshopUploadSchema,
      ),

    readWorkshopFile: async (token, tenantId, brandId, path) =>
      send(
        token,
        { method: 'GET', path: `${brand(tenantId, brandId)}/workshop/file`, query: { path } },
        workshopTextSchema,
      ),

    takeProductionJob: async (token, tenantId, kinds) =>
      (
        await send(
          token,
          {
            method: 'POST',
            path: `/v1/tenants/${id(tenantId)}/content/production/take`,
            ...(kinds !== undefined && { body: { kinds } }),
          },
          maybeJobSchema,
        )
      ).job,

    reportProductionJob: async (token, tenantId, brandId, jobId, report) =>
      send(
        token,
        {
          method: 'POST',
          path: `/v1/tenants/${id(tenantId)}/brands/${id(brandId)}/content/production/${id(jobId)}/report`,
          body: report,
        },
        productionJobSchema,
      ),

    setWeeklyIdeas: async (token, tenantId, brandId, enabled) =>
      send(
        token,
        {
          method: 'PUT',
          path: `/v1/tenants/${id(tenantId)}/brands/${id(brandId)}/content/ideas/weekly`,
          body: { enabled },
        },
        weeklyIdeasSchema,
      ),

    saveContentIdeas: async (token, tenantId, brandId, found) =>
      send(
        token,
        {
          method: 'POST',
          path: `/v1/tenants/${id(tenantId)}/brands/${id(brandId)}/content/ideas`,
          body: found,
        },
        savedSchema,
      ),
  };
}
