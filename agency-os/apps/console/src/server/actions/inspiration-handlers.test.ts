import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../api/client';
import { ApiProblem } from '../api/problem';
import {
  addedMessage,
  addInspiration,
  inspirationPath,
  setInspirationStatus,
} from './growth-handlers';
import { parseInspirationForm } from './growth-inputs';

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
    expect(addedMessage({ ...NONE, added: [1, 2] })).toBe('เพิ่มแล้ว 2 ลิงก์ Claude จะเปิดอ่านให้');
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
      'เพิ่มแล้ว 1 ลิงก์ Claude จะเปิดอ่านให้ · นำกลับมา 1 ลิงก์ · มีอยู่แล้ว 2 ลิงก์ · ลิงก์ใช้ไม่ได้ 1 · ' +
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
      state: { status: 'success', message: 'เพิ่มแล้ว 3 ลิงก์ Claude จะเปิดอ่านให้' },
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
