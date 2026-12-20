'use server';

import { revalidatePath } from 'next/cache';
import type { FormState } from '../server/actions/form-state';
import * as provisioning from '../server/actions/provisioning-handlers';
import { createInvitationClient } from '../server/api/provisioning-client';
import { requireApi, runtime } from '../server/request';

/**
 * Server Actions for provisioning (ADR 0048): thin wrappers over `provisioning-handlers`, which
 * validate every input. Next.js rejects action POSTs from other origins (CSRF); the API decides
 * who may do what. The invite actions are public: the one-time token is their only authority.
 */

function finish<S>(outcome: { readonly state: S; readonly revalidate?: string }): S {
  if (outcome.revalidate !== undefined) revalidatePath(outcome.revalidate);
  return outcome.state;
}

const appUrl = () => runtime().config.APP_URL;

export async function createTenantAction(
  _previous: provisioning.InviteState,
  form: FormData,
): Promise<provisioning.InviteState> {
  return finish(await provisioning.createTenant(await requireApi('/admin'), appUrl(), form));
}

export async function setTenantStatusAction(
  tenantId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await provisioning.setTenantStatus(await requireApi('/admin'), tenantId, form));
}

export async function setBudgetAction(
  tenantId: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(await provisioning.setBudget(await requireApi('/admin'), tenantId, form));
}

export async function operatorInviteAction(
  tenantId: string,
  _previous: provisioning.InviteState,
  form: FormData,
): Promise<provisioning.InviteState> {
  return finish(
    await provisioning.inviteMember(await requireApi('/admin'), appUrl(), tenantId, form, {
      asOperator: true,
      revalidate: '/admin',
    }),
  );
}

export async function inviteMemberAction(
  tenantId: string,
  membersPath: string,
  _previous: provisioning.InviteState,
  form: FormData,
): Promise<provisioning.InviteState> {
  return finish(
    await provisioning.inviteMember(await requireApi(membersPath), appUrl(), tenantId, form, {
      asOperator: false,
      revalidate: membersPath,
    }),
  );
}

export async function revokeInvitationAction(
  tenantId: string,
  invitationId: string,
  membersPath: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await provisioning.revokeInvitation(
      await requireApi(membersPath),
      tenantId,
      invitationId,
      membersPath,
    ),
  );
}

export async function changeMemberRoleAction(
  tenantId: string,
  membershipId: string,
  membersPath: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  return finish(
    await provisioning.changeMemberRole(
      await requireApi(membersPath),
      tenantId,
      membershipId,
      form,
      membersPath,
    ),
  );
}

export async function removeMemberAction(
  tenantId: string,
  membershipId: string,
  membersPath: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await provisioning.removeMember(
      await requireApi(membersPath),
      tenantId,
      membershipId,
      membersPath,
    ),
  );
}

export async function resetMemberPasswordAction(
  tenantId: string,
  membershipId: string,
  membersPath: string,
  _previous: provisioning.ResetState,
  _form: FormData,
): Promise<provisioning.ResetState> {
  return (
    await provisioning.resetMemberPassword(await requireApi(membersPath), tenantId, membershipId)
  ).state;
}

export async function deleteMemberAccountAction(
  tenantId: string,
  membershipId: string,
  membersPath: string,
  _previous: FormState,
  _form: FormData,
): Promise<FormState> {
  return finish(
    await provisioning.deleteMemberAccount(
      await requireApi(membersPath),
      tenantId,
      membershipId,
      membersPath,
    ),
  );
}

const invitations = () => createInvitationClient({ baseUrl: runtime().config.API_URL });

export async function previewInvitationAction(token: string): Promise<provisioning.PreviewState> {
  return provisioning.previewInvitation(invitations(), token);
}

export async function acceptInvitationAction(
  _previous: provisioning.AcceptState,
  form: FormData,
): Promise<provisioning.AcceptState> {
  return provisioning.acceptInvitation(invitations(), form);
}
