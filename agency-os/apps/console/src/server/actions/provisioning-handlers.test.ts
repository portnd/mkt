import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../api/client';
import { ApiProblem } from '../api/problem';
import type { InvitationClient } from '../api/provisioning-client';
import {
  acceptInvitation,
  assignableRoles,
  changeMemberRole,
  CLIENT_MEMBER_ROLES,
  createTenant,
  inviteLink,
  inviteMember,
  MEMBER_ROLES,
  microsToUsd,
  previewInvitation,
  removeMember,
  resetMemberPassword,
  deleteMemberAccount,
  revokeInvitation,
  setBudget,
  setTenantStatus,
  usdToMicros,
} from './provisioning-handlers';

const TENANT = '01938f3e-0000-7000-8000-000000000001';
const MEMBER = '01938f3e-0000-7000-8000-000000000002';
const INVITATION = '01938f3e-0000-7000-8000-000000000003';
const TOKEN = 'b'.repeat(43);
const APP = new URL('https://app.agency.test');
const ISSUED = {
  id: INVITATION,
  email: 'somchai@je-solar.co.th',
  role: 'client_admin' as const,
  expiresAt: '2026-12-07T03:00:00.000Z',
  token: TOKEN,
};

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

function fakeApi() {
  const platform = {
    listTenants: vi.fn(),
    createTenant: vi.fn(() =>
      Promise.resolve({ tenant: { name: 'JE Solar' }, invitation: ISSUED }),
    ),
    setStatus: vi.fn(() => Promise.resolve({})),
    setBudget: vi.fn(() => Promise.resolve({})),
    invite: vi.fn(() => Promise.resolve(ISSUED)),
  };
  const members = {
    list: vi.fn(),
    invite: vi.fn(() => Promise.resolve(ISSUED)),
    revokeInvitation: vi.fn(() => Promise.resolve({})),
    changeRole: vi.fn(() => Promise.resolve({})),
    remove: vi.fn(() => Promise.resolve()),
    resetPassword: vi.fn(() => Promise.resolve({ temporaryPassword: 'Reset-Password-456' })),
    deleteAccount: vi.fn(() => Promise.resolve()),
    budget: vi.fn(),
  };
  return { api: { platform, members } as unknown as ApiClient, platform, members };
}

const problem = (reason?: string, status = 409, code = 'CONFLICT') =>
  new ApiProblem(status, code, 'req-1', reason);

describe('money', () => {
  it.each([
    ['20', '20000000'],
    ['1,500.5', '1500500000'],
    ['0.01', '10000'],
    [' 7.25 ', '7250000'],
  ])('reads USD %j as %s micro-units', (raw, micros) => {
    expect(usdToMicros(raw)).toBe(micros);
  });

  it.each(['', '0', '0.00', '-5', '1.234', 'abc', '1e3', '1234567890'])('rejects %j', (raw) => {
    expect(usdToMicros(raw)).toBeUndefined();
  });

  it('round-trips every cent amount exactly (no floating point)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 99_999_999_999 }), (cents) => {
        const usd = `${String(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, '0')}`;
        const micros = usdToMicros(usd);
        expect(micros).toBe((BigInt(cents) * 10_000n).toString());
        expect(microsToUsd(micros ?? '0')).toBe(usd);
      }),
    );
  });
});

describe('assignableRoles', () => {
  it('gives the agency owner and operators every role, a client admin client roles, others none', () => {
    expect(assignableRoles('agency_owner')).toEqual(MEMBER_ROLES);
    expect(assignableRoles('platform_operator')).toEqual(MEMBER_ROLES);
    expect(assignableRoles('client_admin')).toEqual(CLIENT_MEMBER_ROLES);
    expect(assignableRoles('strategist')).toEqual([]);
  });
});

describe('inviteLink', () => {
  it('puts the token in the fragment, which browsers never send to a server', () => {
    expect(inviteLink(APP, TOKEN)).toBe(`https://app.agency.test/invite#${TOKEN}`);
  });
});

describe('createTenant', () => {
  const valid = {
    slug: 'je-solar',
    name: 'JE Solar',
    monthlyCap: '20',
    joinAsOwner: 'on',
    inviteEmail: 'Somchai@JE-Solar.co.th',
    inviteRole: 'client_admin',
  };

  it('creates the tenant and shows the one-time link once', async () => {
    const { api, platform } = fakeApi();
    const outcome = await createTenant(api, APP, form(valid));
    expect(platform.createTenant).toHaveBeenCalledWith({
      slug: 'je-solar',
      name: 'JE Solar',
      monthlyCapMicros: '20000000',
      joinAsOwner: true,
      invite: { email: 'somchai@je-solar.co.th', role: 'client_admin' },
    });
    expect(outcome).toEqual({
      state: {
        status: 'invited',
        message: expect.stringContaining('JE Solar') as unknown,
        link: `https://app.agency.test/invite#${TOKEN}`,
        expiresAt: ISSUED.expiresAt,
      },
      revalidate: '/admin',
    });
  });

  it('creates without an invite and without joining', async () => {
    const { api, platform } = fakeApi();
    platform.createTenant.mockResolvedValueOnce({ tenant: { name: 'X' } } as never);
    const outcome = await createTenant(
      api,
      APP,
      form({ slug: 'x', name: 'X', monthlyCap: '1', inviteEmail: '' }),
    );
    expect(platform.createTenant).toHaveBeenCalledWith({
      slug: 'x',
      name: 'X',
      monthlyCapMicros: '1000000',
      joinAsOwner: false,
    });
    expect(outcome.state).toEqual({ status: 'success', message: 'สร้าง workspace "X" แล้ว' });
  });

  it.each([
    ['slug', { ...valid, slug: 'JE Solar' }],
    ['name', { ...valid, name: ' ' }],
    ['monthlyCap', { ...valid, monthlyCap: '0' }],
    ['inviteEmail', { ...valid, inviteEmail: 'not-an-email' }],
    ['inviteRole', { ...valid, inviteRole: 'owner' }],
  ])('rejects an invalid %s without calling the API', async (fieldName, fields) => {
    const { api, platform } = fakeApi();
    const outcome = await createTenant(api, APP, form(fields));
    expect(outcome.state.status).toBe('error');
    expect(outcome.state).toHaveProperty(['fieldErrors', fieldName]);
    expect(platform.createTenant).not.toHaveBeenCalled();
  });

  it('explains a taken slug in Thai', async () => {
    const { api, platform } = fakeApi();
    platform.createTenant.mockRejectedValueOnce(problem('slug_taken'));
    const outcome = await createTenant(api, APP, form(valid));
    expect(outcome.state).toEqual({
      status: 'error',
      message: 'มี workspace ที่ใช้ slug นี้แล้ว กรุณาเลือก slug อื่น',
    });
  });

  it('never shows an unexpected error text', async () => {
    const { api, platform } = fakeApi();
    platform.createTenant.mockRejectedValueOnce(new Error('socket hang up at 10.0.0.1'));
    const outcome = await createTenant(api, APP, form(valid));
    expect(JSON.stringify(outcome)).not.toContain('10.0.0.1');
  });
});

describe('setTenantStatus and setBudget', () => {
  it('suspends and reactivates', async () => {
    const { api, platform } = fakeApi();
    expect((await setTenantStatus(api, TENANT, form({ status: 'suspended' }))).state).toEqual({
      status: 'success',
      message: 'ระงับ workspace แล้ว',
    });
    expect((await setTenantStatus(api, TENANT, form({ status: 'active' }))).state).toEqual({
      status: 'success',
      message: 'เปิดใช้ workspace อีกครั้งแล้ว',
    });
    expect(platform.setStatus.mock.calls).toEqual([
      [TENANT, 'suspended'],
      [TENANT, 'active'],
    ]);
  });

  it.each([
    ['not-a-uuid', 'suspended'],
    [TENANT, 'offboarded'],
  ])('rejects a bad reference (%s, %s)', async (tenantId, status) => {
    const { api, platform } = fakeApi();
    expect((await setTenantStatus(api, tenantId, form({ status }))).state.status).toBe('error');
    expect(platform.setStatus).not.toHaveBeenCalled();
  });

  it('sets a budget in exact micro-units', async () => {
    const { api, platform } = fakeApi();
    const outcome = await setBudget(api, TENANT, form({ monthlyCap: '12.50' }));
    expect(platform.setBudget).toHaveBeenCalledWith(TENANT, '12500000');
    expect(outcome.state).toEqual({ status: 'success', message: 'ตั้งงบรายเดือนเป็น USD 12.50 แล้ว' });
  });

  it('rejects an invalid budget and a bad tenant', async () => {
    const { api, platform } = fakeApi();
    expect((await setBudget(api, TENANT, form({ monthlyCap: 'ten' }))).state.status).toBe('error');
    expect((await setBudget(api, 'x', form({ monthlyCap: '10' }))).state.status).toBe('error');
    expect(platform.setBudget).not.toHaveBeenCalled();
  });

  it('maps a refusal by code when the API gives no reason', async () => {
    const { api, platform } = fakeApi();
    platform.setBudget.mockRejectedValueOnce(problem(undefined, 403, 'FORBIDDEN'));
    const outcome = await setBudget(api, TENANT, form({ monthlyCap: '10' }));
    expect(outcome.state).toEqual({
      status: 'error',
      message: 'คุณไม่มีสิทธิ์ทำรายการนี้ (รหัสอ้างอิง req-1)',
    });
  });
});

describe('inviteMember', () => {
  it('invites through the tenant route as a member', async () => {
    const { api, members, platform } = fakeApi();
    const outcome = await inviteMember(
      api,
      APP,
      TENANT,
      form({ email: 'V@example.com', role: 'client_viewer' }),
      { asOperator: false, revalidate: `/t/${TENANT}/members` },
    );
    expect(members.invite).toHaveBeenCalledWith(TENANT, 'v@example.com', 'client_viewer');
    expect(platform.invite).not.toHaveBeenCalled();
    expect(outcome.state).toMatchObject({ status: 'invited', link: inviteLink(APP, TOKEN) });
    expect(outcome.revalidate).toBe(`/t/${TENANT}/members`);
  });

  it('invites through the platform route as an operator', async () => {
    const { api, platform } = fakeApi();
    await inviteMember(api, APP, TENANT, form({ email: 'a@b.co', role: 'agency_owner' }), {
      asOperator: true,
      revalidate: '/admin',
    });
    expect(platform.invite).toHaveBeenCalledWith(TENANT, 'a@b.co', 'agency_owner');
  });

  it('explains a role the manager may not grant', async () => {
    const { api, members } = fakeApi();
    members.invite.mockRejectedValueOnce(problem('role_not_manageable', 403, 'FORBIDDEN'));
    const outcome = await inviteMember(
      api,
      APP,
      TENANT,
      form({ email: 'a@b.co', role: 'strategist' }),
      {
        asOperator: false,
        revalidate: '/',
      },
    );
    expect(outcome.state).toEqual({
      status: 'error',
      message: 'คุณกำหนดบทบาทนี้ไม่ได้ (ผู้ดูแลฝั่งลูกค้าจัดการได้เฉพาะบทบาทฝั่งลูกค้า)',
    });
  });

  it('rejects a bad tenant and invalid fields', async () => {
    const { api, members } = fakeApi();
    const options = { asOperator: false, revalidate: '/' };
    expect((await inviteMember(api, APP, 'x', form({}), options)).state.status).toBe('error');
    const invalid = await inviteMember(
      api,
      APP,
      TENANT,
      form({ email: 'x', role: 'ops' }),
      options,
    );
    expect(invalid.state).toHaveProperty(['fieldErrors', 'email']);
    expect(members.invite).not.toHaveBeenCalled();
  });
});

describe('member and invitation management', () => {
  it('revokes, changes roles and removes', async () => {
    const { api, members } = fakeApi();
    expect((await revokeInvitation(api, TENANT, INVITATION, '/m')).state.status).toBe('success');
    expect(
      (await changeMemberRole(api, TENANT, MEMBER, form({ role: 'ops' }), '/m')).state.status,
    ).toBe('success');
    expect((await removeMember(api, TENANT, MEMBER, '/m')).state.status).toBe('success');
    expect(members.revokeInvitation).toHaveBeenCalledWith(TENANT, INVITATION);
    expect(members.changeRole).toHaveBeenCalledWith(TENANT, MEMBER, 'ops');
    expect(members.remove).toHaveBeenCalledWith(TENANT, MEMBER);
  });

  it('rejects bad references and roles before calling the API', async () => {
    const { api, members } = fakeApi();
    expect((await revokeInvitation(api, TENANT, 'x', '/m')).state.status).toBe('error');
    expect(
      (await changeMemberRole(api, 'x', MEMBER, form({ role: 'ops' }), '/m')).state.status,
    ).toBe('error');
    expect(
      (await changeMemberRole(api, TENANT, MEMBER, form({ role: 'root' }), '/m')).state.status,
    ).toBe('error');
    expect((await removeMember(api, TENANT, 'x', '/m')).state.status).toBe('error');
    expect(members.changeRole).not.toHaveBeenCalled();
  });

  it('explains changing your own membership', async () => {
    const { api, members } = fakeApi();
    members.remove.mockRejectedValueOnce(problem('own_membership'));
    expect((await removeMember(api, TENANT, MEMBER, '/m')).state).toEqual({
      status: 'error',
      message: 'เปลี่ยนหรือลบสิทธิ์ของตัวเองไม่ได้ ให้ผู้ดูแลคนอื่นทำแทน',
    });
  });
});

describe('invite page: preview and accept', () => {
  function invitations(overrides: Partial<InvitationClient> = {}): InvitationClient {
    return {
      preview: vi.fn(() =>
        Promise.resolve({
          tenantName: 'JE Solar',
          email: 'somchai@je-solar.co.th',
          role: 'client_admin' as const,
          expiresAt: ISSUED.expiresAt,
        }),
      ),
      accept: vi.fn(() =>
        Promise.resolve({
          tenantId: TENANT,
          tenantName: 'JE Solar',
          username: 'somchai@je-solar.co.th',
          role: 'client_admin' as const,
          temporaryPassword: 'One-Time-Pass-1',
        }),
      ),
      ...overrides,
    };
  }

  it('previews a well-formed token', async () => {
    expect(await previewInvitation(invitations(), TOKEN)).toMatchObject({
      status: 'ready',
      tenantName: 'JE Solar',
    });
  });

  it.each(['', 'short', `${'a'.repeat(42)}=`, 42])(
    'refuses a malformed token %j without calling the API',
    async (token) => {
      const client = invitations();
      expect((await previewInvitation(client, token)).status).toBe('error');
      expect(client.preview).not.toHaveBeenCalled();
    },
  );

  it.each([
    [problem('invitation_expired'), 'ลิงก์เชิญหมดอายุแล้ว กรุณาขอลิงก์ใหม่จากผู้เชิญ'],
    [problem(undefined, 404, 'NOT_FOUND'), 'ไม่พบลิงก์เชิญหรือข้อมูลนี้ กรุณาตรวจสอบลิงก์อีกครั้ง'],
    [new Error('boom'), 'ไม่สามารถติดต่อระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง'],
  ])('explains why a link cannot be used (%#)', async (failure, message) => {
    const client = invitations({ preview: () => Promise.reject(failure) });
    expect(await previewInvitation(client, TOKEN)).toEqual({ status: 'error', message });
  });

  it('accepts and returns the one-time password for this page only', async () => {
    const client = invitations();
    const state = await acceptInvitation(
      client,
      form({ token: TOKEN, displayName: ' Somchai ', username: ' Somchai ' }),
    );
    expect(client.accept).toHaveBeenCalledWith(TOKEN, 'Somchai', 'somchai');
    expect(state).toEqual({
      status: 'accepted',
      tenantName: 'JE Solar',
      username: 'somchai@je-solar.co.th',
      temporaryPassword: 'One-Time-Pass-1',
    });
  });

  it('accepts without a password when the account already existed', async () => {
    const client = invitations({
      accept: () =>
        Promise.resolve({
          tenantId: TENANT,
          tenantName: 'JE Solar',
          username: 'x@y.co',
          role: 'ops' as const,
        }),
    });
    expect(
      await acceptInvitation(client, form({ token: TOKEN, displayName: 'X', username: 'xyz' })),
    ).not.toHaveProperty('temporaryPassword');
  });

  it('rejects a missing name or token, and explains a used link', async () => {
    expect(
      (
        await acceptInvitation(
          invitations(),
          form({ token: TOKEN, displayName: '', username: 'xyz' }),
        )
      ).status,
    ).toBe('error');
    expect(
      (
        await acceptInvitation(
          invitations(),
          form({ token: 'x', displayName: 'X', username: 'xyz' }),
        )
      ).status,
    ).toBe('error');
    const used = invitations({ accept: () => Promise.reject(problem('invitation_accepted')) });
    expect(
      await acceptInvitation(used, form({ token: TOKEN, displayName: 'X', username: 'xyz' })),
    ).toEqual({
      status: 'error',
      message: 'ลิงก์เชิญนี้ถูกใช้ไปแล้ว ถ้าเป็นของคุณ ให้เข้าสู่ระบบได้เลย',
    });
  });

  it.each(['', 'ab', 'x'.repeat(33), 'som chai', 'somchai@je-solar.co.th', '-somchai', 'สมชาย'])(
    'refuses the username %j on its own field, without calling the API',
    async (username) => {
      const client = invitations();
      const state = await acceptInvitation(
        client,
        form({ token: TOKEN, displayName: 'Somchai', username }),
      );
      expect(state).toMatchObject({
        status: 'error',
        fieldErrors: { username: expect.any(String) as string },
      });
      expect(client.accept).not.toHaveBeenCalled();
    },
  );

  it('shows the name and username problems together', async () => {
    const state = await acceptInvitation(
      invitations(),
      form({ token: TOKEN, displayName: '', username: 'a' }),
    );
    expect(state).toMatchObject({
      status: 'error',
      fieldErrors: {
        displayName: expect.any(String) as string,
        username: expect.any(String) as string,
      },
    });
  });

  it('tells a taken username on the username field, so another can be tried', async () => {
    const taken = invitations({ accept: () => Promise.reject(problem('username_taken', 409)) });
    expect(
      await acceptInvitation(taken, form({ token: TOKEN, displayName: 'X', username: 'somchai' })),
    ).toEqual({
      status: 'error',
      message: 'ชื่อผู้ใช้นี้มีคนใช้แล้ว ลองชื่ออื่น',
      fieldErrors: { username: 'ชื่อผู้ใช้นี้มีคนใช้แล้ว ลองชื่ออื่น' },
    });
  });
});

describe('resetting a password and deleting an account (ADR 0072)', () => {
  it('hands the one-time password to the page once, and asks nothing to be refreshed', async () => {
    const { api, members } = fakeApi();
    expect(await resetMemberPassword(api, TENANT, MEMBER)).toEqual({
      state: { status: 'reset', temporaryPassword: 'Reset-Password-456' },
    });
    expect(members.resetPassword).toHaveBeenCalledWith(TENANT, MEMBER);
  });

  it('deletes the account and asks for the member list to be read again', async () => {
    const { api, members } = fakeApi();
    expect(await deleteMemberAccount(api, TENANT, MEMBER, '/m')).toEqual({
      state: { status: 'success', message: 'ลบบัญชีแล้ว' },
      revalidate: '/m',
    });
    expect(members.deleteAccount).toHaveBeenCalledWith(TENANT, MEMBER);
  });

  it('rejects bad references before calling the API', async () => {
    const { api, members } = fakeApi();
    expect((await resetMemberPassword(api, 'x', MEMBER)).state.status).toBe('error');
    expect((await resetMemberPassword(api, TENANT, 'x')).state.status).toBe('error');
    expect((await deleteMemberAccount(api, TENANT, 'x', '/m')).state.status).toBe('error');
    expect(members.resetPassword).not.toHaveBeenCalled();
    expect(members.deleteAccount).not.toHaveBeenCalled();
  });

  it('says in Thai why an account cannot be deleted while the person is elsewhere', async () => {
    const { api, members } = fakeApi();
    members.deleteAccount.mockRejectedValueOnce(problem('member_in_other_workspaces'));
    const outcome = await deleteMemberAccount(api, TENANT, MEMBER, '/m');
    expect(outcome.state).toMatchObject({ status: 'error' });
    expect(outcome.state).toHaveProperty(
      'message',
      expect.stringContaining('workspace อื่น') as string,
    );
  });

  it('explains your own account, and keeps the password out of any refusal', async () => {
    const { api, members } = fakeApi();
    members.resetPassword.mockRejectedValueOnce(problem('own_membership'));
    const outcome = await resetMemberPassword(api, TENANT, MEMBER);
    expect(outcome.state).toEqual({
      status: 'error',
      message: 'เปลี่ยนหรือลบสิทธิ์ของตัวเองไม่ได้ ให้ผู้ดูแลคนอื่นทำแทน',
    });
    members.resetPassword.mockRejectedValueOnce(new Error('boom'));
    expect((await resetMemberPassword(api, TENANT, MEMBER)).state).toEqual({
      status: 'error',
      message: 'ไม่สามารถติดต่อระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
    });
  });
});
