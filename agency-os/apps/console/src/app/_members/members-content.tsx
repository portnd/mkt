import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { assignableRoles } from '../../server/actions/provisioning-handlers';
import { currentMe, load, membershipOf, requireApi } from '../../server/request';
import { BackLink } from '../../ui/back-link';
import { PageHeader } from '../../ui/components';
import { MembersPanel } from '../../ui/members-view';
import {
  changeMemberRoleAction,
  inviteMemberAction,
  deleteMemberAccountAction,
  removeMemberAction,
  resetMemberPasswordAction,
  revokeInvitationAction,
} from '../provisioning-actions';

/**
 * The members page body, shared by the console (agency) and the portal (client admin). Shown to
 * roles with member.read; controls only to member.manage, limited to the roles the viewer may
 * hand out (the API enforces the same limit on every call).
 */
export async function MembersContent({
  tenantId,
  path,
  back,
}: {
  readonly tenantId: string;
  readonly path: string;
  /** The way out: a page with no tabs of its own always offers one. */
  readonly back: { readonly href: string; readonly label: string };
}): Promise<ReactNode> {
  const membership = await membershipOf(tenantId);
  if (!membership.permissions.includes('member.read')) notFound();
  const me = await currentMe();
  const api = await requireApi(path);
  const members = await load(path, () => api.members.list(tenantId));
  const manages = membership.permissions.includes('member.manage');

  return (
    <>
      <BackLink href={back.href} label={back.label} />
      <PageHeader title="สมาชิก" description="คนที่เข้าถึง workspace นี้ได้ และลิงก์เชิญที่ยังไม่ถูกใช้" />
      <MembersPanel
        members={members}
        viewerUserId={me.userId}
        assignable={manages ? assignableRoles(membership.role) : []}
        {...(manages && {
          actions: {
            invite: inviteMemberAction.bind(null, tenantId, path),
            changeRole: (membershipId: string) =>
              changeMemberRoleAction.bind(null, tenantId, membershipId, path),
            remove: (membershipId: string) =>
              removeMemberAction.bind(null, tenantId, membershipId, path),
            resetPassword: (membershipId: string) =>
              resetMemberPasswordAction.bind(null, tenantId, membershipId, path),
            deleteAccount: (membershipId: string) =>
              deleteMemberAccountAction.bind(null, tenantId, membershipId, path),
            revoke: (invitationId: string) =>
              revokeInvitationAction.bind(null, tenantId, invitationId, path),
          },
        })}
      />
    </>
  );
}
