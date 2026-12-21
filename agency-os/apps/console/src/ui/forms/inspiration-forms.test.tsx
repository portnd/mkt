// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormState } from '../../server/actions/form-state';
import { AddInspirationForm } from './inspiration-forms';

afterEach(cleanup);

describe('AddInspirationForm', () => {
  it('sends the pasted text and the note, and shows what the server says', async () => {
    const user = userEvent.setup();
    const seen: Record<string, FormDataEntryValue>[] = [];
    const action = vi.fn((_previous: FormState, form: FormData) => {
      seen.push(Object.fromEntries(form.entries()));
      return Promise.resolve<FormState>({ status: 'success', message: 'เพิ่มแล้ว 2 ลิงก์' });
    });
    render(<AddInspirationForm action={action} />);
    expect(screen.getByRole('form', { name: 'เพิ่มลิงก์แรงบันดาลใจ' })).toBeTruthy();
    await user.type(screen.getByLabelText(/วางลิงก์ที่ชอบ/), 'https://www.instagram.com/p/A/');
    await user.type(screen.getByLabelText(/ชอบตรงไหน/), 'โทนสี');
    await user.click(screen.getByRole('button', { name: 'เพิ่มลิงก์' }));
    expect(await screen.findByRole('status')).toHaveProperty('textContent', 'เพิ่มแล้ว 2 ลิงก์');
    expect(seen[0]).toEqual({ text: 'https://www.instagram.com/p/A/', note: 'โทนสี' });
  });

  it('shows a refusal on the field it belongs to', async () => {
    const user = userEvent.setup();
    const action = vi.fn(() =>
      Promise.resolve<FormState>({
        status: 'error',
        message: 'ตรวจข้อมูลอีกครั้ง',
        fieldErrors: { text: 'วางลิงก์อย่างน้อย 1 ลิงก์' },
      }),
    );
    render(<AddInspirationForm action={action} />);
    await user.click(screen.getByRole('button', { name: 'เพิ่มลิงก์' }));
    expect(await screen.findByText('วางลิงก์อย่างน้อย 1 ลิงก์')).toBeTruthy();
  });
});
