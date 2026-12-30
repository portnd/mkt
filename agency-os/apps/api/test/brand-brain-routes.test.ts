import { AppError, err } from '@agency-os/kernel';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  ROLES,
  roleGrants,
  type Permission,
  type Role,
} from '../src/auth/permissions.js';
import { encodeIdCursor } from '../src/http/cursor.js';
import {
  ALICE,
  BRAND_1,
  createTestApi,
  DOCUMENT_1,
  EXTRACTION_1,
  profileView,
  PROMOTION_1,
  promotionView,
  TENANT_A,
  type TestApi,
} from './fakes.js';

const BASE = `/v1/tenants/${TENANT_A}/brands`;
const DOC_URL = `${BASE}/${BRAND_1}/documents/${DOCUMENT_1}`;

interface RouteCase {
  readonly name: string;
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly url: string;
  readonly permission: Permission;
  readonly payload?: Record<string, unknown>;
  readonly status: number;
}

/** Every Brand Brain route with a valid request and the permission it must require. */
const ROUTES: readonly RouteCase[] = [
  { name: 'list brands', method: 'GET', url: BASE, permission: 'brand.read', status: 200 },
  {
    name: 'create brand',
    method: 'POST',
    url: BASE,
    permission: 'brand.write',
    payload: { name: 'Sonora' },
    status: 201,
  },
  {
    name: 'get brand',
    method: 'GET',
    url: `${BASE}/${BRAND_1}`,
    permission: 'brand.read',
    status: 200,
  },
  {
    name: 'set business model',
    method: 'PUT',
    url: `${BASE}/${BRAND_1}/business-model`,
    permission: 'brand.profile.approve',
    payload: { businessModel: 'quote_project', claimPacks: ['financial_return'] },
    status: 200,
  },
  {
    name: 'set tools',
    method: 'PUT',
    url: `${BASE}/${BRAND_1}/tools`,
    permission: 'brand.profile.approve',
    payload: { tools: ['booking'] },
    status: 200,
  },
  {
    name: 'set report channels',
    method: 'PUT',
    url: `${BASE}/${BRAND_1}/report-channels`,
    permission: 'brand.profile.approve',
    payload: { channels: ['instagram'] },
    status: 200,
  },
  {
    name: 'list promotions',
    method: 'GET',
    url: `${BASE}/${BRAND_1}/promotions`,
    permission: 'brand.read',
    status: 200,
  },
  {
    name: 'add promotion',
    method: 'POST',
    url: `${BASE}/${BRAND_1}/promotions`,
    permission: 'brand.promotion.write',
    payload: { name: 'บัตรของขวัญ', offer: 'บัตร 1,000 บาท' },
    status: 201,
  },
  {
    name: 'switch promotion',
    method: 'PATCH',
    url: `${BASE}/${BRAND_1}/promotions/${PROMOTION_1}`,
    permission: 'brand.promotion.write',
    payload: { active: false },
    status: 200,
  },
  {
    name: 'list documents',
    method: 'GET',
    url: `${BASE}/${BRAND_1}/documents`,
    permission: 'brand.read',
    status: 200,
  },
  {
    name: 'add document',
    method: 'POST',
    url: `${BASE}/${BRAND_1}/documents`,
    permission: 'brand.write',
    payload: { kind: 'faq', title: 'FAQ', text: 'ต้องเตรียมตัวอย่างไร' },
    status: 201,
  },
  {
    name: 'erase document',
    method: 'DELETE',
    url: `${DOC_URL}?reason=data_subject_request`,
    permission: 'brand.erase',
    status: 204,
  },
  {
    name: 'read document text',
    method: 'GET',
    url: `${DOC_URL}/text`,
    permission: 'brand.read',
    status: 200,
  },
  {
    name: 'search',
    method: 'POST',
    url: `${BASE}/${BRAND_1}/search`,
    permission: 'brand.read',
    payload: { query: 'ราคา session ที่บ้าน' },
    status: 200,
  },
  {
    name: 'list profiles',
    method: 'GET',
    url: `${BASE}/${BRAND_1}/profiles`,
    permission: 'brand.read',
    status: 200,
  },
  {
    name: 'save profile draft',
    method: 'POST',
    url: `${BASE}/${BRAND_1}/profiles`,
    permission: 'brand.write',
    payload: { profile: profileView().profile },
    status: 201,
  },
  {
    name: 'get approved profile',
    method: 'GET',
    url: `${BASE}/${BRAND_1}/profiles/approved`,
    permission: 'brand.read',
    status: 200,
  },
  {
    name: 'get profile version',
    method: 'GET',
    url: `${BASE}/${BRAND_1}/profiles/1`,
    permission: 'brand.read',
    status: 200,
  },
  {
    name: 'request profile extraction',
    method: 'POST',
    url: `${BASE}/${BRAND_1}/profile-extractions`,
    permission: 'brand.write',
    status: 202,
  },
  {
    name: 'get profile extraction',
    method: 'GET',
    url: `${BASE}/${BRAND_1}/profile-extractions/${EXTRACTION_1}`,
    permission: 'brand.read',
    status: 200,
  },
  {
    name: 'approve profile',
    method: 'POST',
    url: `${BASE}/${BRAND_1}/profiles/1/approval`,
    permission: 'brand.profile.approve',
    status: 200,
  },
];

describe('Brand Brain routes', () => {
  let api: TestApi;
  let token: string;

  beforeAll(async () => {
    api = await createTestApi();
    token = await api.tokenFor('idp|alice');
  });

  afterAll(async () => {
    await api.app.close();
  });

  beforeEach(() => {
    api.brandBrainPort.calls.length = 0;
    api.brandBrainPort.next = undefined;
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
  });

  const send = (route: Pick<RouteCase, 'method' | 'url' | 'payload'>, auth = true) =>
    api.app.inject({
      method: route.method,
      url: route.url,
      ...(auth && { headers: { authorization: `Bearer ${token}` } }),
      ...(route.payload !== undefined && { payload: route.payload }),
    });

  const asRole = (role: Role) => {
    api.world.roles.set(`${ALICE}:${TENANT_A}`, role);
  };

  it('declares a Brand Brain permission for every route', () => {
    const brandPermissions = PERMISSIONS.filter((p) => p.startsWith('brand.'));
    expect(new Set(ROUTES.map((r) => r.permission))).toEqual(new Set(brandPermissions));
  });

  describe('authorization matrix (every role × every route)', () => {
    const cases = ROUTES.flatMap((route) =>
      ROLES.map((role) => ({ route, role, allowed: roleGrants(role, route.permission) })),
    );
    const allowed = cases
      .filter((c) => c.allowed)
      .map((c) => [c.route.name, c.role, c.route] as const);
    const denied = cases
      .filter((c) => !c.allowed)
      .map((c) => [c.route.name, c.role, c.route] as const);

    it('exercises both outcomes', () => {
      expect(allowed.length).toBeGreaterThan(0);
      expect(denied.length).toBeGreaterThan(0);
      expect(allowed.length + denied.length).toBe(ROUTES.length * ROLES.length);
    });

    it.each(allowed)('%s as %s is allowed', async (_name, role, route) => {
      asRole(role);
      const response = await send(route);
      expect(response.statusCode).toBe(route.status);
      expect(api.brandBrainPort.calls).toHaveLength(1);
    });

    it.each(denied)(
      '%s as %s is forbidden before the module is called',
      async (_name, role, route) => {
        asRole(role);
        const response = await send(route);
        expect(response.statusCode).toBe(403);
        expect(response.json()).toMatchObject({ code: 'FORBIDDEN' });
        expect(api.brandBrainPort.calls).toHaveLength(0);
      },
    );
  });

  it.each(ROUTES)('$name: anonymous callers get 401 and reach nothing', async (route) => {
    const response = await send(route, false);
    expect(response.statusCode).toBe(401);
    expect(api.brandBrainPort.calls).toHaveLength(0);
  });

  it.each(ROUTES)('$name: non-members get 404 for the tenant', async (route) => {
    api.world.roles.delete(`${ALICE}:${TENANT_A}`);
    const response = await send(route);
    expect(response.statusCode).toBe(404);
    expect(api.brandBrainPort.calls).toHaveLength(0);
  });

  describe('promotions (ADR 0058)', () => {
    it('lists them and passes the brand on', async () => {
      const response = await send({ method: 'GET', url: `${BASE}/${BRAND_1}/promotions` });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ items: [promotionView()] });
      expect(api.brandBrainPort.calls[0]).toMatchObject({
        method: 'listPromotions',
        args: [{ tenantId: TENANT_A }, BRAND_1],
      });
    });

    it('passes a new promotion on as sent', async () => {
      const payload = {
        name: 'Holiday Collection',
        offer: 'อาร์ต 1–2 นิ้ว 1,200 บาท',
        startsOn: '2026-11-23',
        endsOn: null,
        origin: 'found',
        sourceUrl: 'https://www.facebook.com/facultynails/posts/2',
      };
      const response = await send({
        method: 'POST',
        url: `${BASE}/${BRAND_1}/promotions`,
        payload,
      });
      expect(response.statusCode).toBe(201);
      expect(api.brandBrainPort.calls[0]?.args[2]).toEqual(payload);
    });

    it.each([
      [{ name: '', offer: 'x' }],
      [{ name: 'x', offer: 'x'.repeat(1_001) }],
      [{ name: 'x', offer: 'x', startsOn: '19/12/2026' }],
      [{ name: 'x', offer: 'x', origin: 'ai' }],
      [{ name: 'x', offer: 'x', active: false }],
    ])('refuses a malformed new promotion %o before the module', async (payload) => {
      const response = await send({
        method: 'POST',
        url: `${BASE}/${BRAND_1}/promotions`,
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(api.brandBrainPort.calls).toHaveLength(0);
    });

    it('passes a change on, and refuses an empty or unknown one', async () => {
      const url = `${BASE}/${BRAND_1}/promotions/${PROMOTION_1}`;
      const switched = await send({
        method: 'PATCH',
        url,
        payload: { active: false, endsOn: null },
      });
      expect(switched.json()).toMatchObject({ active: false, state: 'off' });
      expect(api.brandBrainPort.calls[0]?.args.slice(1)).toEqual([
        BRAND_1,
        PROMOTION_1,
        { active: false, endsOn: null },
      ]);
      for (const payload of [{}, { colour: 'red' }, { active: 'no' }]) {
        expect((await send({ method: 'PATCH', url, payload })).statusCode).toBe(400);
      }
      expect(
        (
          await send({
            method: 'PATCH',
            url: `${BASE}/${BRAND_1}/promotions/nope`,
            payload: { active: true },
          })
        ).statusCode,
      ).toBe(400);
      expect(api.brandBrainPort.calls).toHaveLength(1);
    });

    it('answers 404 when the module does not find it', async () => {
      api.brandBrainPort.next = err(new AppError('NOT_FOUND', 'Promotion not found'));
      const response = await send({
        method: 'PATCH',
        url: `${BASE}/${BRAND_1}/promotions/${PROMOTION_1}`,
        payload: { active: true },
      });
      expect(response.statusCode).toBe(404);
    });
  });

  describe('brands', () => {
    it('pages with an opaque cursor and passes the decoded position on', async () => {
      const first = await send({ method: 'GET', url: `${BASE}?limit=1` });
      expect(first.json()).toEqual({
        items: [
          {
            id: BRAND_1,
            name: 'Sonora Sound Studio',
            businessModel: null,
            claimPacks: [],
            tools: [],
            reportChannels: [],
            createdAt: '2026-12-01T03:00:00.000Z',
          },
        ],
        nextCursor: encodeIdCursor(BRAND_1),
      });
      await send({ method: 'GET', url: `${BASE}?limit=5&cursor=${encodeIdCursor(BRAND_1)}` });
      expect(api.brandBrainPort.calls.at(-1)?.args[1]).toEqual({ limit: 5, after: BRAND_1 });
    });

    it('defaults the page size', async () => {
      await send({ method: 'GET', url: BASE });
      expect(api.brandBrainPort.calls.at(-1)?.args[1]).toEqual({ limit: 20 });
    });

    it.each(['?limit=0', '?limit=101', '?cursor=not!base64', `?cursor=${'a'.repeat(300)}`])(
      'rejects %s',
      async (query) => {
        const response = await send({ method: 'GET', url: `${BASE}${query}` });
        expect(response.statusCode).toBe(400);
        expect(api.brandBrainPort.calls).toHaveLength(0);
      },
    );

    it('rejects a forged cursor before calling the module', async () => {
      const forged = Buffer.from(JSON.stringify({ i: 'x' })).toString('base64url');
      const response = await send({ method: 'GET', url: `${BASE}?cursor=${forged}` });
      expect(response.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
      expect(api.brandBrainPort.calls).toHaveLength(0);
    });

    it.each([{}, { name: '' }, { name: 'x'.repeat(201) }, { name: 'ok', extra: true }])(
      'rejects an invalid create body %#',
      async (payload) => {
        const response = await send({ method: 'POST', url: BASE, payload });
        expect(response.statusCode).toBe(400);
      },
    );

    it('answers 409 for a duplicate name', async () => {
      api.brandBrainPort.next = err(new AppError('CONFLICT', 'exists'));
      const response = await send({ method: 'POST', url: BASE, payload: { name: 'Sonora' } });
      expect(response.statusCode).toBe(409);
    });

    it('sets the business model and claim packs and returns the brand', async () => {
      const response = await send({
        method: 'PUT',
        url: `${BASE}/${BRAND_1}/business-model`,
        payload: { businessModel: 'quote_project', claimPacks: ['financial_return'] },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        id: BRAND_1,
        businessModel: 'quote_project',
        claimPacks: ['financial_return'],
      });
      expect(api.brandBrainPort.calls.at(-1)?.args.slice(1)).toEqual([
        BRAND_1,
        { businessModel: 'quote_project', claimPacks: ['financial_return'] },
      ]);
    });

    it.each([
      {},
      { businessModel: 'solar', claimPacks: [] },
      { businessModel: 'quote_project' },
      { businessModel: 'quote_project', claimPacks: ['none'] },
      { businessModel: null, claimPacks: [] },
      { businessModel: 'quote_project', claimPacks: [], extra: 1 },
      {
        businessModel: 'quote_project',
        claimPacks: ['health_wellness', 'financial_return', 'regulated_finance', 'health_wellness'],
      },
    ])('rejects an invalid business model body %#', async (payload) => {
      const response = await send({
        method: 'PUT',
        url: `${BASE}/${BRAND_1}/business-model`,
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(api.brandBrainPort.calls).toHaveLength(0);
    });

    it('switches extra tools and refuses a name off the list', async () => {
      const set = (payload: Record<string, unknown>) =>
        send({ method: 'PUT', url: `${BASE}/${BRAND_1}/tools`, payload });
      expect((await set({ tools: ['booking'] })).json()).toMatchObject({ tools: ['booking'] });
      expect(api.brandBrainPort.calls.at(-1)?.args.slice(1)).toEqual([BRAND_1, ['booking']]);
      for (const payload of [{}, { tools: ['solar'] }, { tools: [], extra: 1 }]) {
        expect((await set(payload)).statusCode).toBe(400);
      }
      expect(api.brandBrainPort.calls).toHaveLength(1);
    });

    it('chooses report channels and refuses a name off the list', async () => {
      const set = (payload: Record<string, unknown>) =>
        send({ method: 'PUT', url: `${BASE}/${BRAND_1}/report-channels`, payload });
      expect((await set({ channels: ['instagram'] })).json()).toMatchObject({
        reportChannels: ['instagram'],
      });
      expect(api.brandBrainPort.calls.at(-1)?.args.slice(1)).toEqual([BRAND_1, ['instagram']]);
      for (const payload of [{}, { channels: ['tiktok'] }, { channels: [], extra: 1 }]) {
        expect((await set(payload)).statusCode).toBe(400);
      }
      expect(api.brandBrainPort.calls).toHaveLength(1);
    });

    it('answers 404 for an unknown brand and 400 for a malformed id', async () => {
      api.brandBrainPort.next = err(new AppError('NOT_FOUND', 'Brand not found'));
      expect((await send({ method: 'GET', url: `${BASE}/${BRAND_1}` })).statusCode).toBe(404);
      expect((await send({ method: 'GET', url: `${BASE}/not-a-uuid` })).statusCode).toBe(400);
    });
  });

  describe('documents', () => {
    const add = (payload: Record<string, unknown>) =>
      send({ method: 'POST', url: `${BASE}/${BRAND_1}/documents`, payload });
    const valid = { kind: 'faq', title: 'FAQ', text: 'ต้องเตรียมตัวอย่างไร' };

    it('answers 201 for new content and 200 for content it already has', async () => {
      expect((await add(valid)).statusCode).toBe(201);
      const original = api.brandBrainPort.addDocument.bind(api.brandBrainPort);
      api.brandBrainPort.addDocument = async (...args) => {
        const result = await original(...args);
        return result.ok ? { ...result, value: { ...result.value, created: false } } : result;
      };
      try {
        expect((await add(valid)).statusCode).toBe(200);
      } finally {
        api.brandBrainPort.addDocument = original;
      }
    });

    it('passes the document through unchanged', async () => {
      await add({ ...valid, sourceUri: 'https://sonora.example/faq' });
      expect(api.brandBrainPort.calls.at(-1)?.args.slice(1)).toEqual([
        BRAND_1,
        { ...valid, sourceUri: 'https://sonora.example/faq' },
      ]);
    });

    it.each([
      { ...valid, kind: 'tweet' },
      { ...valid, title: '' },
      { ...valid, text: '' },
      { ...valid, sourceUri: 'http://insecure.example' },
      { ...valid, sourceUri: 'javascript:alert(1)' },
      { kind: 'faq', title: 'FAQ' },
    ])('rejects an invalid document %#', async (payload) => {
      const response = await add(payload);
      expect(response.statusCode).toBe(400);
      expect(response.body).not.toContain('ต้องเตรียมตัว');
      expect(api.brandBrainPort.calls).toHaveLength(0);
    });

    it('accepts a large Thai document beyond the default 1 MiB body limit', async () => {
      const text = 'ก'.repeat(400_000); // 1.2 MB of UTF-8
      expect((await add({ ...valid, text })).statusCode).toBe(201);
    });

    it('rejects a body beyond the document limit with 413', async () => {
      const response = await add({ ...valid, text: 'a'.repeat(4 * 1_048_576) });
      expect(response.statusCode).toBe(413);
      expect(api.brandBrainPort.calls).toHaveLength(0);
    });

    it('lists documents with metadata only', async () => {
      const response = await send({ method: 'GET', url: `${BASE}/${BRAND_1}/documents` });
      expect(response.json()).toEqual({
        items: [
          {
            id: DOCUMENT_1,
            kind: 'service_doc',
            title: 'Private Session ที่บ้าน',
            charCount: 295,
            chunkCount: 1,
            status: 'embedded',
            embeddingModel: 'voyage-4',
            embeddedAt: '2026-12-01T03:01:00.000Z',
            createdAt: '2026-12-01T03:00:00.000Z',
          },
        ],
      });
    });
  });

  describe('erasure', () => {
    it('erases with a reason from the closed list and answers 204 with no body', async () => {
      const response = await send({ method: 'DELETE', url: `${DOC_URL}?reason=client_request` });
      expect(response.statusCode).toBe(204);
      expect(response.body).toBe('');
      expect(api.brandBrainPort.calls.at(-1)?.args.slice(1)).toEqual([
        BRAND_1,
        DOCUMENT_1,
        'client_request',
      ]);
    });

    it.each(['', '?reason=because', '?reason=client_request&note=x'])(
      'requires exactly a listed reason (%s)',
      async (query) => {
        const response = await send({ method: 'DELETE', url: `${DOC_URL}${query}` });
        expect(response.statusCode).toBe(400);
        expect(api.brandBrainPort.calls).toHaveLength(0);
      },
    );

    it('answers 404 when the document is already gone', async () => {
      api.brandBrainPort.next = err(new AppError('NOT_FOUND', 'Document not found'));
      const response = await send({ method: 'DELETE', url: `${DOC_URL}?reason=client_request` });
      expect(response.statusCode).toBe(404);
    });
  });

  describe('document text', () => {
    const TEXT_URL = `${DOC_URL}/text`;

    it('returns a page of chunks with nextChunk and defaults the window', async () => {
      const response = await send({ method: 'GET', url: TEXT_URL });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        documentId: DOCUMENT_1,
        kind: 'service_doc',
        title: 'Private Session ที่บ้าน',
        totalChunks: 3,
        chunks: [
          { ordinal: 0, content: 'session ส่วนตัว 90 นาที' },
          { ordinal: 1, content: 'ราคา 3,500 บาท' },
        ],
        nextChunk: 2,
      });
      expect(api.brandBrainPort.calls.at(-1)).toEqual({
        method: 'readDocumentText',
        args: [
          { tenantId: TENANT_A, userId: ALICE },
          BRAND_1,
          DOCUMENT_1,
          { fromChunk: 0, maxChunks: 20 },
        ],
      });
    });

    it('passes the requested window on as numbers, including the bounds', async () => {
      await send({ method: 'GET', url: `${TEXT_URL}?fromChunk=40&maxChunks=50` });
      expect(api.brandBrainPort.calls.at(-1)?.args[3]).toEqual({ fromChunk: 40, maxChunks: 50 });
      await send({ method: 'GET', url: `${TEXT_URL}?fromChunk=1000000&maxChunks=1` });
      expect(api.brandBrainPort.calls.at(-1)?.args[3]).toEqual({
        fromChunk: 1_000_000,
        maxChunks: 1,
      });
    });

    it('omits nextChunk and sourceUri when the module does', async () => {
      const original = api.brandBrainPort.readDocumentText.bind(api.brandBrainPort);
      api.brandBrainPort.readDocumentText = async (...args) => {
        const result = await original(...args);
        if (!result.ok) return result;
        const { nextChunk: _next, ...last } = result.value;
        return { ...result, value: { ...last, chunks: [] } };
      };
      try {
        const response = await send({ method: 'GET', url: `${TEXT_URL}?fromChunk=99` });
        expect(response.statusCode).toBe(200);
        const body = response.json<Record<string, unknown>>();
        expect(body).toMatchObject({ chunks: [], totalChunks: 3 });
        expect(body).not.toHaveProperty('nextChunk');
        expect(body).not.toHaveProperty('sourceUri');
      } finally {
        api.brandBrainPort.readDocumentText = original;
      }
    });

    it.each([
      '?fromChunk=-1',
      '?fromChunk=1.5',
      '?fromChunk=1000001',
      '?fromChunk=abc',
      '?maxChunks=0',
      '?maxChunks=51',
      '?maxChunks=2.5',
      '?fromChunk=0&extra=1',
    ])('rejects %s before calling the module', async (query) => {
      const response = await send({ method: 'GET', url: `${TEXT_URL}${query}` });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
      expect(api.brandBrainPort.calls).toHaveLength(0);
    });

    it('answers 400 for a malformed document id', async () => {
      const response = await send({
        method: 'GET',
        url: `${BASE}/${BRAND_1}/documents/not-a-uuid/text`,
      });
      expect(response.statusCode).toBe(400);
      expect(api.brandBrainPort.calls).toHaveLength(0);
    });

    it('answers 404 when the document is not in this brand', async () => {
      api.brandBrainPort.next = err(new AppError('NOT_FOUND', 'Document not found'));
      const response = await send({ method: 'GET', url: TEXT_URL });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ code: 'NOT_FOUND' });
    });

    it('limits text reads per client and minute, separately from other routes', async () => {
      const limited = await createTestApi({
        rateLimit: {
          max: 1_000,
          timeWindowMs: 60_000,
          brandBrain: {
            documentsPerMinute: 2,
            searchesPerMinute: 1_000,
            extractionsPerMinute: 1_000,
          },
        },
      });
      try {
        limited.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
        const auth = { authorization: `Bearer ${await limited.tokenFor('idp|alice')}` };
        const get = () => limited.app.inject({ method: 'GET', url: TEXT_URL, headers: auth });
        expect((await get()).statusCode).toBe(200);
        expect((await get()).statusCode).toBe(200);
        const third = await get();
        expect(third.statusCode).toBe(429);
        expect(third.json()).toMatchObject({ code: 'RATE_LIMITED' });
        const brands = await limited.app.inject({ method: 'GET', url: BASE, headers: auth });
        expect(brands.statusCode).toBe(200);
      } finally {
        await limited.app.close();
      }
    });
  });

  describe('search', () => {
    const search = (payload: Record<string, unknown>) =>
      send({ method: 'POST', url: `${BASE}/${BRAND_1}/search`, payload });

    it('returns hits and defaults the limit', async () => {
      const response = await search({ query: 'ราคา' });
      expect(response.json()).toEqual({
        hits: [
          {
            documentId: DOCUMENT_1,
            documentTitle: 'Private Session ที่บ้าน',
            documentKind: 'service_doc',
            content: 'ราคา 3,500 บาท',
            score: 0.81,
          },
        ],
      });
      expect(api.brandBrainPort.calls.at(-1)?.args[2]).toEqual({ text: 'ราคา', limit: 8 });
    });

    it.each([{}, { query: '' }, { query: 'x'.repeat(1_001) }, { query: 'x', limit: 21 }])(
      'rejects %j',
      async (payload) => {
        expect((await search(payload)).statusCode).toBe(400);
        expect(api.brandBrainPort.calls).toHaveLength(0);
      },
    );

    it('maps a provider outage to 503 and an exhausted budget to its status', async () => {
      api.brandBrainPort.next = err(new AppError('DEPENDENCY_UNAVAILABLE', 'voyage down'));
      expect((await search({ query: 'x' })).statusCode).toBe(503);
      api.brandBrainPort.next = err(new AppError('BUDGET_EXCEEDED', 'cap'));
      const budget = await search({ query: 'x' });
      expect(budget.json()).toMatchObject({ code: 'BUDGET_EXCEEDED' });
    });
  });

  describe('profiles', () => {
    it('lists versions without bodies', async () => {
      const response = await send({ method: 'GET', url: `${BASE}/${BRAND_1}/profiles` });
      const [first] = response.json<{ items: Record<string, unknown>[] }>().items;
      expect(first).toMatchObject({ version: 1, status: 'draft' });
      expect(first).not.toHaveProperty('profile');
    });

    it('validates a draft against the profile schema before calling the module', async () => {
      const response = await send({
        method: 'POST',
        url: `${BASE}/${BRAND_1}/profiles`,
        payload: { profile: { identity: { name: 'x' } } },
      });
      expect(response.statusCode).toBe(400);
      expect(api.brandBrainPort.calls).toHaveLength(0);
    });

    it('approves as the caller, never as a user named in the request', async () => {
      const response = await send({
        method: 'POST',
        url: `${BASE}/${BRAND_1}/profiles/1/approval`,
      });
      expect(response.json()).toMatchObject({ status: 'approved', approval: { by: ALICE } });
      const [scope, brandId, version] = api.brandBrainPort.calls.at(-1)?.args ?? [];
      expect(scope).toEqual({ tenantId: TENANT_A, userId: ALICE });
      expect([brandId, version]).toEqual([BRAND_1, 1]);
    });

    it.each(['0', '-1', '1.5', 'latest'])('rejects version %s', async (version) => {
      const response = await send({
        method: 'GET',
        url: `${BASE}/${BRAND_1}/profiles/${version}`,
      });
      expect(response.statusCode).toBe(400);
    });

    it('routes /profiles/approved to the approved profile, not a version', async () => {
      await send({ method: 'GET', url: `${BASE}/${BRAND_1}/profiles/approved` });
      expect(api.brandBrainPort.calls.at(-1)?.method).toBe('getApprovedProfile');
    });

    it('answers 409 when approving a version that is not a draft', async () => {
      api.brandBrainPort.next = err(new AppError('CONFLICT', 'not a draft'));
      const response = await send({
        method: 'POST',
        url: `${BASE}/${BRAND_1}/profiles/1/approval`,
      });
      expect(response.statusCode).toBe(409);
    });
  });

  describe('profile extraction', () => {
    const url = `${BASE}/${BRAND_1}/profile-extractions`;

    it('accepts a new job with 202 and returns a pending one with 200', async () => {
      const accepted = await send({ method: 'POST', url });
      expect(accepted.statusCode).toBe(202);
      expect(accepted.json()).toEqual({
        id: EXTRACTION_1,
        status: 'pending',
        requestedBy: { type: 'user', id: ALICE },
        createdAt: '2026-12-01T03:00:00.000Z',
      });
      expect(api.brandBrainPort.calls.at(-1)?.args).toEqual([
        { tenantId: TENANT_A, userId: ALICE },
        BRAND_1,
      ]);
      const original = api.brandBrainPort.requestProfileExtraction.bind(api.brandBrainPort);
      api.brandBrainPort.requestProfileExtraction = async (...args) => {
        const result = await original(...args);
        return result.ok ? { ...result, value: { ...result.value, created: false } } : result;
      };
      try {
        expect((await send({ method: 'POST', url })).statusCode).toBe(200);
      } finally {
        api.brandBrainPort.requestProfileExtraction = original;
      }
    });

    it('reports a finished job with the draft version it produced', async () => {
      const response = await send({ method: 'GET', url: `${url}/${EXTRACTION_1}` });
      expect(response.json()).toMatchObject({ status: 'succeeded', profileVersion: 2 });
      expect(api.brandBrainPort.calls.at(-1)?.args.slice(1)).toEqual([BRAND_1, EXTRACTION_1]);
    });

    it('limits extraction requests per client and minute, below the global limit', async () => {
      const limited = await createTestApi({
        rateLimit: {
          max: 1_000,
          timeWindowMs: 60_000,
          brandBrain: {
            documentsPerMinute: 1_000,
            searchesPerMinute: 1_000,
            extractionsPerMinute: 2,
          },
        },
      });
      try {
        limited.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
        const auth = { authorization: `Bearer ${await limited.tokenFor('idp|alice')}` };
        const post = () => limited.app.inject({ method: 'POST', url, headers: auth });
        expect((await post()).statusCode).toBe(202);
        expect((await post()).statusCode).toBe(202);
        const third = await post();
        expect(third.statusCode).toBe(429);
        expect(third.json()).toMatchObject({ code: 'RATE_LIMITED' });
        // Other routes keep their own budget.
        const brands = await limited.app.inject({ method: 'GET', url: BASE, headers: auth });
        expect(brands.statusCode).toBe(200);
      } finally {
        await limited.app.close();
      }
    });

    it('answers 404 for an unknown brand or job, and 400 for a malformed job id', async () => {
      api.brandBrainPort.next = err(new AppError('NOT_FOUND', 'Brand not found'));
      expect((await send({ method: 'POST', url })).statusCode).toBe(404);
      api.brandBrainPort.next = err(new AppError('NOT_FOUND', 'Profile extraction not found'));
      expect((await send({ method: 'GET', url: `${url}/${EXTRACTION_1}` })).statusCode).toBe(404);
      expect((await send({ method: 'GET', url: `${url}/nope` })).statusCode).toBe(400);
    });
  });

  it('documents every route in the OpenAPI contract', async () => {
    const response = await api.app.inject({ method: 'GET', url: '/openapi.json' });
    const paths = Object.keys(response.json<{ paths: Record<string, unknown> }>().paths);
    for (const path of [
      '/v1/tenants/{tenantId}/brands',
      '/v1/tenants/{tenantId}/brands/{brandId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/documents',
      '/v1/tenants/{tenantId}/brands/{brandId}/documents/{documentId}',
      '/v1/tenants/{tenantId}/brands/{brandId}/documents/{documentId}/text',
      '/v1/tenants/{tenantId}/brands/{brandId}/search',
      '/v1/tenants/{tenantId}/brands/{brandId}/profiles',
      '/v1/tenants/{tenantId}/brands/{brandId}/profiles/approved',
      '/v1/tenants/{tenantId}/brands/{brandId}/profiles/{version}',
      '/v1/tenants/{tenantId}/brands/{brandId}/profiles/{version}/approval',
      '/v1/tenants/{tenantId}/brands/{brandId}/profile-extractions',
      '/v1/tenants/{tenantId}/brands/{brandId}/profile-extractions/{extractionId}',
    ]) {
      expect(paths).toContain(path);
    }
  });
});
