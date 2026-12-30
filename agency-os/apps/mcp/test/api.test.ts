import { describe, expect, it } from 'vitest';
import { ApiError, createAgencyApi } from '../src/api.js';
import {
  BRAND,
  CONTENT_ITEM,
  DOCUMENT,
  GUARDRAIL_CHECK,
  INSPIRATION_LINK,
  ITEM,
  LESSON,
  LINK,
  lessonRecord,
  PROFILE,
  SCORECARD,
  SIGNAL,
  TENANT,
  TREND_SIGNAL,
  NEXT_TESTS,
  WINNING_EXAMPLES,
} from './fixtures.js';

function api(respond: (url: URL, init?: RequestInit) => Response) {
  const requests: {
    url: URL;
    method: string;
    authorization: string | null;
    contentType: string | null;
    body: unknown;
  }[] = [];
  const fetch = (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers);
    requests.push({
      url,
      method: init?.method ?? 'GET',
      authorization: headers.get('authorization'),
      contentType: headers.get('content-type'),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    return Promise.resolve(respond(url, init));
  };
  return {
    requests,
    client: createAgencyApi({ baseUrl: new URL('http://api.internal:8080/'), fetch }),
  };
}

describe('Agency OS API client', () => {
  it('calls the API with a connected computer’s key as it is (ADR 0069)', async () => {
    const { requests, client } = api(() =>
      Response.json({
        id: BRAND,
        name: 'B',
        businessModel: null,
        claimPacks: [],
        createdAt: '2026-12-01T00:00:00.000Z',
      }),
    );
    const key = `Helper ${'k'.repeat(43)}`;
    await client.brand(key, TENANT, BRAND);
    expect(requests.map((r) => r.authorization)).toEqual([key]);
  });

  it('calls each endpoint with the caller token and validates the answer', async () => {
    const { requests, client } = api((url) => {
      if (url.pathname === '/v1/me')
        return Response.json({
          userId: TENANT,
          memberships: [{ tenantId: TENANT, tenantName: 'A', role: 'strategist' }],
        });
      if (url.pathname.endsWith('/brands'))
        return Response.json({
          items: [
            {
              id: BRAND,
              name: 'B',
              businessModel: 'quote_project',
              claimPacks: ['financial_return'],
              reportChannels: ['instagram'],
              createdAt: '2026-12-01T00:00:00.000Z',
            },
          ],
        });
      if (url.pathname.endsWith(`/brands/${BRAND}`))
        return Response.json({
          id: BRAND,
          name: 'B',
          businessModel: null,
          claimPacks: [],
          createdAt: '2026-12-01T00:00:00.000Z',
        });
      if (url.pathname.endsWith('/connections')) return Response.json({ items: [] });
      if (url.pathname.endsWith('/marketing-daily')) return Response.json({ items: [] });
      if (url.pathname.endsWith('/meta-ads-daily')) return Response.json({ items: [] });
      return Response.json({ targetPosition: 5, items: [] });
    });
    expect(await client.workspaces('t1')).toEqual([
      { tenantId: TENANT, tenantName: 'A', role: 'strategist' },
    ]);
    expect(await client.brands('t1', TENANT)).toEqual([
      {
        id: BRAND,
        name: 'B',
        businessModel: 'quote_project',
        claimPacks: ['financial_return'],
        reportChannels: ['instagram'],
      },
    ]);
    expect(await client.brand('t1', TENANT, BRAND)).toEqual({
      id: BRAND,
      name: 'B',
      businessModel: null,
      claimPacks: [],
      reportChannels: [],
    });
    await client.dataConnections('t1', TENANT, BRAND);
    await client.marketingDaily('t1', TENANT, BRAND, { from: '2026-11-01', to: '2026-11-28' });
    await client.metaAdsDaily('t1', TENANT, BRAND, { from: '2026-11-01', to: '2026-11-28' });
    await client.seoPageTwo('t1', TENANT, BRAND, 56);

    expect(requests.map((r) => `${r.url.pathname}${r.url.search}`)).toEqual([
      '/v1/me',
      `/v1/tenants/${TENANT}/brands?limit=100`,
      `/v1/tenants/${TENANT}/brands/${BRAND}`,
      `/v1/tenants/${TENANT}/brands/${BRAND}/connections`,
      `/v1/tenants/${TENANT}/brands/${BRAND}/reports/marketing-daily?from=2026-11-01&to=2026-11-28`,
      `/v1/tenants/${TENANT}/brands/${BRAND}/reports/meta-ads-daily?from=2026-11-01&to=2026-11-28`,
      `/v1/tenants/${TENANT}/brands/${BRAND}/reports/seo-page-two?days=56&limit=100`,
    ]);
    expect(new Set(requests.map((r) => r.authorization))).toEqual(new Set(['Bearer t1']));
  });

  it('reads the weekly summary and the anomalies, validating both', async () => {
    const summary = {
      week: { start: '2026-11-23', end: '2026-11-29' },
      previousWeek: { start: '2026-11-16', end: '2026-11-22' },
      averageWeeks: { start: '2026-10-26', end: '2026-11-22' },
      complete: true,
      metrics: [],
      channels: [],
      campaigns: [],
      freshness: [],
    };
    const { requests, client } = api((url) =>
      url.pathname.endsWith('/anomalies') ? Response.json({ items: [] }) : Response.json(summary),
    );
    expect(await client.weeklySummary('t1', TENANT, BRAND, '2026-11-23')).toEqual(summary);
    await client.weeklySummary('t1', TENANT, BRAND, undefined);
    expect(await client.anomalies('t1', TENANT, BRAND, 'open')).toEqual([]);
    await client.anomalies('t1', TENANT, BRAND, undefined);
    expect(requests.map((r) => `${r.url.pathname}${r.url.search}`)).toEqual([
      `/v1/tenants/${TENANT}/brands/${BRAND}/reports/weekly?weekStart=2026-11-23`,
      `/v1/tenants/${TENANT}/brands/${BRAND}/reports/weekly`,
      `/v1/tenants/${TENANT}/brands/${BRAND}/anomalies?limit=100&status=open`,
      `/v1/tenants/${TENANT}/brands/${BRAND}/anomalies?limit=100`,
    ]);
    expect(new Set(requests.map((r) => r.authorization))).toEqual(new Set(['Bearer t1']));
  });

  it('reads what the channels did, for the week asked for or the last one (ADR 0081)', async () => {
    const results = {
      week: { start: '2026-11-23', end: '2026-11-29' },
      previousWeek: { start: '2026-11-16', end: '2026-11-22' },
      postDays: 90,
      channels: [],
    };
    const { requests, client } = api(() => Response.json(results));
    expect(await client.channelResults('t1', TENANT, BRAND, '2026-11-23')).toEqual(results);
    await client.channelResults('t1', TENANT, BRAND, undefined);
    expect(requests.map((r) => `${r.url.pathname}${r.url.search}`)).toEqual([
      `/v1/tenants/${TENANT}/brands/${BRAND}/reports/channels?weekStart=2026-11-23`,
      `/v1/tenants/${TENANT}/brands/${BRAND}/reports/channels`,
    ]);
  });

  it('refuses a weekly summary that breaks the contract', async () => {
    const { client } = api(() => Response.json({ week: { start: 'x' } }));
    await expect(client.weeklySummary('t', TENANT, BRAND, undefined)).rejects.toMatchObject({
      code: 'UNEXPECTED_RESPONSE',
    });
  });

  it('lists, adds and changes promotions, refusing a malformed answer (ADR 0058)', async () => {
    const promotion = {
      id: DOCUMENT,
      name: 'บัตรของขวัญ',
      offer: 'บัตร 1,000 บาท',
      startsOn: '2026-12-06',
      active: true,
      state: 'running',
      origin: 'found',
      createdAt: '2026-12-06T03:00:00.000Z',
      updatedAt: '2026-12-06T03:00:00.000Z',
    };
    const { requests, client } = api((_url, init) =>
      Response.json(init?.method === 'GET' ? { items: [promotion] } : promotion, {
        status: init?.method === 'POST' ? 201 : 200,
      }),
    );
    expect(await client.promotions('t1', TENANT, BRAND)).toEqual([promotion]);
    await client.addPromotion('t1', TENANT, BRAND, {
      name: 'บัตรของขวัญ',
      offer: 'บัตร 1,000 บาท',
      origin: 'found',
      endsOn: undefined,
    });
    await client.updatePromotion('t1', TENANT, BRAND, DOCUMENT, { active: false, endsOn: null });
    const base = `/v1/tenants/${TENANT}/brands/${BRAND}/promotions`;
    expect(requests.map((r) => [r.method, r.url.pathname, r.body])).toEqual([
      ['GET', base, undefined],
      ['POST', base, { name: 'บัตรของขวัญ', offer: 'บัตร 1,000 บาท', origin: 'found' }],
      ['PATCH', `${base}/${DOCUMENT}`, { active: false, endsOn: null }],
    ]);
    await expect(
      client.updatePromotion('t1', TENANT, BRAND, '../members', { active: true }),
    ).rejects.toThrow();
    const broken = api(() => Response.json({ items: [{ ...promotion, state: 'paused' }] }));
    await expect(broken.client.promotions('t', TENANT, BRAND)).rejects.toMatchObject({
      code: 'UNEXPECTED_RESPONSE',
    });
  });

  it('reads and writes Brand Brain with the caller token', async () => {
    const version = {
      version: 3,
      status: 'draft',
      createdBy: { type: 'user', id: 'u' },
      createdAt: '2026-12-01T00:00:00.000Z',
    };
    const { requests, client } = api((url, init) => {
      if (url.pathname.endsWith('/documents')) return Response.json({ items: [] });
      if (url.pathname.endsWith('/text'))
        return Response.json({
          documentId: DOCUMENT,
          kind: 'faq',
          title: 'FAQ',
          totalChunks: 1,
          chunks: [{ ordinal: 0, content: 'x' }],
        });
      if (url.pathname.endsWith('/search')) return Response.json({ hits: [] });
      if (url.pathname.endsWith('/profiles') && init?.method === 'GET')
        return Response.json({ items: [version] });
      return Response.json({ ...version, profile: PROFILE });
    });
    await client.brandDocuments('t1', TENANT, BRAND);
    expect(
      await client.documentText('t1', TENANT, BRAND, DOCUMENT, { fromChunk: 4, maxChunks: 10 }),
    ).toMatchObject({ totalChunks: 1 });
    await client.searchBrand('t1', TENANT, BRAND, { text: 'ราคา', limit: 5 });
    expect(await client.brandProfiles('t1', TENANT, BRAND)).toEqual([version]);
    await client.brandProfile('t1', TENANT, BRAND);
    await client.brandProfile('t1', TENANT, BRAND, 7);
    expect(await client.saveProfileDraft('t1', TENANT, BRAND, PROFILE)).toMatchObject({
      version: 3,
      profile: PROFILE,
    });

    const brand = `/v1/tenants/${TENANT}/brands/${BRAND}`;
    expect(requests.map((r) => [r.method, `${r.url.pathname}${r.url.search}`])).toEqual([
      ['GET', `${brand}/documents?limit=100`],
      ['GET', `${brand}/documents/${DOCUMENT}/text?fromChunk=4&maxChunks=10`],
      ['POST', `${brand}/search`],
      ['GET', `${brand}/profiles`],
      ['GET', `${brand}/profiles/approved`],
      ['GET', `${brand}/profiles/7`],
      ['POST', `${brand}/profiles`],
    ]);
    expect(requests[2]).toMatchObject({
      contentType: 'application/json',
      body: { query: 'ราคา', limit: 5 },
    });
    expect(requests[6]?.body).toEqual({ profile: PROFILE });
    expect(requests[0]?.contentType).toBeNull();
    expect(new Set(requests.map((r) => r.authorization))).toEqual(new Set(['Bearer t1']));
  });

  it('reads readiness, adds a document and records a requirement status with the caller token', async () => {
    const readiness = {
      score: 10,
      engines: [{ engine: 'media', label: 'โฆษณา', ready: false, score: 0, openBlockers: [] }],
      requirements: [],
    };
    const requirement = {
      key: 'media.approved_budget',
      engine: 'media',
      label: 'งบ',
      howToObtain: 'ถาม',
      level: 'blocker',
      source: 'manual',
      status: 'requested',
      owner: 'client',
    };
    const document = { id: DOCUMENT, kind: 'website', title: 'Home', status: 'pending' };
    let documentStatus = 201;
    const { requests, client } = api((url, init) => {
      if (url.pathname.endsWith('/readiness')) return Response.json(readiness);
      if (init?.method === 'PUT') return Response.json(requirement);
      return Response.json(document, { status: documentStatus });
    });
    expect(await client.dataReadiness('t1', TENANT, BRAND)).toEqual(readiness);
    expect(
      await client.addBrandDocument('t1', TENANT, BRAND, {
        kind: 'website',
        title: 'Home',
        text: 'Welcome',
        sourceUri: 'https://example.com/',
      }),
    ).toEqual({ document, created: true });
    documentStatus = 200;
    expect(
      await client.addBrandDocument('t1', TENANT, BRAND, { kind: 'note', title: 'N', text: 'x' }),
    ).toEqual({ document, created: false });
    expect(
      await client.setRequirementStatus('t1', TENANT, BRAND, 'media.approved_budget', {
        status: 'requested',
        owner: 'client',
        note: 'ถามแล้ว',
        evidenceUrl: 'https://example.com/a',
      }),
    ).toEqual(requirement);
    await client.setRequirementStatus('t1', TENANT, BRAND, 'booking.services', {
      status: 'provided',
    });

    const brand = `/v1/tenants/${TENANT}/brands/${BRAND}`;
    expect(requests.map((r) => [r.method, r.url.pathname])).toEqual([
      ['GET', `${brand}/onboarding/readiness`],
      ['POST', `${brand}/documents`],
      ['POST', `${brand}/documents`],
      ['PUT', `${brand}/onboarding/requirements/media.approved_budget`],
      ['PUT', `${brand}/onboarding/requirements/booking.services`],
    ]);
    expect(requests[1]?.body).toEqual({
      kind: 'website',
      title: 'Home',
      text: 'Welcome',
      sourceUri: 'https://example.com/',
    });
    expect(requests[2]?.body).toEqual({ kind: 'note', title: 'N', text: 'x' });
    expect(requests[3]?.body).toEqual({
      status: 'requested',
      owner: 'client',
      note: 'ถามแล้ว',
      evidenceUrl: 'https://example.com/a',
    });
    expect(requests[4]?.body).toEqual({ status: 'provided' });
    expect(new Set(requests.map((r) => r.authorization))).toEqual(new Set(['Bearer t1']));
  });

  it('reads and writes content with the caller token, sending only the fields given', async () => {
    const metrics = {
      reach: 10,
      engagements: 2,
      linkClicks: 1,
      bookings: 0,
      saves: 3,
      shares: 1,
      recordedAt: '2026-12-03T03:00:00.000Z',
    };
    const summary = {
      items: [
        {
          format: 'caption',
          channel: 'instagram',
          published: 1,
          measured: 1,
          reach: 10,
          engagements: 2,
          linkClicks: 1,
          bookings: 0,
          saves: 3,
          shares: 1,
        },
      ],
    };
    const { requests, client } = api((url) => {
      if (url.pathname.endsWith('/content/items') && url.search !== '')
        return Response.json({ items: [CONTENT_ITEM] });
      if (url.pathname.endsWith('/guardrail-check')) return Response.json(GUARDRAIL_CHECK);
      if (url.pathname.endsWith('/calendar'))
        return Response.json({ period: 'week', from: '2026-11-30', to: '2026-12-07', items: [] });
      if (url.pathname.endsWith('/metrics')) return Response.json(metrics);
      if (url.pathname.endsWith('/summary')) return Response.json(summary);
      return Response.json(CONTENT_ITEM);
    });
    expect(await client.contentItems('t1', TENANT, BRAND, { limit: 20 })).toEqual([CONTENT_ITEM]);
    await client.contentItems('t1', TENANT, BRAND, { status: 'draft', limit: 5 });
    expect(await client.contentItem('t1', TENANT, BRAND, ITEM)).toEqual(CONTENT_ITEM);
    await client.createContentDraft('t1', TENANT, BRAND, {
      format: 'caption',
      channel: 'instagram',
      audience: 'b2c',
      language: 'th',
      title: 'T',
      body: 'B',
      mediaNotes: undefined,
    });
    await client.updateContent('t1', TENANT, BRAND, ITEM, { body: 'ใหม่', hashtags: undefined });
    expect(await client.checkContent('t1', TENANT, BRAND, ITEM)).toEqual(GUARDRAIL_CHECK);
    await client.submitContent('t1', TENANT, BRAND, ITEM);
    expect(
      await client.contentCalendar('t1', TENANT, BRAND, { period: 'month', date: '2026-12-02' }),
    ).toMatchObject({ from: '2026-11-30' });
    expect(
      await client.recordContentMetrics('t1', TENANT, BRAND, ITEM, {
        reach: 10,
        engagements: 2,
        linkClicks: 1,
        bookings: 0,
      }),
    ).toEqual(metrics);
    expect(
      await client.contentSummary('t1', TENANT, BRAND, { from: '2026-12-01', to: '2026-12-31' }),
    ).toEqual(summary.items);

    const content = `/v1/tenants/${TENANT}/brands/${BRAND}/content`;
    expect(requests.map((r) => [r.method, `${r.url.pathname}${r.url.search}`])).toEqual([
      ['GET', `${content}/items?limit=20`],
      ['GET', `${content}/items?limit=5&status=draft`],
      ['GET', `${content}/items/${ITEM}`],
      ['POST', `${content}/items`],
      ['PATCH', `${content}/items/${ITEM}`],
      ['POST', `${content}/items/${ITEM}/guardrail-check`],
      ['POST', `${content}/items/${ITEM}/submit`],
      ['GET', `${content}/calendar?period=month&date=2026-12-02`],
      ['PUT', `${content}/items/${ITEM}/metrics`],
      ['GET', `${content}/metrics/summary?from=2026-12-01&to=2026-12-31`],
    ]);
    expect(requests[3]?.body).toEqual({
      status: 'draft',
      format: 'caption',
      channel: 'instagram',
      audience: 'b2c',
      language: 'th',
      title: 'T',
      body: 'B',
    });
    expect(requests[4]?.body).toEqual({ body: 'ใหม่' });
    expect(requests[8]?.body).toEqual({ reach: 10, engagements: 2, linkClicks: 1, bookings: 0 });
    expect(new Set(requests.map((r) => r.authorization))).toEqual(new Set(['Bearer t1']));
  });

  it('never builds a content path from an id that is not a UUID or a date that is not one', async () => {
    const { requests, client } = api(() => Response.json({}));
    await expect(client.contentItem('t', TENANT, BRAND, '../admin')).rejects.toThrow();
    await expect(
      client.contentCalendar('t', TENANT, BRAND, { period: 'week', date: 'soon' }),
    ).rejects.toThrow();
    await expect(
      client.contentSummary('t', TENANT, BRAND, { from: '2026-12-01', to: 'x' }),
    ).rejects.toThrow();
    expect(requests).toEqual([]);
  });

  it('reads, adds, learns and sets the status of inspiration links with the caller token', async () => {
    const { requests, client } = api((url, init) => {
      if (url.pathname.endsWith('/inspiration') && init?.method === 'GET') {
        return Response.json({ items: [INSPIRATION_LINK] });
      }
      if (url.pathname.endsWith('/inspiration')) {
        return Response.json({
          added: [INSPIRATION_LINK],
          duplicates: [],
          restored: [],
          rejected: [{ input: 'x', reason: 'invalid' }],
        });
      }
      return Response.json(INSPIRATION_LINK);
    });
    expect(await client.inspirationLinks('t1', TENANT, BRAND, { limit: 50 })).toMatchObject([
      { id: LINK, platform: 'instagram' },
    ]);
    await client.inspirationLinks('t1', TENANT, BRAND, { status: 'learned', limit: 5 });
    expect(
      await client.addInspirationLinks('t1', TENANT, BRAND, {
        text: 'https://www.instagram.com/p/AAA/',
        links: undefined,
        note: 'ชอบโทนสี',
      }),
    ).toMatchObject({ added: [{ id: LINK }], rejected: [{ reason: 'invalid' }] });
    await client.learnInspirationLink('t1', TENANT, BRAND, LINK, { summary: 's', takeaway: 't' });
    await client.setInspirationLinkStatus('t1', TENANT, BRAND, LINK, 'dismissed');
    await expect(
      client.setInspirationLinkStatus('t1', TENANT, BRAND, 'not-a-uuid', 'new'),
    ).rejects.toThrow();

    const board = `/v1/tenants/${TENANT}/brands/${BRAND}/growth/inspiration`;
    expect(requests.map((r) => [r.method, `${r.url.pathname}${r.url.search}`])).toEqual([
      ['GET', `${board}?limit=50`],
      ['GET', `${board}?limit=5&status=learned`],
      ['POST', board],
      ['POST', `${board}/${LINK}/learned`],
      ['POST', `${board}/${LINK}/status`],
    ]);
    // A chat adds as a chat; the API would refuse any other source for this route.
    expect(requests[2]?.body).toEqual({
      text: 'https://www.instagram.com/p/AAA/',
      note: 'ชอบโทนสี',
      source: 'chat',
    });
    expect(requests.every((r) => r.authorization === 'Bearer t1')).toBe(true);
  });

  it('never builds a path from a requirement key outside the key format', async () => {
    const { requests, client } = api(() => Response.json({}));
    await expect(
      client.setRequirementStatus('t', TENANT, BRAND, 'media/../admin', { status: 'provided' }),
    ).rejects.toThrow();
    expect(requests).toEqual([]);
  });

  it('refuses a stored profile outside the schema and a bad version or document id', async () => {
    const { requests, client } = api(() =>
      Response.json({
        version: 1,
        status: 'approved',
        createdBy: { type: 'user', id: 'u' },
        createdAt: '2026-12-01T00:00:00.000Z',
        profile: { identity: {} },
      }),
    );
    await expect(client.brandProfile('t', TENANT, BRAND)).rejects.toMatchObject({
      code: 'UNEXPECTED_RESPONSE',
    });
    requests.length = 0;
    await expect(client.brandProfile('t', TENANT, BRAND, 0)).rejects.toThrow();
    await expect(
      client.documentText('t', TENANT, BRAND, '../x', { fromChunk: 0, maxChunks: 1 }),
    ).rejects.toThrow();
    expect(requests).toEqual([]);
  });

  it('keeps the rejected field paths, never the values', async () => {
    const { client } = api(() =>
      Response.json(
        {
          code: 'VALIDATION_FAILED',
          issues: Array.from({ length: 12 }, (_, i) => ({ path: `/p${String(i)}`, message: 'm' })),
        },
        { status: 400 },
      ),
    );
    const error = await client
      .saveProfileDraft('t', TENANT, BRAND, PROFILE)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).paths).toEqual(
      Array.from({ length: 10 }, (_, i) => `/p${String(i)}`),
    );
  });

  it('turns a problem response into an ApiError with its code', async () => {
    const { client } = api(() =>
      Response.json({ code: 'FORBIDDEN', title: 'no' }, { status: 403 }),
    );
    await expect(client.brands('t', TENANT)).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
  });

  it('keeps the reason a refusal names, and only a short one', async () => {
    const { client } = api(() =>
      Response.json(
        { code: 'CONFLICT', title: 'no', details: { reason: 'insufficient_evidence' } },
        { status: 409 },
      ),
    );
    await expect(client.growthSettings('t', TENANT, BRAND)).rejects.toMatchObject({
      status: 409,
      reason: 'insufficient_evidence',
    });
    const { client: plain } = api(() => Response.json({ code: 'CONFLICT' }, { status: 409 }));
    await expect(plain.growthSettings('t', TENANT, BRAND)).rejects.toMatchObject({
      reason: undefined,
    });
  });

  it('reads and writes the growth loop with the caller token, sending only the fields given', async () => {
    const settings = {
      landingPages: {
        default: null,
        line_add: null,
        booking_request: null,
        quote_request: 'https://brand.example/survey',
        b2b_quote: null,
        phone_call: null,
        form_lead: null,
        purchase: null,
      },
      halfLifeWeeks: 6,
      staleAfterWeeks: 8,
    };
    const { requests, client } = api((url, init) => {
      if (url.pathname.endsWith('/trends') && init?.method === 'POST')
        return Response.json({ signal: TREND_SIGNAL, created: false });
      if (url.pathname.endsWith('/trends')) return Response.json({ items: [TREND_SIGNAL] });
      if (url.pathname.endsWith('/scorecard')) return Response.json(SCORECARD);
      if (url.pathname.endsWith('/settings')) return Response.json(settings);
      if (url.pathname.endsWith('/lessons') && init?.method === 'GET')
        return Response.json({ items: [lessonRecord()] });
      return Response.json(lessonRecord(), { status: 201 });
    });
    expect(await client.trends('t1', TENANT, BRAND, { limit: 50 })).toMatchObject([
      { id: SIGNAL, state: 'rising' },
    ]);
    await client.trends('t1', TENANT, BRAND, { status: 'new', state: 'faded', limit: 5 });
    expect(
      await client.recordTrendSignal('t1', TENANT, BRAND, {
        topic: 't',
        summary: 's',
        sourceType: 'news',
        sourceUrl: 'https://news.example/a',
        metricText: 'm',
        observedOn: '2026-12-01',
        relatedOffer: undefined,
        relatedAudience: 'HR teams',
      }),
    ).toMatchObject({ created: false, signal: { id: SIGNAL } });
    expect(await client.growthScorecard('t1', TENANT, BRAND, 8)).toMatchObject({
      halfLifeWeeks: 6,
      abTests: [{ winner: 'a' }],
    });
    await client.lessons('t1', TENANT, BRAND, { limit: 200 });
    await client.lessons('t1', TENANT, BRAND, { status: 'stale', limit: 10 });
    expect(
      await client.proposeLesson('t1', TENANT, BRAND, {
        statement: 's',
        area: 'hook',
        metric: 'leads_per_item',
        direction: 'higher',
        scope: { hookType: 'question', format: undefined },
        evidence: { itemIds: [ITEM], reviewerComments: undefined },
        evidenceFrom: '2026-11-01',
        evidenceTo: '2026-11-30',
      }),
    ).toMatchObject({ id: LESSON, status: 'proposed' });
    await client.proposeLessonRetirement('t1', TENANT, BRAND, LESSON);
    expect(await client.growthSettings('t1', TENANT, BRAND)).toEqual(settings);

    const growth = `/v1/tenants/${TENANT}/brands/${BRAND}/growth`;
    expect(requests.map((r) => [r.method, `${r.url.pathname}${r.url.search}`])).toEqual([
      ['GET', `${growth}/trends?limit=50`],
      ['GET', `${growth}/trends?limit=5&status=new&state=faded`],
      ['POST', `${growth}/trends`],
      ['GET', `${growth}/scorecard?weeks=8`],
      ['GET', `${growth}/lessons?limit=200`],
      ['GET', `${growth}/lessons?limit=10&status=stale`],
      ['POST', `${growth}/lessons`],
      ['POST', `${growth}/lessons/${LESSON}/propose-retirement`],
      ['GET', `${growth}/settings`],
    ]);
    expect(new Set(requests.map((r) => r.authorization))).toEqual(new Set(['Bearer t1']));
    expect(requests[2]?.body).toEqual({
      topic: 't',
      summary: 's',
      sourceType: 'news',
      sourceUrl: 'https://news.example/a',
      metricText: 'm',
      observedOn: '2026-12-01',
      relatedAudience: 'HR teams',
    });
    expect(requests[6]?.body).toEqual({
      statement: 's',
      area: 'hook',
      metric: 'leads_per_item',
      direction: 'higher',
      scope: { hookType: 'question' },
      evidence: { itemIds: [ITEM] },
      evidenceFrom: '2026-11-01',
      evidenceTo: '2026-11-30',
    });
  });

  it('asks for winning examples and next tests with the caller token, sending only the fields given', async () => {
    const { requests, client } = api((url) =>
      url.pathname.endsWith('/examples')
        ? Response.json(WINNING_EXAMPLES)
        : Response.json(NEXT_TESTS),
    );
    expect(
      await client.winningExamples('t1', TENANT, BRAND, {
        topic: 'นอน',
        goal: 'line_add',
        format: undefined,
        limit: 3,
      }),
    ).toMatchObject({ status: 'ok', examples: [{ leads: 7 }] });
    expect(await client.nextTests('t1', TENANT, BRAND, { slots: 5 })).toMatchObject({
      status: 'ok',
      trials: 16,
    });
    await client.nextTests('t1', TENANT, BRAND, { slots: 3, channel: 'tiktok' });
    const growth = `/v1/tenants/${TENANT}/brands/${BRAND}/growth`;
    expect(requests.map((r) => [r.method, `${r.url.pathname}${r.url.search}`])).toEqual([
      ['POST', `${growth}/examples`],
      ['GET', `${growth}/recommendations?slots=5`],
      ['GET', `${growth}/recommendations?slots=3&channel=tiktok`],
    ]);
    expect(requests[0]?.body).toEqual({ topic: 'นอน', goal: 'line_add', limit: 3 });
    expect(new Set(requests.map((r) => r.authorization))).toEqual(new Set(['Bearer t1']));
  });

  it('never builds a growth path from an id that is not a UUID, and refuses a scorecard off contract', async () => {
    const { requests, client } = api(() => Response.json({ today: 'x' }));
    await expect(client.proposeLessonRetirement('t', TENANT, BRAND, '../x')).rejects.toThrow();
    await expect(client.trends('t', '../x', BRAND, { limit: 1 })).rejects.toThrow();
    expect(requests).toEqual([]);
    await expect(client.growthScorecard('t', TENANT, BRAND, 12)).rejects.toMatchObject({
      code: 'UNEXPECTED_RESPONSE',
    });
  });

  it('reports an error without a readable body as UNKNOWN', async () => {
    const { client } = api(() => new Response('gateway down', { status: 502 }));
    await expect(client.workspaces('t')).rejects.toMatchObject({ status: 502, code: 'UNKNOWN' });
  });

  it('refuses an answer outside the contract', async () => {
    const { client } = api(() => Response.json({ memberships: 'nope' }));
    const error = await client.workspaces('t').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
  });

  describe('Meta Ads daily', () => {
    const ROW = {
      date: '2026-11-01',
      adAccount: 'act_42',
      campaignId: '120200000000001',
      campaignName: 'Sound bath — Bangkok',
      impressions: 12000,
      clicks: 340,
      spendMinor: 125050,
      currency: 'THB',
      leads: 9,
      purchases: 2,
      purchaseValueMinor: 500000,
    };
    const range = { from: '2026-11-01', to: '2026-11-28' };

    it('returns the campaign days as the API sent them', async () => {
      const { client } = api(() => Response.json({ items: [ROW] }));
      expect(await client.metaAdsDaily('t', TENANT, BRAND, range)).toEqual([ROW]);
    });

    it.each([
      ['a fractional spend', { spendMinor: 1250.5 }],
      ['a negative count', { clicks: -1 }],
      ['a lowercase currency', { currency: 'thb' }],
      ['a missing campaign name', { campaignName: undefined }],
    ])('refuses %s', async (_case, change) => {
      const { client } = api(() => Response.json({ items: [{ ...ROW, ...change }] }));
      await expect(client.metaAdsDaily('t', TENANT, BRAND, range)).rejects.toMatchObject({
        code: 'UNEXPECTED_RESPONSE',
      });
    });
  });

  it('reads the booking catalogue, slots and bookings, and requests a booking as chat', async () => {
    const booking = {
      id: BRAND,
      serviceId: BRAND,
      providerId: BRAND,
      areaId: BRAND,
      startsAt: '2026-12-07T03:00:00.000Z',
      endsAt: '2026-12-07T04:00:00.000Z',
      blockedFrom: '2026-12-07T02:30:00.000Z',
      blockedUntil: '2026-12-07T04:45:00.000Z',
      status: 'requested',
      channel: 'chat',
      priceMinor: 100,
      currency: 'THB',
      createdBy: { type: 'user', id: 'u' },
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const { requests, client } = api((url, init) => {
      if (url.pathname.endsWith('/booking/services'))
        return Response.json({
          items: [
            {
              id: BRAND,
              name: 'S',
              durationMinutes: 60,
              bufferMinutes: 0,
              priceMinor: 100,
              currency: 'THB',
              audience: 'b2c',
              active: true,
              createdAt: '2026-12-01T00:00:00.000Z',
            },
          ],
        });
      if (url.pathname.endsWith('/booking/areas'))
        return Response.json({
          items: [{ id: BRAND, name: 'A', travelMinutes: 30, active: true }],
        });
      if (url.pathname.endsWith('/booking/providers'))
        return Response.json({
          items: [{ id: BRAND, displayName: 'P', active: true, serviceIds: [BRAND] }],
        });
      if (url.pathname.endsWith('/booking/availability')) return Response.json({ items: [] });
      if (init?.method === 'POST') return Response.json(booking, { status: 201 });
      return Response.json({ items: [booking], nextCursor: 'abc' });
    });
    const catalogue = await client.bookingCatalogue('t1', TENANT, BRAND);
    expect(catalogue.services).toHaveLength(1);
    expect(catalogue.areas[0]?.travelMinutes).toBe(30);
    expect(catalogue.providers[0]?.serviceIds).toEqual([BRAND]);
    expect(
      await client.freeSlots('t1', TENANT, BRAND, {
        serviceId: BRAND,
        areaId: BRAND,
        from: '2026-12-07',
        to: '2026-12-08',
        providerId: BRAND,
      }),
    ).toEqual([]);
    const page = await client.bookings('t1', TENANT, BRAND, {
      from: '2026-12-07T00:00:00+07:00',
      to: '2026-12-08T00:00:00+07:00',
      statuses: ['requested', 'confirmed'],
      limit: 50,
    });
    expect(page).toMatchObject({ truncated: true, items: [{ id: BRAND, status: 'requested' }] });
    expect(page.items[0]).not.toHaveProperty('blockedFrom');
    await client.bookings('t1', TENANT, BRAND, {
      from: '2026-12-07T00:00:00+07:00',
      to: '2026-12-08T00:00:00+07:00',
      limit: 50,
    });
    expect(
      await client.requestBooking('t1', TENANT, BRAND, {
        serviceId: BRAND,
        areaId: BRAND,
        providerId: BRAND,
        startsAt: '2026-12-07T03:00:00.000Z',
      }),
    ).toMatchObject({ status: 'requested' });

    const base = `/v1/tenants/${TENANT}/brands/${BRAND}/booking`;
    expect(requests.map((r) => `${r.method} ${r.url.pathname}${r.url.search}`)).toEqual([
      `GET ${base}/services`,
      `GET ${base}/areas`,
      `GET ${base}/providers`,
      `GET ${base}/availability?serviceId=${BRAND}&areaId=${BRAND}&from=2026-12-07&to=2026-12-08&providerId=${BRAND}`,
      `GET ${base}/bookings?from=2026-12-07T00%3A00%3A00%2B07%3A00&to=2026-12-08T00%3A00%3A00%2B07%3A00&limit=50&status=requested%2Cconfirmed`,
      `GET ${base}/bookings?from=2026-12-07T00%3A00%3A00%2B07%3A00&to=2026-12-08T00%3A00%3A00%2B07%3A00&limit=50`,
      `POST ${base}/bookings`,
    ]);
    expect(requests.at(-1)?.body).toEqual({
      serviceId: BRAND,
      areaId: BRAND,
      providerId: BRAND,
      startsAt: '2026-12-07T03:00:00.000Z',
      channel: 'chat',
    });
  });

  it('never builds a path from an id that is not a UUID', async () => {
    const { requests, client } = api(() => Response.json({ items: [] }));
    await expect(client.brands('t', '../../admin')).rejects.toThrow();
    expect(requests).toEqual([]);
  });
});
