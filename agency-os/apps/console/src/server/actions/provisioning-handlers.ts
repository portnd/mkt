import { z } from 'zod';
import type { ApiClient } from '../api/client';
import { ApiProblem, problemMessage } from '../api/problem';
import type { InvitationClient, MemberRole } from '../api/provisioning-client';
import { field, invalidForm, type FormState } from './form-state';
import type { Outcome } from './handlers';
import { id } from './inputs';
import { isUsername } from '../username';

/**
 * The work behind provisioning's Server Actions (ADR 0048), free of Next.js. Every input, ids
 * included, is validated: a Server Action is a public POST endpoint. The API decides who may do
 * what (platform operators, member.manage, the client-admin role limit).
 */

const UNREACHABLE = 'ไม่สามารถติดต่อระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง';
const BAD_REFERENCE: FormState = {
  status: 'error',
  message: 'รหัสอ้างอิงไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่',
};

/** Thai explanations for the API's provisioning reasons; others fall back to their code. */
export const PROVISIONING_REASONS: Readonly<Record<string, string>> = {
  slug_taken: 'มี workspace ที่ใช้ slug นี้แล้ว กรุณาเลือก slug อื่น',
  already_member: 'บุคคลนี้เป็นสมาชิกของ workspace นี้อยู่แล้ว',
  own_membership: 'เปลี่ยนหรือลบสิทธิ์ของตัวเองไม่ได้ ให้ผู้ดูแลคนอื่นทำแทน',
  role_not_manageable: 'คุณกำหนดบทบาทนี้ไม่ได้ (ผู้ดูแลฝั่งลูกค้าจัดการได้เฉพาะบทบาทฝั่งลูกค้า)',
  invitation_expired: 'ลิงก์เชิญหมดอายุแล้ว กรุณาขอลิงก์ใหม่จากผู้เชิญ',
  invitation_revoked: 'ลิงก์เชิญถูกยกเลิกแล้ว กรุณาขอลิงก์ใหม่จากผู้เชิญ',
  invitation_accepted: 'ลิงก์เชิญนี้ถูกใช้ไปแล้ว ถ้าเป็นของคุณ ให้เข้าสู่ระบบได้เลย',
  tenant_inactive: 'workspace นี้ถูกระงับการใช้งานอยู่',
  tenant_offboarded: 'workspace นี้ปิดถาวรแล้ว เปลี่ยนสถานะไม่ได้',
  identity_taken: 'บัญชีเข้าสู่ระบบนี้ผูกกับบุคคลอื่นอยู่แล้ว กรุณาติดต่อผู้ดูแลระบบ',
  member_in_other_workspaces:
    'คนนี้ยังเป็นสมาชิกของ workspace อื่นด้วย จึงลบบัญชีไม่ได้ ให้นำออกจาก workspace อื่นให้หมดก่อน หรือกด "นำออก" เฉพาะ workspace นี้',
};

function refusal(error: unknown): FormState {
  if (!(error instanceof ApiProblem)) return { status: 'error', message: UNREACHABLE };
  if (error.status === 404 && error.code === 'NOT_FOUND') {
    return { status: 'error', message: 'ไม่พบลิงก์เชิญหรือข้อมูลนี้ กรุณาตรวจสอบลิงก์อีกครั้ง' };
  }
  const known = error.reason === undefined ? undefined : PROVISIONING_REASONS[error.reason];
  return { status: 'error', message: known ?? problemMessage(error) };
}

async function run(call: () => Promise<unknown>, success: string): Promise<FormState> {
  try {
    await call();
    return { status: 'success', message: success };
  } catch (error) {
    return refusal(error);
  }
}

/** Mirrors core.memberships.role. */
export const MEMBER_ROLES = [
  'agency_owner',
  'strategist',
  'creative',
  'engineer',
  'performance',
  'ops',
  'client_admin',
  'client_approver',
  'client_viewer',
] as const satisfies readonly MemberRole[];
export const CLIENT_MEMBER_ROLES = [
  'client_admin',
  'client_approver',
  'client_viewer',
] as const satisfies readonly MemberRole[];

/** The roles a manager may hand out: everything for the agency owner, client roles otherwise. */
export function assignableRoles(managerRole: string): readonly MemberRole[] {
  if (managerRole === 'agency_owner' || managerRole === 'platform_operator') return MEMBER_ROLES;
  if (managerRole === 'client_admin') return CLIENT_MEMBER_ROLES;
  return [];
}

const roleField = z.enum(MEMBER_ROLES, { error: 'กรุณาเลือกบทบาท' });
const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(320, { error: 'อีเมลยาวเกินไป' })
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, { error: 'กรุณากรอกอีเมลให้ถูกต้อง' });

/**
 * A USD amount typed by a person ("20", "1,500.50") as micro-units, exactly: digits only, no
 * floating point anywhere (ENGINEERING_STANDARDS §3).
 */
export function usdToMicros(raw: string): string | undefined {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(raw.trim().replaceAll(',', ''));
  if (match === null) return undefined;
  const [, whole = '0', fraction = ''] = match;
  const micros = BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(2, '0')) * 10_000n;
  return micros > 0n ? micros.toString() : undefined;
}

/** Micro-units back to a USD amount for display ("20000000" → "20.00"). */
export function microsToUsd(micros: string): string {
  const value = BigInt(micros);
  const cents = value / 10_000n;
  return `${(cents / 100n).toString()}.${(cents % 100n).toString().padStart(2, '0')}`;
}

const capField = z.string().transform((raw, context) => {
  const micros = usdToMicros(raw);
  if (micros === undefined) {
    context.addIssue({ code: 'custom', message: 'กรุณากรอกจำนวนเงิน (USD) มากกว่า 0' });
    return z.NEVER;
  }
  return micros;
});

const createTenantForm = z.object({
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/, {
      error: 'ใช้ตัวพิมพ์เล็ก ตัวเลข และขีดกลาง (ไม่ขึ้นต้นหรือลงท้ายด้วยขีด)',
    }),
  name: z.string().trim().min(1, { error: 'กรุณากรอกชื่อ' }).max(200, { error: 'ชื่อยาวเกินไป' }),
  monthlyCap: capField,
  joinAsOwner: z.boolean(),
  inviteEmail: z.union([z.literal(''), emailField]),
  inviteRole: roleField,
});

const inviteForm = z.object({ email: emailField, role: roleField });
const budgetForm = z.object({ monthlyCap: capField });
const displayNameField = z
  .string()
  .trim()
  .min(1, { error: 'กรุณากรอกชื่อที่จะแสดง' })
  .max(200, { error: 'ชื่อยาวเกินไป' });

/** What a new account signs in by; folded to lower case like the API does. */
const usernameField = z.string().trim().toLowerCase().refine(isUsername, {
  error: 'ชื่อผู้ใช้ต้องยาว 3–32 ตัว ใช้ a–z ตัวเลข และ . _ - (ไม่ขึ้นต้นหรือลงท้ายด้วยเครื่องหมาย ห้ามเว้นวรรคหรือ @)',
});

const TAKEN_NAME_MESSAGE = 'ชื่อผู้ใช้นี้มีคนใช้แล้ว ลองชื่ออื่น';

/** The invite link built from the token the API returned once. The fragment never leaves the browser. */
export function inviteLink(appUrl: URL, token: string): string {
  return new URL(`/invite#${token}`, appUrl).href;
}

/** A form state that can carry a one-time invite link to show (and copy) once. */
export type InviteState =
  | FormState
  | {
      readonly status: 'invited';
      readonly message: string;
      readonly link: string;
      readonly expiresAt: string;
    };

export interface InviteOutcome {
  readonly state: InviteState;
  readonly revalidate?: string;
}

function invited(message: string, appUrl: URL, issued: { token: string; expiresAt: string }) {
  return {
    status: 'invited' as const,
    message,
    link: inviteLink(appUrl, issued.token),
    expiresAt: issued.expiresAt,
  };
}

export async function createTenant(
  api: ApiClient,
  appUrl: URL,
  form: FormData,
): Promise<InviteOutcome> {
  const inviteRole = field(form, 'inviteRole');
  const input = createTenantForm.safeParse({
    slug: field(form, 'slug'),
    name: field(form, 'name'),
    monthlyCap: field(form, 'monthlyCap'),
    joinAsOwner: field(form, 'joinAsOwner') === 'on',
    inviteEmail: field(form, 'inviteEmail'),
    inviteRole: inviteRole === '' ? 'agency_owner' : inviteRole,
  });
  if (!input.success) return { state: invalidForm(input.error) };
  const { slug, name, monthlyCap, joinAsOwner, inviteEmail } = input.data;
  try {
    const created = await api.platform.createTenant({
      slug,
      name,
      monthlyCapMicros: monthlyCap,
      joinAsOwner,
      ...(inviteEmail === ''
        ? {}
        : { invite: { email: inviteEmail, role: input.data.inviteRole } }),
    });
    const message = `สร้าง workspace "${created.tenant.name}" แล้ว`;
    return {
      state: created.invitation
        ? invited(`${message} ส่งลิงก์เชิญด้านล่างให้ผู้ได้รับเชิญ`, appUrl, created.invitation)
        : { status: 'success', message },
      revalidate: '/admin',
    };
  } catch (error) {
    return { state: refusal(error) };
  }
}

export async function setTenantStatus(
  api: ApiClient,
  rawTenantId: unknown,
  form: FormData,
): Promise<Outcome> {
  const tenantId = id.safeParse(rawTenantId);
  const status = z.enum(['active', 'suspended']).safeParse(field(form, 'status'));
  if (!tenantId.success || !status.success) return { state: BAD_REFERENCE };
  const state = await run(
    () => api.platform.setStatus(tenantId.data, status.data),
    status.data === 'suspended' ? 'ระงับ workspace แล้ว' : 'เปิดใช้ workspace อีกครั้งแล้ว',
  );
  return { state, revalidate: '/admin' };
}

export async function setBudget(
  api: ApiClient,
  rawTenantId: unknown,
  form: FormData,
): Promise<Outcome> {
  const tenantId = id.safeParse(rawTenantId);
  if (!tenantId.success) return { state: BAD_REFERENCE };
  const input = budgetForm.safeParse({ monthlyCap: field(form, 'monthlyCap') });
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await run(
    () => api.platform.setBudget(tenantId.data, input.data.monthlyCap),
    `ตั้งงบรายเดือนเป็น USD ${microsToUsd(input.data.monthlyCap)} แล้ว`,
  );
  return { state, revalidate: '/admin' };
}

/**
 * Invites someone with a one-time link: by a platform operator into any tenant
 * (`asOperator`), or by a member with member.manage into their own tenant.
 */
export async function inviteMember(
  api: ApiClient,
  appUrl: URL,
  rawTenantId: unknown,
  form: FormData,
  options: { readonly asOperator: boolean; readonly revalidate: string },
): Promise<InviteOutcome> {
  const tenantId = id.safeParse(rawTenantId);
  if (!tenantId.success) return { state: BAD_REFERENCE };
  const input = inviteForm.safeParse({ email: field(form, 'email'), role: field(form, 'role') });
  if (!input.success) return { state: invalidForm(input.error) };
  try {
    const issue = options.asOperator ? api.platform.invite : api.members.invite;
    const issued = await issue(tenantId.data, input.data.email, input.data.role);
    return {
      state: invited(`สร้างลิงก์เชิญสำหรับ ${issued.email} แล้ว`, appUrl, issued),
      revalidate: options.revalidate,
    };
  } catch (error) {
    return { state: refusal(error) };
  }
}

export async function revokeInvitation(
  api: ApiClient,
  rawTenantId: unknown,
  rawInvitationId: unknown,
  revalidate: string,
): Promise<Outcome> {
  const tenantId = id.safeParse(rawTenantId);
  const invitationId = id.safeParse(rawInvitationId);
  if (!tenantId.success || !invitationId.success) return { state: BAD_REFERENCE };
  const state = await run(
    () => api.members.revokeInvitation(tenantId.data, invitationId.data),
    'ยกเลิกลิงก์เชิญแล้ว',
  );
  return { state, revalidate };
}

export async function changeMemberRole(
  api: ApiClient,
  rawTenantId: unknown,
  rawMembershipId: unknown,
  form: FormData,
  revalidate: string,
): Promise<Outcome> {
  const tenantId = id.safeParse(rawTenantId);
  const membershipId = id.safeParse(rawMembershipId);
  if (!tenantId.success || !membershipId.success) return { state: BAD_REFERENCE };
  const role = roleField.safeParse(field(form, 'role'));
  if (!role.success) return { state: invalidForm(role.error) };
  const state = await run(
    () => api.members.changeRole(tenantId.data, membershipId.data, role.data),
    'เปลี่ยนบทบาทแล้ว',
  );
  return { state, revalidate };
}

export async function removeMember(
  api: ApiClient,
  rawTenantId: unknown,
  rawMembershipId: unknown,
  revalidate: string,
): Promise<Outcome> {
  const tenantId = id.safeParse(rawTenantId);
  const membershipId = id.safeParse(rawMembershipId);
  if (!tenantId.success || !membershipId.success) return { state: BAD_REFERENCE };
  const state = await run(
    () => api.members.remove(tenantId.data, membershipId.data),
    'นำสมาชิกออกแล้ว',
  );
  return { state, revalidate };
}

/** What the reset button shows: the one-time password, once, or why not. */
export type ResetState =
  | FormState
  | {
      readonly status: 'reset';
      /** Shown once on the page; never stored by the console. */
      readonly temporaryPassword: string;
    };

export interface ResetOutcome {
  readonly state: ResetState;
}

export async function resetMemberPassword(
  api: ApiClient,
  rawTenantId: unknown,
  rawMembershipId: unknown,
): Promise<ResetOutcome> {
  const tenantId = id.safeParse(rawTenantId);
  const membershipId = id.safeParse(rawMembershipId);
  if (!tenantId.success || !membershipId.success) return { state: BAD_REFERENCE };
  try {
    const reset = await api.members.resetPassword(tenantId.data, membershipId.data);
    return { state: { status: 'reset', temporaryPassword: reset.temporaryPassword } };
  } catch (error) {
    return { state: refusal(error) };
  }
}

export async function deleteMemberAccount(
  api: ApiClient,
  rawTenantId: unknown,
  rawMembershipId: unknown,
  revalidate: string,
): Promise<Outcome> {
  const tenantId = id.safeParse(rawTenantId);
  const membershipId = id.safeParse(rawMembershipId);
  if (!tenantId.success || !membershipId.success) return { state: BAD_REFERENCE };
  const state = await run(
    () => api.members.deleteAccount(tenantId.data, membershipId.data),
    'ลบบัญชีแล้ว',
  );
  return { state, revalidate };
}

/** The invite token from the link's fragment: 43 base64url characters. */
const tokenField = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export type PreviewState =
  | { readonly status: 'idle' }
  | { readonly status: 'error'; readonly message: string }
  | {
      readonly status: 'ready';
      readonly tenantName: string;
      readonly email: string;
      readonly role: MemberRole;
      readonly expiresAt: string;
    };

export async function previewInvitation(
  invitations: InvitationClient,
  rawToken: unknown,
): Promise<PreviewState> {
  const token = tokenField.safeParse(rawToken);
  if (!token.success) {
    return { status: 'error', message: 'ลิงก์เชิญไม่ถูกต้อง กรุณาคัดลอกลิงก์ทั้งหมดอีกครั้ง' };
  }
  try {
    return { status: 'ready', ...(await invitations.preview(token.data)) };
  } catch (error) {
    const state = refusal(error);
    return { status: 'error', message: state.status === 'error' ? state.message : UNREACHABLE };
  }
}

export type AcceptState =
  | FormState
  | {
      readonly status: 'accepted';
      readonly tenantName: string;
      readonly username: string;
      /** Shown once on the page; never stored by the console. */
      readonly temporaryPassword?: string;
    };

export async function acceptInvitation(
  invitations: InvitationClient,
  form: FormData,
): Promise<AcceptState> {
  const token = tokenField.safeParse(field(form, 'token'));
  if (!token.success) return BAD_REFERENCE;
  const parsed = z
    .object({ displayName: displayNameField, username: usernameField })
    .safeParse({ displayName: field(form, 'displayName'), username: field(form, 'username') });
  if (!parsed.success) return invalidForm(parsed.error);
  const { displayName, username } = parsed.data;
  try {
    const accepted = await invitations.accept(token.data, displayName, username);
    return {
      status: 'accepted',
      tenantName: accepted.tenantName,
      username: accepted.username,
      ...(accepted.temporaryPassword === undefined
        ? {}
        : { temporaryPassword: accepted.temporaryPassword }),
    };
  } catch (error) {
    // The one refusal the person fixes on the field itself, so they can try another name.
    if (error instanceof ApiProblem && error.reason === 'username_taken') {
      return {
        status: 'error',
        message: TAKEN_NAME_MESSAGE,
        fieldErrors: { username: TAKEN_NAME_MESSAGE },
      };
    }
    return refusal(error);
  }
}
