'use client';

import type { ReactNode } from 'react';
import type { FormState } from '../../server/actions/form-state';
import { Button } from '../components';
import { DecideButtons } from './decide-buttons';
import { useActionForm, type FormAction } from './use-action-form';

/**
 * The team's decision on a piece (ADR 0055): let the client see it, send it back, or approve it on
 * the client's behalf. Only the moves the item allows and the member may make are offered.
 */
export function TeamDecisionForm({
  action,
  canPass,
  canApprove,
  canSendBack,
  needsListening,
  sendBackLabel,
  next,
}: {
  readonly action: FormAction<FormState>;
  readonly canPass: boolean;
  readonly canApprove: boolean;
  readonly canSendBack: boolean;
  /** Nobody has heard the clip yet, and the reviewer of the pictures cannot hear. */
  readonly needsListening: boolean;
  readonly sendBackLabel: string;
  /** The piece to go on to once this one is decided; the list when there is none. */
  readonly next?: string | undefined;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action);
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-4" aria-label="ตัดสินใจ" noValidate>
      <DecideButtons
        yes={canPass ? { value: 'pass_to_client', label: 'ผ่าน ส่งให้ลูกค้า' } : undefined}
        ask={canSendBack ? sendBackLabel : undefined}
        state={state}
        pending={pending}
        commentId="team-comment"
        example="เช่น ขยายตัวหนังสือในภาพที่ 2"
      >
        {needsListening ? (
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" name="soundHeard" value="yes" />
            เปิดคลิปฟังเสียงจนจบแล้ว เสียงดี
          </label>
        ) : null}
      </DecideButtons>
      {next === undefined ? null : <input type="hidden" name="next" value={next} />}
      {canApprove ? (
        <details className="text-sm text-muted">
          <summary className="cursor-pointer py-2 font-medium">ลูกค้าให้เราตัดสินแทน</summary>
          <p className="mb-2">ใช้เมื่อลูกค้ามอบให้ทีมเราอนุมัติเอง ระบบจะบันทึกว่าทีมเราเป็นผู้อนุมัติ</p>
          <Button
            type="submit"
            name="decision"
            value="approve"
            variant="secondary"
            disabled={pending}
            className="w-full"
          >
            อนุมัติแทนลูกค้า
          </Button>
        </details>
      ) : null}
    </form>
  );
}
