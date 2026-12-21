import { describe, expect, it } from 'vitest';
import { createApiClient } from './client';
import { ApiProblem } from './problem';

const T = '01938f3e-0000-7000-8000-000000000001';
const B = '01938f3e-0000-7000-8000-000000000002';
const X = '01938f3e-0000-7000-8000-000000000003';
const L = `/v1/tenants/${T}/brands/${B}/local-search`;

interface Recorded {
  method: string;
  url: URL;
  body: unknown;
}

function fakeApi(respond: (request: Recorded) => Response = () => Response.json({ id: X })) {
  const calls: Recorded[] = [];
  const api = createApiClient({
    baseUrl: new URL('http://api.internal:8080/'),
    accessToken: 'token-123',
    fetch: async (request: Request) => {
      const text = await request.text();
      const recorded = {
        method: request.method,
        url: new URL(request.url),
        body: text === '' ? undefined : (JSON.parse(text) as unknown),
      };
      calls.push(recorded);
      return respond(recorded);
    },
  });
  return { api: api.localSearch, calls };
}

type Local = ReturnType<typeof fakeApi>['api'];

const where = (call: Recorded | undefined) =>
  `${call?.method ?? ''} ${call?.url.pathname ?? ''}${call?.url.search ?? ''}`;

const LOCATION = { name: 'โซลาร์ลำปาง', placeId: 'ChIJ_fictional_123', verified: true };
const RATING = { capturedOn: '2026-12-01', rating: 4.7, reviewCount: 23 };
const REQUEST = {
  contact: { kind: 'external' as const, ref: 'JOB-2026-001' },
  channel: 'line' as const,
};
const CHECK = {
  assistant: 'chatgpt' as const,
  observedOn: '2026-12-01',
  question: 'ติดตั้งโซลาร์ลำปางที่ไหนดี',
  answerExcerpt: 'แนะนำร้านที่เปิดทุกวัน',
  topic: 'hours' as const,
  profileFact: 'เปิดจันทร์ถึงเสาร์',
  verdict: 'inaccurate' as const,
  proposedFix: 'แก้เวลาทำการใน GBP',
  fixTarget: 'google_business_profile' as const,
};

describe('local search client', () => {
  it.each<[string, (api: Local) => Promise<unknown>, string, unknown]>([
    ['overview', (api) => api.overview(T, B), `GET ${L}`, undefined],
    [
      'recordLocation',
      (api) => api.recordLocation(T, B, LOCATION),
      `POST ${L}/locations`,
      LOCATION,
    ],
    [
      'updateLocation',
      (api) => api.updateLocation(T, B, X, LOCATION),
      `PUT ${L}/locations/${X}`,
      LOCATION,
    ],
    [
      'recordRating',
      (api) => api.recordRating(T, B, X, RATING),
      `POST ${L}/locations/${X}/ratings`,
      RATING,
    ],
    [
      'importReviews',
      (api) => api.importReviews(T, B, X, 'rating,date\n5,2026-12-01'),
      `POST ${L}/locations/${X}/reviews/import`,
      { csv: 'rating,date\n5,2026-12-01' },
    ],
    ['syncFromGbp', (api) => api.syncFromGbp(T, B), `POST ${L}/gbp/sync`, undefined],
    [
      'listPerformance',
      (api) => api.listPerformance(T, B),
      `GET ${L}/performance?limit=24`,
      undefined,
    ],
    [
      'listPerformance with a limit',
      (api) => api.listPerformance(T, B, 6),
      `GET ${L}/performance?limit=6`,
      undefined,
    ],
    ['getReview', (api) => api.getReview(T, B, X), `GET ${L}/reviews/${X}`, undefined],
    [
      'resolveEscalation',
      (api) => api.resolveEscalation(T, B, X, 'โทรคุยแล้ว'),
      `POST ${L}/reviews/${X}/resolve-escalation`,
      { note: 'โทรคุยแล้ว' },
    ],
    [
      'draftReply',
      (api) => api.draftReply(T, B, X, 'ขอบคุณค่ะ'),
      `POST ${L}/reviews/${X}/replies`,
      { body: 'ขอบคุณค่ะ' },
    ],
    ['getReply', (api) => api.getReply(T, B, X), `GET ${L}/replies/${X}`, undefined],
    [
      'updateReply',
      (api) => api.updateReply(T, B, X, 'ขอบคุณมากค่ะ'),
      `PUT ${L}/replies/${X}`,
      { body: 'ขอบคุณมากค่ะ' },
    ],
    ['submitReply', (api) => api.submitReply(T, B, X), `POST ${L}/replies/${X}/submit`, undefined],
    [
      'approve a reply',
      (api) => api.decideReply(T, B, X, 'approve'),
      `POST ${L}/replies/${X}/approve`,
      {},
    ],
    [
      'reject a reply',
      (api) => api.decideReply(T, B, X, 'reject', 'น้ำเสียงไม่ใช่แบรนด์'),
      `POST ${L}/replies/${X}/reject`,
      { note: 'น้ำเสียงไม่ใช่แบรนด์' },
    ],
    [
      'markReplyPosted',
      (api) => api.markReplyPosted(T, B, X),
      `POST ${L}/replies/${X}/mark-posted`,
      undefined,
    ],
    [
      'createRequest',
      (api) => api.createRequest(T, B, REQUEST),
      `POST ${L}/review-requests`,
      REQUEST,
    ],
    ['getRequest', (api) => api.getRequest(T, B, X), `GET ${L}/review-requests/${X}`, undefined],
    [
      'updateRequest',
      (api) => api.updateRequest(T, B, X, { channel: 'sms' }),
      `PUT ${L}/review-requests/${X}`,
      { channel: 'sms' },
    ],
    [
      'submitRequest',
      (api) => api.submitRequest(T, B, X),
      `POST ${L}/review-requests/${X}/submit`,
      undefined,
    ],
    [
      'approve a request',
      (api) => api.decideRequest(T, B, X, 'approve', 'ok'),
      `POST ${L}/review-requests/${X}/approve`,
      { note: 'ok' },
    ],
    [
      'reject a request',
      (api) => api.decideRequest(T, B, X, 'reject'),
      `POST ${L}/review-requests/${X}/reject`,
      {},
    ],
    [
      'markRequestSent',
      (api) => api.markRequestSent(T, B, X),
      `POST ${L}/review-requests/${X}/mark-sent`,
      undefined,
    ],
    [
      'generateAreaPages',
      (api) => api.generateAreaPages(T, B),
      `POST ${L}/area-pages/generate`,
      undefined,
    ],
    ['geo', (api) => api.geo(T, B), `GET ${L}/geo`, undefined],
    [
      'recordFactCheck',
      (api) => api.recordFactCheck(T, B, CHECK),
      `POST ${L}/geo/fact-checks`,
      CHECK,
    ],
    [
      'resolveFactCheck',
      (api) => api.resolveFactCheck(T, B, X, 'แก้แล้ว'),
      `POST ${L}/geo/fact-checks/${X}/resolve`,
      { note: 'แก้แล้ว' },
    ],
  ])('%s calls the API with the body', async (_name, call, expected, body) => {
    const { api, calls } = fakeApi();
    expect(await call(api)).toEqual({ id: X });
    expect(where(calls[0])).toBe(expected);
    expect(calls[0]?.body).toEqual(body);
  });

  it.each<[string, (api: Local) => Promise<unknown>, string]>([
    ['listRatings', (api) => api.listRatings(T, B, X), `GET ${L}/locations/${X}/ratings`],
    ['listReviews', (api) => api.listReviews(T, B), `GET ${L}/reviews?limit=100`],
    [
      'listReviews with a filter',
      (api) => api.listReviews(T, B, { escalation: 'open', maxRating: 3 }),
      `GET ${L}/reviews?escalation=open&maxRating=3&limit=100`,
    ],
    ['listReplies', (api) => api.listReplies(T, B), `GET ${L}/replies?limit=100`],
    [
      'listReplies by status',
      (api) => api.listReplies(T, B, 'pending_approval'),
      `GET ${L}/replies?limit=100&status=pending_approval`,
    ],
    ['listRequests', (api) => api.listRequests(T, B), `GET ${L}/review-requests?limit=100`],
    [
      'listRequests by status',
      (api) => api.listRequests(T, B, 'draft'),
      `GET ${L}/review-requests?limit=100&status=draft`,
    ],
    ['listAreaPages', (api) => api.listAreaPages(T, B), `GET ${L}/area-pages`],
  ])('%s reads the items of the first page', async (_name, call, expected) => {
    const { api, calls } = fakeApi(() => Response.json({ items: [{ id: X }] }));
    expect(await call(api)).toEqual([{ id: X }]);
    expect(where(calls[0])).toBe(expected);
  });

  it('turns a refusal into an ApiProblem', async () => {
    const { api } = fakeApi(() =>
      Response.json(
        { code: 'DEPENDENCY_UNAVAILABLE', title: 'unavailable', status: 503, requestId: 'req-1' },
        { status: 503, headers: { 'content-type': 'application/problem+json' } },
      ),
    );
    await expect(api.syncFromGbp(T, B)).rejects.toBeInstanceOf(ApiProblem);
  });
});
