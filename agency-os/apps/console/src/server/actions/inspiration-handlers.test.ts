import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../api/client';
import { ApiProblem } from '../api/problem';
import {
  addedMessage,
  addInspiration,
  askInboxQuestion,
  createInboxKey,
  inspirationPath,
  requestInspirationReading,
  revokeInboxKey,
  setInspirationStatus,
  withdrawInboxQuestion,
} from './growth-handlers';
import { parseInboxKeyForm, parseInspirationForm } from './growth-inputs';

const T = '01938f3e-0000-7000-8000-000000000001';
const B = '01938f3e-0000-7000-8000-000000000002';
const X = '01938f3e-0000-7000-8000-000000000003';
const PAGE = `/t/${T}/brands/${B}/inspiration`;

const NONE = { added: [], duplicates: [], restored: [], rejected: [] };

function stubApi(add: () => Promise<unknown> = () => Promise.resolve(NONE)) {
  const growth = {
    addInspiration: vi.fn(add),
    setInspirationStatus: vi.fn(() => Promise.resolve(undefined)),
  };
  return { api: { growth } as unknown as ApiClient, growth };
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const BAD_REFERENCE = {
  state: { status: 'error', message: 'รหัสอ้างอิงไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่' },
};

describe('parseInspirationForm', () => {
  it('takes a paste with an https link, trims it, and turns an empty note into none', () => {
    const parsed = parseInspirationForm(
      form({ text: '  https://www.instagram.com/p/A/ \n', note: ' ' }),
    );
    expect(parsed).toMatchObject({
      success: true,
      data: { text: 'https://www.instagram.com/p/A/', note: undefined },
    });
  });

  it.each([
    [{ text: '', note: '' }, 'text'],
    [{ text: 'ไม่มีลิงก์เลย http://x.com', note: '' }, 'text'],
    [{ text: 'https://a.com', note: 'ก'.repeat(501) }, 'note'],
    [{ text: `https://a.com ${'x'.repeat(40_000)}`, note: '' }, 'text'],
  ])('refuses %j on the %s field', (fields, name) => {
    const parsed = parseInspirationForm(form(fields));
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual([name]);
  });
});

describe('addedMessage', () => {
  it('says what was added and what was left out, in words', () => {
    expect(addedMessage({ ...NONE, added: [1, 2] })).toBe('เพิ่มแล้ว 2 ลิงก์ เข้าคิวให้ Claude แล้ว');
    expect(
      addedMessage({
        added: [1],
        restored: [1],
        duplicates: [1, 2],
        rejected: [
          { reason: 'invalid' },
          { reason: 'personal_data' },
          { reason: 'too_many' },
          { reason: 'board_full' },
        ],
      }),
    ).toBe(
      'เพิ่มแล้ว 1 ลิงก์ เข้าคิวให้ Claude แล้ว · นำกลับมา 1 ลิงก์ · มีอยู่แล้ว 2 ลิงก์ · ลิงก์ใช้ไม่ได้ 1 · ' +
        'ไม่รับโน้ตที่มีข้อมูลส่วนตัว 1 ลิงก์ · เกินครั้งละ 30 ลิงก์ 1 (วางส่วนที่เหลือใหม่) · รอ Claude อ่านเต็มแล้ว 1',
    );
  });
});

describe('inspiration handlers', () => {
  it('builds the page path', () => {
    expect(inspirationPath(T, B)).toBe(PAGE);
  });

  it('adds the pasted links and shows the counts', async () => {
    const { api, growth } = stubApi(() => Promise.resolve({ ...NONE, added: [1, 2, 3] }));
    expect(
      await addInspiration(
        api,
        T,
        B,
        form({ text: 'https://a.com/1 https://a.com/2', note: 'สวย' }),
      ),
    ).toEqual({
      state: { status: 'success', message: 'เพิ่มแล้ว 3 ลิงก์ เข้าคิวให้ Claude แล้ว' },
      revalidate: PAGE,
    });
    expect(growth.addInspiration).toHaveBeenCalledWith(
      T,
      B,
      'https://a.com/1 https://a.com/2',
      'สวย',
    );
  });

  it('refuses a bad id or form before the API is called, and reports an API refusal', async () => {
    const { api, growth } = stubApi();
    expect(await addInspiration(api, 'x', B, form({ text: 'https://a.com' }))).toEqual(
      BAD_REFERENCE,
    );
    expect(await addInspiration(api, T, B, form({ text: 'hello' }))).toMatchObject({
      state: { status: 'error' },
    });
    expect(growth.addInspiration).not.toHaveBeenCalled();
    const failing = stubApi(() => Promise.reject(new ApiProblem(403, 'FORBIDDEN', 'req-1')));
    const outcome = await addInspiration(failing.api, T, B, form({ text: 'https://a.com' }));
    expect(outcome.state.status).toBe('error');
  });

  it('puts a link aside or brings it back, and refuses any other status', async () => {
    const { api, growth } = stubApi();
    expect(await setInspirationStatus(api, T, B, X, 'dismissed')).toEqual({
      state: { status: 'success', message: 'ซ่อนลิงก์นี้แล้ว' },
      revalidate: PAGE,
    });
    expect(await setInspirationStatus(api, T, B, X, 'new')).toMatchObject({
      state: { message: 'นำลิงก์กลับมาแล้ว' },
    });
    expect(growth.setInspirationStatus).toHaveBeenLastCalledWith(T, B, X, 'new');
    expect(await setInspirationStatus(api, T, B, X, 'learned')).toEqual(BAD_REFERENCE);
    expect(await setInspirationStatus(api, T, B, 'nope', 'new')).toEqual(BAD_REFERENCE);
  });
});

describe('requestInspirationReading', () => {
  it('asks Claude to learn from the links that wait, and refuses a bad id', async () => {
    const growth = { requestInspirationReading: vi.fn(() => Promise.resolve(undefined)) };
    const api = { growth } as unknown as ApiClient;
    expect(await requestInspirationReading(api, T, B)).toEqual({
      state: { status: 'success', message: 'เข้าคิวให้ Claude แล้ว' },
      revalidate: PAGE,
    });
    expect(growth.requestInspirationReading).toHaveBeenCalledWith(T, B);
    expect(await requestInspirationReading(api, 'nope', B)).toEqual(BAD_REFERENCE);
  });
});

describe('inbox keys', () => {
  const MADE = { key: { id: X, label: 'Grok Bot ของแกม' }, secret: `ik_${'A'.repeat(43)}` };

  function keyApi(create: () => Promise<unknown> = () => Promise.resolve(MADE)) {
    const growth = {
      createInspirationKey: vi.fn(create),
      revokeInspirationKey: vi.fn(() => Promise.resolve(undefined)),
    };
    return { api: { growth } as unknown as ApiClient, growth };
  }

  it('names a key, with a default when the box is empty, and refuses a long name', () => {
    expect(parseInboxKeyForm(form({ label: ' Grok Bot ของแกม ' }))).toMatchObject({
      success: true,
      data: { label: 'Grok Bot ของแกม' },
    });
    expect(parseInboxKeyForm(form({ label: '' }))).toMatchObject({
      success: true,
      data: { label: 'Grok Bot' },
    });
    expect(parseInboxKeyForm(form({ label: 'ก'.repeat(61) })).success).toBe(false);
  });

  it('makes a key and hands its secret back in the state, only this once', async () => {
    const { api, growth } = keyApi();
    const outcome = await createInboxKey(api, T, B, form({ label: 'Grok Bot ของแกม' }));
    expect(outcome).toEqual({
      state: {
        status: 'made',
        message: 'สร้างกุญแจ "Grok Bot ของแกม" แล้ว',
        label: 'Grok Bot ของแกม',
        secret: MADE.secret,
      },
      revalidate: PAGE,
    });
    expect(growth.createInspirationKey).toHaveBeenCalledWith(T, B, {
      label: 'Grok Bot ของแกม',
      answersQuestions: false,
    });
    await createInboxKey(api, T, B, form({ label: 'a', answersQuestions: 'on' }));
    expect(growth.createInspirationKey).toHaveBeenLastCalledWith(T, B, {
      label: 'a',
      answersQuestions: true,
    });
  });

  it('refuses a bad id or name before the API is called, and reports an API refusal', async () => {
    const { api, growth } = keyApi();
    expect(await createInboxKey(api, 'x', B, form({ label: 'a' }))).toEqual(BAD_REFERENCE);
    const longName = await createInboxKey(api, T, B, form({ label: 'ก'.repeat(61) }));
    expect(longName.state.status).toBe('error');
    expect(longName.state).toHaveProperty('fieldErrors.label');
    expect(growth.createInspirationKey).not.toHaveBeenCalled();
    const failing = keyApi(() =>
      Promise.reject(new ApiProblem(409, 'CONFLICT', 'req-1', 'too_many_keys')),
    );
    const refused = await createInboxKey(failing.api, T, B, form({ label: 'a' }));
    expect(refused.state.status).toBe('error');
    expect(JSON.stringify(refused)).not.toContain('ik_');
  });

  it('revokes a key, and refuses a bad id', async () => {
    const { api, growth } = keyApi();
    expect(await revokeInboxKey(api, T, B, X)).toEqual({
      state: { status: 'success', message: 'เพิกถอนกุญแจแล้ว ใช้ส่งลิงก์ไม่ได้อีก' },
      revalidate: PAGE,
    });
    expect(growth.revokeInspirationKey).toHaveBeenCalledWith(T, B, X);
    expect(await revokeInboxKey(api, T, B, 'nope')).toEqual(BAD_REFERENCE);
  });
});

describe('questions for the client’s bot', () => {
  const questionApi = () => {
    const growth = {
      askInboxQuestion: vi.fn(() => Promise.resolve(undefined)),
      withdrawInboxQuestion: vi.fn(() => Promise.resolve(undefined)),
    };
    return { api: { growth } as unknown as ApiClient, growth };
  };

  it('leaves a trimmed question, and refuses a blank or long one before the API', async () => {
    const { api, growth } = questionApi();
    for (const question of [' ', 'ก'.repeat(501)]) {
      const refused = await askInboxQuestion(api, T, B, form({ question }));
      expect(refused.state).toHaveProperty('fieldErrors.question');
    }
    expect(await askInboxQuestion(api, 'x', B, form({ question: 'a' }))).toEqual(BAD_REFERENCE);
    expect(growth.askInboxQuestion).not.toHaveBeenCalled();
    expect(await askInboxQuestion(api, T, B, form({ question: ' ชอบทรงไหน ' }))).toEqual({
      state: { status: 'success', message: 'ฝากคำถามแล้ว บอตจะเห็นเมื่อเข้ามาเช็ก' },
      revalidate: PAGE,
    });
    expect(growth.askInboxQuestion).toHaveBeenCalledWith(T, B, 'ชอบทรงไหน');
  });

  it('takes a question back, and refuses a bad id', async () => {
    const { api, growth } = questionApi();
    expect(await withdrawInboxQuestion(api, T, B, X)).toMatchObject({
      state: { status: 'success', message: 'ถอนคำถามแล้ว' },
      revalidate: PAGE,
    });
    expect(growth.withdrawInboxQuestion).toHaveBeenCalledWith(T, B, X);
    expect(await withdrawInboxQuestion(api, T, B, 'nope')).toEqual(BAD_REFERENCE);
  });
});
