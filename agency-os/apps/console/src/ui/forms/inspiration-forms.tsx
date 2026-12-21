'use client';

import type { ReactNode } from 'react';
import { INSPIRATION_NOTE_MAX, INSPIRATION_TEXT_MAX } from '../../server/actions/growth-inputs';
import type { FormState } from '../../server/actions/form-state';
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
        label="วางลิงก์ที่ชอบ (วางทีเดียวหลายลิงก์ได้ หรือวางข้อความสรุปจากบอทที่มีลิงก์อยู่ในนั้น)"
        error={textError}
      >
        <textarea
          id="inspiration-text"
          name="text"
          rows={5}
          maxLength={INSPIRATION_TEXT_MAX}
          placeholder="https://www.instagram.com/p/…"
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
