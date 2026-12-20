import type { AuditEventInput, RecordedAuditEvent } from '@agency-os/audit';
import type { AppError, MembershipId, Result, TenantId, UserId } from '@agency-os/kernel';
import type { Invitation, InvitationId } from '../domain/invitation.js';
import type { MemberRole } from '../domain/roles.js';
import type { Budget, Email, TenantSlug, TenantStatus } from '../domain/values.js';

export interface TenantRecord {
  readonly id: TenantId;
  readonly slug: string;
  readonly name: string;
  readonly status: TenantStatus;
  readonly createdAt: Date;
}

export interface TenantWithBudget extends TenantRecord {
  readonly budget?: Budget;
}

export interface UserRecord {
  readonly id: UserId;
  readonly idpSubject: string;
  readonly email: string;
  readonly displayName: string;
  readonly status: 'active' | 'disabled' | 'deleted';
}

export interface MemberRecord {
  readonly id: MembershipId;
  readonly tenantId: TenantId;
  readonly userId: UserId;
  readonly role: MemberRole;
  readonly createdAt: Date;
}

export interface MemberWithUser extends MemberRecord {
  readonly email: string;
  readonly displayName: string;
}

/** Tenants across the platform: the list is cross-tenant, writes are in the tenant's own scope. */
export interface TenantStore {
  /** Ordered by slug; `afterSlug` continues a page (keyset). */
  list(limit: number, afterSlug?: string): Promise<TenantWithBudget[]>;
  find(id: TenantId): Promise<TenantRecord | undefined>;
  /** CONFLICT (reason `slug_taken`) when the slug is in use. */
  insert(tenant: { id: TenantId; slug: TenantSlug; name: string }): Promise<Result<void, AppError>>;
  setStatus(id: TenantId, status: TenantStatus): Promise<void>;
}

export interface BudgetStore {
  /** Creates the budget or changes its cap and warning ratio; the currency never changes. */
  upsert(tenantId: TenantId, budget: Budget): Promise<void>;
}

export interface UserStore {
  findByEmail(email: Email): Promise<UserRecord | undefined>;
  findById(id: UserId): Promise<UserRecord | undefined>;
  /** In how many workspaces the person is a member, across every tenant. */
  membershipCount(id: UserId): Promise<number>;
  /**
   * Anonymises the person's row (ADR 0072): placeholder email, sign-in link and name, status
   * `deleted`. Only for someone who is a member of the scoped tenant; call it before removing the
   * membership. Idempotent.
   */
  markDeleted(id: UserId): Promise<void>;
  /** CONFLICT (reason `identity_taken`) when the email or IdP subject is already linked. */
  insert(user: {
    id: UserId;
    idpSubject: string;
    email: Email;
    displayName: string;
  }): Promise<Result<void, AppError>>;
}

export interface MemberStore {
  /** The scoped tenant's members, oldest first, at most `limit`. */
  list(limit: number): Promise<MemberWithUser[]>;
  /** Locks the row for the rest of the transaction (SELECT … FOR UPDATE). */
  findForUpdate(id: MembershipId): Promise<MemberRecord | undefined>;
  findByUser(userId: UserId): Promise<MemberRecord | undefined>;
  /** CONFLICT (reason `already_member`) when the user is already a member. */
  insert(member: MemberRecord): Promise<Result<void, AppError>>;
  setRole(id: MembershipId, role: MemberRole): Promise<void>;
  remove(id: MembershipId): Promise<void>;
}

export interface InvitationStore {
  /** Stores the invitation with its token's SHA-256 (lower-case hex), never the token. */
  insert(invitation: Invitation, tokenSha256: string): Promise<void>;
  /** Locks the row for the rest of the transaction (SELECT … FOR UPDATE). */
  findForUpdate(id: InvitationId): Promise<Invitation | undefined>;
  /** The invitation whose token hash the unit of work presented (see ProvisioningScope). */
  findPresented(): Promise<Invitation | undefined>;
  /** Neither accepted nor revoked (expired ones included), newest first, at most `limit`. */
  listOpen(limit: number): Promise<Invitation[]>;
  /** The open (neither accepted nor revoked) invitation for this email, locked. */
  findOpenForUpdate(email: Email): Promise<Invitation | undefined>;
  update(invitation: Invitation): Promise<void>;
}

/** Writes in the same transaction: each action and its audit event commit together. */
export interface ProvisioningTransaction {
  readonly tenants: TenantStore;
  readonly budgets: BudgetStore;
  readonly users: UserStore;
  readonly members: MemberStore;
  readonly invitations: InvitationStore;
  /** Appends to the scoped tenant's own audit chain. */
  audit(event: Omit<AuditEventInput, 'tenantId'>): Promise<Result<RecordedAuditEvent, AppError>>;
}

/**
 * The scope of one unit of work. `tenantId` is the only tenant it may write to. Without it, the
 * unit of work can read the tenant list, budgets and users, and (with `invitationTokenSha256`)
 * the one invitation whose token hash it presents.
 */
export interface ProvisioningScope {
  readonly tenantId?: TenantId;
  readonly invitationTokenSha256?: string;
}

export interface ProvisioningUnitOfWork {
  run<T>(scope: ProvisioningScope, work: (tx: ProvisioningTransaction) => Promise<T>): Promise<T>;
}

export interface IdentityAccount {
  /** The IdP's stable user id: the `sub` of the person's tokens. */
  readonly subject: string;
  /** What the person types to sign in: the one they chose, or the existing account's. */
  readonly username: string;
  /** Set only when this call created the account or reset its unused one-time password. */
  readonly temporaryPassword?: string;
}

/**
 * The identity provider's admin side (Keycloak, ADR 0026), called outside any database
 * transaction. Idempotent by email: an existing account is reused, never duplicated.
 */
export interface IdentityProviderAdmin {
  /**
   * Finds the account for `email` or creates it, with `username` to sign in by (CONFLICT, reason
   * `username_taken`, when another account has it; an existing account for the email keeps its own),
   * and a one-time password the person must change
   * at first sign-in (a password alone signs in, ADR 0061). An account that still waits for its first
   * sign-in and was created at or after `unusedSince` gets a fresh one-time password, so a failed
   * accept can be retried; any other existing account is only linked.
   */
  /**
   * Gives the account a new one-time password the person must change at first sign-in, and ends
   * its sessions. NOT_FOUND when the identity provider has no such account.
   */
  resetPassword(subject: string): Promise<Result<{ readonly temporaryPassword: string }, AppError>>;
  /** Deletes the account. Idempotent: an account already gone is not an error. */
  deleteAccount(subject: string): Promise<Result<void, AppError>>;
  ensureAccount(input: {
    readonly email: Email;
    /** Lower-case, checked by `parseUsername`; the email itself for an invitation made before usernames. */
    readonly username: string;
    readonly displayName: string;
    readonly unusedSince: Date;
  }): Promise<Result<IdentityAccount, AppError>>;
}

/** Cryptographically secure random bytes (node:crypto in production, fixed bytes in tests). */
export interface SecureRandom {
  bytes(length: number): Uint8Array;
}
