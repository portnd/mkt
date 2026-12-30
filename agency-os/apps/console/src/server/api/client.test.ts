import { describe, expect, it } from 'vitest';
import { createApiClient } from './client';
import { ApiProblem } from './problem';

const TENANT = '01938f3e-0000-7000-8000-000000000001';
const BRAND = '01938f3e-0000-7000-8000-000000000002';
const DOC = '01938f3e-0000-7000-8000-000000000003';
const APPROVAL = '01938f3e-0000-7000-8000-000000000004';
const EXTRACTION = '01938f3e-0000-7000-8000-000000000005';

interface Recorded {
  method: string;
  url: URL;
  authorization: string | null;
  body: unknown;
}

function fakeApi(respond: (request: Recorded) => Response) {
  const calls: Recorded[] = [];
  const fetch = async (request: Request): Promise<Response> => {
    const text = await request.text();
    const recorded = {
      method: request.method,
      url: new URL(request.url),
      authorization: request.headers.get('authorization'),
      body: text === '' ? undefined : (JSON.parse(text) as unknown),
    };
    calls.push(recorded);
    return respond(recorded);
  };
  const api = createApiClient({
    baseUrl: new URL('http://api.internal:8080/'),
    accessToken: 'token-123',
    fetch,
  });
  return { api, calls };
}

const brand = {
  id: BRAND,
  name: 'Sound',
  businessModel: null,
  claimPacks: [],
  createdAt: '2026-12-01T10:00:00Z',
};

describe('createApiClient', () => {
  it('sends the bearer token to the internal base URL', async () => {
    const { api, calls } = fakeApi(() => Response.json({ userId: TENANT, memberships: [] }));
    expect(await api.me()).toEqual({ userId: TENANT, memberships: [] });
    expect(calls[0]?.url.href).toBe('http://api.internal:8080/v1/me');
    expect(calls[0]?.authorization).toBe('Bearer token-123');
  });

  it.each([
    [
      'listBrands',
      (api: ReturnType<typeof createApiClient>) => api.listBrands(TENANT),
      'GET',
      `/v1/tenants/${TENANT}/brands?limit=100`,
    ],
    [
      'listDocuments',
      (api: ReturnType<typeof createApiClient>) => api.listDocuments(TENANT, BRAND),
      'GET',
      `/v1/tenants/${TENANT}/brands/${BRAND}/documents?limit=100`,
    ],
    [
      'listApprovals',
      (api: ReturnType<typeof createApiClient>) => api.listApprovals(TENANT),
      'GET',
      `/v1/tenants/${TENANT}/approvals?limit=100`,
    ],
    [
      'listProfiles',
      (api: ReturnType<typeof createApiClient>) => api.listProfiles(TENANT, BRAND),
      'GET',
      `/v1/tenants/${TENANT}/brands/${BRAND}/profiles`,
    ],
  ])('%s reads the first page of items', async (_name, call, method, path) => {
    const { api, calls } = fakeApi(() => Response.json({ items: [] }));
    expect(await call(api)).toEqual([]);
    expect(calls[0]?.method).toBe(method);
    expect(`${calls[0]?.url.pathname ?? ''}${calls[0]?.url.search ?? ''}`).toBe(path);
  });

  it('reads and creates brands', async () => {
    const { api, calls } = fakeApi((request) =>
      Response.json(brand, { status: request.method === 'POST' ? 201 : 200 }),
    );
    expect(await api.getBrand(TENANT, BRAND)).toEqual(brand);
    expect(await api.createBrand(TENANT, 'Sound')).toEqual(brand);
    expect(calls[1]?.body).toEqual({ name: 'Sound' });
  });

  it("sets a brand's business model and claim packs", async () => {
    const { api, calls } = fakeApi(() => Response.json(brand));
    expect(
      await api.setBusinessModel(TENANT, BRAND, {
        businessModel: 'quote_project',
        claimPacks: ['financial_return'],
      }),
    ).toEqual(brand);
    expect(calls[0]?.method).toBe('PUT');
    expect(calls[0]?.url.pathname).toBe(`/v1/tenants/${TENANT}/brands/${BRAND}/business-model`);
    expect(calls[0]?.body).toEqual({
      businessModel: 'quote_project',
      claimPacks: ['financial_return'],
    });
  });

  it("switches a brand's extra tools", async () => {
    const { api, calls } = fakeApi(() => Response.json(brand));
    expect(await api.setBrandTools(TENANT, BRAND, ['booking'])).toEqual(brand);
    expect(calls[0]?.method).toBe('PUT');
    expect(calls[0]?.url.pathname).toBe(`/v1/tenants/${TENANT}/brands/${BRAND}/tools`);
    expect(calls[0]?.body).toEqual({ tools: ['booking'] });
  });

  it("chooses the channels of a brand's report", async () => {
    const { api, calls } = fakeApi(() => Response.json(brand));
    expect(await api.setReportChannels(TENANT, BRAND, ['instagram'])).toEqual(brand);
    expect(calls[0]?.method).toBe('PUT');
    expect(calls[0]?.url.pathname).toBe(`/v1/tenants/${TENANT}/brands/${BRAND}/report-channels`);
    expect(calls[0]?.body).toEqual({ channels: ['instagram'] });
  });

  it("lists, adds and switches a brand's promotions", async () => {
    const promotion = { id: DOC, name: 'บัตรของขวัญ', state: 'running' };
    const { api, calls } = fakeApi((request) =>
      Response.json(request.method === 'GET' ? { items: [promotion] } : promotion),
    );
    expect(await api.listPromotions(TENANT, BRAND)).toEqual([promotion]);
    await api.addPromotion(TENANT, BRAND, { name: 'บัตรของขวัญ', offer: 'บัตร 1,000 บาท' });
    await api.updatePromotion(TENANT, BRAND, DOC, { active: false, endsOn: null });
    const base = `/v1/tenants/${TENANT}/brands/${BRAND}/promotions`;
    expect(calls.map(({ method, url, body }) => [method, url.pathname, body])).toEqual([
      ['GET', base, undefined],
      ['POST', base, { name: 'บัตรของขวัญ', offer: 'บัตร 1,000 บาท' }],
      ['PATCH', `${base}/${DOC}`, { active: false, endsOn: null }],
    ]);
  });

  it("reads a piece's closed review rounds", async () => {
    const round = { round: 1, outcome: 'changes_requested', decidedAt: '2026-12-19T03:00:00.000Z' };
    const { api, calls } = fakeApi(() => Response.json({ items: [round] }));
    expect(await api.contentRounds(TENANT, BRAND, DOC)).toEqual([round]);
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url.pathname).toBe(
      `/v1/tenants/${TENANT}/brands/${BRAND}/content/items/${DOC}/rounds`,
    );
  });

  it('passes a piece to the client, saying so when someone listened', async () => {
    const { api, calls } = fakeApi(() => Response.json({ id: DOC }));
    await api.passContentToClient(TENANT, BRAND, DOC, false);
    await api.passContentToClient(TENANT, BRAND, DOC, true);
    await api.reviewContent(TENANT, BRAND, DOC, 'approve', undefined, true);
    const item = `/v1/tenants/${TENANT}/brands/${BRAND}/content/items/${DOC}`;
    expect(calls.map((call) => [call.url.pathname, call.body])).toEqual([
      [`${item}/pass-to-client`, {}],
      [`${item}/pass-to-client`, { soundHeard: true }],
      [`${item}/approve`, { soundHeard: true }],
    ]);
  });

  it('adds a document with or without a source link', async () => {
    const document = {
      id: DOC,
      kind: 'faq',
      title: 'T',
      charCount: 1,
      chunkCount: 0,
      status: 'pending',
      createdAt: '2026-12-01T10:00:00Z',
    };
    const { api, calls } = fakeApi(() => Response.json(document, { status: 201 }));
    await api.addDocument(TENANT, BRAND, { kind: 'faq', title: 'T', text: 'x' });
    await api.addDocument(TENANT, BRAND, {
      kind: 'faq',
      title: 'T',
      text: 'x',
      sourceUri: 'https://a.example',
    });
    expect(calls[0]?.body).toEqual({ kind: 'faq', title: 'T', text: 'x' });
    expect(calls[1]?.body).toEqual({
      kind: 'faq',
      title: 'T',
      text: 'x',
      sourceUri: 'https://a.example',
    });
  });

  it('erases a document with its legal reason', async () => {
    const { api, calls } = fakeApi(() => new Response(null, { status: 204 }));
    await api.eraseDocument(TENANT, BRAND, DOC, 'client_request');
    expect(calls[0]?.method).toBe('DELETE');
    expect(calls[0]?.url.searchParams.get('reason')).toBe('client_request');
  });

  it('searches with a bounded result count', async () => {
    const hits = [
      { documentId: DOC, documentTitle: 'T', documentKind: 'faq', content: 'c', score: 0.8 },
    ];
    const { api, calls } = fakeApi(() => Response.json({ hits }));
    expect(await api.search(TENANT, BRAND, 'price')).toEqual(hits);
    expect(calls[0]?.body).toEqual({ query: 'price', limit: 8 });
  });

  it('reads and approves profile versions', async () => {
    const { api, calls } = fakeApi((request) =>
      request.method === 'POST'
        ? new Response(null, { status: 204 })
        : Response.json({ version: 2 }),
    );
    expect(await api.getProfile(TENANT, BRAND, 2)).toEqual({ version: 2 });
    await api.approveProfile(TENANT, BRAND, 2);
    expect(calls[1]?.url.pathname).toBe(
      `/v1/tenants/${TENANT}/brands/${BRAND}/profiles/2/approval`,
    );
  });

  it('requests and reads profile extractions', async () => {
    const job = {
      id: EXTRACTION,
      status: 'pending',
      requestedBy: { type: 'user', id: 'u' },
      createdAt: '2026-12-01T10:00:00Z',
    };
    const { api, calls } = fakeApi(() => Response.json(job, { status: 202 }));
    expect(await api.requestProfileExtraction(TENANT, BRAND)).toEqual(job);
    expect(await api.getProfileExtraction(TENANT, BRAND, EXTRACTION)).toEqual(job);
    expect(calls[1]?.url.pathname).toContain(`/profile-extractions/${EXTRACTION}`);
  });

  it('records an approval decision, with the note only when given', async () => {
    const { api, calls } = fakeApi(() => Response.json({ id: APPROVAL }));
    await api.decideApproval(TENANT, APPROVAL, 'approve', undefined);
    await api.decideApproval(TENANT, APPROVAL, 'reject', 'not on brand');
    expect(calls[0]?.body).toEqual({ decision: 'approve' });
    expect(calls[1]?.body).toEqual({ decision: 'reject', note: 'not on brand' });
  });

  it('lists, adds and pauses data connections', async () => {
    const connection = {
      id: DOC,
      brandId: BRAND,
      provider: 'search_console',
      externalAccount: 'sc-domain:a.co',
      status: 'active',
      historyStart: '2025-08-08',
      createdAt: '2026-12-01T00:00:00Z',
    };
    const { api, calls } = fakeApi((request) =>
      request.method === 'GET'
        ? Response.json({ items: [connection] })
        : Response.json(connection, { status: 201 }),
    );
    expect(await api.listConnections(TENANT, BRAND)).toEqual([connection]);
    await api.addConnection(TENANT, BRAND, 'search_console', 'sc-domain:a.co');
    await api.setConnectionStatus(TENANT, BRAND, DOC, 'paused');
    await api.addConnection(TENANT, BRAND, 'meta_ads', 'act_1', 'EAAB-token-0123456789');
    expect(calls[0]?.url.pathname).toBe(`/v1/tenants/${TENANT}/brands/${BRAND}/connections`);
    expect(calls[1]?.body).toEqual({
      provider: 'search_console',
      externalAccount: 'sc-domain:a.co',
    });
    expect(calls[2]?.url.pathname).toBe(
      `/v1/tenants/${TENANT}/brands/${BRAND}/connections/${DOC}/status`,
    );
    expect(calls[2]?.body).toEqual({ status: 'paused' });
    expect(calls[3]?.body).toEqual({
      provider: 'meta_ads',
      externalAccount: 'act_1',
      accessToken: 'EAAB-token-0123456789',
    });
  });

  it('reads the readiness report and records a requirement status with PUT', async () => {
    const report = { score: 40, engines: [], requirements: [] };
    const requirement = { key: 'media.approved_budget', status: 'verified' };
    const { api, calls } = fakeApi((request) =>
      request.method === 'GET' ? Response.json(report) : Response.json(requirement),
    );
    expect(await api.getReadiness(TENANT, BRAND)).toEqual(report);
    await api.setRequirementStatus(TENANT, BRAND, 'media.approved_budget', {
      status: 'verified',
      owner: 'client',
      note: 'อนุมัติแล้ว',
      evidenceUrl: 'https://drive.example.com/a',
    });
    await api.setRequirementStatus(TENANT, BRAND, 'booking.services', {
      status: 'requested',
      owner: 'agency',
    });
    expect(calls[0]?.url.pathname).toBe(
      `/v1/tenants/${TENANT}/brands/${BRAND}/onboarding/readiness`,
    );
    expect(calls[1]?.method).toBe('PUT');
    expect(calls[1]?.url.pathname).toBe(
      `/v1/tenants/${TENANT}/brands/${BRAND}/onboarding/requirements/media.approved_budget`,
    );
    expect(calls[1]?.body).toEqual({
      status: 'verified',
      owner: 'client',
      note: 'อนุมัติแล้ว',
      evidenceUrl: 'https://drive.example.com/a',
    });
    expect(calls[2]?.body).toEqual({ status: 'requested', owner: 'agency' });
  });

  it('asks for the page-two report over the chosen days, the whole list at once', async () => {
    const report = { targetPosition: 5, items: [] };
    const { api, calls } = fakeApi(() => Response.json(report));
    expect(await api.pageTwoKeywords(TENANT, BRAND, 56)).toEqual(report);
    expect(calls[0]?.url.pathname).toBe(
      `/v1/tenants/${TENANT}/brands/${BRAND}/reports/seo-page-two`,
    );
    expect(Object.fromEntries(calls[0]?.url.searchParams ?? [])).toEqual({
      days: '56',
      limit: '500',
    });
  });

  it('asks for the weekly summary of a chosen week, or the default one without it', async () => {
    const summary = { complete: true };
    const { api, calls } = fakeApi(() => Response.json(summary));
    expect(await api.weeklySummary(TENANT, BRAND, '2026-11-23')).toEqual(summary);
    await api.weeklySummary(TENANT, BRAND, undefined);
    expect(calls[0]?.url.pathname).toBe(`/v1/tenants/${TENANT}/brands/${BRAND}/reports/weekly`);
    expect(calls[0]?.url.search).toBe('?weekStart=2026-11-23');
    expect(calls[1]?.url.search).toBe('');
  });

  it('lists the anomalies, open only or all, and acknowledges one', async () => {
    const anomaly = { id: DOC, status: 'acknowledged' };
    const { api, calls } = fakeApi((request) =>
      request.method === 'POST' ? Response.json(anomaly) : Response.json({ items: [anomaly] }),
    );
    expect(await api.listAnomalies(TENANT, BRAND, 'open')).toEqual([anomaly]);
    await api.listAnomalies(TENANT, BRAND, undefined);
    expect(await api.acknowledgeAnomaly(TENANT, BRAND, DOC)).toEqual(anomaly);
    expect(calls[0]?.url.pathname).toBe(`/v1/tenants/${TENANT}/brands/${BRAND}/anomalies`);
    expect(Object.fromEntries(calls[0]?.url.searchParams ?? [])).toEqual({
      limit: '100',
      status: 'open',
    });
    expect(Object.fromEntries(calls[1]?.url.searchParams ?? [])).toEqual({ limit: '100' });
    expect(calls[2]?.method).toBe('POST');
    expect(calls[2]?.url.pathname).toBe(
      `/v1/tenants/${TENANT}/brands/${BRAND}/anomalies/${DOC}/acknowledge`,
    );
  });

  it('reads the marketing-daily totals of a date range', async () => {
    const day = { date: '2026-11-30', sessions: 12 };
    const { api, calls } = fakeApi(() => Response.json({ items: [day] }));
    expect(await api.marketingDaily(TENANT, BRAND, '2026-11-01', '2026-11-30')).toEqual([day]);
    expect(calls[0]?.url.pathname).toBe(
      `/v1/tenants/${TENANT}/brands/${BRAND}/reports/marketing-daily`,
    );
    expect(Object.fromEntries(calls[0]?.url.searchParams ?? [])).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });

  it('turns a refused marketing-daily read into an ApiProblem', async () => {
    const { api } = fakeApi(() =>
      Response.json({ code: 'FORBIDDEN', status: 403 }, { status: 403 }),
    );
    await expect(
      api.marketingDaily(TENANT, BRAND, '2026-11-01', '2026-11-30'),
    ).rejects.toBeInstanceOf(ApiProblem);
  });

  it('reads, writes and moves content items on their own paths', async () => {
    const ITEM = '01938f3e-0000-7000-8000-0000000000c1';
    const item = { id: ITEM, status: 'draft' };
    const { api, calls } = fakeApi((request) => {
      const path = request.url.pathname;
      if (path.endsWith('/content/items') && request.method === 'GET')
        return Response.json({ items: [item] });
      if (path.endsWith('/calendar'))
        return Response.json({ period: 'week', from: '2026-11-30', to: '2026-12-07', items: [] });
      if (path.endsWith('/summary')) return Response.json({ items: [] });
      if (path.endsWith('/guardrail-check'))
        return Response.json({
          profileVersion: 1,
          checkedAt: '2026-12-02T03:00:00.000Z',
          findings: [],
          missingDisclaimers: [],
          truncated: false,
        });
      if (path.endsWith('/metrics'))
        return Response.json({
          reach: 1,
          engagements: 1,
          linkClicks: 1,
          bookings: 1,
          recordedAt: '2026-12-02T03:00:00.000Z',
          recordedBy: { type: 'user', id: 'u' },
        });
      return Response.json(item, {
        status: request.method === 'POST' && path.endsWith('/items') ? 201 : 200,
      });
    });
    expect(await api.listContent(TENANT, BRAND)).toEqual([item]);
    await api.listContent(TENANT, BRAND, 'archived');
    expect(await api.getContent(TENANT, BRAND, ITEM)).toEqual(item);
    await api.createContent(TENANT, BRAND, {
      status: 'idea',
      format: 'caption',
      channel: 'instagram',
      audience: 'b2c',
      language: 'th',
      title: 'T',
    });
    await api.updateContent(TENANT, BRAND, ITEM, { body: 'ใหม่', plannedAt: null });
    await api.checkContent(TENANT, BRAND, ITEM);
    for (const action of ['draft', 'submit', 'unschedule', 'archive', 'revise'] as const) {
      await api.moveContent(TENANT, BRAND, ITEM, action);
    }
    await api.reviewContent(TENANT, BRAND, ITEM, 'approve', undefined);
    await api.reviewContent(TENANT, BRAND, ITEM, 'approve', 'ดี');
    await api.reviewContent(TENANT, BRAND, ITEM, 'request_changes', 'แก้');
    await api.reviewContent(TENANT, BRAND, ITEM, 'request_changes', undefined);
    await api.scheduleContent(TENANT, BRAND, ITEM, '2026-12-06T19:00:00+07:00');
    await api.publishContent(TENANT, BRAND, ITEM, 'https://x.com/1', undefined);
    await api.publishContent(TENANT, BRAND, ITEM, 'https://x.com/1', '2026-12-06T19:05:00+07:00');
    await api.recordContentMetrics(TENANT, BRAND, ITEM, {
      reach: 1,
      engagements: 1,
      linkClicks: 1,
      bookings: 1,
    });
    expect(await api.contentCalendar(TENANT, BRAND, 'month', '2026-12-02')).toMatchObject({
      from: '2026-11-30',
    });
    expect(await api.contentSummary(TENANT, BRAND, '2026-12-01', '2026-12-31')).toEqual([]);

    const content = `/v1/tenants/${TENANT}/brands/${BRAND}/content`;
    expect(
      calls.map((call) => [call.method, `${call.url.pathname}${call.url.search}`, call.body]),
    ).toEqual([
      ['GET', `${content}/items?limit=100`, undefined],
      ['GET', `${content}/items?limit=100&status=archived`, undefined],
      ['GET', `${content}/items/${ITEM}`, undefined],
      [
        'POST',
        `${content}/items`,
        {
          status: 'idea',
          format: 'caption',
          channel: 'instagram',
          audience: 'b2c',
          language: 'th',
          title: 'T',
        },
      ],
      ['PATCH', `${content}/items/${ITEM}`, { body: 'ใหม่', plannedAt: null }],
      ['POST', `${content}/items/${ITEM}/guardrail-check`, undefined],
      ['POST', `${content}/items/${ITEM}/draft`, undefined],
      ['POST', `${content}/items/${ITEM}/submit`, undefined],
      ['POST', `${content}/items/${ITEM}/unschedule`, undefined],
      ['POST', `${content}/items/${ITEM}/archive`, undefined],
      ['POST', `${content}/items/${ITEM}/revise`, undefined],
      ['POST', `${content}/items/${ITEM}/approve`, {}],
      ['POST', `${content}/items/${ITEM}/approve`, { comment: 'ดี' }],
      ['POST', `${content}/items/${ITEM}/request-changes`, { comment: 'แก้' }],
      ['POST', `${content}/items/${ITEM}/request-changes`, { comment: '' }],
      ['POST', `${content}/items/${ITEM}/schedule`, { plannedAt: '2026-12-06T19:00:00+07:00' }],
      ['POST', `${content}/items/${ITEM}/publish`, { liveUrl: 'https://x.com/1' }],
      [
        'POST',
        `${content}/items/${ITEM}/publish`,
        { liveUrl: 'https://x.com/1', publishedAt: '2026-12-06T19:05:00+07:00' },
      ],
      [
        'PUT',
        `${content}/items/${ITEM}/metrics`,
        { reach: 1, engagements: 1, linkClicks: 1, bookings: 1 },
      ],
      ['GET', `${content}/calendar?period=month&date=2026-12-02`, undefined],
      ['GET', `${content}/metrics/summary?from=2026-12-01&to=2026-12-31`, undefined],
    ]);
  });

  it('turns a problem response into an ApiProblem with its code and request id', async () => {
    const { api } = fakeApi(() =>
      Response.json(
        { type: 'urn:x', title: 'Forbidden', status: 403, code: 'FORBIDDEN', requestId: 'req-1' },
        { status: 403 },
      ),
    );
    const error = await api.listBrands(TENANT).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiProblem);
    expect(error).toMatchObject({ status: 403, code: 'FORBIDDEN', requestId: 'req-1' });
  });

  it('reports a non-problem failure body as an unexpected response', async () => {
    const { api } = fakeApi(() => new Response('<html>bad gateway</html>', { status: 502 }));
    await expect(api.me()).rejects.toMatchObject({ status: 502, code: 'UNEXPECTED_RESPONSE' });
  });

  it('fails a no-content call that the API refused', async () => {
    const { api } = fakeApi(() =>
      Response.json({ status: 404, code: 'NOT_FOUND' }, { status: 404 }),
    );
    await expect(api.eraseDocument(TENANT, BRAND, DOC, 'client_request')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(api.approveProfile(TENANT, BRAND, 1)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
