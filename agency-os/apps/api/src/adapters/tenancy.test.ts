import type { TenantId, UserId } from '@agency-os/kernel';
import { describe, expect, it } from 'vitest';
import { createUnconfiguredProvisioning } from './tenancy.js';

const operator = '00000000-0000-7000-8000-0000000000a1' as UserId;
const tenant = '00000000-0000-7000-8000-00000000000a' as TenantId;
const manager = { userId: operator, role: 'agency_owner' as const };

describe('createUnconfiguredProvisioning', () => {
  const port = createUnconfiguredProvisioning();

  it.each([
    ['listTenants', () => port.listTenants({ limit: 1 })],
    [
      'createTenant',
      () =>
        port.createTenant(operator, {
          slug: 'x',
          name: 'X',
          monthlyCapMicros: 1n,
          joinAsOwner: true,
        }),
    ],
    ['setTenantStatus', () => port.setTenantStatus(operator, tenant, 'suspended')],
    ['setBudget', () => port.setBudget(operator, tenant, { monthlyCapMicros: 1n })],
    ['invite', () => port.invite(manager, tenant, { email: 'a@b.co', role: 'ops' })],
    ['listMembers', () => port.listMembers(tenant)],
    ['changeMemberRole', () => port.changeMemberRole(manager, tenant, 'm', 'ops')],
    ['removeMember', () => port.removeMember(manager, tenant, 'm')],
    ['resetMemberPassword', () => port.resetMemberPassword(manager, tenant, 'm')],
    ['deleteMemberAccount', () => port.deleteMemberAccount(manager, tenant, 'm')],
    ['revokeInvitation', () => port.revokeInvitation(manager, tenant, 'i')],
    ['previewInvitation', () => port.previewInvitation('t')],
    ['acceptInvitation', () => port.acceptInvitation({ token: 't', displayName: 'X' })],
  ] as const)('fails %s closed with CONFIG_INVALID', async (_name, call) => {
    const result = await call();
    expect(result.ok ? undefined : result.error.code).toBe('CONFIG_INVALID');
  });
});
