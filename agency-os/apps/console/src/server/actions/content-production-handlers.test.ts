import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../api/client';
import { ApiProblem } from '../api/problem';
import {
  askForIdeas,
  cancelIdeas,
  cancelPiece,
  connectHelper,
  disconnectHelper,
  keepTemplate,
  orderIdeas,
  orderPiece,
  orderTemplateTrial,
  trialTitle,
} from './content-production-handlers';
import { DEFAULT_HELPER_NAME } from './content-inputs';
import { UNREACHABLE } from './form-state';

const T = '01938f3e-0000-7000-8000-000000000001';
const B = '01938f3e-0000-7000-8000-000000000002';
const I = '01938f3e-0000-7000-8000-000000000003';
const J = '01938f3e-0000-7000-8000-000000000004';
const CONTENT = `/t/${T}/brands/${B}/content`;

function stub(answer: () => Promise<void> = () => Promise.resolve()) {
  const contentProduction = {
    askForIdeas: vi.fn(answer),
    cancelIdeas: vi.fn(answer),
    orderIdeas: vi.fn(answer),
    order: vi.fn(answer),
    cancel: vi.fn(answer),
    keepAsTemplate: vi.fn(answer),
  };
  const createContent = vi.fn(() => Promise.resolve({ id: I }));
  return {
    api: { contentProduction, createContent } as unknown as ApiClient,
    ...contentProduction,
    createContent,
  };
}
const refuse = () => Promise.reject(new ApiProblem(409, 'CONFLICT', 'req-9'));
const picks = (...ids: string[]) => {
  const form = new FormData();
  for (const one of ids) form.append('ideaIds', one);
  return form;
};

describe('asking for ideas', () => {
  it('asks and takes it back, and shows the page again', async () => {
    const { api, ...calls } = stub();
    expect(await askForIdeas(api, T, B)).toMatchObject({
      state: { status: 'success' },
      revalidate: `${CONTENT}/new`,
    });
    expect(calls.askForIdeas).toHaveBeenCalledWith(T, B);
    expect((await cancelIdeas(api, T, B)).revalidate).toBe(`${CONTENT}/new`);
    expect(calls.cancelIdeas).toHaveBeenCalledWith(T, B);
  });
});

describe('orderIdeas', () => {
  it('orders every picked idea and opens the work under way', async () => {
    const { api, ...calls } = stub();
    expect(await orderIdeas(api, T, B, picks(I, J))).toMatchObject({
      state: { status: 'success' },
      redirectTo: `${CONTENT}?stage=making`,
    });
    expect(calls.orderIdeas).toHaveBeenCalledWith(T, B, [I, J], undefined, undefined);
  });

  it('passes the style on, and refuses one it does not know', async () => {
    const { api, ...calls } = stub();
    const styled = (style: string) => {
      const form = picks(I);
      form.set('style', style);
      return form;
    };
    expect((await orderIdeas(api, T, B, styled('cutout-poster'))).state.status).toBe('success');
    expect(calls.orderIdeas).toHaveBeenCalledWith(T, B, [I], 'cutout-poster', undefined);
    for (const style of ['doodle-room', 'film-strip']) {
      expect((await orderIdeas(api, T, B, styled(style))).state.status).toBe('success');
      expect(calls.orderIdeas).toHaveBeenLastCalledWith(T, B, [I], style, undefined);
    }
    calls.orderIdeas.mockClear();
    for (const style of ['vintage', 'cut', 'Doodle-Room', '']) {
      expect((await orderIdeas(api, T, B, styled(style))).state).toEqual({
        status: 'error',
        message: 'เลือกสไตล์จากรายการ',
      });
    }
    expect(calls.orderIdeas).not.toHaveBeenCalled();
  });

  it('passes on whether the pieces start from a template or new, and refuses anything else', async () => {
    const { api, ...calls } = stub();
    const based = (basis: string) => {
      const form = picks(I);
      form.set('style', 'cutout-poster');
      form.set('basis', basis);
      return form;
    };
    for (const basis of ['template', 'new']) {
      expect((await orderIdeas(api, T, B, based(basis))).state.status).toBe('success');
      expect(calls.orderIdeas).toHaveBeenLastCalledWith(T, B, [I], 'cutout-poster', basis);
    }
    calls.orderIdeas.mockClear();
    for (const basis of ['scratch', 'Template', '']) {
      expect((await orderIdeas(api, T, B, based(basis))).state).toEqual({
        status: 'error',
        message: 'เลือกว่าจะเริ่มจากแม่แบบหรือสร้างใหม่',
      });
    }
    expect(calls.orderIdeas).not.toHaveBeenCalled();
  });

  it('wants at least one, and only real ids', async () => {
    const { api, ...calls } = stub();
    for (const form of [picks(), picks('x'), picks(...Array<string>(49).fill(I))]) {
      expect((await orderIdeas(api, T, B, form)).state.status).toBe('error');
    }
    expect(calls.orderIdeas).not.toHaveBeenCalled();
  });

  it('stays on the page when the API refuses', async () => {
    const outcome = await orderIdeas(stub(refuse).api, T, B, picks(I));
    expect(outcome.state.status).toBe('error');
    expect(outcome.redirectTo).toBeUndefined();
  });
});

describe('one piece', () => {
  it('is ordered and taken back on its own page', async () => {
    const { api, ...calls } = stub();
    expect(await orderPiece(api, T, B, I)).toMatchObject({
      state: { status: 'success' },
      revalidate: `${CONTENT}/${I}`,
    });
    expect(calls.order).toHaveBeenCalledWith(T, B, I, undefined, undefined);
    expect((await cancelPiece(api, T, B, I)).state.status).toBe('success');
    expect(calls.cancel).toHaveBeenCalledWith(T, B, I);
    expect((await orderPiece(stub(refuse).api, T, B, I)).state.status).toBe('error');
  });
});

describe('ordering a piece with words for Claude (ADR 0073)', () => {
  const said = (instruction: string) => {
    const form = new FormData();
    form.set('instruction', instruction);
    return form;
  };

  it('sends the words trimmed, and nothing when the box was left empty or blank', async () => {
    const { api, ...calls } = stub();
    await orderPiece(api, T, B, I, said('  ลองหาจาก Pixabay ด้วย  '));
    expect(calls.order).toHaveBeenLastCalledWith(T, B, I, undefined, 'ลองหาจาก Pixabay ด้วย');
    await orderPiece(api, T, B, I, said(''));
    expect(calls.order).toHaveBeenLastCalledWith(T, B, I, undefined, undefined);
    await orderPiece(api, T, B, I, said('   '));
    expect(calls.order).toHaveBeenLastCalledWith(T, B, I, undefined, undefined);
  });

  it('keeps the limit of the API: 600 characters, Thai counted by character', async () => {
    const { api, ...calls } = stub();
    expect((await orderPiece(api, T, B, I, said('ก'.repeat(600)))).state.status).toBe('success');
    calls.order.mockClear();
    const refused = await orderPiece(api, T, B, I, said('ก'.repeat(601)));
    expect(refused.state).toMatchObject({
      status: 'error',
      fieldErrors: { instruction: expect.stringContaining('600') as string },
    });
    expect(refused.revalidate).toBeUndefined();
    expect(calls.order).not.toHaveBeenCalled();
  });

  it('still refuses a bad reference before looking at the words', async () => {
    const { api, ...calls } = stub();
    expect((await orderPiece(api, T, B, 'x', said('ลอง'))).state.status).toBe('error');
    expect(calls.order).not.toHaveBeenCalled();
  });
});

const formOf = (fields: Readonly<Record<string, string>>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
};

describe('a new template (ADR 0068)', () => {
  const keep = { itemId: I, title: '  ถาม-ตอบราคา ', use: 'ลูกค้าถามราคา', group: 'care' };

  it('keeps an approved piece, trimmed, and goes back to the templates', async () => {
    const { api, ...calls } = stub();
    expect(await keepTemplate(api, T, B, formOf(keep))).toEqual({
      state: { status: 'success', message: 'ส่งให้ Claude เตรียมแม่แบบแล้ว' },
      redirectTo: `${CONTENT}/templates`,
    });
    expect(calls.keepAsTemplate).toHaveBeenCalledWith(T, B, I, {
      title: 'ถาม-ตอบราคา',
      use: 'ลูกค้าถามราคา',
      group: 'care',
    });
  });

  it('says what is missing, on its field, before calling the API', async () => {
    const { api, ...calls } = stub();
    const { state } = await keepTemplate(
      api,
      T,
      B,
      formOf({ itemId: 'x', title: ' ', use: 'u'.repeat(301), group: 'other' }),
    );
    expect(state).toMatchObject({
      status: 'error',
      fieldErrors: {
        itemId: 'เลือกชิ้นต้นแบบหนึ่งชิ้น',
        title: 'ตั้งชื่อแม่แบบ',
        use: 'ยาวเกิน 300 ตัวอักษร',
        group: 'เลือกกลุ่ม',
      },
    });
    expect(calls.keepAsTemplate).not.toHaveBeenCalled();
  });

  it('stays on the page with the API refusal', async () => {
    const outcome = await keepTemplate(stub(refuse).api, T, B, formOf(keep));
    expect(outcome.state.status).toBe('error');
    expect(outcome.redirectTo).toBeUndefined();
  });

  it('orders a trial piece made new in the style, then opens it', async () => {
    const { api, ...calls } = stub();
    const trial = { style: 'film-strip', title: 'ก่อน-หลัง', story: ' หน้าแรกเล็บเก่า ' };
    expect(await orderTemplateTrial(api, T, B, formOf(trial))).toEqual({
      state: { status: 'success', message: 'ส่งให้ Claude ทำชิ้นทดลองแล้ว' },
      redirectTo: `${CONTENT}/${I}`,
    });
    expect(calls.createContent).toHaveBeenCalledWith(
      T,
      B,
      expect.objectContaining({
        status: 'idea',
        format: 'media_set',
        channel: 'multi',
        title: trialTitle('ก่อน-หลัง'),
        mediaNotes: 'หน้าแรกเล็บเก่า',
      }),
    );
    expect(calls.order).toHaveBeenCalledWith(T, B, I, { style: 'film-strip', basis: 'new' });
  });

  it('refuses a trial without a story or in an unknown style', async () => {
    const { api, ...calls } = stub();
    const { state } = await orderTemplateTrial(
      api,
      T,
      B,
      formOf({ style: 'neon', title: 't', story: '' }),
    );
    expect(state).toMatchObject({
      fieldErrors: { style: 'เลือกสไตล์จากรายการ', story: 'เล่าว่าเรื่องเดินยังไง' },
    });
    expect(calls.createContent).not.toHaveBeenCalled();
  });

  it('opens the piece when only the order was refused, so it is never made twice', async () => {
    const trial = formOf({ style: 'film-strip', title: 't', story: 's' });
    const refused = await orderTemplateTrial(stub(refuse).api, T, B, trial);
    // The piece exists; its own page offers to order it again.
    expect(refused).toMatchObject({ state: { status: 'error' }, redirectTo: `${CONTENT}/${I}` });
    const { api, ...calls } = stub();
    calls.createContent.mockRejectedValueOnce(new ApiProblem(403, 'FORBIDDEN', 'req-1'));
    const unmade = await orderTemplateTrial(api, T, B, trial);
    expect(unmade.state.status).toBe('error');
    expect(unmade.redirectTo).toBeUndefined();
    expect(calls.order).not.toHaveBeenCalled();
  });
});

it('refuses forged ids before calling the API', async () => {
  const { api, ...calls } = stub();
  const outcomes = await Promise.all([
    askForIdeas(api, 'x', B),
    cancelIdeas(api, T, 'x'),
    orderIdeas(api, 'x', B, picks(I)),
    orderPiece(api, T, B, 'x'),
    cancelPiece(api, T, B, undefined),
    keepTemplate(api, 'x', B, formOf({})),
    orderTemplateTrial(api, T, 'x', formOf({})),
  ]);
  for (const { state } of outcomes) expect(state.status).toBe('error');
  for (const call of Object.values(calls)) expect(call).not.toHaveBeenCalled();
});

describe('connecting the computer that starts Claude', () => {
  const SETTINGS = `/t/${T}/brands/${B}/settings`;
  const named = (name?: string) => {
    const form = new FormData();
    if (name !== undefined) form.set('name', name);
    return form;
  };
  const helperApi = (connect: () => Promise<unknown>, disconnect = () => Promise.resolve()) => {
    const contentProduction = {
      connectHelper: vi.fn(connect),
      disconnectHelper: vi.fn(disconnect),
    };
    return { api: { contentProduction } as unknown as ApiClient, ...contentProduction };
  };
  const key = 'k'.repeat(43);

  it('hands the key back once, and names a computer nobody named', async () => {
    const { api, connectHelper: connect } = helperApi(() =>
      Promise.resolve({ id: J, name: 'Mac ที่ออฟฟิศ', token: key }),
    );
    expect(await connectHelper(api, T, B, named('  Mac ที่ออฟฟิศ '))).toEqual({
      state: {
        status: 'connected',
        message: 'เชื่อม "Mac ที่ออฟฟิศ" แล้ว',
        name: 'Mac ที่ออฟฟิศ',
        token: key,
      },
      revalidate: SETTINGS,
    });
    expect(connect).toHaveBeenLastCalledWith(T, 'Mac ที่ออฟฟิศ');
    await connectHelper(api, T, B, named());
    expect(connect).toHaveBeenLastCalledWith(T, DEFAULT_HELPER_NAME);
  });

  it('refuses a name that is too long or on two lines, and a stale page', async () => {
    const { api, connectHelper: connect } = helperApi(() => Promise.resolve({}));
    for (const name of ['x'.repeat(81), 'Mac\nMini']) {
      expect((await connectHelper(api, T, B, named(name))).state).toMatchObject({
        status: 'error',
        fieldErrors: { name: expect.any(String) as string },
      });
    }
    expect((await connectHelper(api, 'x', B, named('Mac'))).state.status).toBe('error');
    expect(connect).not.toHaveBeenCalled();
  });

  it('says plainly when ten are connected, or what else went wrong', async () => {
    const full = helperApi(() =>
      Promise.reject(new ApiProblem(409, 'CONFLICT', 'req-1', 'too_many_helpers')),
    );
    expect((await connectHelper(full.api, T, B, named('Mac'))).state).toEqual({
      status: 'error',
      message: 'เชื่อมได้สูงสุด 10 เครื่อง เลิกเชื่อมเครื่องที่ไม่ใช้ก่อน',
    });
    const refused = helperApi(() => Promise.reject(new ApiProblem(403, 'FORBIDDEN', 'req-2')));
    expect((await connectHelper(refused.api, T, B, named('Mac'))).state).toEqual({
      status: 'error',
      message: 'คุณไม่มีสิทธิ์ทำรายการนี้ (รหัสอ้างอิง req-2)',
    });
    const down = helperApi(() => Promise.reject(new Error('socket hang up')));
    expect((await connectHelper(down.api, T, B, named('Mac'))).state).toEqual({
      status: 'error',
      message: UNREACHABLE,
    });
  });

  it('disconnects a computer and shows the settings again', async () => {
    const { api, disconnectHelper: disconnect } = helperApi(() => Promise.resolve({}));
    expect(await disconnectHelper(api, T, B, J)).toEqual({
      state: { status: 'success', message: 'เลิกเชื่อมแล้ว' },
      revalidate: SETTINGS,
    });
    expect(disconnect).toHaveBeenCalledWith(T, J);
    expect((await disconnectHelper(api, T, B, 'nope')).state.status).toBe('error');
  });
});
