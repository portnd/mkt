import { z } from 'zod';

/**
 * The B2B pipeline part of the Agency OS API (ADR 0036), as the MCP server reads it. Contact
 * emails and phone numbers are dropped right here, while parsing: they never reach a tool
 * result, so they never reach a model (only the name and role are needed to draft).
 */

const uuid = z.uuid();
const isoDate = z.iso.date();
const int = z.int();

export const settingsSchema = z.object({
  configured: z.boolean(),
  icp: z.object({
    industries: z.array(z.string()),
    sizeBands: z.array(z.string()),
    regions: z.array(z.string()),
    roles: z.array(z.string()),
    notes: z.string().optional(),
  }),
  stageProbabilities: z.object({
    lead: int,
    contacted: int,
    proposal_sent: int,
    negotiating: int,
  }),
});

export const accountSchema = z.object({
  id: uuid,
  name: z.string(),
  website: z.string().optional(),
  industry: z.string().optional(),
  sizeBand: z.string().optional(),
  region: z.string().optional(),
  fitScore: int.optional(),
  fitReason: z.string().optional(),
  status: z.string(),
  source: z.string(),
  sourceNote: z.string().optional(),
});
export const accountsSchema = z.object({
  items: z.array(accountSchema),
  nextCursor: z.string().optional(),
});

/** Parses a contact and keeps only what drafting needs: no email, no phone. */
export const contactSchema = z
  .object({
    id: uuid,
    accountId: uuid,
    fullName: z.string(),
    role: z.string().optional(),
    optedOut: z.boolean(),
  })
  .strip();
export const contactsSchema = z.object({ items: z.array(contactSchema) });

export const dealSchema = z.object({
  id: uuid,
  accountId: uuid,
  title: z.string(),
  offerText: z.string().optional(),
  offerName: z.string().optional(),
  valueMinor: int,
  currency: z.string(),
  stage: z.string(),
  expectedCloseDate: isoDate.optional(),
  lostReason: z.string().optional(),
});
export const dealsSchema = z.object({
  items: z.array(dealSchema),
  nextCursor: z.string().optional(),
});

const bucket = z.object({ weightedMinor: int, openMinor: int, dealCount: int });
export const forecastSchema = z.object({
  asOf: isoDate,
  currencies: z.array(
    z.object({
      currency: z.string(),
      months: z.array(bucket.extend({ month: z.string() })),
      unscheduled: bucket,
      weightedTotalMinor: int,
      openTotalMinor: int,
      wonToDateMinor: int,
      wonCount: int,
    }),
  ),
});

export const outreachSchema = z.object({
  id: uuid,
  accountId: uuid,
  contactId: uuid,
  dealId: uuid.optional(),
  channel: z.string(),
  subject: z.string().optional(),
  body: z.string(),
  status: z.string(),
});

export const proposalSchema = z.object({
  id: uuid,
  dealId: uuid,
  title: z.string(),
  currency: z.string(),
  lines: z.array(
    z.object({
      description: z.string(),
      quantity: int,
      unitPriceMinor: int,
      lineTotalMinor: int,
    }),
  ),
  subtotalMinor: int,
  discountMinor: int,
  vatRateBp: int,
  vatMinor: int,
  totalMinor: int,
  validUntil: isoDate,
  status: z.string(),
});

export type PipelineSettings = z.output<typeof settingsSchema>;
export type Account = z.output<typeof accountSchema>;
export type ContactForDrafting = z.output<typeof contactSchema>;
export type Deal = z.output<typeof dealSchema>;
export type Forecast = z.output<typeof forecastSchema>;
export type OutreachDraft = z.output<typeof outreachSchema>;
export type Proposal = z.output<typeof proposalSchema>;

export interface NewAccount {
  readonly name: string;
  readonly website?: string | undefined;
  readonly industry?: string | undefined;
  readonly sizeBand?: string | undefined;
  readonly region?: string | undefined;
  readonly fitScore?: number | undefined;
  readonly fitReason?: string | undefined;
  readonly source: string;
  readonly sourceNote?: string | undefined;
}

/** A contact as the chat may add one: name and role only; a person adds email and phone. */
export interface NewContact {
  readonly fullName: string;
  readonly role?: string | undefined;
  readonly source: string;
  readonly sourceNote?: string | undefined;
}

export interface NewDeal {
  readonly accountId: string;
  readonly title: string;
  readonly offerText?: string | undefined;
  readonly offerName?: string | undefined;
  readonly valueMinor: number;
  readonly currency?: string | undefined;
  readonly expectedCloseDate?: string | undefined;
}

export interface NewOutreach {
  readonly contactId: string;
  readonly dealId?: string | undefined;
  readonly channel: string;
  readonly subject?: string | undefined;
  readonly body: string;
}

export interface NewProposal {
  readonly dealId: string;
  readonly title: string;
  readonly lines: readonly {
    readonly description: string;
    readonly quantity: number;
    readonly unitPriceMinor: number;
  }[];
  readonly discountMinor?: number | undefined;
  readonly vatRateBp?: number | undefined;
  readonly validUntil: string;
  readonly bodyMarkdown: string;
}

export interface PipelineApi {
  icp(token: string, tenantId: string, brandId: string): Promise<PipelineSettings>;
  accounts(
    token: string,
    tenantId: string,
    brandId: string,
    status?: string,
  ): Promise<readonly Account[]>;
  account(token: string, tenantId: string, brandId: string, accountId: string): Promise<Account>;
  contacts(
    token: string,
    tenantId: string,
    brandId: string,
    accountId: string,
  ): Promise<readonly ContactForDrafting[]>;
  createAccount(
    token: string,
    tenantId: string,
    brandId: string,
    account: NewAccount,
  ): Promise<Account>;
  addContact(
    token: string,
    tenantId: string,
    brandId: string,
    accountId: string,
    contact: NewContact,
  ): Promise<ContactForDrafting>;
  deals(
    token: string,
    tenantId: string,
    brandId: string,
    filter: { readonly stage?: string | undefined; readonly accountId?: string | undefined },
  ): Promise<readonly Deal[]>;
  createDeal(token: string, tenantId: string, brandId: string, deal: NewDeal): Promise<Deal>;
  moveDealStage(
    token: string,
    tenantId: string,
    brandId: string,
    dealId: string,
    stage: string,
  ): Promise<Deal>;
  forecast(token: string, tenantId: string, brandId: string): Promise<Forecast>;
  draftOutreach(
    token: string,
    tenantId: string,
    brandId: string,
    draft: NewOutreach,
  ): Promise<OutreachDraft>;
  draftProposal(
    token: string,
    tenantId: string,
    brandId: string,
    proposal: NewProposal,
  ): Promise<Proposal>;
  submitOutreach(
    token: string,
    tenantId: string,
    brandId: string,
    draftId: string,
  ): Promise<OutreachDraft>;
  submitProposal(
    token: string,
    tenantId: string,
    brandId: string,
    proposalId: string,
  ): Promise<Proposal>;
}

/** A request the shared sender understands; it validates the response with the schema. */
export type Send = <S extends z.ZodType>(
  token: string,
  request: {
    readonly method: 'GET' | 'POST' | 'PUT';
    readonly path: string;
    readonly query?: Record<string, string>;
    readonly body?: unknown;
    /** The caller's address, where the API counts calls per address rather than per person. */
    readonly clientIp?: string | undefined;
  },
  schema: S,
) => Promise<z.output<S>>;

/** Pages read at once (the API's maximum); a brand with more is beyond phase 1. */
const PAGE = '100';

/** Drops absent fields so the API's strict bodies see only what was given. */
function defined(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

export function createPipelineApi(send: Send): PipelineApi {
  const id = (value: string) => encodeURIComponent(uuid.parse(value));
  const base = (tenantId: string, brandId: string) =>
    `/v1/tenants/${id(tenantId)}/brands/${id(brandId)}/pipeline`;

  return {
    icp: async (token, tenantId, brandId) =>
      send(token, { method: 'GET', path: `${base(tenantId, brandId)}/icp` }, settingsSchema),

    async accounts(token, tenantId, brandId, status) {
      const page = await send(
        token,
        {
          method: 'GET',
          path: `${base(tenantId, brandId)}/accounts`,
          query: { limit: PAGE, ...(status !== undefined && { status }) },
        },
        accountsSchema,
      );
      return page.items;
    },

    account: async (token, tenantId, brandId, accountId) =>
      send(
        token,
        { method: 'GET', path: `${base(tenantId, brandId)}/accounts/${id(accountId)}` },
        accountSchema,
      ),

    async contacts(token, tenantId, brandId, accountId) {
      const result = await send(
        token,
        { method: 'GET', path: `${base(tenantId, brandId)}/accounts/${id(accountId)}/contacts` },
        contactsSchema,
      );
      return result.items;
    },

    createAccount: async (token, tenantId, brandId, account) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/accounts`,
          body: defined({ ...account }),
        },
        accountSchema,
      ),

    addContact: async (token, tenantId, brandId, accountId, contact) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/accounts/${id(accountId)}/contacts`,
          body: defined({ ...contact }),
        },
        contactSchema,
      ),

    async deals(token, tenantId, brandId, filter) {
      const page = await send(
        token,
        {
          method: 'GET',
          path: `${base(tenantId, brandId)}/deals`,
          query: {
            limit: PAGE,
            ...(filter.stage !== undefined && { stage: filter.stage }),
            ...(filter.accountId !== undefined && { accountId: uuid.parse(filter.accountId) }),
          },
        },
        dealsSchema,
      );
      return page.items;
    },

    createDeal: async (token, tenantId, brandId, deal) =>
      send(
        token,
        { method: 'POST', path: `${base(tenantId, brandId)}/deals`, body: defined({ ...deal }) },
        dealSchema,
      ),

    moveDealStage: async (token, tenantId, brandId, dealId, stage) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/deals/${id(dealId)}/stage`,
          body: { stage },
        },
        dealSchema,
      ),

    forecast: async (token, tenantId, brandId) =>
      send(token, { method: 'GET', path: `${base(tenantId, brandId)}/forecast` }, forecastSchema),

    draftOutreach: async (token, tenantId, brandId, draft) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/outreach`,
          body: defined({ ...draft }),
        },
        outreachSchema,
      ),

    draftProposal: async (token, tenantId, brandId, proposal) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/proposals`,
          body: defined({ ...proposal }),
        },
        proposalSchema,
      ),

    submitOutreach: async (token, tenantId, brandId, draftId) =>
      send(
        token,
        { method: 'POST', path: `${base(tenantId, brandId)}/outreach/${id(draftId)}/submission` },
        outreachSchema,
      ),

    submitProposal: async (token, tenantId, brandId, proposalId) =>
      send(
        token,
        {
          method: 'POST',
          path: `${base(tenantId, brandId)}/proposals/${id(proposalId)}/submission`,
        },
        proposalSchema,
      ),
  };
}
