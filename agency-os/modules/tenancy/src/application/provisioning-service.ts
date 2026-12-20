import type { JsonObject } from '@agency-os/audit';
import {
  AppError,
  err,
  ok,
  type Clock,
  type IdGenerator,
  type MembershipId,
  type Result,
  type TenantId,
  type UserId,
} from '@agency-os/kernel';
import {
  acceptInvitation,
  invitationStatus,
  openInvitation,
  revokeInvitation,
  supersedeInvitation,
  type Invitation,
  type InvitationId,
  type InvitationStatus,
} from '../domain/invitation.js';
import {
  encodeInviteToken,
  hashInviteToken,
  INVITE_TOKEN_BYTES,
  parseInviteToken,
  type InviteToken,
} from '../domain/invite-token.js';
import { mayManageRole, type MemberManager, type MemberRole } from '../domain/roles.js';
import {
  changeTenantStatus,
  parseBudget,
  parseEmail,
  parseName,
  parseUsername,
  parseSlug,
  type Budget,
  type BudgetInput,
  type SettableTenantStatus,
} from '../domain/values.js';
import type {
  IdentityAccount,
  IdentityProviderAdmin,
  MemberRecord,
  MemberWithUser,
  ProvisioningScope,
  ProvisioningTransaction,
  ProvisioningUnitOfWork,
  SecureRandom,
  TenantRecord,
  TenantWithBudget,
} from './ports.js';

export interface ProvisioningServiceDependencies {
  readonly uow: ProvisioningUnitOfWork;
  readonly identityProvider: IdentityProviderAdmin;
  readonly random: SecureRandom;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}

/** Who acts: the signed-in user, and in what capacity they manage members. */
export interface Manager {
  readonly userId: UserId;
  readonly as: MemberManager;
}

export interface IssuedInvitation {
  readonly invitation: Invitation;
  /** The secret part of the link. Returned once, here; only its hash is stored. */
  readonly token: InviteToken;
}

export interface InvitationView extends Invitation {
  readonly status: InvitationStatus;
}

export interface CreateTenantCommand {
  readonly slug: string;
  readonly name: string;
  readonly budget: BudgetInput;
  /** Makes the operator an agency_owner member of the new tenant. */
  readonly joinAsOwner: boolean;
  /** The first person to invite (one-time link). */
  readonly invite?: { readonly email: string; readonly role: MemberRole };
}

export interface AcceptedInvitation {
  readonly tenantId: TenantId;
  readonly tenantName: string;
  /** The sign-in name (the email address). */
  readonly username: string;
  readonly role: MemberRole;
  /** Set only when a new account was made: shown once to the invitee, never stored or logged. */
  readonly temporaryPassword?: string;
}

export interface InvitationPreview {
  readonly tenantName: string;
  readonly email: string;
  readonly role: MemberRole;
  readonly expiresAt: Date;
}

export const MAX_TENANT_PAGE = 100;
/** A members page shows everyone; a tenant is a client team, far below this. */
export const MAX_MEMBERS = 500;

export interface ProvisioningService {
  listTenants(query: {
    readonly limit: number;
    readonly afterSlug?: string;
  }): Promise<{ readonly items: TenantWithBudget[]; readonly nextAfter?: string }>;
  createTenant(
    operator: UserId,
    command: CreateTenantCommand,
  ): Promise<Result<{ tenant: TenantWithBudget; invitation?: IssuedInvitation }, AppError>>;
  setTenantStatus(
    operator: UserId,
    tenantId: TenantId,
    status: SettableTenantStatus,
  ): Promise<Result<TenantRecord, AppError>>;
  setBudget(
    operator: UserId,
    tenantId: TenantId,
    budget: BudgetInput,
  ): Promise<Result<Budget, AppError>>;
  inviteMember(
    manager: Manager,
    tenantId: TenantId,
    invite: { readonly email: string; readonly role: MemberRole },
  ): Promise<Result<IssuedInvitation, AppError>>;
  listMembers(
    tenantId: TenantId,
  ): Promise<{ readonly members: MemberWithUser[]; readonly invitations: InvitationView[] }>;
  changeMemberRole(
    manager: Manager,
    tenantId: TenantId,
    membershipId: MembershipId,
    role: MemberRole,
  ): Promise<Result<MemberRecord, AppError>>;
  removeMember(
    manager: Manager,
    tenantId: TenantId,
    membershipId: MembershipId,
  ): Promise<Result<void, AppError>>;
  /**
   * A new one-time password for a member's sign-in account, shown once to the manager (ADR 0072).
   * The same limits as changing or removing the member: not yourself, only roles you manage.
   */
  resetMemberPassword(
    manager: Manager,
    tenantId: TenantId,
    membershipId: MembershipId,
  ): Promise<Result<{ readonly temporaryPassword: string }, AppError>>;
  /**
   * Deletes the member's account, not only their place in this workspace (ADR 0072): the sign-in
   * account is deleted and the person's row is anonymised. Refused (`member_in_other_workspaces`)
   * while they belong to another workspace: remove them there first.
   */
  deleteMemberAccount(
    manager: Manager,
    tenantId: TenantId,
    membershipId: MembershipId,
  ): Promise<Result<void, AppError>>;
  revokeInvitation(
    manager: Manager,
    tenantId: TenantId,
    invitationId: InvitationId,
  ): Promise<Result<InvitationView, AppError>>;
  previewInvitation(token: string): Promise<Result<InvitationPreview, AppError>>;
  acceptInvitation(command: {
    readonly token: string;
    readonly displayName: string;
    /** What a new account signs in by; left out, the email is the username (as before ADR 0071). */
    readonly username?: string | undefined;
  }): Promise<Result<AcceptedInvitation, AppError>>;
}

const tenantNotFound = () => new AppError('NOT_FOUND', 'Tenant not found');
const memberNotFound = () => new AppError('NOT_FOUND', 'Member not found');
const invitationNotFound = () => new AppError('NOT_FOUND', 'Invitation not found');

function conflict(reason: string, message: string): AppError {
  return new AppError('CONFLICT', message, { details: { reason } });
}

function forbiddenRole(role: MemberRole): AppError {
  return new AppError('FORBIDDEN', `You may not manage the ${role} role`, {
    details: { reason: 'role_not_manageable' },
  });
}

/** Carries a refusal out of a unit of work so the whole transaction rolls back. */
class Refusal extends Error {
  readonly refusal: AppError;
  constructor(refusal: AppError) {
    super(refusal.message);
    this.refusal = refusal;
  }
}

/** An audit write that fails validation is a bug in this module, never a user error. */
async function record(
  tx: ProvisioningTransaction,
  event: Parameters<ProvisioningTransaction['audit']>[0],
): Promise<void> {
  const recorded = await tx.audit(event);
  if (!recorded.ok) throw recorded.error;
}

export function createProvisioningService(
  deps: ProvisioningServiceDependencies,
): ProvisioningService {
  const { uow, clock, ids } = deps;

  const actor = (userId: UserId) => ({ type: 'user' as const, id: userId });

  /**
   * Runs a use case in one transaction, all or nothing: a refusal (an `err` result) rolls back
   * everything the use case wrote before it, exactly like an exception would.
   */
  async function transact<T>(
    scope: ProvisioningScope,
    work: (tx: ProvisioningTransaction) => Promise<Result<T, AppError>>,
  ): Promise<Result<T, AppError>> {
    try {
      return await uow.run(scope, async (tx) => {
        const result = await work(tx);
        if (!result.ok) throw new Refusal(result.error);
        return result;
      });
    } catch (error) {
      if (error instanceof Refusal) return err(error.refusal);
      throw error;
    }
  }

  function newToken(): InviteToken {
    return encodeInviteToken(deps.random.bytes(INVITE_TOKEN_BYTES));
  }

  /**
   * Opens an invitation in the scoped tenant, replacing any open one for the same address so
   * there is never more than one working link per person and tenant.
   */
  async function issueInvitation(
    tx: ProvisioningTransaction,
    by: UserId,
    tenantId: TenantId,
    invite: { readonly email: string; readonly role: MemberRole },
    now: Date,
  ): Promise<Result<IssuedInvitation, AppError>> {
    const email = parseEmail(invite.email);
    if (!email.ok) return email;
    const existingUser = await tx.users.findByEmail(email.value);
    if (existingUser && (await tx.members.findByUser(existingUser.id))) {
      return err(conflict('already_member', 'This person is already a member'));
    }
    const previous = await tx.invitations.findOpenForUpdate(email.value);
    if (previous) await tx.invitations.update(supersedeInvitation(previous, now));
    const token = newToken();
    const invitation = openInvitation({
      id: ids.next<'InvitationId'>(),
      tenantId,
      email: email.value,
      role: invite.role,
      createdBy: by,
      now,
    });
    await tx.invitations.insert(invitation, hashInviteToken(token));
    await record(tx, {
      occurredAt: now,
      actor: actor(by),
      action: 'member.invited',
      target: { type: 'invitation', id: invitation.id },
      metadata: {
        role: invitation.role,
        expiresAt: invitation.expiresAt.toISOString(),
        ...(previous && { supersedes: previous.id }),
      },
    });
    return ok({ invitation, token });
  }

  /** Loads a member another manager wants to change, with the checks every change shares. */
  async function manageableMember(
    tx: ProvisioningTransaction,
    manager: Manager,
    membershipId: MembershipId,
  ): Promise<Result<MemberRecord, AppError>> {
    const member = await tx.members.findForUpdate(membershipId);
    if (!member) return err(memberNotFound());
    if (member.userId === manager.userId) {
      return err(conflict('own_membership', 'You cannot change or remove your own membership'));
    }
    if (!mayManageRole(manager.as, member.role)) return err(forbiddenRole(member.role));
    return ok(member);
  }

  /** Reads the invitation a token points at, in a unit of work scoped to that token alone. */
  async function presentedInvitation(
    token: string,
  ): Promise<Result<{ invitation: Invitation; tenant: TenantRecord }, AppError>> {
    const parsed = parseInviteToken(token);
    if (!parsed.ok) return parsed;
    const found = await uow.run(
      { invitationTokenSha256: hashInviteToken(parsed.value) },
      async (tx) => {
        const invitation = await tx.invitations.findPresented();
        const tenant = invitation && (await tx.tenants.find(invitation.tenantId));
        return invitation && tenant ? { invitation, tenant } : undefined;
      },
    );
    if (!found) return err(invitationNotFound());
    const status = invitationStatus(found.invitation, clock.now());
    if (status !== 'pending')
      return err(conflict(`invitation_${status}`, `The invitation is ${status}`));
    if (found.tenant.status !== 'active') {
      return err(conflict('tenant_inactive', 'The workspace is not active'));
    }
    return ok(found);
  }

  return {
    async listTenants(query) {
      const limit = Math.min(Math.max(query.limit, 1), MAX_TENANT_PAGE);
      const rows = await uow.run({}, (tx) => tx.tenants.list(limit + 1, query.afterSlug));
      const items = rows.slice(0, limit);
      const last = items.at(-1);
      return rows.length > limit && last ? { items, nextAfter: last.slug } : { items };
    },

    async createTenant(operator, command) {
      const slug = parseSlug(command.slug);
      if (!slug.ok) return slug;
      const name = parseName('name', command.name);
      if (!name.ok) return name;
      const budget = parseBudget(command.budget);
      if (!budget.ok) return budget;
      if (command.invite) {
        const email = parseEmail(command.invite.email);
        if (!email.ok) return email;
      }
      const tenantId = ids.next<'TenantId'>();
      const now = clock.now();

      return transact({ tenantId }, async (tx) => {
        const inserted = await tx.tenants.insert({
          id: tenantId,
          slug: slug.value,
          name: name.value,
        });
        if (!inserted.ok) return inserted;
        await tx.budgets.upsert(tenantId, budget.value);
        await record(tx, {
          occurredAt: now,
          actor: actor(operator),
          action: 'tenant.created',
          target: { type: 'tenant', id: tenantId },
          metadata: { slug: slug.value },
        });
        await record(tx, {
          occurredAt: now,
          actor: actor(operator),
          action: 'budget.set',
          target: { type: 'tenant', id: tenantId },
          metadata: budgetMetadata(budget.value),
        });
        if (command.joinAsOwner) {
          const membershipId = ids.next<'MembershipId'>();
          const joined = await tx.members.insert({
            id: membershipId,
            tenantId,
            userId: operator,
            role: 'agency_owner',
            createdAt: now,
          });
          if (!joined.ok) return joined;
          await record(tx, {
            occurredAt: now,
            actor: actor(operator),
            action: 'member.added',
            target: { type: 'membership', id: membershipId },
            metadata: { role: 'agency_owner', userId: operator },
          });
        }
        const tenant: TenantWithBudget = {
          id: tenantId,
          slug: slug.value,
          name: name.value,
          status: 'active',
          createdAt: now,
          budget: budget.value,
        };
        if (!command.invite) return ok({ tenant });
        const issued = await issueInvitation(tx, operator, tenantId, command.invite, now);
        if (!issued.ok) return issued;
        return ok({ tenant, invitation: issued.value });
      });
    },

    async setTenantStatus(operator, tenantId, status) {
      const now = clock.now();
      return transact({ tenantId }, async (tx) => {
        const tenant = await tx.tenants.find(tenantId);
        if (!tenant) return err(tenantNotFound());
        const change = changeTenantStatus(tenant.status, status);
        if (!change.ok) return change;
        if (change.value === undefined) return ok(tenant);
        await tx.tenants.setStatus(tenantId, change.value);
        await record(tx, {
          occurredAt: now,
          actor: actor(operator),
          action: change.value === 'suspended' ? 'tenant.suspended' : 'tenant.reactivated',
          target: { type: 'tenant', id: tenantId },
        });
        return ok({ ...tenant, status: change.value });
      });
    },

    async setBudget(operator, tenantId, input) {
      const budget = parseBudget(input);
      if (!budget.ok) return budget;
      const now = clock.now();
      return transact({ tenantId }, async (tx) => {
        if (!(await tx.tenants.find(tenantId))) return err(tenantNotFound());
        await tx.budgets.upsert(tenantId, budget.value);
        await record(tx, {
          occurredAt: now,
          actor: actor(operator),
          action: 'budget.set',
          target: { type: 'tenant', id: tenantId },
          metadata: budgetMetadata(budget.value),
        });
        return ok(budget.value);
      });
    },

    async inviteMember(manager, tenantId, invite) {
      if (!mayManageRole(manager.as, invite.role)) return err(forbiddenRole(invite.role));
      const now = clock.now();
      return transact({ tenantId }, async (tx) => {
        const tenant = await tx.tenants.find(tenantId);
        if (!tenant) return err(tenantNotFound());
        if (tenant.status !== 'active') {
          return err(conflict('tenant_inactive', 'The workspace is not active'));
        }
        return issueInvitation(tx, manager.userId, tenantId, invite, now);
      });
    },

    async listMembers(tenantId) {
      const now = clock.now();
      return uow.run({ tenantId }, async (tx) => ({
        members: await tx.members.list(MAX_MEMBERS),
        invitations: (await tx.invitations.listOpen(MAX_MEMBERS)).map((invitation) => ({
          ...invitation,
          status: invitationStatus(invitation, now),
        })),
      }));
    },

    async changeMemberRole(manager, tenantId, membershipId, role) {
      if (!mayManageRole(manager.as, role)) return err(forbiddenRole(role));
      const now = clock.now();
      return transact({ tenantId }, async (tx) => {
        const member = await manageableMember(tx, manager, membershipId);
        if (!member.ok) return member;
        if (member.value.role === role) return member;
        await tx.members.setRole(membershipId, role);
        await record(tx, {
          occurredAt: now,
          actor: actor(manager.userId),
          action: 'member.role_changed',
          target: { type: 'membership', id: membershipId },
          metadata: { from: member.value.role, to: role, userId: member.value.userId },
        });
        return ok({ ...member.value, role });
      });
    },

    async removeMember(manager, tenantId, membershipId) {
      const now = clock.now();
      return transact({ tenantId }, async (tx) => {
        const member = await manageableMember(tx, manager, membershipId);
        if (!member.ok) return member;
        await tx.members.remove(membershipId);
        await record(tx, {
          occurredAt: now,
          actor: actor(manager.userId),
          action: 'member.removed',
          target: { type: 'membership', id: membershipId },
          metadata: { role: member.value.role, userId: member.value.userId },
        });
        return ok(undefined);
      });
    },

    async resetMemberPassword(manager, tenantId, membershipId) {
      const target = await uow.run({ tenantId }, async (tx) => {
        const member = await manageableMember(tx, manager, membershipId);
        if (!member.ok) return member;
        const user = await tx.users.findById(member.value.userId);
        // A deleted or disabled account has no password to reset.
        if (user?.status !== 'active') return err(memberNotFound());
        return ok({ member: member.value, subject: user.idpSubject });
      });
      if (!target.ok) return target;

      // The identity provider is called outside any database transaction (ENGINEERING_STANDARDS §4.4).
      const reset = await deps.identityProvider.resetPassword(target.value.subject);
      if (!reset.ok) {
        return reset.error.code === 'NOT_FOUND' ? err(memberNotFound()) : reset;
      }

      const now = clock.now();
      await uow.run({ tenantId }, (tx) =>
        record(tx, {
          occurredAt: now,
          actor: actor(manager.userId),
          action: 'member.password_reset',
          target: { type: 'membership', id: membershipId },
          // Never the password itself, or anything that could stand in for it.
          metadata: { role: target.value.member.role, userId: target.value.member.userId },
        }),
      );
      return ok({ temporaryPassword: reset.value.temporaryPassword });
    },

    async deleteMemberAccount(manager, tenantId, membershipId) {
      const target = await uow.run({ tenantId }, async (tx) => {
        const member = await manageableMember(tx, manager, membershipId);
        if (!member.ok) return member;
        const user = await tx.users.findById(member.value.userId);
        if (!user || user.status === 'deleted') return err(memberNotFound());
        const workspaces = await tx.users.membershipCount(user.id);
        if (workspaces > 1) {
          return err(
            new AppError('CONFLICT', 'The person belongs to other workspaces', {
              // No count and no names: a client admin must not learn where else someone works.
              details: { reason: 'member_in_other_workspaces' },
            }),
          );
        }
        return ok({ member: member.value, subject: user.idpSubject });
      });
      if (!target.ok) return target;

      // First the account, so nobody can sign in with it while the rows still read as active. Both
      // steps can be repeated: an account already gone is not an error, and so is a person who has
      // been anonymised by an earlier try that failed half way.
      const deleted = await deps.identityProvider.deleteAccount(target.value.subject);
      if (!deleted.ok) return deleted;

      const now = clock.now();
      return transact({ tenantId }, async (tx) => {
        const member = await tx.members.findForUpdate(membershipId);
        if (!member) return ok(undefined);
        // Anonymise while the membership still ties the row to this workspace, then remove it.
        await tx.users.markDeleted(member.userId);
        await tx.members.remove(membershipId);
        await record(tx, {
          occurredAt: now,
          actor: actor(manager.userId),
          action: 'member.account_deleted',
          target: { type: 'membership', id: membershipId },
          metadata: { role: member.role, userId: member.userId },
        });
        return ok(undefined);
      });
    },

    async revokeInvitation(manager, tenantId, invitationId) {
      const now = clock.now();
      return transact({ tenantId }, async (tx) => {
        const invitation = await tx.invitations.findForUpdate(invitationId);
        if (!invitation) return err(invitationNotFound());
        if (!mayManageRole(manager.as, invitation.role)) return err(forbiddenRole(invitation.role));
        const revoked = revokeInvitation(invitation, now);
        if (!revoked.ok) return revoked;
        await tx.invitations.update(revoked.value);
        await record(tx, {
          occurredAt: now,
          actor: actor(manager.userId),
          action: 'invite.revoked',
          target: { type: 'invitation', id: invitationId },
          metadata: { role: invitation.role },
        });
        return ok({ ...revoked.value, status: 'revoked' as const });
      });
    },

    async previewInvitation(token) {
      const found = await presentedInvitation(token);
      if (!found.ok) return found;
      const { invitation, tenant } = found.value;
      return ok({
        tenantName: tenant.name,
        email: invitation.email,
        role: invitation.role,
        expiresAt: invitation.expiresAt,
      });
    },

    async acceptInvitation(command) {
      const displayName = parseName('displayName', command.displayName);
      if (!displayName.ok) return displayName;
      const chosen = command.username === undefined ? undefined : parseUsername(command.username);
      if (chosen && !chosen.ok) return chosen;
      const found = await presentedInvitation(command.token);
      if (!found.ok) return found;
      const { invitation, tenant } = found.value;

      // Someone who already has an Agency OS identity only gains a membership: no IdP call.
      const known = await uow.run({ tenantId: tenant.id }, async (tx) => {
        const user = await tx.users.findByEmail(invitation.email);
        if (user && (await tx.members.findByUser(user.id))) return 'member' as const;
        return user;
      });
      if (known === 'member') return err(conflict('already_member', 'You are already a member'));

      // The IdP call happens outside any database transaction (ENGINEERING_STANDARDS §4.4).
      const account: Result<IdentityAccount, AppError> = known
        ? ok({ subject: known.idpSubject, username: invitation.email })
        : await deps.identityProvider.ensureAccount({
            email: invitation.email,
            username: chosen?.value ?? invitation.email,
            displayName: displayName.value,
            unusedSince: invitation.createdAt,
          });
      if (!account.ok) return account;
      const { subject: idpSubject, temporaryPassword } = account.value;

      const now = clock.now();
      const accepted = await transact({ tenantId: tenant.id }, async (tx) => {
        const locked = await tx.invitations.findForUpdate(invitation.id);
        if (!locked) return err(invitationNotFound());
        let user = await tx.users.findByEmail(invitation.email);
        if (!user) {
          const userId = ids.next<'UserId'>();
          const inserted = await tx.users.insert({
            id: userId,
            idpSubject,
            email: invitation.email,
            displayName: displayName.value,
          });
          if (!inserted.ok) return inserted;
          user = {
            id: userId,
            idpSubject,
            email: invitation.email,
            displayName: displayName.value,
            status: 'active',
          };
        }
        const done = acceptInvitation(locked, user.id, now);
        if (!done.ok) return done;
        const membershipId = ids.next<'MembershipId'>();
        const joined = await tx.members.insert({
          id: membershipId,
          tenantId: tenant.id,
          userId: user.id,
          role: locked.role,
          createdAt: now,
        });
        if (!joined.ok) return joined;
        await tx.invitations.update(done.value);
        await record(tx, {
          occurredAt: now,
          actor: actor(user.id),
          action: 'invite.accepted',
          target: { type: 'invitation', id: invitation.id },
          metadata: {
            role: locked.role,
            membershipId,
            oneTimePasswordIssued: temporaryPassword !== undefined,
          },
        });
        return ok(locked.role);
      });
      if (!accepted.ok) return accepted;
      return ok({
        tenantId: tenant.id,
        tenantName: tenant.name,
        username: account.value.username,
        role: accepted.value,
        ...(temporaryPassword !== undefined && { temporaryPassword }),
      });
    },
  };
}

function budgetMetadata(budget: Budget): JsonObject {
  return {
    monthlyCapMicros: budget.monthlyCapMicros.toString(),
    currency: budget.currency,
    warningRatio: budget.warningRatio,
  };
}
