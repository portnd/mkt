// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Members } from '../server/api/provisioning-client';
import { CLIENT_MEMBER_ROLES } from '../server/actions/provisioning-handlers';
import { MembersPanel, type MembersActions } from './members-view';

afterEach(cleanup);

const ME = '01938f3e-0000-7000-8000-0000000000a1';
const members: Members = {
  members: [
    {
      id: '01938f3e-0000-7000-8000-0000000000b1',
      userId: ME,
      email: 'admin@client.test',
      displayName: 'Client Admin',
      role: 'client_admin',
      joinedAt: '2026-12-04T03:00:00.000Z',
    },
    {
      id: '01938f3e-0000-7000-8000-0000000000b2',
      userId: '01938f3e-0000-7000-8000-0000000000a2',
      email: 'viewer@client.test',
      displayName: 'Viewer',
      role: 'client_viewer',
      joinedAt: '2026-12-04T03:00:00.000Z',
    },
    {
      id: '01938f3e-0000-7000-8000-0000000000b3',
      userId: '01938f3e-0000-7000-8000-0000000000a3',
      email: 'strategist@agency.test',
      displayName: 'Strategist',
      role: 'strategist',
      joinedAt: '2026-12-04T03:00:00.000Z',
    },
  ],
  invitations: [
    {
      id: '01938f3e-0000-7000-8000-0000000000c1',
      email: 'new@client.test',
      role: 'client_approver',
      status: 'pending',
      expiresAt: '2026-12-07T03:00:00.000Z',
      createdAt: '2026-12-04T03:00:00.000Z',
    },
    {
      id: '01938f3e-0000-7000-8000-0000000000c2',
      email: 'old@agency.test',
      role: 'ops',
      status: 'expired',
      expiresAt: '2026-12-01T03:00:00.000Z',
      createdAt: '2026-11-28T03:00:00.000Z',
    },
  ],
};

function actions(): MembersActions {
  const noop = () => Promise.resolve({ status: 'idle' as const });
  return {
    invite: vi.fn(noop),
    changeRole: vi.fn(() => noop),
    remove: vi.fn(() => noop),
    resetPassword: vi.fn(() => noop),
    deleteAccount: vi.fn(() => noop),
    revoke: vi.fn(() => noop),
  };
}

describe('MembersPanel', () => {
  it('lets a client admin manage client members only, never themselves', () => {
    const bound = actions();
    render(
      <MembersPanel
        members={members}
        viewerUserId={ME}
        assignable={CLIENT_MEMBER_ROLES}
        actions={bound}
      />,
    );
    const rows = screen.getAllByRole('row').slice(1);
    // Own row: no controls. Client viewer: role select and remove. Strategist: read-only.
    expect(within(rows[0] ?? document.body).queryByRole('button')).toBeNull();
    expect(within(rows[0] ?? document.body).getByText('(คุณ)')).toBeTruthy();
    expect(within(rows[1] ?? document.body).getByRole('button', { name: 'นำออก' })).toBeTruthy();
    expect(within(rows[1] ?? document.body).getByRole('button', { name: 'ลบบัญชี' })).toBeTruthy();
    expect(
      within(rows[1] ?? document.body).getByRole('button', { name: 'ตั้งรหัสผ่านใหม่' }),
    ).toBeTruthy();
    expect(within(rows[2] ?? document.body).queryByRole('button')).toBeNull();
    expect(bound.resetPassword).toHaveBeenCalledWith('01938f3e-0000-7000-8000-0000000000b2');
    expect(bound.deleteAccount).toHaveBeenCalledWith('01938f3e-0000-7000-8000-0000000000b2');
    expect(bound.changeRole).toHaveBeenCalledWith('01938f3e-0000-7000-8000-0000000000b2');
    // Only the client invitation can be revoked by a client admin.
    expect(screen.getAllByRole('button', { name: 'ยกเลิกลิงก์' })).toHaveLength(1);
    expect(screen.getByText('เชิญสมาชิก')).toBeTruthy();
  });

  it('says what each of the three buttons does, so removing is not mistaken for deleting', () => {
    render(
      <MembersPanel
        members={members}
        viewerUserId={ME}
        assignable={CLIENT_MEMBER_ROLES}
        actions={actions()}
      />,
    );
    expect(screen.getByText(/เอาเขาออกจาก workspace นี้เท่านั้น/)).toBeTruthy();
    expect(screen.getByText(/ลบบัญชีเข้าสู่ระบบของเขาทิ้ง/)).toBeTruthy();
  });

  it('gives the three buttons pill shapes at least 44 px tall, none of them bare text', () => {
    render(
      <MembersPanel
        members={members}
        viewerUserId={ME}
        assignable={CLIENT_MEMBER_ROLES}
        actions={actions()}
      />,
    );
    for (const name of ['นำออก', 'ลบบัญชี', 'ตั้งรหัสผ่านใหม่']) {
      const button = screen.getByRole('button', { name });
      expect(button.className).toContain('min-h-11');
      expect(button.className).toContain('rounded-full');
    }
  });

  it('shows when a member joined as a Bangkok date and time, not a raw timestamp', () => {
    render(<MembersPanel members={members} viewerUserId={ME} assignable={[]} />);
    expect(screen.queryByText('2026-12-04T03:00:00.000Z')).toBeNull();
    expect(screen.getAllByText(/2569/).length).toBeGreaterThan(0);
  });

  it('shows invitation status in Thai', () => {
    render(<MembersPanel members={members} viewerUserId={ME} assignable={[]} />);
    expect(screen.getByText('รอตอบรับ')).toBeTruthy();
    expect(screen.getByText('หมดอายุ')).toBeTruthy();
  });

  it('is read-only without actions', () => {
    render(<MembersPanel members={members} viewerUserId={ME} assignable={[]} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('เชิญสมาชิก')).toBeNull();
  });

  it('shows empty states', () => {
    render(
      <MembersPanel members={{ members: [], invitations: [] }} viewerUserId={ME} assignable={[]} />,
    );
    expect(screen.getByText('ยังไม่มีสมาชิก')).toBeTruthy();
    expect(screen.getByText('ไม่มีลิงก์เชิญค้างอยู่')).toBeTruthy();
  });
});
