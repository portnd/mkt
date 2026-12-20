import { err, ok, type AppError, type Result } from '@agency-os/kernel';
import type {
  AcceptedInvitationDto,
  CreatedTenantDto,
  InvitationDto,
  IssuedInvitationDto,
  MemberDto,
  MembersDto,
  ProvisioningPort,
  TenantSummaryDto,
} from '../src/provisioning-port.js';
import type { TenantId, UserId } from '@agency-os/kernel';

/** The same tenant as fakes.ts TENANT_A (not imported, to keep the fakes free of cycles). */
const TENANT_A = '00000000-0000-7000-8000-00000000000a' as TenantId;

export const INVITATION_1 = '00000000-0000-7000-8000-0000000000f7';
export const MEMBERSHIP_1 = '00000000-0000-7000-8000-0000000000f8';
export const INVITE_TOKEN = 'a'.repeat(43);

export const tenantSummary = (): TenantSummaryDto => ({
  id: TENANT_A,
  slug: 'je-solar',
  name: 'JE Solar',
  status: 'active',
  createdAt: '2026-12-04T03:00:00.000Z',
  budget: { monthlyCapMicros: '20000000', currency: 'USD', warningRatio: '0.80' },
});

export const issuedInvitation = (): IssuedInvitationDto => ({
  id: INVITATION_1,
  email: 'somchai@je-solar.co.th',
  role: 'client_admin',
  expiresAt: '2026-12-07T03:00:00.000Z',
  token: INVITE_TOKEN,
});

export const memberDto = (): MemberDto => ({
  id: MEMBERSHIP_1,
  userId: '00000000-0000-7000-8000-0000000000a9' as UserId,
  email: 'viewer@je-solar.co.th',
  displayName: 'Viewer',
  role: 'client_viewer',
  joinedAt: '2026-12-04T03:00:00.000Z',
});

export const invitationDto = (): InvitationDto => ({
  id: INVITATION_1,
  email: 'somchai@je-solar.co.th',
  role: 'client_admin',
  status: 'pending',
  expiresAt: '2026-12-07T03:00:00.000Z',
  createdAt: '2026-12-04T03:00:00.000Z',
});

export interface ProvisioningCall {
  readonly method: keyof ProvisioningPort;
  readonly args: unknown[];
}

/** Records every call; `failWith` makes the next call return that error. */
export function fakeProvisioning(): ProvisioningPort & {
  calls: ProvisioningCall[];
  failWith: AppError | undefined;
} {
  const state = {
    calls: [] as ProvisioningCall[],
    failWith: undefined as AppError | undefined,
  };
  const answer = <T>(
    method: keyof ProvisioningPort,
    args: unknown[],
    value: T,
  ): Promise<Result<T, AppError>> => {
    state.calls.push({ method, args });
    const failure = state.failWith;
    state.failWith = undefined;
    return Promise.resolve(failure ? err(failure) : ok(value));
  };
  const members: MembersDto = { members: [memberDto()], invitations: [invitationDto()] };
  const created: CreatedTenantDto = { tenant: tenantSummary(), invitation: issuedInvitation() };
  const accepted: AcceptedInvitationDto = {
    tenantId: TENANT_A,
    tenantName: 'JE Solar',
    username: 'somchai@je-solar.co.th',
    role: 'client_admin',
    temporaryPassword: 'One-Time-Pass-1',
  };
  return Object.assign(state, {
    listTenants: (...args: unknown[]) =>
      answer('listTenants', args, { items: [tenantSummary()], nextAfter: 'je-solar' }),
    createTenant: (...args: unknown[]) => answer('createTenant', args, created),
    setTenantStatus: (...args: unknown[]) =>
      answer('setTenantStatus', args, { ...tenantSummary(), status: 'suspended' as const }),
    setBudget: (...args: unknown[]) =>
      answer('setBudget', args, {
        monthlyCapMicros: '5000000',
        currency: 'USD' as const,
        warningRatio: '0.80',
      }),
    invite: (...args: unknown[]) => answer('invite', args, issuedInvitation()),
    listMembers: (...args: unknown[]) => answer('listMembers', args, members),
    changeMemberRole: (...args: unknown[]) =>
      answer('changeMemberRole', args, { ...memberDto(), role: 'client_approver' as const }),
    removeMember: (...args: unknown[]) => answer('removeMember', args, undefined),
    resetMemberPassword: (...args: unknown[]) =>
      answer('resetMemberPassword', args, { temporaryPassword: 'One-Time-Pass-2' }),
    deleteMemberAccount: (...args: unknown[]) => answer('deleteMemberAccount', args, undefined),
    revokeInvitation: (...args: unknown[]) =>
      answer('revokeInvitation', args, { ...invitationDto(), status: 'revoked' as const }),
    previewInvitation: (...args: unknown[]) =>
      answer('previewInvitation', args, {
        tenantName: 'JE Solar',
        email: 'somchai@je-solar.co.th',
        role: 'client_admin' as const,
        expiresAt: '2026-12-07T03:00:00.000Z',
      }),
    acceptInvitation: (...args: unknown[]) => answer('acceptInvitation', args, accepted),
  });
}
