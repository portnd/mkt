import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../api/client';
import { ApiProblem } from '../api/problem';
import { approvalPath, cancelBooking, confirmBooking, reviewItem } from './handlers';

const T = '01938f3e-0000-7000-8000-000000000001';
const B = '01938f3e-0000-7000-8000-000000000002';
const I = '01938f3e-0000-7000-8000-000000000003';
const PORTAL = `/portal/t/${T}/brands/${B}`;

function stubApi(overrides: Record<string, unknown> = {}) {
  const ok = () => Promise.resolve(undefined);
  const pipeline = {
    decideOutreach: vi.fn(ok),
    decideProposal: vi.fn(ok),
    ...((overrides['pipeline'] as Record<string, unknown> | undefined) ?? {}),
  };
  const api = {
    reviewContent: vi.fn(ok),
    confirmBooking: vi.fn(ok),
    cancelBooking: vi.fn(ok),
    decideApproval: vi.fn(ok),
    ...overrides,
    pipeline,
  };
  return { api, client: api as unknown as ApiClient };
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

describe('approvalPath', () => {
  it('opens the item under the brand in the portal', () => {
    expect(approvalPath(T, B, 'proposals', I)).toBe(`${PORTAL}/approvals/proposals/${I}`);
  });
});

describe('reviewItem', () => {
  it('approves content through content.approve, with an optional comment', async () => {
    const { api, client } = stubApi();
    const outcome = await reviewItem(client, 'content', T, B, I, form({ decision: 'approve' }));
    expect(api.reviewContent).toHaveBeenCalledWith(T, B, I, 'approve', undefined);
    expect(outcome).toEqual({
      state: { status: 'success', message: 'อนุมัติแล้ว ไฟล์อยู่ในหน้าอนุมัติแล้ว ทีมงานหยิบไปใช้ต่อได้เลย' },
      revalidate: `${PORTAL}/approvals/content/${I}`,
      // Nothing else waits: the list, saying so, not the page of a piece that is done.
      redirectTo: `${PORTAL}/approvals?approved=1`,
    });
  });

  it('requests changes to content with what to change', async () => {
    const { api, client } = stubApi();
    const outcome = await reviewItem(
      client,
      'content',
      T,
      B,
      I,
      form({ decision: 'request_changes', comment: '  ตัดคำว่า "รักษา" ออก  ' }),
    );
    expect(api.reviewContent).toHaveBeenCalledWith(T, B, I, 'request_changes', 'ตัดคำว่า "รักษา" ออก');
    expect(outcome.state).toEqual({ status: 'success', message: 'ส่งความเห็นให้ทีมงานแก้ไขแล้ว' });
    // The piece goes back to the team, out of the client's sight: on to the list.
    expect(outcome.redirectTo).toBe(`${PORTAL}/approvals?sent=1`);
  });

  it('goes on to the next waiting piece after sending one back, and only to an id', async () => {
    const { client } = stubApi();
    const next = '01a28cd1-0000-7000-8000-000000000009';
    const ask = (to: string) =>
      reviewItem(
        client,
        'content',
        T,
        B,
        I,
        form({ decision: 'request_changes', comment: 'แก้', next: to }),
      );
    expect((await ask(next)).redirectTo).toBe(`${PORTAL}/approvals/content/${next}?sent=1`);
    expect((await ask('https://evil.example')).redirectTo).toBe(`${PORTAL}/approvals?sent=1`);
    const approved = await reviewItem(
      client,
      'content',
      T,
      B,
      I,
      form({ decision: 'approve', next }),
    );
    // An approval goes on to the next waiting piece too, never to a made-up address.
    expect(approved.redirectTo).toBe(`${PORTAL}/approvals/content/${next}?approved=1`);
    const odd = await reviewItem(
      client,
      'content',
      T,
      B,
      I,
      form({ decision: 'approve', next: 'https://evil.example' }),
    );
    expect(odd.redirectTo).toBe(`${PORTAL}/approvals?approved=1`);
  });

  it('stays where it is when the decision did not go through', async () => {
    const { client } = stubApi({
      reviewContent: vi.fn(() => Promise.reject(new Error('down'))),
    });
    const outcome = await reviewItem(
      client,
      'content',
      T,
      B,
      I,
      form({ decision: 'approve', next: '01a28cd1-0000-7000-8000-000000000009' }),
    );
    expect(outcome.state.status).toBe('error');
    expect(outcome.redirectTo).toBeUndefined();
  });

  it.each([
    ['outreach', 'decideOutreach'],
    ['proposals', 'decideProposal'],
  ] as const)('approves %s through pipeline.approve', async (kind, method) => {
    const { api, client } = stubApi();
    const outcome = await reviewItem(client, kind, T, B, I, form({ decision: 'approve' }));
    expect(api.pipeline[method]).toHaveBeenCalledWith(T, B, I, { decision: 'approve' });
    expect(outcome.state.status).toBe('success');
    expect(outcome.revalidate).toBe(`${PORTAL}/approvals/${kind}/${I}`);
  });

  it.each([
    ['outreach', 'decideOutreach'],
    ['proposals', 'decideProposal'],
  ] as const)(
    'turns a request for changes to %s into a rejection with the note',
    async (kind, method) => {
      const { api, client } = stubApi();
      await reviewItem(
        client,
        kind,
        T,
        B,
        I,
        form({ decision: 'request_changes', comment: 'ราคาต่อหัวสูงไป' }),
      );
      expect(api.pipeline[method]).toHaveBeenCalledWith(T, B, I, {
        decision: 'reject',
        note: 'ราคาต่อหัวสูงไป',
      });
    },
  );

  it('never uses the generic approvals decision', async () => {
    const { api, client } = stubApi();
    for (const kind of ['content', 'outreach', 'proposals'] as const) {
      await reviewItem(client, kind, T, B, I, form({ decision: 'approve' }));
    }
    expect(api.decideApproval).not.toHaveBeenCalled();
  });

  it('requires a comment when asking for changes, without calling the API', async () => {
    const { api, client } = stubApi();
    const outcome = await reviewItem(
      client,
      'outreach',
      T,
      B,
      I,
      form({ decision: 'request_changes', comment: '   ' }),
    );
    expect(outcome.state).toMatchObject({
      status: 'error',
      fieldErrors: { comment: 'กรุณาบอกว่าต้องแก้ไขอะไร' },
    });
    expect(api.pipeline.decideOutreach).not.toHaveBeenCalled();
  });

  it('refuses an unknown decision', async () => {
    const { client } = stubApi();
    const outcome = await reviewItem(client, 'content', T, B, I, form({ decision: 'publish' }));
    expect(outcome.state.status).toBe('error');
  });

  it.each([
    ['an unknown kind', 'deals', T, B, I],
    ['a malformed tenant id', 'content', 'x', B, I],
    ['a malformed brand id', 'content', T, '../b', I],
    ['a malformed item id', 'proposals', T, B, ''],
  ])('refuses %s before calling the API', async (_case, kind, tenant, brand, item) => {
    const { api, client } = stubApi();
    const outcome = await reviewItem(
      client,
      kind,
      tenant,
      brand,
      item,
      form({ decision: 'approve' }),
    );
    expect(outcome.state).toEqual({
      status: 'error',
      message: 'รหัสอ้างอิงไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่',
    });
    expect(outcome.revalidate).toBeUndefined();
    expect(api.reviewContent).not.toHaveBeenCalled();
    expect(api.pipeline.decideProposal).not.toHaveBeenCalled();
  });

  it('explains a conflict as an item already decided', async () => {
    const { client } = stubApi({
      reviewContent: () => Promise.reject(new ApiProblem(409, 'CONFLICT', undefined)),
    });
    const outcome = await reviewItem(client, 'content', T, B, I, form({ decision: 'approve' }));
    expect(outcome.state).toEqual({
      status: 'error',
      message: 'รายการนี้มีการตัดสินไปแล้ว หรือเปลี่ยนสถานะแล้ว กรุณารีเฟรชหน้า',
    });
  });

  it('shows the API refusal for a role without the permission', async () => {
    const { client } = stubApi({
      pipeline: { decideProposal: () => Promise.reject(new ApiProblem(403, 'FORBIDDEN', 'req-1')) },
    });
    const outcome = await reviewItem(client, 'proposals', T, B, I, form({ decision: 'approve' }));
    expect(outcome.state.status).toBe('error');
    expect(outcome.state.status === 'error' ? outcome.state.message : '').toContain('req-1');
  });

  it('never shows the text of an unexpected failure', async () => {
    const { client } = stubApi({
      reviewContent: () => Promise.reject(new Error('socket hang up')),
    });
    const outcome = await reviewItem(client, 'content', T, B, I, form({ decision: 'approve' }));
    expect(outcome.state).toEqual({
      status: 'error',
      message: 'ไม่สามารถติดต่อระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
    });
  });
});

describe('bookings from the portal', () => {
  it('confirms a booking and refreshes the portal bookings page', async () => {
    const { api, client } = stubApi();
    const outcome = await confirmBooking(client, T, B, I);
    expect(api.confirmBooking).toHaveBeenCalledWith(T, B, I);
    expect(outcome).toEqual({
      state: { status: 'success', message: 'ยืนยันการจองแล้ว' },
      revalidate: `${PORTAL}/bookings`,
    });
  });

  it('cancels a booking with a reason', async () => {
    const { api, client } = stubApi();
    const outcome = await cancelBooking(client, T, B, I, form({ reason: 'customer_request' }));
    expect(api.cancelBooking).toHaveBeenCalledWith(T, B, I, 'customer_request');
    expect(outcome.revalidate).toBe(`${PORTAL}/bookings`);
  });

  it('keeps a cancel form error without refreshing anything', async () => {
    const { api, client } = stubApi();
    const outcome = await cancelBooking(client, T, B, I, form({ reason: 'bored' }));
    expect(outcome.state.status).toBe('error');
    expect(outcome.revalidate).toBeUndefined();
    expect(api.cancelBooking).not.toHaveBeenCalled();
  });

  it.each([
    ['confirm', () => confirmBooking(stubApi().client, T, 'nope', I)],
    [
      'cancel',
      () => cancelBooking(stubApi().client, T, B, 'nope', form({ reason: 'customer_request' })),
    ],
  ])('refuses to %s with a malformed id', async (_name, call) => {
    const outcome = await call();
    expect(outcome.state.status).toBe('error');
    expect(outcome.revalidate).toBeUndefined();
  });
});
