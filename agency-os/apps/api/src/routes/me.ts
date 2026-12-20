import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { grantedPermissions, isRole, PERMISSIONS, ROLES } from '../auth/permissions.js';
import { access, HELPER, requirePrincipal } from '../http/access.js';
import type { IdentityDirectory } from '../ports.js';

const meResponse = z.object({
  userId: z.uuid(),
  platformOperator: z
    .boolean()
    .describe(
      'Whether the user may create and manage tenants (ADR 0048); the API checks every call.',
    ),
  memberships: z.array(
    z.object({
      tenantId: z.uuid(),
      tenantName: z.string(),
      role: z.enum(ROLES),
      // A permission list grows with every module, so the contract declares it extensible:
      // clients must ignore values they do not know (oasdiff treats `enum` additions as breaking).
      permissions: z
        .array(z.string().meta({ 'x-extensible-enum': [...PERMISSIONS] }))
        .describe(
          'What the role may do in this tenant (ADR 0039). Clients use it only to hide what the API would refuse; the API checks every call. New values may appear: ignore unknown ones.',
        ),
    }),
  ),
});

export const meRoutes: FastifyPluginCallbackZod<{ identity: IdentityDirectory }> = (
  app,
  options,
  done,
) => {
  app.get(
    '/v1/me',
    {
      // Claude on a connected computer finds its workspace here (ADR 0069): only that one.
      config: { access: access.authenticated(HELPER) },
      schema: {
        summary: 'The signed-in user and the tenants they can access',
        tags: ['identity'],
        response: { 200: meResponse },
      },
    },
    async (request) => {
      const principal = requirePrincipal(request.principal);
      const [memberships, platformOperator] = await Promise.all([
        options.identity.listMemberships(principal.userId),
        options.identity.isPlatformOperator(principal.userId),
      ]);
      const helper = principal.helper;
      // A computer sees the one workspace it was connected to, and never operates the platform.
      const visible = helper
        ? memberships.filter((membership) => membership.tenantId === helper.tenantId)
        : memberships;
      return {
        userId: principal.userId,
        platformOperator: helper ? false : platformOperator,
        memberships: visible.map((membership) => ({
          ...membership,
          // An unknown role fails the response schema below, so it never reaches a client.
          permissions: isRole(membership.role) ? grantedPermissions(membership.role) : [],
        })),
      };
    },
  );
  done();
};
