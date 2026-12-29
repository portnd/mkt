import type { CheckOutcome, Verdict, Voice } from '@agency-os/web/contract';
import { z } from 'zod';
import { defined, type LaunchSend } from './launch-api.js';

/**
 * The client read part of the Agency OS API (ADR 0079), as the MCP server reads it. Responses are
 * passed on as the API gives them; only the fields the tools rely on are checked.
 */

const uuid = z.uuid();

export const clientReadViewSchema = z.looseObject({
  state: z.string(),
  statements: z.array(z.looseObject({ id: uuid })),
  unread: z.array(uuid),
});
export const clientReadSchema = z.looseObject({ version: z.number() });
export const recordedStatementsSchema = z.looseObject({
  recorded: z.array(z.looseObject({ id: uuid })),
  duplicates: z.number(),
});
export const shownDesignSchema = z.looseObject({ id: uuid });
export const designCheckSchema = z.looseObject({
  id: uuid,
  outcome: z.enum(['ready', 'warning', 'not_ready'] satisfies CheckOutcome[]),
});

export type ClientReadView = z.output<typeof clientReadViewSchema>;
export type ClientRead = z.output<typeof clientReadSchema>;
export type RecordedStatements = z.output<typeof recordedStatementsSchema>;
export type ShownDesign = z.output<typeof shownDesignSchema>;
export type DesignCheck = z.output<typeof designCheckSchema>;

export interface StatementFields {
  readonly voice: Voice;
  readonly quote: string;
  readonly saidOn: string;
  readonly about?: string | undefined;
  readonly referenceUrl?: string | undefined;
  readonly referenceLook?: string | undefined;
  readonly shownDesignId?: string | undefined;
  readonly verdict?: Verdict | undefined;
  readonly replacesId?: string | undefined;
}

export interface ClientReadApi {
  getClientRead(token: string, tenantId: string, brandId: string): Promise<ClientReadView>;
  saveClientRead(
    token: string,
    tenantId: string,
    brandId: string,
    read: object,
  ): Promise<ClientRead>;
  recordClientStatements(
    token: string,
    tenantId: string,
    brandId: string,
    items: readonly StatementFields[],
  ): Promise<RecordedStatements>;
  recordShownDesign(
    token: string,
    tenantId: string,
    brandId: string,
    design: object,
  ): Promise<ShownDesign>;
  checkDesign(
    token: string,
    tenantId: string,
    brandId: string,
    check: object,
  ): Promise<DesignCheck>;
}

export function createClientReadApi(send: LaunchSend): ClientReadApi {
  const id = (value: string) => encodeURIComponent(uuid.parse(value));
  const base = (tenantId: string, brandId: string) =>
    `/v1/tenants/${id(tenantId)}/brands/${id(brandId)}/client-read`;

  return {
    getClientRead: (token, tenantId, brandId) =>
      send(token, { method: 'GET', path: base(tenantId, brandId) }, clientReadViewSchema),
    saveClientRead: (token, tenantId, brandId, read) =>
      send(
        token,
        { method: 'PUT', path: base(tenantId, brandId), body: defined(read) },
        clientReadSchema,
      ),
    recordClientStatements: (token, tenantId, brandId, items) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/statements`,
          body: { items: items.map(defined) },
        },
        recordedStatementsSchema,
      ),
    recordShownDesign: (token, tenantId, brandId, design) =>
      send(
        token,
        { method: 'POST', path: `${base(tenantId, brandId)}/designs`, body: defined(design) },
        shownDesignSchema,
      ),
    checkDesign: (token, tenantId, brandId, check) =>
      send(
        token,
        { method: 'POST', path: `${base(tenantId, brandId)}/checks`, body: defined(check) },
        designCheckSchema,
      ),
  };
}
