import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../api/client';
import { ApiProblem } from '../api/problem';
import {
  checkContentGuardrails,
  contentPath,
  createContentItem,
  moveContentItem,
  publishContentItem,
  recordContentMetrics,
  reviewContentItem,
  scheduleContentItem,
  updateContentItem,
} from './content-handlers';

const T = '01938f3e-0000-7000-8000-000000000001';
const B = '01938f3e-0000-7000-8000-000000000002';
const I = '01938f3e-0000-7000-8000-000000000003';
const CONTENT = `/t/${T}/brands/${B}/content`;
const ITEM_PAGE = `${CONTENT}/${I}`;

function stubApi(overrides: Partial<Record<keyof ApiClient, unknown>> = {}): ApiClient {
  const ok = () => Promise.resolve(undefined);
  return {
    createContent: vi.fn(() => Promise.resolve({ id: I })),
    updateContent: vi.fn(ok),
    checkContent: vi.fn(ok),
    moveContent: vi.fn(ok),
    reviewContent: vi.fn(ok),
    passContentToClient: vi.fn(ok),
    scheduleContent: vi.fn(ok),
    publishContent: vi.fn(ok),
    recordContentMetrics: vi.fn(ok),
    ...overrides,
  } as unknown as ApiClient;
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const FIELDS = {
  format: 'caption',
  channel: 'instagram',
  audience: 'b2c',
  language: 'th',
  title: 'Sound bath',
  body: 'ผ่อนคลาย',
  hashtags: '#soundbath',
  mediaNotes: '',
  mediaLinks: '',
  plannedAt: '',
};

const conflict = () => Promise.reject(new ApiProblem(409, 'CONFLICT', 'req-9'));

describe('createContentItem', () => {
  it('saves a draft when there are words and opens its page', async () => {
    const api = stubApi();
    const outcome = await createContentItem(api, T, B, form(FIELDS));
    expect(api.createContent).toHaveBeenCalledWith(T, B, {
      status: 'draft',
      format: 'caption',
      channel: 'instagram',
      audience: 'b2c',
      language: 'th',
      title: 'Sound bath',
      body: 'ผ่อนคลาย',
      hashtags: ['soundbath'],
      mediaLinks: [],
      trendSignalIds: [],
    });
    expect(outcome).toEqual({
      state: { status: 'success', message: 'บันทึกฉบับร่างแล้ว' },
      redirectTo: ITEM_PAGE,
    });
  });

  it('saves an idea when the body is empty, with the notes and the plan', async () => {
    const api = stubApi();
    const outcome = await createContentItem(
      api,
      T,
      B,
      form({ ...FIELDS, body: '', mediaNotes: 'คลิป', plannedAt: '2026-12-06T19:00' }),
    );
    expect(api.createContent).toHaveBeenCalledWith(
      T,
      B,
      expect.objectContaining({
        status: 'idea',
        mediaNotes: 'คลิป',
        plannedAt: '2026-12-06T19:00:00+07:00',
      }),
    );
    expect(outcome.state).toEqual({ status: 'success', message: 'บันทึกไอเดียแล้ว' });
  });

  it('stays on the form when the API refuses, and never calls it for a bad form', async () => {
    const refused = await createContentItem(
      stubApi({ createContent: vi.fn(conflict) }),
      T,
      B,
      form(FIELDS),
    );
    expect(refused).toEqual({
      state: { status: 'error', message: expect.stringContaining('req-9') as string },
    });
    const api = stubApi();
    const invalid = await createContentItem(api, T, B, form({ ...FIELDS, title: '' }));
    expect(invalid.state).toMatchObject({ fieldErrors: { title: 'กรุณากรอกหัวข้อ' } });
    expect(api.createContent).not.toHaveBeenCalled();
  });
});

describe('the creator brief (ADR 0040)', () => {
  const TREND = '01938f3e-0000-7000-8000-0000000000f1';
  const BRIEF = {
    goal: 'booking_request',
    hook: 'ปีนี้เหนื่อยไหม?',
    hookType: 'question',
    trendSignalIds: TREND,
    variantGroup: 'NY-Hook',
    variantLabel: 'A',
  };

  it('sends the brief on create and leaves blank boxes out', async () => {
    const api = stubApi();
    await createContentItem(api, T, B, form({ ...FIELDS, ...BRIEF }));
    expect(api.createContent).toHaveBeenCalledWith(
      T,
      B,
      expect.objectContaining({
        goal: 'booking_request',
        hook: 'ปีนี้เหนื่อยไหม?',
        hookType: 'question',
        trendSignalIds: [TREND],
        variantGroup: 'ny-hook',
        variantLabel: 'a',
      }),
    );
    await createContentItem(api, T, B, form({ ...FIELDS, goal: '', hook: '' }));
    const last = vi.mocked(api.createContent).mock.lastCall?.[2];
    expect(last).not.toHaveProperty('goal');
    expect(last).not.toHaveProperty('hook');
  });

  it('clears emptied brief boxes on update', async () => {
    const api = stubApi();
    await updateContentItem(api, T, B, I, form({ ...FIELDS, goal: '', variantGroup: '' }));
    expect(api.updateContent).toHaveBeenCalledWith(
      T,
      B,
      I,
      expect.objectContaining({
        goal: null,
        hook: null,
        hookType: null,
        variantGroup: null,
        variantLabel: null,
        trendSignalIds: [],
      }),
    );
  });
});

describe('item handlers', () => {
  it('updates with null clearing the emptied notes and plan', async () => {
    const api = stubApi();
    const outcome = await updateContentItem(api, T, B, I, form(FIELDS));
    expect(api.updateContent).toHaveBeenCalledWith(
      T,
      B,
      I,
      expect.objectContaining({ mediaNotes: null, plannedAt: null, hashtags: ['soundbath'] }),
    );
    expect(outcome).toMatchObject({ state: { status: 'success' }, revalidate: ITEM_PAGE });
    await updateContentItem(api, T, B, I, form({ ...FIELDS, mediaNotes: 'คลิป' }));
    expect(api.updateContent).toHaveBeenLastCalledWith(
      T,
      B,
      I,
      expect.objectContaining({ mediaNotes: 'คลิป' }),
    );
    const invalid = await updateContentItem(api, T, B, I, form({ ...FIELDS, format: 'x' }));
    expect(invalid.state.status).toBe('error');
  });

  it('checks the guardrails and refreshes the item page', async () => {
    const api = stubApi();
    expect(await checkContentGuardrails(api, T, B, I)).toEqual({
      state: { status: 'success', message: 'ตรวจคำต้องห้ามแล้ว ดูผลด้านล่าง' },
      revalidate: ITEM_PAGE,
    });
    expect(api.checkContent).toHaveBeenCalledWith(T, B, I);
  });

  it.each([
    ['draft', 'เริ่มเขียนฉบับร่างแล้ว'],
    ['submit', 'ส่งตรวจแล้ว ทีมเราตรวจก่อน แล้วค่อยส่งให้ลูกค้า'],
    ['unschedule', 'ยกเลิกการตั้งเวลาแล้ว'],
    ['archive', 'เก็บเข้าคลังแล้ว'],
    ['revise', 'นำกลับมาแก้ไขแล้ว ต้องส่งตรวจใหม่ก่อนเผยแพร่'],
  ])('moves the item with %s', async (action, message) => {
    const api = stubApi();
    expect(await moveContentItem(api, T, B, I, action)).toEqual({
      state: { status: 'success', message },
      revalidate: ITEM_PAGE,
    });
    expect(api.moveContent).toHaveBeenCalledWith(T, B, I, action);
  });

  it('says what the files still need when the post cannot go to review', async () => {
    const refusedFor = async (reason: string) => {
      const refusal = new ApiProblem(409, 'CONFLICT', undefined, reason);
      const api = stubApi({ moveContent: vi.fn(() => Promise.reject(refusal)) });
      return (await moveContentItem(api, T, B, I, 'submit')).state;
    };
    for (const [reason, words] of [
      ['set_needs_files', 'ชุดนี้ยังไม่มีไฟล์'],
      ['no_approved_profile', 'ยังไม่มีโปรไฟล์ที่อนุมัติ'],
    ] as const) {
      expect(await refusedFor(reason)).toMatchObject({
        status: 'error',
        message: expect.stringContaining(words) as string,
      });
    }
  });

  it('approves or sends back with the comment', async () => {
    const api = stubApi();
    expect(
      (await reviewContentItem(api, T, B, I, form({ decision: 'approve', comment: '' }))).state,
    ).toEqual({ status: 'success', message: 'อนุมัติแล้ว ไฟล์อยู่ในไฟล์พร้อมใช้' });
    expect(
      (await reviewContentItem(api, T, B, I, form({ decision: 'request_changes', comment: 'แก้' })))
        .state,
    ).toEqual({ status: 'success', message: 'ส่งกลับไปแก้แล้ว' });
    expect(api.reviewContent).toHaveBeenNthCalledWith(1, T, B, I, 'approve', undefined, false);
    expect(api.reviewContent).toHaveBeenNthCalledWith(2, T, B, I, 'request_changes', 'แก้', false);
    const invalid = await reviewContentItem(
      api,
      T,
      B,
      I,
      form({ decision: 'request_changes', comment: '' }),
    );
    expect(invalid.state).toMatchObject({ fieldErrors: { comment: 'กรุณาบอกว่าต้องแก้ไขอะไร' } });
  });

  describe('after deciding, on to the next piece', () => {
    const next = '01a28cd1-0000-7000-8000-000000000009';

    it.each(['pass_to_client', 'approve', 'request_changes'] as const)(
      'goes to the next piece at the step after %s',
      async (decision) => {
        const api = stubApi();
        const outcome = await reviewContentItem(
          api,
          T,
          B,
          I,
          form({ decision, comment: 'แก้', next, soundHeard: 'yes' }),
        );
        expect(outcome.redirectTo).toBe(`${CONTENT}/${next}?decided=${decision}`);
        expect(outcome.revalidate).toBe(ITEM_PAGE);
      },
    );

    it('goes to the list, saying nothing is left, when there is no next piece', async () => {
      const outcome = await reviewContentItem(
        stubApi(),
        T,
        B,
        I,
        form({ decision: 'approve', comment: '' }),
      );
      expect(outcome.redirectTo).toBe(`${CONTENT}?decided=approve&last=1`);
    });

    it('only goes to an id, never to an address someone sent', async () => {
      const outcome = await reviewContentItem(
        stubApi(),
        T,
        B,
        I,
        form({ decision: 'approve', comment: '', next: 'https://evil.example/x' }),
      );
      expect(outcome.redirectTo).toBe(`${CONTENT}?decided=approve&last=1`);
    });

    it('stays on the piece when the decision did not go through', async () => {
      const refusal = new ApiProblem(409, 'CONFLICT', undefined, 'sound_not_heard');
      const outcome = await reviewContentItem(
        stubApi({ passContentToClient: vi.fn(() => Promise.reject(refusal)) }),
        T,
        B,
        I,
        form({ decision: 'pass_to_client', next }),
      );
      expect(outcome.state.status).toBe('error');
      expect(outcome.redirectTo).toBeUndefined();
      expect(outcome.revalidate).toBe(ITEM_PAGE);
    });
  });

  it('passes a piece to the client, and says when the clip was not heard yet', async () => {
    const api = stubApi();
    const heard = form({ decision: 'pass_to_client', comment: '', soundHeard: 'yes' });
    const outcome = await reviewContentItem(api, T, B, I, heard);
    expect(outcome).toMatchObject({ state: { status: 'success' }, revalidate: ITEM_PAGE });
    expect(api.passContentToClient).toHaveBeenCalledWith(T, B, I, true);
    expect(api.reviewContent).not.toHaveBeenCalled();

    const refusal = new ApiProblem(409, 'CONFLICT', undefined, 'sound_not_heard');
    const refused = await reviewContentItem(
      stubApi({ passContentToClient: vi.fn(() => Promise.reject(refusal)) }),
      T,
      B,
      I,
      form({ decision: 'pass_to_client' }),
    );
    expect(refused.state).toMatchObject({
      status: 'error',
      message: expect.stringContaining('ฟังเสียง') as string,
    });
  });

  it('schedules, publishes and records results', async () => {
    const api = stubApi();
    await scheduleContentItem(api, T, B, I, form({ plannedAt: '2026-12-06T19:00' }));
    expect(api.scheduleContent).toHaveBeenCalledWith(T, B, I, '2026-12-06T19:00:00+07:00');
    await publishContentItem(api, T, B, I, form({ liveUrl: 'https://x.com/p/1', publishedAt: '' }));
    expect(api.publishContent).toHaveBeenCalledWith(T, B, I, 'https://x.com/p/1', undefined);
    await recordContentMetrics(
      api,
      T,
      B,
      I,
      form({ reach: '10', engagements: '2', linkClicks: '1', bookings: '0' }),
    );
    expect(api.recordContentMetrics).toHaveBeenCalledWith(T, B, I, {
      reach: 10,
      engagements: 2,
      linkClicks: 1,
      bookings: 0,
    });
    for (const outcome of [
      await scheduleContentItem(api, T, B, I, form({ plannedAt: '' })),
      await publishContentItem(api, T, B, I, form({ liveUrl: 'nope' })),
      await recordContentMetrics(api, T, B, I, form({ reach: '-1' })),
    ]) {
      expect(outcome.state.status).toBe('error');
    }
  });

  it.each([
    ['update', (api: ApiClient, id: unknown) => updateContentItem(api, T, B, id, form(FIELDS))],
    ['check', (api: ApiClient, id: unknown) => checkContentGuardrails(api, T, B, id)],
    ['move', (api: ApiClient, id: unknown) => moveContentItem(api, T, B, id, 'submit')],
    [
      'review',
      (api: ApiClient, id: unknown) =>
        reviewContentItem(api, T, B, id, form({ decision: 'approve' })),
    ],
    [
      'schedule',
      (api: ApiClient, id: unknown) =>
        scheduleContentItem(api, T, B, id, form({ plannedAt: '2026-12-06T19:00' })),
    ],
    [
      'publish',
      (api: ApiClient, id: unknown) =>
        publishContentItem(api, T, B, id, form({ liveUrl: 'https://x.com/1' })),
    ],
    ['metrics', (api: ApiClient, id: unknown) => recordContentMetrics(api, T, B, id, form({}))],
    ['create', (api: ApiClient, id: unknown) => createContentItem(api, id, B, form(FIELDS))],
  ])('%s refuses a tampered id before calling the API', async (_name, run) => {
    const api = stubApi();
    const outcome = await run(api, 'not-a-uuid');
    expect(outcome.state).toEqual({
      status: 'error',
      message: 'รหัสอ้างอิงไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่',
    });
    for (const method of Object.values(api)) expect(method).not.toHaveBeenCalled();
  });

  it('refuses an action the console does not post', async () => {
    const api = stubApi();
    expect((await moveContentItem(api, T, B, I, 'approve')).state.status).toBe('error');
    expect(api.moveContent).not.toHaveBeenCalled();
  });

  it('builds the content path of a brand', () => {
    expect(contentPath(T, B)).toBe(`/t/${T}/brands/${B}/content`);
  });
});
