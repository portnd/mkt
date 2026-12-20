import type { TenantId, UserId } from '@agency-os/kernel';
import { roleGrants, type Permission, type Role } from '../auth/permissions.js';
import type { ContentAccessScope, TenantAccessScope } from '../ports.js';

/**
 * Every route must declare how it may be accessed. There is no default: a route
 * without `config.access` makes the application refuse to start.
 */
export type RouteAccess =
  | { readonly kind: 'public' }
  | {
      readonly kind: 'authenticated';
      /** Open to Claude on a connected computer too, which sees only its own workspace (ADR 0069). */
      readonly helper?: true;
    }
  | {
      readonly kind: 'tenant';
      readonly permission: Permission;
      /**
       * Claude on a connected computer may also call this route with the computer's key (ADR 0069).
       * Only the writes an order needs say so; a helper may otherwise only read, and only what
       * {@link HELPER_READS} lists.
       */
      readonly helper?: true;
    }
  /** Platform operators only (core.platform_operators, ADR 0048): outside every tenant. */
  | { readonly kind: 'platform' };

/** Opens a tenant route to Claude on a connected computer as well (ADR 0069). */
export const HELPER = { helper: true } as const;

export const access = {
  public: (): RouteAccess => ({ kind: 'public' }),
  authenticated: (options?: { readonly helper: true }): RouteAccess => ({
    kind: 'authenticated',
    ...(options?.helper === true && { helper: true }),
  }),
  tenant: (permission: Permission, options?: { readonly helper: true }): RouteAccess => ({
    kind: 'tenant',
    permission,
    ...(options?.helper === true && { helper: true }),
  }),
  platform: (): RouteAccess => ({ kind: 'platform' }),
};

/**
 * What Claude on a connected computer may read with the computer's key (ADR 0069): the brand and
 * its work, never customers' personal data (bookings, the sales pipeline), members, budgets or
 * approvals.
 */
export const HELPER_READS: ReadonlySet<Permission> = new Set<Permission>([
  'tenant.read',
  'brand.read',
  'content.read',
  'content.draft.read',
  'media.read',
  'research.read',
  'growth.read',
  'insight.read',
  'analytics.read',
  'feedback.read',
  'local_search.read',
]);

const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD']);

/**
 * Whether a helper's key opens this tenant route: one marked for helpers, or a read of what
 * {@link HELPER_READS} lists. Anything else is refused, whatever the person's role (deny by default).
 */
export function helperMayCall(policy: RouteAccess, method: string): boolean {
  if (policy.kind === 'authenticated') return policy.helper === true;
  if (policy.kind !== 'tenant') return false;
  if (policy.helper === true) return true;
  return READ_METHODS.has(method) && HELPER_READS.has(policy.permission);
}

/** The computer a request came from, when it came with a helper's key rather than a person's login. */
export interface HelperOrigin {
  readonly helperId: string;
  /** The one workspace the computer was connected to. */
  readonly tenantId: TenantId;
}

export interface Principal {
  /** The person: for a helper's key, whoever connected the computer (ADR 0069). */
  readonly userId: UserId;
  readonly subject: string;
  /** Set when the caller is Claude on a connected computer, not a person. */
  readonly helper?: HelperOrigin;
  readonly tenant?: { readonly tenantId: TenantId; readonly role: Role };
  /** Set by the authorization hook on platform routes only. */
  readonly platformOperator?: true;
}

/** The authentication hook guarantees a principal on every non-public route. */
export function requirePrincipal(principal: Principal | undefined): Principal {
  if (!principal) {
    throw new Error('Protected route reached without an authenticated principal');
  }
  return principal;
}

/**
 * The scope a tenant route acts in. The authorization hook sets `principal.tenant`
 * before any tenant handler runs; reaching a handler without it is a wiring bug.
 */
export function requireTenantScope(principal: Principal | undefined): TenantAccessScope {
  if (!principal?.tenant) {
    throw new Error('Tenant route reached without tenant authorization');
  }
  return { tenantId: principal.tenant.tenantId, userId: principal.userId };
}

/**
 * A tenant scope that also says which side of the content review the caller stands on (ADR 0055).
 * Only roles that may see unfinished work are the team; every other role is the client.
 */
export function requireContentScope(principal: Principal | undefined): ContentAccessScope {
  const scope = requireTenantScope(principal);
  const role = principal?.tenant?.role;
  return {
    ...scope,
    side: role !== undefined && roleGrants(role, 'content.draft.read') ? 'team' : 'client',
  };
}

/**
 * The operator a platform route acts as. The authorization hook sets `platformOperator` before
 * any platform handler runs; reaching a handler without it is a wiring bug.
 */
export function requirePlatformOperator(principal: Principal | undefined): UserId {
  if (principal?.platformOperator !== true) {
    throw new Error('Platform route reached without operator authorization');
  }
  return principal.userId;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: RouteAccess;
  }
  interface FastifyInstance {
    /** Every route's access policy by "METHOD /url" (set while routes register). */
    readonly routeAccess: ReadonlyMap<string, RouteAccess>;
  }
  interface FastifyRequest {
    principal: Principal | undefined;
  }
}
