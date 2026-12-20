'use client';

import type { ReactNode } from 'react';
import type { FormState } from '../../server/actions/form-state';
import { Button, describedBy, Field, INPUT_CLASS } from '../components';
import { FormNotice } from './form-notice';
import { fieldError, useActionForm, type FormAction } from './use-action-form';

/** The most the team may tell Claude with an order (ADR 0073). */
export const INSTRUCTION_MAX = 600;

/**
 * Orders a piece, or orders it again after Claude stopped or the team asked for a change, with a
 * box for what the team wants Claude to know first: where to look, what may change, what to try.
 * Claude reads it before anything else. Left empty, the order is as it always was.
 */
export function OrderPieceForm({
  action,
  label,
  pendingLabel,
  hint,
}: {
  readonly action: FormAction<FormState>;
  readonly label: string;
  readonly pendingLabel: string;
  readonly hint: string;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action);
  const error = fieldError(state, 'instruction');
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3" noValidate>
      <Field id="order-instruction" label="บอก Claude เพิ่มเติม (ไม่บังคับ)" hint={hint} error={error}>
        <textarea
          id="order-instruction"
          name="instruction"
          rows={3}
          maxLength={INSTRUCTION_MAX}
          className={INPUT_CLASS}
          {...describedBy('order-instruction', error)}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? pendingLabel : label}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}
