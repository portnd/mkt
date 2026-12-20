import { AppError, err, map, ok, type MembershipId, type Result } from '@agency-os/kernel';
import type {
  Budget,
  InvitationId,
  InvitationView,
  IssuedInvitation,
  Manager,
  MemberRecord,
  ProvisioningService,
  TenantWithBudget,
} from '@agency-os/tenancy';
import type {
  BudgetDto,
  InvitationDto,
  IssuedInvitationDto,
  MemberDto,
  MemberManagerDto,
  ProvisioningPort,
  TenantSummaryDto,
} from '../provisioning-port.js';

function toBudgetDto(budget: Budget): BudgetDto {
  return {
    monthlyCapMicros: budget.monthlyCapMicros.toString(),
    currency: budget.currency,
    warningRatio: budget.warningRatio,
  };
}

function toTenantDto(tenant: TenantWithBudget): TenantSummaryDto {
  return {
    id: tenant.id,
    slug: tenant.slug,
    name: tenant.name,
    status: tenant.status,
    createdAt: tenant.createdAt.toISOString(),
    ...(tenant.budget !== undefined && { budget: toBudgetDto(tenant.budget) }),
  };
}

function toIssuedDto(issued: IssuedInvitation): IssuedInvitationDto {
  return {
    id: issued.invitation.id,
    email: issued.invitation.email,
    role: issued.invitation.role,
    expiresAt: issued.invitation.expiresAt.toISOString(),
    token: issued.token,
  };
}

function toInvitationDto(invitation: InvitationView): InvitationDto {
  return {
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    expiresAt: invitation.expiresAt.toISOString(),
    createdAt: invitation.createdAt.toISOString(),
  };
}

function toMemberDto(member: MemberRecord & { email?: string; displayName?: string }): MemberDto {
  return {
    id: member.id,
    userId: member.userId,
    email: member.email ?? '',
    displayName: member.displayName ?? '',
    role: member.role,
    joinedAt: member.createdAt.toISOString(),
  };
}

function toManager(manager: MemberManagerDto): Manager {
  return {
    userId: manager.userId,
    as:
      manager.role === 'platform_operator'
        ? { kind: 'operator' }
        : { kind: 'member', role: manager.role },
  };
}

export function createProvisioningAdapter(service: ProvisioningService): ProvisioningPort {
  return {
    async listTenants(page) {
      const result = await service.listTenants(page);
      return ok({
        items: result.items.map(toTenantDto),
        ...(result.nextAfter !== undefined && { nextAfter: result.nextAfter }),
      });
    },
    async createTenant(operator, command) {
      const created = await service.createTenant(operator, {
        slug: command.slug,
        name: command.name,
        budget: {
          monthlyCapMicros: command.monthlyCapMicros,
          ...(command.warningRatio !== undefined && { warningRatio: command.warningRatio }),
        },
        joinAsOwner: command.joinAsOwner,
        ...(command.invite && { invite: command.invite }),
      });
      return map(created, (value) => ({
        tenant: toTenantDto(value.tenant),
        ...(value.invitation && { invitation: toIssuedDto(value.invitation) }),
      }));
    },
    async setTenantStatus(operator, tenantId, status) {
      return map(await service.setTenantStatus(operator, tenantId, status), toTenantDto);
    },
    async setBudget(operator, tenantId, budget) {
      return map(await service.setBudget(operator, tenantId, budget), toBudgetDto);
    },
    async invite(manager, tenantId, invite) {
      return map(await service.inviteMember(toManager(manager), tenantId, invite), toIssuedDto);
    },
    async listMembers(tenantId) {
      const listed = await service.listMembers(tenantId);
      return ok({
        members: listed.members.map(toMemberDto),
        invitations: listed.invitations.map(toInvitationDto),
      });
    },
    async changeMemberRole(manager, tenantId, membershipId, role) {
      return map(
        await service.changeMemberRole(
          toManager(manager),
          tenantId,
          membershipId as MembershipId,
          role,
        ),
        toMemberDto,
      );
    },
    removeMember(manager, tenantId, membershipId) {
      return service.removeMember(toManager(manager), tenantId, membershipId as MembershipId);
    },
    resetMemberPassword(manager, tenantId, membershipId) {
      return service.resetMemberPassword(
        toManager(manager),
        tenantId,
        membershipId as MembershipId,
      );
    },
    deleteMemberAccount(manager, tenantId, membershipId) {
      return service.deleteMemberAccount(
        toManager(manager),
        tenantId,
        membershipId as MembershipId,
      );
    },
    async revokeInvitation(manager, tenantId, invitationId) {
      return map(
        await service.revokeInvitation(toManager(manager), tenantId, invitationId as InvitationId),
        toInvitationDto,
      );
    },
    async previewInvitation(token) {
      return map(await service.previewInvitation(token), (preview) => ({
        ...preview,
        expiresAt: preview.expiresAt.toISOString(),
      }));
    },
    acceptInvitation(command) {
      return service.acceptInvitation(command);
    },
  };
}

/**
 * Without the provisioner database role and the Keycloak service account (local development
 * without them, or a stage that has not set them up), every provisioning call fails closed.
 */
export function createUnconfiguredProvisioning(): ProvisioningPort {
  const refuse = <T>(): Promise<Result<T, AppError>> =>
    Promise.resolve(
      err(
        new AppError(
          'CONFIG_INVALID',
          'Provisioning needs DATABASE_PROVISIONER_URL and the Keycloak provisioner client',
        ),
      ),
    );
  return {
    listTenants: refuse,
    createTenant: refuse,
    setTenantStatus: refuse,
    setBudget: refuse,
    invite: refuse,
    listMembers: refuse,
    changeMemberRole: refuse,
    removeMember: refuse,
    resetMemberPassword: refuse,
    deleteMemberAccount: refuse,
    revokeInvitation: refuse,
    previewInvitation: refuse,
    acceptInvitation: refuse,
  };
}
