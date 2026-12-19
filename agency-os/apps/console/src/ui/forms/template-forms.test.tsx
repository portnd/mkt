// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormState } from '../../server/actions/form-state';
import { KeepTemplateForm, TemplateTrialForm } from './template-forms';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(cleanup);

const PIECES = [
  { id: 'p1', title: 'ราคาเล็บเจล', cover: { src: '/m/c1', clip: false }, when: 'อนุมัติ 10 ธ.ค.' },
  { id: 'p2', title: 'มือก่อนทำ' },
];

describe('KeepTemplateForm', () => {
  it('starts on the chosen piece, picks another, and sends the words', async () => {
    const user = userEvent.setup();
    const action = vi.fn((_previous: FormState, _form: FormData): Promise<FormState> =>
      Promise.resolve({ status: 'idle' }),
    );
    render(<KeepTemplateForm action={action} pieces={PIECES} chosen="p1" />);
    const first = screen.getByRole<HTMLInputElement>('radio', { name: /ราคาเล็บเจล/ });
    expect(first.checked).toBe(true);
    const second = screen.getByRole<HTMLInputElement>('radio', { name: /มือก่อนทำ/ });
    await user.click(second);
    expect(second.checked).toBe(true);
    expect(first.checked).toBe(false);
    await user.type(screen.getByLabelText('ชื่อแม่แบบ'), 'ก่อน-หลัง');
    await user.selectOptions(screen.getByLabelText('กลุ่ม'), 'work');
    await user.type(screen.getByLabelText('ใช้เมื่อ'), 'โชว์งานจริง');
    await user.click(screen.getByRole('button', { name: 'เก็บเป็นแม่แบบ' }));
    const form = action.mock.calls[0]?.[1];
    expect(Object.fromEntries(form?.entries() ?? [])).toEqual({
      itemId: 'p2',
      title: 'ก่อน-หลัง',
      group: 'work',
      use: 'โชว์งานจริง',
    });
  });

  it("chooses nothing for a piece it does not offer, and shows each field's message", async () => {
    const user = userEvent.setup();
    const refused: FormState = {
      status: 'error',
      message: 'กรุณาตรวจสอบข้อมูลที่กรอก',
      fieldErrors: { itemId: 'เลือกชิ้นต้นแบบหนึ่งชิ้น', title: 'ตั้งชื่อแม่แบบ' },
    };
    render(
      <KeepTemplateForm action={() => Promise.resolve(refused)} pieces={PIECES} chosen="gone" />,
    );
    for (const radio of screen.getAllByRole<HTMLInputElement>('radio')) {
      expect(radio.checked).toBe(false);
    }
    await user.click(screen.getByRole('button', { name: 'เก็บเป็นแม่แบบ' }));
    expect(await screen.findByText('เลือกชิ้นต้นแบบหนึ่งชิ้น')).toBeTruthy();
    expect(screen.getByLabelText('ชื่อแม่แบบ').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('TemplateTrialForm', () => {
  it('sends the style, the name and the story', async () => {
    const user = userEvent.setup();
    const action = vi.fn((_previous: FormState, _form: FormData): Promise<FormState> =>
      Promise.resolve({ status: 'idle' }),
    );
    render(<TemplateTrialForm action={action} />);
    await user.selectOptions(screen.getByLabelText('สไตล์'), 'film-strip');
    await user.type(screen.getByLabelText('ชื่อแม่แบบ'), 'ก่อน-หลัง');
    await user.type(screen.getByLabelText('เรื่องเดินยังไง'), 'หน้าแรกเล็บเก่า');
    await user.click(screen.getByRole('button', { name: 'สั่งทำชิ้นทดลอง' }));
    const form = action.mock.calls[0]?.[1];
    expect(Object.fromEntries(form?.entries() ?? [])).toEqual({
      style: 'film-strip',
      title: 'ก่อน-หลัง',
      story: 'หน้าแรกเล็บเก่า',
    });
  });
});
