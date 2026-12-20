'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { IDLE, type FormState } from '../../server/actions/form-state';
import type {
  AcceptState,
  InviteState,
  PreviewState,
  ResetState,
} from '../../server/actions/provisioning-handlers';
import type { MemberRole } from '../../server/api/provisioning-client';
import { formatDateTime } from '../format';
import { roleLabel } from '../labels';
import { Button, Card, describedBy, Field, INPUT_CLASS } from '../components';
import { FormNotice } from './form-notice';
import { fieldError, useActionForm, type FormAction } from './use-action-form';

/**
 * Provisioning forms (ADR 0048). An invite link is shown once, right after it is made: the API
 * returns its secret only in that response and stores only a hash.
 */

/** The one-time invite link, with a copy button and how long it works. */
export function InviteLinkNotice({ state }: { readonly state: InviteState }): ReactNode {
  const [copied, setCopied] = useState(false);
  if (state.status !== 'invited') return <FormNotice state={state} />;
  return (
    <div role="status" className="space-y-2 rounded-md bg-ok-soft px-3 py-3 text-sm text-ok">
      <p>{state.message}</p>
      <p className="text-xs text-ok">
        ลิงก์นี้แสดงครั้งเดียว ใช้ได้ครั้งเดียว หมดอายุ {formatDateTime(state.expiresAt)} · ส่งให้ผู้รับทางช่องทางส่วนตัว
        (เช่น LINE) ห้ามโพสต์ในกลุ่ม
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          readOnly
          aria-label="ลิงก์เชิญ"
          value={state.link}
          className={`${INPUT_CLASS} font-mono text-xs`}
          onFocus={(event) => {
            event.currentTarget.select();
          }}
        />
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(state.link).then(() => {
              setCopied(true);
            });
          }}
        >
          {copied ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}
        </Button>
      </div>
    </div>
  );
}

function RoleSelect({
  id,
  name = 'role',
  roles,
  error,
  defaultValue,
}: {
  readonly id: string;
  readonly name?: string;
  readonly roles: readonly MemberRole[];
  readonly error: string | undefined;
  readonly defaultValue?: MemberRole;
}): ReactNode {
  return (
    <select
      id={id}
      name={name}
      defaultValue={defaultValue ?? roles[0]}
      className={INPUT_CLASS}
      {...describedBy(id, error)}
    >
      {roles.map((role) => (
        <option key={role} value={role}>
          {roleLabel(role)}
        </option>
      ))}
    </select>
  );
}

export function CreateTenantForm({
  action,
  roles,
}: {
  readonly action: FormAction<InviteState>;
  readonly roles: readonly MemberRole[];
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm<InviteState>(action);
  const error = (name: string) => fieldError(state, name);
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3" noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="tenant-name" label="ชื่อ workspace (ชื่อลูกค้า)" error={error('name')}>
          <input
            id="tenant-name"
            name="name"
            required
            maxLength={200}
            className={INPUT_CLASS}
            {...describedBy('tenant-name', error('name'))}
          />
        </Field>
        <Field
          id="tenant-slug"
          label="Slug"
          hint="ตัวพิมพ์เล็ก ตัวเลข ขีดกลาง เช่น je-solar"
          error={error('slug')}
        >
          <input
            id="tenant-slug"
            name="slug"
            required
            maxLength={63}
            pattern="[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?"
            className={INPUT_CLASS}
            {...describedBy('tenant-slug', error('slug'))}
          />
        </Field>
        <Field
          id="tenant-cap"
          label="งบ AI/API ต่อเดือน (USD)"
          hint="ระบบหยุดงานที่มีค่าใช้จ่ายเมื่อใช้ครบ"
          error={error('monthlyCap')}
        >
          <input
            id="tenant-cap"
            name="monthlyCap"
            required
            inputMode="decimal"
            className={INPUT_CLASS}
            {...describedBy('tenant-cap', error('monthlyCap'))}
          />
        </Field>
        <div className="flex items-end">
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" name="joinAsOwner" defaultChecked />
            ให้ฉันเป็นเจ้าของเอเจนซี่ใน workspace นี้
          </label>
        </div>
        <Field
          id="tenant-invite-email"
          label="อีเมลผู้ได้รับเชิญคนแรก (ไม่บังคับ)"
          error={error('inviteEmail')}
        >
          <input
            id="tenant-invite-email"
            name="inviteEmail"
            type="email"
            maxLength={320}
            className={INPUT_CLASS}
            {...describedBy('tenant-invite-email', error('inviteEmail'))}
          />
        </Field>
        <Field id="tenant-invite-role" label="บทบาทของผู้ได้รับเชิญ" error={error('inviteRole')}>
          <RoleSelect
            id="tenant-invite-role"
            name="inviteRole"
            roles={roles}
            error={error('inviteRole')}
          />
        </Field>
      </div>
      <InviteLinkNotice state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? 'กำลังสร้าง…' : 'สร้าง workspace'}
      </Button>
    </form>
  );
}

export function InviteMemberForm({
  action,
  roles,
  idPrefix = 'invite',
}: {
  readonly action: FormAction<InviteState>;
  readonly roles: readonly MemberRole[];
  readonly idPrefix?: string;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm<InviteState>(action);
  const error = (name: string) => fieldError(state, name);
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3" noValidate>
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Field id={`${idPrefix}-email`} label="อีเมล" error={error('email')}>
          <input
            id={`${idPrefix}-email`}
            name="email"
            type="email"
            required
            maxLength={320}
            className={INPUT_CLASS}
            {...describedBy(`${idPrefix}-email`, error('email'))}
          />
        </Field>
        <Field id={`${idPrefix}-role`} label="บทบาท" error={error('role')}>
          <RoleSelect id={`${idPrefix}-role`} roles={roles} error={error('role')} />
        </Field>
      </div>
      <InviteLinkNotice state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? 'กำลังสร้างลิงก์…' : 'สร้างลิงก์เชิญ'}
      </Button>
    </form>
  );
}

export function BudgetForm({
  action,
  idPrefix,
  current,
}: {
  readonly action: FormAction<FormState>;
  readonly idPrefix: string;
  readonly current?: string;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action, IDLE, null);
  const error = fieldError(state, 'monthlyCap');
  return (
    <form ref={formRef} onSubmit={onSubmit} className="flex flex-wrap items-end gap-2" noValidate>
      <Field id={`${idPrefix}-cap`} label="งบต่อเดือน (USD)" error={error}>
        <input
          id={`${idPrefix}-cap`}
          name="monthlyCap"
          required
          inputMode="decimal"
          defaultValue={current}
          className={`${INPUT_CLASS} w-32`}
          {...describedBy(`${idPrefix}-cap`, error)}
        />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? 'กำลังบันทึก…' : 'บันทึกงบ'}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}

export function MemberRoleForm({
  action,
  idPrefix,
  roles,
  current,
}: {
  readonly action: FormAction<FormState>;
  readonly idPrefix: string;
  readonly roles: readonly MemberRole[];
  readonly current: MemberRole;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action, IDLE, null);
  return (
    <form ref={formRef} onSubmit={onSubmit} className="flex flex-wrap items-center gap-2">
      <label htmlFor={`${idPrefix}-role`} className="sr-only">
        บทบาท
      </label>
      <RoleSelect id={`${idPrefix}-role`} roles={roles} error={undefined} defaultValue={current} />
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? 'กำลังบันทึก…' : 'เปลี่ยน'}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}

/** A one-button form that asks the browser to confirm first (remove, revoke, suspend). */
export function ConfirmButton({
  action,
  label,
  pendingLabel,
  confirmation,
  name,
  value,
  variant = 'ghost',
}: {
  readonly action: FormAction<FormState>;
  readonly label: string;
  readonly pendingLabel: string;
  readonly confirmation: string;
  readonly name?: string;
  readonly value?: string;
  /** `danger` for what cannot be undone, such as deleting an account. */
  readonly variant?: 'ghost' | 'danger';
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action, IDLE, null);
  return (
    <form
      ref={formRef}
      onSubmit={(event) => {
        if (!window.confirm(confirmation)) {
          event.preventDefault();
          return;
        }
        onSubmit(event);
      }}
      className="space-y-1"
    >
      <Button type="submit" variant={variant} name={name} value={value} disabled={pending}>
        {pending ? pendingLabel : label}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}

/**
 * Gives a member's sign-in account a new one-time password and shows it once (ADR 0072). The old
 * password stops working and their devices are signed out at once, so it asks first.
 */
export function ResetPasswordButton({
  action,
  memberName,
}: {
  readonly action: FormAction<ResetState>;
  readonly memberName: string;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm<ResetState>(action, IDLE, null);
  const [copied, setCopied] = useState(false);
  return (
    <form
      ref={formRef}
      onSubmit={(event) => {
        if (
          !window.confirm(
            `ตั้งรหัสผ่านใหม่ให้ ${memberName}? รหัสเดิมจะใช้ไม่ได้ และทุกเครื่องที่เขาเข้าสู่ระบบอยู่จะถูกออกจากระบบทันที`,
          )
        ) {
          event.preventDefault();
          return;
        }
        setCopied(false);
        onSubmit(event);
      }}
      className="space-y-2"
    >
      <Button type="submit" variant="ghost" disabled={pending}>
        {pending ? 'กำลังตั้งรหัสผ่าน…' : 'ตั้งรหัสผ่านใหม่'}
      </Button>
      {state.status === 'reset' ? (
        <div
          role="status"
          className="space-y-2 rounded-md bg-warn-soft px-3 py-3 text-sm text-warn"
        >
          <p>
            รหัสผ่านชั่วคราวของ {memberName} (แสดงครั้งเดียว):{' '}
            <strong className="font-mono">{state.temporaryPassword}</strong>
          </p>
          <p className="text-xs">
            ส่งให้เขาทางช่องทางส่วนตัว (เช่น LINE) ห้ามโพสต์ในกลุ่ม
            เขาเข้าสู่ระบบครั้งแรกแล้วระบบจะให้ตั้งรหัสใหม่ของตัวเองทันที (อย่างน้อย 8 ตัวอักษร)
          </p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void navigator.clipboard.writeText(state.temporaryPassword).then(() => {
                setCopied(true);
              });
            }}
          >
            {copied ? 'คัดลอกแล้ว' : 'คัดลอกรหัสผ่าน'}
          </Button>
        </div>
      ) : (
        <FormNotice state={state} />
      )}
    </form>
  );
}

/**
 * The invite page's form. The token is read from the link's fragment (`/invite#<token>`), which
 * browsers never send to a server, so it stays out of every access log and Referer header.
 */
export function AcceptInvitationForm({
  preview,
  accept,
}: {
  readonly preview: (token: string) => Promise<PreviewState>;
  readonly accept: FormAction<AcceptState>;
}): ReactNode {
  const [token, setToken] = useState('');
  const [found, setFound] = useState<PreviewState>({ status: 'idle' });
  const { state, pending, formRef, onSubmit } = useActionForm<AcceptState>(accept, IDLE, null);

  useEffect(() => {
    const fromLink = window.location.hash.replace(/^#/, '');
    // Drop the secret from the address bar and history as soon as it is read.
    window.history.replaceState(null, '', window.location.pathname);
    void preview(fromLink).then((result) => {
      setToken(fromLink);
      setFound(result);
    });
  }, [preview]);

  if (state.status === 'accepted') {
    return (
      <Card title="เข้าร่วมเรียบร้อยแล้ว">
        <div role="status" className="space-y-3 text-sm text-ink">
          <p>คุณเป็นสมาชิกของ {state.tenantName} แล้ว</p>
          <p>
            ชื่อผู้ใช้สำหรับเข้าสู่ระบบ: <strong className="font-mono">{state.username}</strong>
            {state.username.includes('@') ? '' : ' (หรือใช้อีเมลที่ได้รับเชิญก็ได้)'}
          </p>
          {state.temporaryPassword === undefined ? (
            <div className="space-y-1">
              <p>อีเมลนี้มีบัญชีอยู่แล้ว ระบบจึงไม่ได้สร้างบัญชีใหม่และไม่ได้ให้รหัสผ่านใหม่</p>
              <p>เข้าสู่ระบบด้วยบัญชีเดิม (อีเมลข้างบน กับรหัสผ่านที่เคยตั้งไว้) ได้เลย</p>
              <p className="text-muted">จำรหัสผ่านไม่ได้ หรือยังไม่เคยเข้าสู่ระบบ? แจ้งทีมงานให้ตั้งรหัสใหม่ให้</p>
            </div>
          ) : (
            <div className="space-y-1 rounded-md bg-warn-soft px-3 py-2 text-warn">
              <p>
                รหัสผ่านชั่วคราว (แสดงครั้งเดียว):{' '}
                <strong className="font-mono">{state.temporaryPassword}</strong>
              </p>
              <p className="text-xs">
                เข้าสู่ระบบครั้งแรกแล้วระบบจะให้ตั้งรหัสผ่านใหม่ของตัวเองทันที (อย่างน้อย 8 ตัวอักษร)
              </p>
            </div>
          )}
          <a href="/auth/login" className="inline-block font-medium text-ink underline">
            ไปหน้าเข้าสู่ระบบ
          </a>
        </div>
      </Card>
    );
  }

  if (found.status === 'idle') return <p className="text-sm text-muted">กำลังตรวจสอบลิงก์เชิญ…</p>;
  if (found.status === 'error') {
    return (
      <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-sm text-bad">
        {found.message}
      </p>
    );
  }

  const nameError = fieldError(state, 'displayName');
  const usernameError = fieldError(state, 'username');
  return (
    <Card title={`คำเชิญเข้าร่วม ${found.tenantName}`}>
      <p className="mb-4 text-sm text-ink">
        สำหรับ <strong>{found.email}</strong> ในบทบาท {roleLabel(found.role)} · ลิงก์หมดอายุ{' '}
        {formatDateTime(found.expiresAt)}
      </p>
      <form ref={formRef} onSubmit={onSubmit} className="space-y-3" noValidate>
        <input type="hidden" name="token" value={token} />
        <Field
          id="invite-username"
          label="ชื่อผู้ใช้สำหรับเข้าสู่ระบบ"
          hint="ตั้งเองได้ 3–32 ตัว ใช้ a–z ตัวเลข และ . _ - เช่น somchai ครั้งต่อไปพิมพ์ชื่อนี้หรืออีเมลก็เข้าได้"
          error={usernameError}
        >
          <input
            id="invite-username"
            name="username"
            required
            minLength={3}
            maxLength={32}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className={INPUT_CLASS}
            {...describedBy('invite-username', usernameError)}
          />
        </Field>
        <Field
          id="invite-display-name"
          label="ชื่อของคุณ"
          hint="ทีมจะเห็นชื่อนี้ในรายชื่อสมาชิก ใช้ชื่อจริง ชื่อเล่น หรือชื่อร้านก็ได้"
          error={nameError}
        >
          <input
            id="invite-display-name"
            name="displayName"
            required
            maxLength={200}
            autoComplete="name"
            className={INPUT_CLASS}
            {...describedBy('invite-display-name', nameError)}
          />
        </Field>
        <FormNotice state={state} />
        <Button type="submit" disabled={pending}>
          {pending ? 'กำลังเข้าร่วม…' : 'ยอมรับคำเชิญ'}
        </Button>
      </form>
    </Card>
  );
}
