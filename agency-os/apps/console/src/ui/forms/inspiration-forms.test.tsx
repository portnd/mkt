// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormState } from '../../server/actions/form-state';
import type { InboxKeyState } from '../../server/actions/growth-handlers';
import {
  AddInspirationForm,
  AskBotForm,
  CONNECTOR_URL,
  CreateInboxKeyForm,
  INBOX_URL,
  inboxExample,
  InboxKeyNotice,
} from './inspiration-forms';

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

describe('inbox keys', () => {
  const SECRET = `ik_${'A'.repeat(43)}`;

  it('builds an example a person can run: the address, the key as a bearer and a JSON body', () => {
    const example = inboxExample(SECRET);
    expect(example).toContain(`curl -X POST ${INBOX_URL}`);
    expect(example).toContain(`Authorization: Bearer ${SECRET}`);
    expect(example).toContain('Content-Type: application/json');
    expect(example).toContain('"text"');
  });

  it('shows the new key once, with a copy button and the example', async () => {
    const user = userEvent.setup();
    const made: InboxKeyState = {
      status: 'made',
      message: 'สร้างกุญแจ "Grok Bot" แล้ว',
      label: 'Grok Bot',
      secret: SECRET,
    };
    render(<InboxKeyNotice state={made} />);
    expect(screen.getByLabelText('กุญแจ')).toHaveProperty('value', SECRET);
    expect(screen.getByText(/เห็นครั้งเดียว/)).toBeTruthy();
    expect(document.querySelector('pre')?.textContent).toContain(`Bearer ${SECRET}`);
    expect(screen.getByText(CONNECTOR_URL)).toBeTruthy();
    // The names Grok Bot shows in Thai and in English, so the steps match either screen.
    for (const name of [/เพิ่มตัวเชื่อมต่อแบบกำหนดเอง.*Add a custom connector/, /เพิ่มปลั๊กอิน.*Add plugin/]) {
      expect(screen.getByText(name)).toBeTruthy();
    }
    await user.click(screen.getByRole('button', { name: 'คัดลอกค่า Authorization' }));
    expect(await navigator.clipboard.readText()).toBe(`Bearer ${SECRET}`);
    await user.click(screen.getByRole('button', { name: 'คัดลอกกุญแจ' }));
  });

  it('shows an ordinary notice for any other state', () => {
    render(<InboxKeyNotice state={{ status: 'error', message: 'มีกุญแจมากเกินไป' }} />);
    expect(screen.getByText('มีกุญแจมากเกินไป')).toBeTruthy();
    expect(screen.queryByLabelText('กุญแจ')).toBeNull();
  });

  it('sends the name and shows the key the action returns', async () => {
    const user = userEvent.setup();
    const seen: Record<string, FormDataEntryValue>[] = [];
    const action = vi.fn((_previous: InboxKeyState, form: FormData) => {
      seen.push(Object.fromEntries(form.entries()));
      return Promise.resolve<InboxKeyState>({
        status: 'made',
        message: 'สร้างแล้ว',
        label: 'Grok Bot ของแกม',
        secret: SECRET,
      });
    });
    render(<CreateInboxKeyForm action={action} />);
    expect(screen.getByRole('form', { name: 'สร้างกุญแจส่งลิงก์' })).toBeTruthy();
    await user.type(screen.getByLabelText(/ชื่อกุญแจ/), 'Grok Bot ของแกม');
    await user.click(screen.getByRole('button', { name: 'สร้างกุญแจ' }));
    expect(await screen.findByLabelText('กุญแจ')).toHaveProperty('value', SECRET);
    expect(seen[0]).toEqual({ label: 'Grok Bot ของแกม' });
    await user.click(screen.getByRole('checkbox', { name: /รับคำถาม/ }));
    await user.click(screen.getByRole('button', { name: 'สร้างกุญแจ' }));
    await vi.waitFor(() => {
      expect(seen[1]).toMatchObject({ answersQuestions: 'on' });
    });
  });
});

describe('AskBotForm', () => {
  it('sends the question and shows what the server says', async () => {
    const user = userEvent.setup();
    const seen: Record<string, FormDataEntryValue>[] = [];
    const action = vi.fn((_previous: FormState, form: FormData) => {
      seen.push(Object.fromEntries(form.entries()));
      return Promise.resolve<FormState>({ status: 'success', message: 'ฝากคำถามแล้ว' });
    });
    render(<AskBotForm action={action} />);
    await user.type(screen.getByLabelText(/คำถาม/, { selector: 'input' }), 'ชอบทรงไหน');
    await user.click(screen.getByRole('button', { name: 'ฝากคำถาม' }));
    expect(await screen.findByRole('status')).toHaveProperty('textContent', 'ฝากคำถามแล้ว');
    expect(seen[0]).toEqual({ question: 'ชอบทรงไหน' });
  });
});
