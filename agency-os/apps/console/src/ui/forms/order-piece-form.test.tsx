// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormState } from '../../server/actions/form-state';
import { INSTRUCTION_MAX, OrderPieceForm } from './order-piece-form';

afterEach(cleanup);

function actionReturning(state: FormState) {
  const seen: Record<string, FormDataEntryValue>[] = [];
  const action = vi.fn((_previous: FormState, form: FormData) => {
    seen.push(Object.fromEntries(form.entries()));
    return Promise.resolve(state);
  });
  return { action, seen };
}

describe('OrderPieceForm', () => {
  const show = (state: FormState) => {
    const { action, seen } = actionReturning(state);
    render(
      <OrderPieceForm
        action={action}
        label="สั่งอีกครั้ง"
        pendingLabel="กำลังส่ง…"
        hint='เช่น "ลองหารูปจาก Pixabay ด้วย"'
      />,
    );
    return seen;
  };

  it('has a box to type in before the button, labelled as optional, with a hint', () => {
    show({ status: 'idle' });
    const box = screen.getByLabelText('บอก Claude เพิ่มเติม (ไม่บังคับ)');
    expect(box.tagName).toBe('TEXTAREA');
    expect(box.getAttribute('maxlength')).toBe(String(INSTRUCTION_MAX));
    expect(screen.getByText(/ลองหารูปจาก Pixabay ด้วย/)).toBeTruthy();
    const button = screen.getByRole('button', { name: 'สั่งอีกครั้ง' });
    expect(button.className).toContain('min-h-11');
    expect(button.className).toContain('rounded-full');
  });

  it('sends what was typed with the order', async () => {
    const user = userEvent.setup();
    const seen = show({ status: 'success', message: 'ส่งให้ Claude แล้ว' });
    await user.type(screen.getByLabelText('บอก Claude เพิ่มเติม (ไม่บังคับ)'), 'ใช้มือผิวอื่นได้เลย');
    await user.click(screen.getByRole('button', { name: 'สั่งอีกครั้ง' }));
    await waitFor(() => {
      expect(seen).toEqual([{ instruction: 'ใช้มือผิวอื่นได้เลย' }]);
    });
    expect(await screen.findByText('ส่งให้ Claude แล้ว')).toBeTruthy();
  });

  it('can be sent with the box empty, as the old button was', async () => {
    const user = userEvent.setup();
    const seen = show({ status: 'success', message: 'ส่งให้ Claude แล้ว' });
    await user.click(screen.getByRole('button', { name: 'สั่งอีกครั้ง' }));
    await waitFor(() => {
      expect(seen).toEqual([{ instruction: '' }]);
    });
  });

  it('shows a refusal on the box itself', async () => {
    const user = userEvent.setup();
    show({
      status: 'error',
      message: 'กรุณาตรวจสอบข้อความ',
      fieldErrors: { instruction: 'ยาวเกินไป ไม่เกิน 600 ตัวอักษร' },
    });
    await user.click(screen.getByRole('button', { name: 'สั่งอีกครั้ง' }));
    const box = await screen.findByLabelText('บอก Claude เพิ่มเติม (ไม่บังคับ)');
    await waitFor(() => {
      expect(box.getAttribute('aria-invalid')).toBe('true');
    });
    expect(screen.getAllByText('ยาวเกินไป ไม่เกิน 600 ตัวอักษร').length).toBeGreaterThan(0);
  });
});
