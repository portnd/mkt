import type { AppError, Result, TenantId, UserId } from '@agency-os/kernel';
import type { Role } from './auth/permissions.js';

/**
 * Tenant, member and budget provisioning as the HTTP layer sees it (ADR 0048). Kept apart from
 * ports.ts because it is one bounded context with its own pool and identity-provider client.
 */

export type TenantStatusDto = 'active' | 'suspended' | 'offboarded';

export interface BudgetDto {
  /** USD micro-units as a decimal string (64-bit). */
  readonly monthlyCapMicros: string;
  readonly currency: 'USD';
  /** Two decimals, e.g. "0.80". */
  readonly warningRatio: string;
}

export interface TenantSummaryDto {
  readonly id: TenantId;
  readonly slug: string;
  readonly name: string;
  readonly status: TenantStatusDto;
  readonly createdAt: string;
  readonly budget?: BudgetDto;
}

export interface IssuedInvitationDto {
  readonly id: string;
  readonly email: string;
  readonly role: Role;
  readonly expiresAt: string;
  /** The secret part of the invite link. Returned once, only in this response. */
  readonly token: string;
}

export interface CreatedTenantDto {
  readonly tenant: TenantSummaryDto;
  readonly invitation?: IssuedInvitationDto;
}

export interface MemberDto {
  readonly id: string;
  readonly userId: UserId;
  readonly email: string;
  readonly displayName: string;
  readonly role: Role;
  readonly joinedAt: string;
}

export interface InvitationDto {
  readonly id: string;
  readonly email: string;
  readonly role: Role;
  readonly status: 'pending' | 'accepted' | 'revoked' | 'expired';
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface MembersDto {
  readonly members: MemberDto[];
  readonly invitations: InvitationDto[];
}

export interface InvitationPreviewDto {
  readonly tenantName: string;
  readonly email: string;
  readonly role: Role;
  readonly expiresAt: string;
}

export interface AcceptedInvitationDto {
  readonly tenantId: TenantId;
  readonly tenantName: string;
  readonly username: string;
  readonly role: Role;
  /** Only when a new sign-in account was made; shown once, never stored or logged. */
  readonly temporaryPassword?: string;
}

/** Who manages members: an operator, or a member acting with their tenant role. */
export interface MemberManagerDto {
  readonly userId: UserId;
  readonly role: Role | 'platform_operator';
}

export interface ProvisioningPort {
  listTenants(page: {
    readonly limit: number;
    readonly afterSlug?: string;
  }): Promise<
    Result<{ readonly items: TenantSummaryDto[]; readonly nextAfter?: string }, AppError>
  >;
  createTenant(
    operator: UserId,
    command: {
      readonly slug: string;
      readonly name: string;
      readonly monthlyCapMicros: bigint;
      readonly warningRatio?: string;
      readonly joinAsOwner: boolean;
      readonly invite?: { readonly email: string; readonly role: Role };
    },
  ): Promise<Result<CreatedTenantDto, AppError>>;
  setTenantStatus(
    operator: UserId,
    tenantId: TenantId,
    status: 'active' | 'suspended',
  ): Promise<Result<TenantSummaryDto, AppError>>;
  setBudget(
    operator: UserId,
    tenantId: TenantId,
    budget: { readonly monthlyCapMicros: bigint; readonly warningRatio?: string },
  ): Promise<Result<BudgetDto, AppError>>;
  invite(
    manager: MemberManagerDto,
    tenantId: TenantId,
    invite: { readonly email: string; readonly role: Role },
  ): Promise<Result<IssuedInvitationDto, AppError>>;
  listMembers(tenantId: TenantId): Promise<Result<MembersDto, AppError>>;
  changeMemberRole(
    manager: MemberManagerDto,
    tenantId: TenantId,
    membershipId: string,
    role: Role,
  ): Promise<Result<MemberDto, AppError>>;
  removeMember(
    manager: MemberManagerDto,
    tenantId: TenantId,
    membershipId: string,
  ): Promise<Result<void, AppError>>;
  /** A new one-time password for the member's sign-in account (ADR 0072). Shown once. */
  resetMemberPassword(
    manager: MemberManagerDto,
    tenantId: TenantId,
    membershipId: string,
  ): Promise<Result<{ readonly temporaryPassword: string }, AppError>>;
  /** Deletes the member's account and anonymises their row, not only their membership (ADR 0072). */
  deleteMemberAccount(
    manager: MemberManagerDto,
    tenantId: TenantId,
    membershipId: string,
  ): Promise<Result<void, AppError>>;
  revokeInvitation(
    manager: MemberManagerDto,
    tenantId: TenantId,
    invitationId: string,
  ): Promise<Result<InvitationDto, AppError>>;
  previewInvitation(token: string): Promise<Result<InvitationPreviewDto, AppError>>;
  acceptInvitation(command: {
    readonly token: string;
    readonly displayName: string;
    readonly username?: string | undefined;
  }): Promise<Result<AcceptedInvitationDto, AppError>>;
}

/** Month-to-date AI/API spend against the tenant's cap (core.tenant_budgets, cost ledger). */
export type BudgetStatusDto =
  | {
      readonly kind: 'budgeted';
      readonly month: string;
      readonly state: 'ok' | 'warning' | 'exceeded';
      readonly capMicros: string;
      readonly spentMicros: string;
      readonly currency: string;
      readonly utilisation: number;
    }
  | { readonly kind: 'unbudgeted'; readonly month: string };
