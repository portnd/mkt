// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormState } from '../../server/actions/form-state';
import type {
  AcceptState,
  InviteState,
  PreviewState,
  ResetState,
} from '../../server/actions/provisioning-handlers';
import { CLIENT_MEMBER_ROLES, MEMBER_ROLES } from '../../server/actions/provisioning-handlers';
import {
  AcceptInvitationForm,
  BudgetForm,
  ConfirmButton,
  CreateTenantForm,
  InviteLinkNotice,
  InviteMemberForm,
  MemberRoleForm,
  ResetPasswordButton,
} from './provisioning-forms';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const TOKEN = 'c'.repeat(43);
const LINK = `https://app.agency.test/invite#${TOKEN}`;
const INVITED: InviteState = {
  status: 'invited',
  message: 'สร้างลิงก์เชิญแล้ว',
  link: LINK,
  expiresAt: '2026-12-07T03:00:00.000Z',
};

function actionReturning<S>(state: S) {
  const seen: Record<string, FormDataEntryValue>[] = [];
  const action = vi.fn((_previous: S, form: FormData) => {
    seen.push(Object.fromEntries(form.entries()));
    return Promise.resolve(state);
  });
  return { action, seen };
}

describe('InviteLinkNotice', () => {
  it('shows the one-time link and copies it', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<InviteLinkNotice state={INVITED} />);
    expect(screen.getByLabelText<HTMLInputElement>('ลิงก์เชิญ').value).toBe(LINK);
    expect(screen.getByRole('status').textContent).toContain('แสดงครั้งเดียว');
    await user.click(screen.getByRole('button', { name: 'คัดลอกลิงก์' }));
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(await screen.findByRole('button', { name: 'คัดลอกแล้ว' })).toBeTruthy();
  });

  it('selects the link when focused, for a manual copy', async () => {
    const user = userEvent.setup();
    render(<InviteLinkNotice state={INVITED} />);
    const input = screen.getByLabelText<HTMLInputElement>('ลิงก์เชิญ');
    await user.click(input);
    expect(input.selectionEnd).toBe(LINK.length);
  });

  it('falls back to the usual notice for other states', () => {
    render(<InviteLinkNotice state={{ status: 'error', message: 'ผิดพลาด' }} />);
    expect(screen.getByRole('alert').textContent).toBe('ผิดพลาด');
  });
});

describe('CreateTenantForm', () => {
  it('submits the workspace, its budget and the first invite, then shows the link', async () => {
    const user = userEvent.setup();
    const { action, seen } = actionReturning<InviteState>(INVITED);
    render(<CreateTenantForm action={action} roles={MEMBER_ROLES} />);
    await user.type(screen.getByLabelText('ชื่อ workspace (ชื่อลูกค้า)'), 'JE Solar');
    await user.type(screen.getByLabelText('Slug'), 'je-solar');
    await user.type(screen.getByLabelText('งบ AI/API ต่อเดือน (USD)'), '20');
    await user.type(screen.getByLabelText('อีเมลผู้ได้รับเชิญคนแรก (ไม่บังคับ)'), 'a@b.co');
    await user.selectOptions(screen.getByLabelText('บทบาทของผู้ได้รับเชิญ'), 'client_admin');
    await user.click(screen.getByRole('button', { name: 'สร้าง workspace' }));
    expect(await screen.findByLabelText('ลิงก์เชิญ')).toBeTruthy();
    expect(seen).toEqual([
      {
        name: 'JE Solar',
        slug: 'je-solar',
        monthlyCap: '20',
        joinAsOwner: 'on',
        inviteEmail: 'a@b.co',
        inviteRole: 'client_admin',
      },
    ]);
  });

  it('marks invalid fields', async () => {
    const user = userEvent.setup();
    const { action } = actionReturning<InviteState>({
      status: 'error',
      message: 'กรุณาตรวจสอบข้อมูลที่กรอก',
      fieldErrors: { slug: 'slug ไม่ถูกต้อง', monthlyCap: 'งบไม่ถูกต้อง' },
    });
    render(<CreateTenantForm action={action} roles={MEMBER_ROLES} />);
    await user.click(screen.getByRole('button', { name: 'สร้าง workspace' }));
    expect(await screen.findByText('slug ไม่ถูกต้อง')).toBeTruthy();
    expect(screen.getByLabelText('Slug').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('InviteMemberForm', () => {
  it('offers only the roles the manager may grant', () => {
    const { action } = actionReturning<InviteState>(INVITED);
    render(<InviteMemberForm action={action} roles={CLIENT_MEMBER_ROLES} />);
    const options = screen.getAllByRole('option').map((option) => option.getAttribute('value'));
    expect(options).toEqual(['client_admin', 'client_approver', 'client_viewer']);
  });

  it('submits email and role', async () => {
    const user = userEvent.setup();
    const { action, seen } = actionReturning<InviteState>(INVITED);
    render(<InviteMemberForm action={action} roles={CLIENT_MEMBER_ROLES} idPrefix="x" />);
    await user.type(screen.getByLabelText('อีเมล'), 'v@b.co');
    await user.selectOptions(screen.getByLabelText('บทบาท'), 'client_viewer');
    await user.click(screen.getByRole('button', { name: 'สร้างลิงก์เชิญ' }));
    expect(await screen.findByLabelText('ลิงก์เชิญ')).toBeTruthy();
    expect(seen).toEqual([{ email: 'v@b.co', role: 'client_viewer' }]);
  });
});

describe('BudgetForm and MemberRoleForm', () => {
  it('submits a budget and keeps the typed amount', async () => {
    const user = userEvent.setup();
    const { action, seen } = actionReturning<FormState>({ status: 'success', message: 'บันทึกแล้ว' });
    render(<BudgetForm action={action} idPrefix="b" current="20.00" />);
    const input = screen.getByLabelText<HTMLInputElement>('งบต่อเดือน (USD)');
    await user.clear(input);
    await user.type(input, '30');
    await user.click(screen.getByRole('button', { name: 'บันทึกงบ' }));
    expect(await screen.findByRole('status')).toHaveProperty('textContent', 'บันทึกแล้ว');
    expect(seen).toEqual([{ monthlyCap: '30' }]);
    expect(input.value).toBe('30');
  });

  it('changes a role', async () => {
    const user = userEvent.setup();
    const { action, seen } = actionReturning<FormState>({ status: 'success', message: 'เปลี่ยนแล้ว' });
    render(
      <MemberRoleForm
        action={action}
        idPrefix="m"
        roles={CLIENT_MEMBER_ROLES}
        current="client_viewer"
      />,
    );
    await user.selectOptions(screen.getByLabelText('บทบาท'), 'client_approver');
    await user.click(screen.getByRole('button', { name: 'เปลี่ยน' }));
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(seen).toEqual([{ role: 'client_approver' }]);
  });
});

describe('ConfirmButton', () => {
  it('asks first and does nothing when cancelled', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { action } = actionReturning<FormState>({ status: 'success', message: 'ok' });
    render(<ConfirmButton action={action} label="นำออก" pendingLabel="…" confirmation="แน่ใจ?" />);
    await user.click(screen.getByRole('button', { name: 'นำออก' }));
    expect(confirm).toHaveBeenCalledWith('แน่ใจ?');
    expect(action).not.toHaveBeenCalled();
  });

  it('submits its name and value when confirmed', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { action, seen } = actionReturning<FormState>({ status: 'success', message: 'ระงับแล้ว' });
    render(
      <ConfirmButton
        action={action}
        label="ระงับ"
        pendingLabel="…"
        confirmation="ระงับ?"
        name="status"
        value="suspended"
      />,
    );
    await user.click(screen.getByRole('button', { name: 'ระงับ' }));
    expect(await screen.findByRole('status')).toHaveProperty('textContent', 'ระงับแล้ว');
    expect(seen).toEqual([{ status: 'suspended' }]);
  });
});

describe('AcceptInvitationForm', () => {
  const ready: PreviewState = {
    status: 'ready',
    tenantName: 'JE Solar',
    email: 'somchai@je-solar.co.th',
    role: 'client_admin',
    expiresAt: '2026-12-07T03:00:00.000Z',
  };

  function openLink() {
    window.history.replaceState(null, '', `/invite#${TOKEN}`);
  }

  it('reads the token from the fragment, removes it from the address bar and previews it', async () => {
    openLink();
    const preview = vi.fn(() => Promise.resolve(ready));
    const { action } = actionReturning<AcceptState>({ status: 'idle' });
    render(<AcceptInvitationForm preview={preview} accept={action} />);
    expect(await screen.findByText('คำเชิญเข้าร่วม JE Solar')).toBeTruthy();
    expect(preview).toHaveBeenCalledWith(TOKEN);
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/invite');
  });

  it('accepts with the token, username and name, then shows the one-time password', async () => {
    openLink();
    const user = userEvent.setup();
    const { action, seen } = actionReturning<AcceptState>({
      status: 'accepted',
      tenantName: 'JE Solar',
      username: 'somchai@je-solar.co.th',
      temporaryPassword: 'One-Time-Pass-1',
    });
    render(<AcceptInvitationForm preview={() => Promise.resolve(ready)} accept={action} />);
    await user.type(await screen.findByLabelText('ชื่อผู้ใช้สำหรับเข้าสู่ระบบ'), 'somchai');
    await user.type(screen.getByLabelText('ชื่อของคุณ'), 'Somchai');
    await user.click(screen.getByRole('button', { name: 'ยอมรับคำเชิญ' }));
    expect(await screen.findByText('One-Time-Pass-1')).toBeTruthy();
    expect(screen.getByText('somchai@je-solar.co.th')).toBeTruthy();
    expect(seen).toEqual([{ token: TOKEN, username: 'somchai', displayName: 'Somchai' }]);
    // Both the username and the email sign in, and the one-time password may be 8 characters or more.
    expect(screen.getByText(/อย่างน้อย 8 ตัวอักษร/)).toBeTruthy();
  });

  it('tells an existing user to sign in with their own account', async () => {
    openLink();
    const user = userEvent.setup();
    const { action } = actionReturning<AcceptState>({
      status: 'accepted',
      tenantName: 'JE Solar',
      username: 'somchai@je-solar.co.th',
    });
    render(<AcceptInvitationForm preview={() => Promise.resolve(ready)} accept={action} />);
    await user.type(await screen.findByLabelText('ชื่อผู้ใช้สำหรับเข้าสู่ระบบ'), 'somchai');
    await user.type(screen.getByLabelText('ชื่อของคุณ'), 'Somchai');
    await user.click(screen.getByRole('button', { name: 'ยอมรับคำเชิญ' }));
    expect(
      await screen.findByText('อีเมลนี้มีบัญชีอยู่แล้ว ระบบจึงไม่ได้สร้างบัญชีใหม่และไม่ได้ให้รหัสผ่านใหม่'),
    ).toBeTruthy();
    expect(screen.getByText(/จำรหัสผ่านไม่ได้ หรือยังไม่เคยเข้าสู่ระบบ/)).toBeTruthy();
    expect(screen.queryByText(/รหัสผ่านชั่วคราว/)).toBeNull();
  });

  it('shows why a link cannot be used', async () => {
    openLink();
    const { action } = actionReturning<AcceptState>({ status: 'idle' });
    render(
      <AcceptInvitationForm
        preview={() => Promise.resolve({ status: 'error', message: 'ลิงก์หมดอายุ' })}
        accept={action}
      />,
    );
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'ลิงก์หมดอายุ');
  });

  it('shows a refusal from accepting', async () => {
    openLink();
    const user = userEvent.setup();
    const { action } = actionReturning<AcceptState>({ status: 'error', message: 'ใช้ไปแล้ว' });
    render(<AcceptInvitationForm preview={() => Promise.resolve(ready)} accept={action} />);
    await user.type(await screen.findByLabelText('ชื่อผู้ใช้สำหรับเข้าสู่ระบบ'), 'xyz');
    await user.type(screen.getByLabelText('ชื่อของคุณ'), 'X');
    await user.click(screen.getByRole('button', { name: 'ยอมรับคำเชิญ' }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('ใช้ไปแล้ว');
    });
  });

  it('explains both fields and keeps a taken username on its own field', async () => {
    openLink();
    const user = userEvent.setup();
    const { action } = actionReturning<AcceptState>({
      status: 'error',
      message: 'ชื่อผู้ใช้นี้มีคนใช้แล้ว ลองชื่ออื่น',
      fieldErrors: { username: 'ชื่อผู้ใช้นี้มีคนใช้แล้ว ลองชื่ออื่น' },
    });
    render(<AcceptInvitationForm preview={() => Promise.resolve(ready)} accept={action} />);
    await user.type(await screen.findByLabelText('ชื่อผู้ใช้สำหรับเข้าสู่ระบบ'), 'somchai');
    await user.type(screen.getByLabelText('ชื่อของคุณ'), 'Somchai');
    await user.click(screen.getByRole('button', { name: 'ยอมรับคำเชิญ' }));
    const username = screen.getByLabelText('ชื่อผู้ใช้สำหรับเข้าสู่ระบบ');
    await waitFor(() => {
      expect(username.getAttribute('aria-invalid')).toBe('true');
    });
    expect(screen.getAllByText('ชื่อผู้ใช้นี้มีคนใช้แล้ว ลองชื่ออื่น').length).toBeGreaterThan(0);
    expect(screen.getByText(/ใช้ชื่อจริง ชื่อเล่น หรือชื่อร้านก็ได้/)).toBeTruthy();
    expect(screen.getByText(/ครั้งต่อไปพิมพ์ชื่อนี้หรืออีเมลก็เข้าได้/)).toBeTruthy();
  });
});

describe('ResetPasswordButton', () => {
  const confirmSpy = () => vi.spyOn(window, 'confirm');

  it('asks first, then shows the one-time password once and lets it be copied', async () => {
    const user = userEvent.setup();
    const ask = confirmSpy().mockReturnValue(true);
    const { action, seen } = actionReturning<ResetState>({
      status: 'reset',
      temporaryPassword: 'Reset-Password-456',
    });
    render(<ResetPasswordButton action={action} memberName="สมชาย" />);
    await user.click(screen.getByRole('button', { name: 'ตั้งรหัสผ่านใหม่' }));
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('สมชาย') as string);
    expect(await screen.findByText('Reset-Password-456')).toBeTruthy();
    expect(screen.getByText(/ส่งให้เขาทางช่องทางส่วนตัว/)).toBeTruthy();
    expect(screen.getByText(/อย่างน้อย 8 ตัวอักษร/)).toBeTruthy();
    expect(seen).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'คัดลอกรหัสผ่าน' }).className).toContain('min-h-11');
  });

  it('does nothing when the person says no', async () => {
    const user = userEvent.setup();
    confirmSpy().mockReturnValue(false);
    const { action, seen } = actionReturning<ResetState>({
      status: 'reset',
      temporaryPassword: 'Reset-Password-456',
    });
    render(<ResetPasswordButton action={action} memberName="สมชาย" />);
    await user.click(screen.getByRole('button', { name: 'ตั้งรหัสผ่านใหม่' }));
    expect(seen).toHaveLength(0);
    expect(screen.queryByText('Reset-Password-456')).toBeNull();
  });

  it('shows why it could not', async () => {
    const user = userEvent.setup();
    confirmSpy().mockReturnValue(true);
    const { action } = actionReturning<ResetState>({ status: 'error', message: 'ไม่พบสมาชิกคนนี้' });
    render(<ResetPasswordButton action={action} memberName="สมชาย" />);
    await user.click(screen.getByRole('button', { name: 'ตั้งรหัสผ่านใหม่' }));
    expect((await screen.findByRole('alert')).textContent).toBe('ไม่พบสมาชิกคนนี้');
  });
});

describe('ConfirmButton as a danger button', () => {
  it('is a red pill that spells out what is lost before it acts', async () => {
    const user = userEvent.setup();
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { action, seen } = actionReturning<FormState>({ status: 'success', message: 'ลบแล้ว' });
    render(
      <ConfirmButton
        action={action}
        label="ลบบัญชี"
        pendingLabel="กำลังลบ…"
        variant="danger"
        confirmation="ลบบัญชีถาวร?"
      />,
    );
    const button = screen.getByRole('button', { name: 'ลบบัญชี' });
    expect(button.className).toContain('bg-bad');
    await user.click(button);
    expect(ask).toHaveBeenCalledWith('ลบบัญชีถาวร?');
    expect(seen).toHaveLength(0);
  });
});
