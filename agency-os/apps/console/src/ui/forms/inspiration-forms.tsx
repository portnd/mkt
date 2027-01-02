'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { InboxKeyState } from '../../server/actions/growth-handlers';
import {
  DEFAULT_INBOX_KEY_LABEL,
  INBOX_KEY_LABEL_MAX,
  INBOX_QUESTION_MAX,
  INSPIRATION_NOTE_MAX,
  INSPIRATION_TEXT_MAX,
} from '../../server/actions/growth-inputs';
import { IDLE, type FormState } from '../../server/actions/form-state';
import { Button, CHIP_CLASS, describedBy, Field, ICON, Icon, INPUT_CLASS } from '../components';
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

/** The connector (MCP server) a client's bot such as Grok Bot is pointed at (ADR 0083). */
export const CONNECTOR_URL = 'https://mcp.agency.how.co.th/bot';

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

/**
 * The new key, shown once, in place of the form that made it: only what connecting takes, each
 * copy button at the step that needs it. It stays until the person says they are done.
 */
export function InboxKeyMade({
  state,
  onDone,
}: {
  readonly state: Extract<InboxKeyState, { status: 'made' }>;
  readonly onDone: () => void;
}): ReactNode {
  const panel = useRef<HTMLElement>(null);
  // The button that was pressed is gone with the form, so the keyboard and screen reader go on here.
  useEffect(() => {
    panel.current?.focus();
  }, []);
  const example = inboxExample(state.secret);
  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label="กุญแจใหม่"
      className="space-y-4 rounded-md border border-line p-4 text-sm"
    >
      <div className="space-y-1">
        <p role="status" className="text-base font-semibold text-ok">
          {state.message}
        </p>
        <p className="text-muted">กุญแจเห็นได้ครั้งเดียว วางใน Grok Bot ให้เสร็จก่อนปิด</p>
      </div>
      <ol className="list-decimal space-y-4 pl-5">
        <li>
          ในแอป Grok Bot บนคอมพิวเตอร์ เปิด "เชื่อมต่อแอป" (Connect apps) เลื่อนลงล่างสุด แล้วกด
          "เพิ่มตัวเชื่อมต่อแบบกำหนดเอง" (Add a custom connector)
        </li>
        <li>"ชื่อ" (Name) ใส่ Agency OS และ "ประเภท" (Type) เลือก "HTTPS ระยะไกล" (Remote HTTPS)</li>
        <li className="space-y-2">
          <p>
            "URL เซิร์ฟเวอร์" (Server URL) ใส่{' '}
            <span className="font-mono break-all">{CONNECTOR_URL}</span>
          </p>
          <CopyButton text={CONNECTOR_URL} label="คัดลอก URL" />
        </li>
        <li className="space-y-2">
          <p>"ส่วนหัว HTTP" (HTTP headers) ช่อง "คีย์" พิมพ์ Authorization แล้ววางกุญแจในช่อง "ค่า" ข้างกัน</p>
          <CopyButton text={`Bearer ${state.secret}`} label="คัดลอกกุญแจ" />
        </li>
        <li>กด "เพิ่มปลั๊กอิน" (Add plugin)</li>
      </ol>
      <Button type="button" onClick={onDone}>
        วางกุญแจแล้ว ปิดส่วนนี้
      </Button>
      <details>
        <summary className={`${CHIP_CLASS} list-none`}>
          ใช้บอตอื่นหรือ Postman
          <Icon path={ICON.down} className="size-4" />
        </summary>
        <div className="mt-3 space-y-2">
          <pre className="overflow-x-auto rounded-md border border-line bg-paper p-3 font-mono text-xs text-ink">
            {example}
          </pre>
          <CopyButton text={example} label="คัดลอกคำสั่ง" />
        </div>
      </details>
    </section>
  );
}

/** Makes a key for a bot. Once it is made the form gives way to the key, so nothing looks unset. */
export function CreateInboxKeyForm({
  action,
}: {
  readonly action: FormAction<InboxKeyState>;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm<InboxKeyState>(action, IDLE, 'made');
  const [done, setDone] = useState<InboxKeyState | null>(null);
  const error = fieldError(state, 'label');
  if (state.status === 'made' && state !== done) {
    return (
      <InboxKeyMade
        state={state}
        onDone={() => {
          setDone(state);
        }}
      />
    );
  }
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
      <label className="py-2 text-sm">
        <input
          type="checkbox"
          name="answersQuestions"
          aria-describedby="inbox-key-questions-hint"
        />
        <span>
          <span className="block font-medium text-ink">ให้บอตรับคำถามและส่งคำตอบได้ด้วย</span>
          <span id="inbox-key-questions-hint" className="block text-muted">
            ถ้าไม่เลือก บอตส่งลิงก์ได้อย่างเดียว เปลี่ยนทีหลังไม่ได้ ต้องสร้างกุญแจใหม่
          </span>
        </span>
      </label>
      {state.status === 'made' ? null : <FormNotice state={state} />}
      <Button type="submit" disabled={pending}>
        {pending ? 'กำลังสร้าง…' : 'สร้างกุญแจ'}
      </Button>
    </form>
  );
}

/** Leaves one question for the client's bot; nothing is sent until a bot comes for it (ADR 0083). */
export function AskBotForm({ action }: { readonly action: FormAction<FormState> }): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action);
  const error = fieldError(state, 'question');
  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="space-y-3"
      aria-label="ฝากคำถามให้บอต"
      noValidate
    >
      <Field
        id="inbox-question"
        label="คำถาม"
        hint="ถามทีละเรื่อง ไม่ใส่เบอร์โทร อีเมล หรือเรื่องภายใน เพราะบอตเป็นของบริษัทอื่น"
        error={error}
      >
        <input
          id="inbox-question"
          name="question"
          type="text"
          maxLength={INBOX_QUESTION_MAX}
          placeholder="เช่น เดือนนี้อยากเน้นเล็บทรงไหน"
          className={INPUT_CLASS}
          {...describedBy('inbox-question', error)}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? 'กำลังฝาก…' : 'ฝากคำถาม'}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}
