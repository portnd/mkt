import { verifyAuditChain } from '@agency-os/audit';
import { isDatabaseReachable, withAccessScope, type Database } from '@agency-os/db';
import { formatMonth, getBudgetStatus } from '@agency-os/cost-ledger';
import { systemClock, type Clock, type TenantId, type UserId } from '@agency-os/kernel';
import { oneOf, toRole } from './narrow.js';
import type {
  AuditVerifier,
  IdentityDirectory,
  ReadinessProbe,
  TenantReader,
  TenantView,
  UserRecord,
} from '../ports.js';

const USER_STATUSES = ['active', 'disabled', 'deleted'] as const;
const TENANT_STATUSES = ['active', 'suspended', 'offboarded'] as const;

export interface PostgresAdapters {
  readonly identity: IdentityDirectory;
  readonly tenants: TenantReader;
  readonly audit: AuditVerifier;
  readonly readiness: ReadinessProbe;
}

/** Every query runs inside an RLS access scope; none of them can see across tenants. */
export function createPostgresAdapters(db: Database, clock: Clock = systemClock): PostgresAdapters {
  const identity: IdentityDirectory = {
    findUserBySubject: (subject) =>
      withAccessScope(db, { idpSubject: subject }, async (trx) => {
        const row = await trx
          .selectFrom('core.users')
          .select(['id', 'status'])
          .where('idp_subject', '=', subject)
          .executeTakeFirst();
        return row
          ? ({
              userId: row.id as UserId,
              status: oneOf(USER_STATUSES, row.status, 'user status'),
            } satisfies UserRecord)
          : undefined;
      }),

    findRole: (userId, tenantId) =>
      withAccessScope(db, { tenantId, userId }, async (trx) => {
        // A suspended or offboarded tenant is closed to its members (ADR 0048); operators still
        // manage it through the platform routes. A disabled person has no role anywhere, so a
        // computer they connected stops with them (ADR 0069).
        const row = await trx
          .selectFrom('core.memberships as m')
          .innerJoin('core.tenants as t', 't.id', 'm.tenant_id')
          .innerJoin('core.users as u', 'u.id', 'm.user_id')
          .select('m.role')
          .where('m.tenant_id', '=', tenantId)
          .where('m.user_id', '=', userId)
          .where('t.status', '=', 'active')
          .where('u.status', '=', 'active')
          .executeTakeFirst();
        return row ? toRole(row.role) : undefined;
      }),

    isPlatformOperator: (userId) =>
      withAccessScope(db, { userId }, async (trx) => {
        const row = await trx
          .selectFrom('core.platform_operators')
          .select('user_id')
          .where('user_id', '=', userId)
          .executeTakeFirst();
        return row !== undefined;
      }),

    listMemberships: (userId) =>
      withAccessScope(db, { userId }, async (trx) => {
        const rows = await trx
          .selectFrom('core.memberships as m')
          .innerJoin('core.tenants as t', 't.id', 'm.tenant_id')
          .select(['m.tenant_id', 't.name', 'm.role'])
          .where('m.user_id', '=', userId)
          .where('t.status', '=', 'active')
          .orderBy('t.name')
          .execute();
        return rows.map((row) => ({
          tenantId: row.tenant_id as TenantId,
          tenantName: row.name,
          role: toRole(row.role),
        }));
      }),
  };

  const tenants: TenantReader = {
    getBudgetStatus: (scope) =>
      withAccessScope(db, scope, async (trx) => {
        const status = await getBudgetStatus(trx, scope.tenantId, clock);
        const month = formatMonth(status.month);
        return status.kind === 'unbudgeted'
          ? { kind: 'unbudgeted', month }
          : {
              kind: 'budgeted',
              month,
              state: status.state,
              capMicros: status.capMicros.toString(),
              spentMicros: status.spentMicros.toString(),
              currency: status.currency,
              utilisation: status.utilisation,
            };
      }),
    getTenant: (scope) =>
      withAccessScope(db, scope, async (trx) => {
        const row = await trx
          .selectFrom('core.tenants')
          .select(['id', 'slug', 'name', 'status'])
          .where('id', '=', scope.tenantId)
          .executeTakeFirst();
        return row
          ? ({
              id: row.id as TenantId,
              slug: row.slug,
              name: row.name,
              status: oneOf(TENANT_STATUSES, row.status, 'tenant status'),
            } satisfies TenantView)
          : undefined;
      }),
  };

  const audit: AuditVerifier = {
    verify: (scope) =>
      withAccessScope(db, scope, async (trx) => {
        const result = await verifyAuditChain(trx, scope.tenantId);
        return result.ok
          ? { verified: true, lastVerifiedSeq: result.value.seq.toString() }
          : {
              verified: false,
              lastVerifiedSeq: (result.error.seq - 1n).toString(),
              brokenAtSeq: result.error.seq.toString(),
              reason: result.error.reason,
            };
      }),
  };

  const readiness: ReadinessProbe = { isReady: () => isDatabaseReachable(db) };

  return { identity, tenants, audit, readiness };
}
