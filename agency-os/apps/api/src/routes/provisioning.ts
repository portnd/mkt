import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ROLES, type Role } from '../auth/permissions.js';
import { parseId, type TenantId } from '@agency-os/kernel';
import { access, requirePlatformOperator, requireTenantScope } from '../http/access.js';
import type { BudgetStatusDto, ProvisioningPort } from '../provisioning-port.js';
import type { TenantReader } from '../ports.js';

/** Mirrors the tenancy domain: lower-case letters, digits and inner hyphens. */
const slug = z.string().regex(/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/);
const email = z.string().min(3).max(320);
const role = z.enum(ROLES);
/** USD micro-units, a positive 64-bit integer as a decimal string (no floats for money). */
const micros = z
  .string()
  .regex(/^[1-9][0-9]{0,17}$/)
  .describe('USD micro-units (1 USD = 1,000,000) as a decimal string');
const warningRatio = z
  .string()
  .regex(/^0\.[0-9]{1,2}$/)
  .describe('Share of the cap at which spend is a warning, 0.01–0.99');

const budgetView = z.object({
  monthlyCapMicros: z.string(),
  currency: z.literal('USD'),
  warningRatio: z.string(),
});

const tenantView = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  status: z.enum(['active', 'suspended', 'offboarded']),
  createdAt: z.iso.datetime(),
  budget: budgetView.optional(),
});

const issuedInvitationView = z.object({
  id: z.uuid(),
  email: z.string(),
  role,
  expiresAt: z.iso.datetime(),
  token: z
    .string()
    .describe(
      'The secret of the one-time invite link. Shown only in this response and never stored: build the link from it now.',
    ),
});

const memberView = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  role,
  joinedAt: z.iso.datetime(),
});

const invitationView = z.object({
  id: z.uuid(),
  email: z.string(),
  role,
  status: z.enum(['pending', 'accepted', 'revoked', 'expired']),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});

const budgetStatusView = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('budgeted'),
    month: z.string(),
    state: z.enum(['ok', 'warning', 'exceeded']),
    capMicros: z.string(),
    spentMicros: z.string(),
    currency: z.string(),
    utilisation: z.number(),
  }),
  z.object({ kind: z.literal('unbudgeted'), month: z.string() }),
]);

const tenantParams = z.object({ tenantId: z.uuid() });
const memberParams = tenantParams.extend({ membershipId: z.uuid() });
const invitationParams = tenantParams.extend({ invitationId: z.uuid() });
const inviteBody = z.strictObject({ email, role });
const tokenBody = z.strictObject({ token: z.string().min(1).max(128) });

/** Per-route limits for the public invite routes, per client IP and minute. */
export interface InvitationRouteLimits {
  readonly attemptsPerMinute: number;
}

/** Tokens are 256-bit random, so this is about load and noise, not guessing. */
export const DEFAULT_INVITATION_LIMITS: InvitationRouteLimits = { attemptsPerMinute: 10 };

/** The path's tenant id, already validated as a UUID by the params schema. */
function tenantIdOf(params: { readonly tenantId: string }): TenantId {
  return unwrap(parseId('TenantId', params.tenantId));
}

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: Error }): T {
  if (!result.ok) throw result.error;
  return result.value;
}

/**
 * Provisioning over HTTP (ADR 0048):
 * - /v1/platform/…: platform operators create tenants, suspend them, set budgets and invite the
 *   first members. Outside every tenant, so no tenant role can reach them.
 * - /v1/tenants/:tenantId/members|invitations|budget: a tenant's own team, by permission.
 * - /v1/invitations/preview|accept: public, authorised by the one-time token alone, which
 *   travels in the body (never a URL) so it stays out of access logs and Referer headers.
 */
export const provisioningRoutes: FastifyPluginCallbackZod<{
  provisioning: ProvisioningPort;
  tenants: TenantReader;
  limits: InvitationRouteLimits;
}> = (app, options, done) => {
  const provisioning = options.provisioning;

  app.get(
    '/v1/platform/tenants',
    {
      config: { access: access.platform() },
      schema: {
        summary: 'Every tenant with its budget, by slug (platform operators)',
        tags: ['platform'],
        querystring: z.object({
          limit: z.coerce.number().int().min(1).max(100).default(50),
          after: slug.optional().describe('The last slug of the previous page'),
        }),
        response: {
          200: z.object({ items: z.array(tenantView), nextAfter: z.string().optional() }),
        },
      },
    },
    async (request) => {
      requirePlatformOperator(request.principal);
      return unwrap(
        await provisioning.listTenants({
          limit: request.query.limit,
          ...(request.query.after !== undefined && { afterSlug: request.query.after }),
        }),
      );
    },
  );

  app.post(
    '/v1/platform/tenants',
    {
      config: { access: access.platform() },
      schema: {
        summary:
          'Create a tenant with its monthly AI budget, optionally join it as agency owner and invite its first member (platform operators)',
        tags: ['platform'],
        body: z.strictObject({
          slug,
          name: z.string().min(1).max(200),
          monthlyCapMicros: micros,
          warningRatio: warningRatio.optional(),
          joinAsOwner: z.boolean().default(true),
          invite: inviteBody.optional(),
        }),
        response: {
          201: z.object({ tenant: tenantView, invitation: issuedInvitationView.optional() }),
        },
      },
    },
    async (request, reply) => {
      const operator = requirePlatformOperator(request.principal);
      const body = request.body;
      const created = unwrap(
        await provisioning.createTenant(operator, {
          slug: body.slug,
          name: body.name,
          monthlyCapMicros: BigInt(body.monthlyCapMicros),
          ...(body.warningRatio !== undefined && { warningRatio: body.warningRatio }),
          joinAsOwner: body.joinAsOwner,
          ...(body.invite && { invite: body.invite }),
        }),
      );
      return reply.code(201).send(created);
    },
  );

  app.patch(
    '/v1/platform/tenants/:tenantId',
    {
      config: { access: access.platform() },
      schema: {
        summary: "Suspend or reactivate a tenant: a suspended tenant's members lose access",
        tags: ['platform'],
        params: tenantParams,
        body: z.strictObject({ status: z.enum(['active', 'suspended']) }),
        response: { 200: tenantView },
      },
    },
    async (request) =>
      unwrap(
        await provisioning.setTenantStatus(
          requirePlatformOperator(request.principal),
          tenantIdOf(request.params),
          request.body.status,
        ),
      ),
  );

  app.put(
    '/v1/platform/tenants/:tenantId/budget',
    {
      config: { access: access.platform() },
      schema: {
        summary: "Set a tenant's monthly AI/API spend cap (USD)",
        tags: ['platform'],
        params: tenantParams,
        body: z.strictObject({ monthlyCapMicros: micros, warningRatio: warningRatio.optional() }),
        response: { 200: budgetView },
      },
    },
    async (request) =>
      unwrap(
        await provisioning.setBudget(
          requirePlatformOperator(request.principal),
          tenantIdOf(request.params),
          {
            monthlyCapMicros: BigInt(request.body.monthlyCapMicros),
            ...(request.body.warningRatio !== undefined && {
              warningRatio: request.body.warningRatio,
            }),
          },
        ),
      ),
  );

  app.post(
    '/v1/platform/tenants/:tenantId/invitations',
    {
      config: { access: access.platform() },
      schema: {
        summary: 'Invite someone to any tenant with any role (platform operators); one-time link',
        tags: ['platform'],
        params: tenantParams,
        body: inviteBody,
        response: { 201: issuedInvitationView },
      },
    },
    async (request, reply) => {
      const operator = requirePlatformOperator(request.principal);
      const issued = unwrap(
        await provisioning.invite(
          { userId: operator, role: 'platform_operator' },
          tenantIdOf(request.params),
          request.body,
        ),
      );
      return reply.code(201).send(issued);
    },
  );

  const manager = (principal: Parameters<typeof requireTenantScope>[0]) => {
    const scope = requireTenantScope(principal);
    const role: Role | undefined = principal?.tenant?.role;
    if (role === undefined) throw new Error('Tenant route reached without a role');
    return { scope, manager: { userId: scope.userId, role } };
  };

  app.post(
    '/v1/tenants/:tenantId/members/:membershipId/password-reset',
    {
      config: { access: access.tenant('member.manage') },
      schema: {
        summary: "Give a member's sign-in account a new one-time password (never yourself)",
        description:
          'The password is in this answer only and is never stored or logged. The person must change it at their next sign-in, and every session of theirs ends now. Audited as `member.password_reset`. Only the roles you may manage (ADR 0072).',
        tags: ['tenancy'],
        params: memberParams,
        response: {
          200: z.object({
            temporaryPassword: z
              .string()
              .describe('A one-time password; show it once to whoever sends it to the person.'),
          }),
        },
      },
    },
    async (request, reply) => {
      const { scope, manager: by } = manager(request.principal);
      const reset = unwrap(
        await provisioning.resetMemberPassword(by, scope.tenantId, request.params.membershipId),
      );
      void reply.header('cache-control', 'no-store');
      return reset;
    },
  );

  app.delete(
    '/v1/tenants/:tenantId/members/:membershipId/account',
    {
      config: { access: access.tenant('member.manage') },
      schema: {
        summary: "Delete a member's account, not only their place in the tenant (never yourself)",
        description:
          "The sign-in account is deleted and the person's row is anonymised: the history keeps its actors and the email is free for a new account. 409 `member_in_other_workspaces` while they belong to another workspace (remove them there first). Audited as `member.account_deleted`. Only the roles you may manage (ADR 0072).",
        tags: ['tenancy'],
        params: memberParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const { scope, manager: by } = manager(request.principal);
      unwrap(
        await provisioning.deleteMemberAccount(by, scope.tenantId, request.params.membershipId),
      );
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/v1/tenants/:tenantId/members',
    {
      config: { access: access.tenant('member.read') },
      schema: {
        summary: "The tenant's members and its open (pending or expired) invitations",
        tags: ['tenancy'],
        params: tenantParams,
        response: {
          200: z.object({ members: z.array(memberView), invitations: z.array(invitationView) }),
        },
      },
    },
    async (request) =>
      unwrap(await provisioning.listMembers(requireTenantScope(request.principal).tenantId)),
  );

  app.post(
    '/v1/tenants/:tenantId/invitations',
    {
      config: { access: access.tenant('member.manage') },
      schema: {
        summary:
          'Invite someone to the tenant (one-time link). A client admin may invite client roles only.',
        tags: ['tenancy'],
        params: tenantParams,
        body: inviteBody,
        response: { 201: issuedInvitationView },
      },
    },
    async (request, reply) => {
      const { scope, manager: by } = manager(request.principal);
      const issued = unwrap(await provisioning.invite(by, scope.tenantId, request.body));
      return reply.code(201).send(issued);
    },
  );

  app.delete(
    '/v1/tenants/:tenantId/invitations/:invitationId',
    {
      config: { access: access.tenant('member.manage') },
      schema: {
        summary: 'Revoke an invitation so its link stops working',
        tags: ['tenancy'],
        params: invitationParams,
        response: { 200: invitationView },
      },
    },
    async (request) => {
      const { scope, manager: by } = manager(request.principal);
      return unwrap(
        await provisioning.revokeInvitation(by, scope.tenantId, request.params.invitationId),
      );
    },
  );

  app.patch(
    '/v1/tenants/:tenantId/members/:membershipId',
    {
      config: { access: access.tenant('member.manage') },
      schema: {
        summary:
          "Change a member's role (never your own; a client admin manages client roles only)",
        tags: ['tenancy'],
        params: memberParams,
        body: z.strictObject({ role }),
        response: { 200: memberView },
      },
    },
    async (request) => {
      const { scope, manager: by } = manager(request.principal);
      return unwrap(
        await provisioning.changeMemberRole(
          by,
          scope.tenantId,
          request.params.membershipId,
          request.body.role,
        ),
      );
    },
  );

  app.delete(
    '/v1/tenants/:tenantId/members/:membershipId',
    {
      config: { access: access.tenant('member.manage') },
      schema: {
        summary: 'Remove a member from the tenant (never yourself)',
        tags: ['tenancy'],
        params: memberParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const { scope, manager: by } = manager(request.principal);
      unwrap(await provisioning.removeMember(by, scope.tenantId, request.params.membershipId));
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/v1/tenants/:tenantId/budget',
    {
      config: { access: access.tenant('budget.read') },
      schema: {
        summary: "This month's AI/API spend against the tenant's cap (Asia/Bangkok month)",
        tags: ['tenancy'],
        params: tenantParams,
        response: { 200: budgetStatusView },
      },
    },
    async (request): Promise<BudgetStatusDto> =>
      options.tenants.getBudgetStatus(requireTenantScope(request.principal)),
  );

  app.post(
    '/v1/invitations/preview',
    {
      config: {
        access: access.public(),
        rateLimit: { max: options.limits.attemptsPerMinute, timeWindow: 60_000 },
      },
      schema: {
        summary: 'What an invite link is for (workspace, address, role), before accepting it',
        tags: ['tenancy'],
        security: [],
        body: tokenBody,
        response: {
          200: z.object({
            tenantName: z.string(),
            email: z.string(),
            role,
            expiresAt: z.iso.datetime(),
          }),
        },
      },
    },
    async (request) => unwrap(await provisioning.previewInvitation(request.body.token)),
  );

  app.post(
    '/v1/invitations/accept',
    {
      config: {
        access: access.public(),
        rateLimit: { max: options.limits.attemptsPerMinute, timeWindow: 60_000 },
      },
      schema: {
        summary:
          'Accept a one-time invite link: makes the sign-in account if needed and joins the workspace',
        tags: ['tenancy'],
        security: [],
        body: tokenBody.extend({
          displayName: z.string().min(1).max(200),
          username: z
            .string()
            .max(64)
            .optional()
            .describe(
              'What a new account signs in by (ADR 0071): 3–32 letters, digits and . _ - inside, no @. Left out, the email is the username. An account that already exists keeps its own. 409 `username_taken` when another account has it.',
            ),
        }),
        response: {
          200: z.object({
            tenantId: z.uuid(),
            tenantName: z.string(),
            username: z.string(),
            role,
            temporaryPassword: z
              .string()
              .optional()
              .describe(
                'Only when a new sign-in account was made: a one-time password the person must change at first sign-in. Shown only here.',
              ),
          }),
        },
      },
    },
    async (request) => unwrap(await provisioning.acceptInvitation(request.body)),
  );

  done();
};
