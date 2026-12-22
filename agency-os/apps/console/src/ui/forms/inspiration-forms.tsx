'use client';

import { useState, type ReactNode } from 'react';
import type { InboxKeyState } from '../../server/actions/growth-handlers';
import {
  DEFAULT_INBOX_KEY_LABEL,
  INBOX_KEY_LABEL_MAX,
  INSPIRATION_NOTE_MAX,
  INSPIRATION_TEXT_MAX,
} from '../../server/actions/growth-inputs';
import { IDLE, type FormState } from '../../server/actions/form-state';
import { Button, describedBy, Field, INPUT_CLASS } from '../components';
import { FormNotice } from './form-notice';
import { fieldError, useActionForm, type FormAction } from './use-action-form';

/**
 * Adds links to the inspiration board (ADR 0076): a box for a list, or a summary another bot wrote
 * (the addresses are taken out of it), and one short note on why they like it. The API checks
 * every value again.
 */
export function AddInspirationForm({
  action,
}: {
  readonly action: FormAction<FormState>;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action);
  const textError = fieldError(state, 'text');
  const noteError = fieldError(state, 'note');
  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="space-y-3"
      aria-label="เพิ่มลิงก์แรงบันดาลใจ"
      noValidate
    >
      <Field
        id="inspiration-text"
        label="วางลิงก์ที่ชอบ (หลายลิงก์ได้)"
        hint="มีคำอธิบายติดมากับลิงก์ เช่น สรุปจากบอต ให้วางมาทั้งหมด Claude ใช้คำอธิบายนั้นเรียนรู้ด้วย"
        error={textError}
      >
        <textarea
          id="inspiration-text"
          name="text"
          rows={5}
          maxLength={INSPIRATION_TEXT_MAX}
          placeholder={'https://www.instagram.com/p/…\nเล็บนู้ดขอบทอง ทรงอัลมอนด์ ถ่ายใกล้ แสงนุ่ม'}
          className={INPUT_CLASS}
          {...describedBy('inspiration-text', textError)}
        />
      </Field>
      <Field id="inspiration-note" label="ชอบตรงไหน (ไม่บังคับ ใช้กับทุกลิงก์ที่วางครั้งนี้)" error={noteError}>
        <input
          id="inspiration-note"
          name="note"
          type="text"
          maxLength={INSPIRATION_NOTE_MAX}
          placeholder="เช่น โทนสีนู้ด ถ่ายใกล้ๆ"
          className={INPUT_CLASS}
          {...describedBy('inspiration-note', noteError)}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? 'กำลังเพิ่ม…' : 'เพิ่มลิงก์'}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}

/** Where a bot sends links: the public inbox route of the API (ADR 0077). */
export const INBOX_URL = 'https://api.agency.how.co.th/v1/public/inspiration-inbox';

/** What to paste into a terminal, Postman or a bot's instructions; the key is only on screen now. */
export function inboxExample(secret: string): string {
  return [
    `curl -X POST ${INBOX_URL} \\`,
    `  -H "Authorization: Bearer ${secret}" \\`,
    '  -H "Content-Type: application/json" \\',
    `  -d '{"text": "<ลิงก์ และคำอธิบายว่าโพสต์เป็นแบบไหน เว้นบรรทัดระหว่างโพสต์>"}'`,
  ].join('\n');
}

function CopyButton({ text, label }: { readonly text: string; readonly label: string }): ReactNode {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          navigator.clipboard.writeText(text).then(
            () => {
              setCopied('yes');
            },
            () => {
              setCopied('no');
            },
          );
        }}
      >
        {copied === 'yes' ? 'คัดลอกแล้ว' : label}
      </Button>
      {copied === 'no' ? <p className="text-sm">คัดลอกไม่ได้ ลองเลือกข้อความแล้วคัดลอกเอง</p> : null}
    </>
  );
}

/** The new key, shown once, with a ready-to-send example. */
export function InboxKeyNotice({ state }: { readonly state: InboxKeyState }): ReactNode {
  if (state.status !== 'made') return <FormNotice state={state} />;
  const example = inboxExample(state.secret);
  return (
    <div role="status" className="space-y-3 rounded-md bg-ok-soft px-3 py-3 text-sm text-ok">
      <p className="font-semibold">{state.message}</p>
      <p>กุญแจนี้เห็นครั้งเดียว ปิดหน้านี้แล้วจะไม่เห็นอีก ถ้าหายให้เพิกถอนแล้วสร้างใหม่</p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          readOnly
          aria-label="กุญแจ"
          value={state.secret}
          className={`${INPUT_CLASS} font-mono text-xs`}
          onFocus={(event) => {
            event.currentTarget.select();
          }}
        />
        <CopyButton text={state.secret} label="คัดลอกกุญแจ" />
      </div>
      <p>ตัวอย่างคำสั่งส่งลิงก์ (ใช้ใน Postman, curl หรือสั่งให้บอตทำตาม):</p>
      <pre className="overflow-x-auto rounded-md border border-line bg-paper p-3 font-mono text-xs text-ink">
        {example}
      </pre>
      <CopyButton text={example} label="คัดลอกตัวอย่าง" />
    </div>
  );
}

export function CreateInboxKeyForm({
  action,
}: {
  readonly action: FormAction<InboxKeyState>;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm<InboxKeyState>(action, IDLE, 'made');
  const error = fieldError(state, 'label');
  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="space-y-3"
      aria-label="สร้างกุญแจส่งลิงก์"
      noValidate
    >
      <Field
        id="inbox-key-label"
        label="ชื่อกุญแจ"
        hint="ไว้แยกว่าอันไหนของบอตตัวไหน เว้นว่างได้"
        error={error}
      >
        <input
          id="inbox-key-label"
          name="label"
          maxLength={INBOX_KEY_LABEL_MAX}
          placeholder={DEFAULT_INBOX_KEY_LABEL}
          className={INPUT_CLASS}
          {...describedBy('inbox-key-label', error)}
        />
      </Field>
      <InboxKeyNotice state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? 'กำลังสร้าง…' : 'สร้างกุญแจ'}
      </Button>
    </form>
  );
}
