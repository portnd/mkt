import createClient, { type Client } from 'openapi-fetch';
import { ApiProblem } from './problem';
import type { paths } from './schema';

/** Provisioning (ADR 0048) as the console uses it: platform, members and invite links. */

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

export type PlatformTenant = Json<'/v1/platform/tenants', 'get', 200>['items'][number];
export type CreateTenantInput = Body<'/v1/platform/tenants', 'post'>;
export type CreatedTenant = Json<'/v1/platform/tenants', 'post', 201>;
export type IssuedInvitation = Json<'/v1/tenants/{tenantId}/invitations', 'post', 201>;
export type TenantBudget = Json<'/v1/platform/tenants/{tenantId}/budget', 'put', 200>;
export type Members = Json<'/v1/tenants/{tenantId}/members', 'get', 200>;
export type Member = Members['members'][number];
export type OpenInvitation = Members['invitations'][number];
export type MemberRole = Member['role'];
export type BudgetStatus = Json<'/v1/tenants/{tenantId}/budget', 'get', 200>;
export type InvitationPreview = Json<'/v1/invitations/preview', 'post', 200>;
export type AcceptedInvitation = Json<'/v1/invitations/accept', 'post', 200>;

interface Outcome<T> {
  readonly data?: T;
  readonly error?: unknown;
  readonly response: Response;
}

function unwrap<T>(outcome: Outcome<T>): T {
  if (outcome.response.ok && outcome.data !== undefined) return outcome.data;
  throw ApiProblem.from(outcome.response, outcome.error);
}

/** 204: success has no body. */
function expectEmpty(outcome: Outcome<unknown>): void {
  if (!outcome.response.ok) throw ApiProblem.from(outcome.response, outcome.error);
}

export interface PlatformClient {
  /** Every tenant (up to 100 per page, by slug), for platform operators. */
  readonly listTenants: (after?: string) => Promise<{
    readonly items: readonly PlatformTenant[];
    readonly nextAfter?: string;
  }>;
  readonly createTenant: (input: CreateTenantInput) => Promise<CreatedTenant>;
  readonly setStatus: (tenantId: string, status: 'active' | 'suspended') => Promise<PlatformTenant>;
  readonly setBudget: (
    tenantId: string,
    monthlyCapMicros: string,
    warningRatio?: string,
  ) => Promise<TenantBudget>;
  readonly invite: (tenantId: string, email: string, role: MemberRole) => Promise<IssuedInvitation>;
}

export interface MembersClient {
  readonly list: (tenantId: string) => Promise<Members>;
  readonly invite: (tenantId: string, email: string, role: MemberRole) => Promise<IssuedInvitation>;
  readonly revokeInvitation: (tenantId: string, invitationId: string) => Promise<OpenInvitation>;
  readonly changeRole: (
    tenantId: string,
    membershipId: string,
    role: MemberRole,
  ) => Promise<Member>;
  readonly remove: (tenantId: string, membershipId: string) => Promise<void>;
  /** A new one-time password for the member's sign-in account; shown once (ADR 0072). */
  readonly resetPassword: (
    tenantId: string,
    membershipId: string,
  ) => Promise<{ readonly temporaryPassword: string }>;
  /** Deletes the member's account, not only their place in this workspace (ADR 0072). */
  readonly deleteAccount: (tenantId: string, membershipId: string) => Promise<void>;
  readonly budget: (tenantId: string) => Promise<BudgetStatus>;
}

export function createPlatformClient(client: Client<paths>): PlatformClient {
  return {
    async listTenants(after) {
      return unwrap(
        await client.GET('/v1/platform/tenants', {
          params: { query: { limit: 100, ...(after === undefined ? {} : { after }) } },
        }),
      );
    },
    async createTenant(input) {
      return unwrap(await client.POST('/v1/platform/tenants', { body: input }));
    },
    async setStatus(tenantId, status) {
      return unwrap(
        await client.PATCH('/v1/platform/tenants/{tenantId}', {
          params: { path: { tenantId } },
          body: { status },
        }),
      );
    },
    async setBudget(tenantId, monthlyCapMicros, warningRatio) {
      return unwrap(
        await client.PUT('/v1/platform/tenants/{tenantId}/budget', {
          params: { path: { tenantId } },
          body: { monthlyCapMicros, ...(warningRatio === undefined ? {} : { warningRatio }) },
        }),
      );
    },
    async invite(tenantId, email, role) {
      return unwrap(
        await client.POST('/v1/platform/tenants/{tenantId}/invitations', {
          params: { path: { tenantId } },
          body: { email, role },
        }),
      );
    },
  };
}

export function createMembersClient(client: Client<paths>): MembersClient {
  return {
    async list(tenantId) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/members', { params: { path: { tenantId } } }),
      );
    },
    async invite(tenantId, email, role) {
      return unwrap(
        await client.POST('/v1/tenants/{tenantId}/invitations', {
          params: { path: { tenantId } },
          body: { email, role },
        }),
      );
    },
    async revokeInvitation(tenantId, invitationId) {
      return unwrap(
        await client.DELETE('/v1/tenants/{tenantId}/invitations/{invitationId}', {
          params: { path: { tenantId, invitationId } },
        }),
      );
    },
    async changeRole(tenantId, membershipId, role) {
      return unwrap(
        await client.PATCH('/v1/tenants/{tenantId}/members/{membershipId}', {
          params: { path: { tenantId, membershipId } },
          body: { role },
        }),
      );
    },
    async remove(tenantId, membershipId) {
      expectEmpty(
        await client.DELETE('/v1/tenants/{tenantId}/members/{membershipId}', {
          params: { path: { tenantId, membershipId } },
        }),
      );
    },
    async resetPassword(tenantId, membershipId) {
      return unwrap(
        await client.POST('/v1/tenants/{tenantId}/members/{membershipId}/password-reset', {
          params: { path: { tenantId, membershipId } },
        }),
      );
    },
    async deleteAccount(tenantId, membershipId) {
      expectEmpty(
        await client.DELETE('/v1/tenants/{tenantId}/members/{membershipId}/account', {
          params: { path: { tenantId, membershipId } },
        }),
      );
    },
    async budget(tenantId) {
      return unwrap(
        await client.GET('/v1/tenants/{tenantId}/budget', { params: { path: { tenantId } } }),
      );
    },
  };
}

export interface InvitationClient {
  readonly preview: (token: string) => Promise<InvitationPreview>;
  readonly accept: (
    token: string,
    displayName: string,
    username: string,
  ) => Promise<AcceptedInvitation>;
}

/**
 * The public invite routes: no access token (the invitee has no account yet). The one-time
 * token travels only in the request body.
 */
export function createInvitationClient(options: {
  readonly baseUrl: URL;
  /** Test seam. */
  readonly fetch?: (request: Request) => Promise<Response>;
}): InvitationClient {
  const client = createClient<paths>({
    baseUrl: options.baseUrl.href.replace(/\/$/, ''),
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    cache: 'no-store',
  });
  return {
    async preview(token) {
      return unwrap(await client.POST('/v1/invitations/preview', { body: { token } }));
    },
    async accept(token, displayName, username) {
      return unwrap(
        await client.POST('/v1/invitations/accept', { body: { token, displayName, username } }),
      );
    },
  };
}
