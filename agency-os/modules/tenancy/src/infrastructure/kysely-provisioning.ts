import { appendAuditEvent } from '@agency-os/audit';
import {
  withAccessScope,
  type CoreInvitations,
  type Database,
  type ScopedTransaction,
} from '@agency-os/db';
import {
  AppError,
  err,
  ok,
  type IdGenerator,
  type MembershipId,
  type Result,
  type TenantId,
  type UserId,
} from '@agency-os/kernel';
import { sql, type Selectable } from 'kysely';
import type {
  BudgetStore,
  InvitationStore,
  MemberRecord,
  MemberStore,
  ProvisioningTransaction,
  ProvisioningUnitOfWork,
  TenantStore,
  UserRecord,
  UserStore,
} from '../application/ports.js';
import type { Invitation, InvitationId } from '../domain/invitation.js';
import { isMemberRole, type MemberRole } from '../domain/roles.js';
import {
  BUDGET_CURRENCY,
  TOMBSTONE_NAME,
  TENANT_STATUSES,
  tombstoneEmail,
  tombstoneSubject,
  type Email,
  type TenantStatus,
} from '../domain/values.js';

function narrow<T extends string>(allowed: readonly T[], value: string, what: string): T {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`Unexpected ${what} value from database`);
  }
  return value as T;
}

function role(value: string): MemberRole {
  if (!isMemberRole(value)) throw new Error('Unexpected role value from database');
  return value;
}

/** Every invitation column the provisioner may read; the token hash is not one of them. */
const INVITATION_COLUMNS = [
  'id',
  'tenant_id',
  'email',
  'role',
  'expires_at',
  'accepted_at',
  'accepted_by',
  'revoked_at',
  'created_by',
  'created_at',
] as const;

type InvitationRow = Pick<Selectable<CoreInvitations>, (typeof INVITATION_COLUMNS)[number]>;

function toInvitation(row: InvitationRow): Invitation {
  return {
    id: row.id as InvitationId,
    tenantId: row.tenant_id as TenantId,
    email: row.email as Email,
    role: role(row.role),
    createdBy: row.created_by as UserId,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    ...(row.accepted_at !== null &&
      row.accepted_by !== null && {
        accepted: { at: row.accepted_at, by: row.accepted_by as UserId },
      }),
    ...(row.revoked_at !== null && { revokedAt: row.revoked_at }),
  };
}

function pgError(error: unknown): { code?: string; constraint?: string } {
  // Object() turns a thrown primitive (or null) into an object without the fields.
  const { code, constraint } = Object(error) as { code?: unknown; constraint?: unknown };
  return {
    ...(typeof code === 'string' && { code }),
    ...(typeof constraint === 'string' && { constraint }),
  };
}

/**
 * Runs a write that may hit a unique constraint. The savepoint keeps the transaction usable, so
 * the use case can return the refusal and still commit or roll back cleanly.
 */
async function unique(
  trx: ScopedTransaction,
  write: () => Promise<unknown>,
  refusal: (constraint: string | undefined) => AppError,
): Promise<Result<void, AppError>> {
  await sql`SAVEPOINT provisioning_write`.execute(trx);
  try {
    await write();
    await sql`RELEASE SAVEPOINT provisioning_write`.execute(trx);
    return ok(undefined);
  } catch (error) {
    await sql`ROLLBACK TO SAVEPOINT provisioning_write`.execute(trx);
    const { code, constraint } = pgError(error);
    if (code === '23505') return err(refusal(constraint));
    throw error;
  }
}

function conflict(reason: string, message: string): AppError {
  return new AppError('CONFLICT', message, { details: { reason } });
}

function tenants(trx: ScopedTransaction): TenantStore {
  const toTenant = (row: {
    id: string;
    slug: string;
    name: string;
    status: string;
    created_at: Date;
  }) => ({
    id: row.id as TenantId,
    slug: row.slug,
    name: row.name,
    status: narrow<TenantStatus>(TENANT_STATUSES, row.status, 'tenant status'),
    createdAt: row.created_at,
  });
  return {
    async list(limit, afterSlug) {
      let query = trx
        .selectFrom('core.tenants as t')
        .leftJoin('core.tenant_budgets as b', 'b.tenant_id', 't.id')
        .select([
          't.id',
          't.slug',
          't.name',
          't.status',
          't.created_at',
          'b.monthly_cap_micros',
          'b.warning_ratio',
        ])
        .orderBy('t.slug')
        .limit(limit);
      if (afterSlug !== undefined) query = query.where('t.slug', '>', afterSlug);
      const rows = await query.execute();
      return rows.map((row) => ({
        ...toTenant(row),
        ...(row.monthly_cap_micros !== null &&
          row.warning_ratio !== null && {
            budget: {
              monthlyCapMicros: BigInt(row.monthly_cap_micros),
              currency: BUDGET_CURRENCY,
              warningRatio: row.warning_ratio,
            },
          }),
      }));
    },
    async find(id) {
      const row = await trx
        .selectFrom('core.tenants')
        .select(['id', 'slug', 'name', 'status', 'created_at'])
        .where('id', '=', id)
        .executeTakeFirst();
      return row && toTenant(row);
    },
    insert(tenant) {
      return unique(
        trx,
        () =>
          trx
            .insertInto('core.tenants')
            .values({ id: tenant.id, slug: tenant.slug, name: tenant.name })
            .execute(),
        () => conflict('slug_taken', 'A workspace with this slug already exists'),
      );
    },
    async setStatus(id, status) {
      await trx.updateTable('core.tenants').set({ status }).where('id', '=', id).execute();
    },
  };
}

function budgets(trx: ScopedTransaction): BudgetStore {
  return {
    async upsert(tenantId, budget) {
      await trx
        .insertInto('core.tenant_budgets')
        .values({
          tenant_id: tenantId,
          monthly_cap_micros: budget.monthlyCapMicros.toString(),
          currency: budget.currency,
          warning_ratio: budget.warningRatio,
        })
        .onConflict((conflict) =>
          conflict.column('tenant_id').doUpdateSet({
            monthly_cap_micros: budget.monthlyCapMicros.toString(),
            warning_ratio: budget.warningRatio,
          }),
        )
        .execute();
    },
  };
}

function users(trx: ScopedTransaction): UserStore {
  const columns = ['id', 'idp_subject', 'email', 'display_name', 'status'] as const;
  const toUser = (row: {
    id: string;
    idp_subject: string;
    email: string;
    display_name: string;
    status: string;
  }): UserRecord => ({
    id: row.id as UserId,
    idpSubject: row.idp_subject,
    email: row.email,
    displayName: row.display_name,
    status: narrow(['active', 'disabled', 'deleted'] as const, row.status, 'user status'),
  });
  return {
    async findByEmail(email) {
      const row = await trx
        .selectFrom('core.users')
        .select(columns)
        .where('email', '=', email)
        .executeTakeFirst();
      return row && toUser(row);
    },
    async findById(id) {
      const row = await trx
        .selectFrom('core.users')
        .select(columns)
        .where('id', '=', id)
        .executeTakeFirst();
      return row && toUser(row);
    },
    async membershipCount(id) {
      // Only this person's memberships, across tenants, and only for this one query.
      await sql`SELECT set_config('app.probe_user_id', ${id}, true)`.execute(trx);
      const row = await trx
        .selectFrom('core.memberships')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('user_id', '=', id)
        .executeTakeFirstOrThrow();
      await sql`SELECT set_config('app.probe_user_id', '', true)`.execute(trx);
      return Number(row.count);
    },
    async markDeleted(id) {
      await trx
        .updateTable('core.users')
        .set({
          idp_subject: tombstoneSubject(id),
          email: tombstoneEmail(id),
          display_name: TOMBSTONE_NAME,
          status: 'deleted',
        })
        .where('id', '=', id)
        .execute();
    },
    insert(user) {
      return unique(
        trx,
        () =>
          trx
            .insertInto('core.users')
            .values({
              id: user.id,
              idp_subject: user.idpSubject,
              email: user.email,
              display_name: user.displayName,
            })
            .execute(),
        () =>
          conflict('identity_taken', 'This sign-in account is already linked to another person'),
      );
    },
  };
}

function members(trx: ScopedTransaction): MemberStore {
  const toMember = (row: {
    id: string;
    tenant_id: string;
    user_id: string;
    role: string;
    created_at: Date;
  }): MemberRecord => ({
    id: row.id as MembershipId,
    tenantId: row.tenant_id as TenantId,
    userId: row.user_id as UserId,
    role: role(row.role),
    createdAt: row.created_at,
  });
  const columns = ['id', 'tenant_id', 'user_id', 'role', 'created_at'] as const;
  return {
    async list(limit) {
      const rows = await trx
        .selectFrom('core.memberships as m')
        .innerJoin('core.users as u', 'u.id', 'm.user_id')
        .select([
          'm.id',
          'm.tenant_id',
          'm.user_id',
          'm.role',
          'm.created_at',
          'u.email',
          'u.display_name',
        ])
        .orderBy('m.created_at')
        .orderBy('m.id')
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        ...toMember(row),
        email: row.email,
        displayName: row.display_name,
      }));
    },
    async findForUpdate(id) {
      const row = await trx
        .selectFrom('core.memberships')
        .select(columns)
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      return row && toMember(row);
    },
    async findByUser(userId) {
      const row = await trx
        .selectFrom('core.memberships')
        .select(columns)
        .where('user_id', '=', userId)
        .executeTakeFirst();
      return row && toMember(row);
    },
    insert(member) {
      return unique(
        trx,
        () =>
          trx
            .insertInto('core.memberships')
            .values({
              id: member.id,
              tenant_id: member.tenantId,
              user_id: member.userId,
              role: member.role,
            })
            .execute(),
        () => conflict('already_member', 'This person is already a member'),
      );
    },
    async setRole(id, newRole) {
      await trx
        .updateTable('core.memberships')
        .set({ role: newRole })
        .where('id', '=', id)
        .execute();
    },
    async remove(id) {
      await trx.deleteFrom('core.memberships').where('id', '=', id).execute();
    },
  };
}

function invitations(trx: ScopedTransaction): InvitationStore {
  return {
    async insert(invitation, tokenSha256) {
      await trx
        .insertInto('core.invitations')
        .values({
          id: invitation.id,
          tenant_id: invitation.tenantId,
          email: invitation.email,
          role: invitation.role,
          token_sha256: Buffer.from(tokenSha256, 'hex'),
          expires_at: invitation.expiresAt,
          created_by: invitation.createdBy,
          // The service clock, like expires_at: invitations_expiry_window compares the two.
          created_at: invitation.createdAt,
          updated_at: invitation.createdAt,
        })
        .execute();
    },
    async findForUpdate(id) {
      const row = await trx
        .selectFrom('core.invitations')
        .select(INVITATION_COLUMNS)
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      return row && toInvitation(row);
    },
    async findPresented() {
      // No WHERE on the hash: the provisioner cannot read that column. The lookup policy
      // (migration 0049) shows only the row matching the hash this transaction presented.
      const rows = await trx
        .selectFrom('core.invitations')
        .select(INVITATION_COLUMNS)
        .limit(2)
        .execute();
      if (rows.length > 1) throw new Error('Token lookup returned more than one invitation');
      return rows[0] && toInvitation(rows[0]);
    },
    async listOpen(limit) {
      const rows = await trx
        .selectFrom('core.invitations')
        .select(INVITATION_COLUMNS)
        .where('accepted_at', 'is', null)
        .where('revoked_at', 'is', null)
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit)
        .execute();
      return rows.map(toInvitation);
    },
    async findOpenForUpdate(email) {
      const row = await trx
        .selectFrom('core.invitations')
        .select(INVITATION_COLUMNS)
        .where('email', '=', email)
        .where('accepted_at', 'is', null)
        .where('revoked_at', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      return row && toInvitation(row);
    },
    async update(invitation) {
      await trx
        .updateTable('core.invitations')
        .set({
          accepted_at: invitation.accepted?.at ?? null,
          accepted_by: invitation.accepted?.by ?? null,
          revoked_at: invitation.revokedAt ?? null,
        })
        .where('id', '=', invitation.id)
        .execute();
    },
  };
}

/**
 * The provisioning unit of work on the agency_provisioner pool (ADR 0048). The tenant scope is
 * the only tenant a transaction can write to; the presented token hash is the only invitation it
 * can read outside a tenant.
 */
export function createKyselyProvisioningUnitOfWork(
  db: Database,
  ids: IdGenerator,
): ProvisioningUnitOfWork {
  return {
    run(scope, work) {
      return withAccessScope(
        db,
        { ...(scope.tenantId !== undefined && { tenantId: scope.tenantId }) },
        async (trx) => {
          await sql`SELECT set_config('app.invitation_token_sha256', ${scope.invitationTokenSha256 ?? ''}, true)`.execute(
            trx,
          );
          const tx: ProvisioningTransaction = {
            tenants: tenants(trx),
            budgets: budgets(trx),
            users: users(trx),
            members: members(trx),
            invitations: invitations(trx),
            audit: (event) => {
              if (scope.tenantId === undefined) {
                throw new Error('An audit event needs a tenant-scoped unit of work');
              }
              return appendAuditEvent(trx, { ...event, tenantId: scope.tenantId }, ids);
            },
          };
          return work(tx);
        },
      );
    },
  };
}
