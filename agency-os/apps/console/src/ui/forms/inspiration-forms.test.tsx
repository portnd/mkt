// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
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
  InboxKeyMade,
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

  const MADE = {
    status: 'made',
    message: 'สร้างกุญแจ "Grok Bot" แล้ว',
    label: 'Grok Bot',
    secret: SECRET,
  } as const satisfies InboxKeyState;

  it('shows the steps with what to copy at the step that needs it', async () => {
    const user = userEvent.setup();
    render(<InboxKeyMade state={MADE} onDone={vi.fn()} />);
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'กุญแจใหม่' }));
    expect(screen.getByText(/เห็นได้ครั้งเดียว/)).toBeTruthy();
    expect(document.querySelector('pre')?.textContent).toContain(`Bearer ${SECRET}`);
    // The names Grok Bot shows in Thai and in English, so the steps match either screen.
    for (const name of [/เพิ่มตัวเชื่อมต่อแบบกำหนดเอง.*Add a custom connector/, /เพิ่มปลั๊กอิน.*Add plugin/]) {
      expect(screen.getByText(name)).toBeTruthy();
    }
    const [, , url, key] = screen.getAllByRole('listitem');
    if (url === undefined || key === undefined) throw new Error('a step is missing');
    await user.click(within(url).getByRole('button', { name: 'คัดลอก URL' }));
    expect(await navigator.clipboard.readText()).toBe(CONNECTOR_URL);
    await user.click(within(key).getByRole('button', { name: 'คัดลอกกุญแจ' }));
    expect(await navigator.clipboard.readText()).toBe(`Bearer ${SECRET}`);
  });

  it('puts the key in place of the form, and the form back once the person is done', async () => {
    const user = userEvent.setup();
    const seen: Record<string, FormDataEntryValue>[] = [];
    const action = vi.fn((_previous: InboxKeyState, form: FormData) => {
      seen.push(Object.fromEntries(form.entries()));
      return Promise.resolve<InboxKeyState>({ ...MADE });
    });
    render(<CreateInboxKeyForm action={action} />);
    const make = async (): Promise<void> => {
      await user.click(screen.getByRole('button', { name: 'สร้างกุญแจ' }));
      expect(await screen.findByRole('region', { name: 'กุญแจใหม่' })).toBeTruthy();
    };
    await user.type(screen.getByLabelText(/ชื่อกุญแจ/), 'Grok Bot ของแกม');
    await user.click(screen.getByRole('checkbox', { name: /รับคำถาม/ }));
    await make();
    expect(seen[0]).toEqual({ label: 'Grok Bot ของแกม', answersQuestions: 'on' });
    // Nothing of the form stays: an emptied box beside a new key reads as a setting that was lost.
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'วางกุญแจแล้ว ปิดส่วนนี้' }));
    expect(screen.queryByRole('region', { name: 'กุญแจใหม่' })).toBeNull();
    expect(document.body.textContent).not.toContain(SECRET);
    expect(screen.getByLabelText(/ชื่อกุญแจ/)).toHaveProperty('value', '');
    await make();
    expect(seen[1]).toEqual({ label: '' });
  });

  it('keeps the form and says why when a key could not be made', async () => {
    const user = userEvent.setup();
    const action = vi.fn(() =>
      Promise.resolve<InboxKeyState>({ status: 'error', message: 'มีกุญแจมากเกินไป' }),
    );
    render(<CreateInboxKeyForm action={action} />);
    await user.click(screen.getByRole('button', { name: 'สร้างกุญแจ' }));
    expect(await screen.findByText('มีกุญแจมากเกินไป')).toBeTruthy();
    expect(screen.getByRole('form', { name: 'สร้างกุญแจส่งลิงก์' })).toBeTruthy();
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
