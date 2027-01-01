import { AppError, err } from '@agency-os/kernel';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ROLES, roleGrants, type Permission, type Role } from '../src/auth/permissions.js';
import {
  ALICE,
  BRAND_ID,
  INBOX_KEY,
  KEY_1,
  QUESTION_1,
  LINK_1,
  createTestApi,
  nextTestsDto,
  winningExamplesDto,
  LESSON_1,
  lessonDto,
  SIGNAL_1,
  TENANT_A,
  TENANT_B,
  trendSignalDto,
  type TestApi,
} from './fakes.js';

const BASE = `/v1/tenants/${TENANT_A}/brands/${BRAND_ID}/growth`;
const SCOPE = { tenantId: TENANT_A, userId: ALICE };

interface RouteCase {
  readonly name: string;
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly url: string;
  readonly permission: Permission;
  readonly payload?: Record<string, unknown>;
  readonly status?: number;
}

const SIGNAL = {
  topic: 'Sound bath ช่วงปีใหม่',
  summary: 'คลิปซาวด์บาธยอดวิวสูงขึ้น',
  sourceType: 'youtube',
  sourceUrl: 'https://www.youtube.com/results?search_query=sound+bath',
  metricText: 'top 10 videos median 120k views',
  observedOn: '2026-12-01',
  relatedOffer: 'Sound bath at home',
};

const LESSON = {
  statement: 'Reels ที่เปิดด้วยคำถามได้ลีดมากกว่า',
  area: 'hook',
  metric: 'leads_per_item',
  direction: 'higher',
  scope: { format: 'reel_script', hookType: 'question' },
  evidence: { metricDeltas: [{ label: 'leads per item', from: 1.7, to: 7 }] },
  evidenceFrom: '2026-11-01',
  evidenceTo: '2026-11-30',
};

/** Every growth route with a valid request and the permission it must require. */
const ROUTES: readonly RouteCase[] = [
  { name: 'list trends', method: 'GET', url: `${BASE}/trends`, permission: 'growth.read' },
  {
    name: 'record trend',
    method: 'POST',
    url: `${BASE}/trends`,
    permission: 'growth.write',
    payload: SIGNAL,
    status: 201,
  },
  {
    name: 'set trend status',
    method: 'POST',
    url: `${BASE}/trends/${SIGNAL_1}/status`,
    permission: 'growth.write',
    payload: { status: 'dismissed' },
  },
  { name: 'scorecard', method: 'GET', url: `${BASE}/scorecard`, permission: 'growth.read' },
  {
    name: 'winning examples',
    method: 'POST',
    url: `${BASE}/examples`,
    permission: 'growth.read',
    payload: { topic: 'นอนไม่หลับ' },
  },
  {
    name: 'recommendations',
    method: 'GET',
    url: `${BASE}/recommendations`,
    permission: 'growth.read',
  },
  { name: 'list lessons', method: 'GET', url: `${BASE}/lessons`, permission: 'growth.read' },
  {
    name: 'propose lesson',
    method: 'POST',
    url: `${BASE}/lessons`,
    permission: 'growth.write',
    payload: LESSON,
    status: 201,
  },
  {
    name: 'approve lesson',
    method: 'POST',
    url: `${BASE}/lessons/${LESSON_1}/approve`,
    permission: 'content.approve',
    payload: {},
  },
  {
    name: 'reject lesson',
    method: 'POST',
    url: `${BASE}/lessons/${LESSON_1}/reject`,
    permission: 'content.approve',
    payload: { note: 'ยังเร็วไป' },
  },
  {
    name: 'propose retirement',
    method: 'POST',
    url: `${BASE}/lessons/${LESSON_1}/propose-retirement`,
    permission: 'growth.write',
  },
  {
    name: 'list inspiration',
    method: 'GET',
    url: `${BASE}/inspiration`,
    permission: 'growth.read',
  },
  {
    name: 'add inspiration',
    method: 'POST',
    url: `${BASE}/inspiration`,
    permission: 'growth.write',
    payload: { text: 'https://www.instagram.com/p/AAA/', note: 'ชอบโทนสี' },
  },
  {
    name: 'see how the learning goes',
    method: 'GET',
    url: `${BASE}/inspiration/reading`,
    permission: 'growth.read',
  },
  {
    name: 'ask for the links to be learned from',
    method: 'POST',
    url: `${BASE}/inspiration/reading`,
    permission: 'growth.write',
  },
  {
    name: 'list inspiration keys',
    method: 'GET',
    url: `${BASE}/inspiration/keys`,
    permission: 'growth.inbox.manage',
  },
  {
    name: 'make an inspiration key',
    method: 'POST',
    url: `${BASE}/inspiration/keys`,
    permission: 'growth.inbox.manage',
    payload: { label: 'Grok Bot ของแกม' },
    status: 201,
  },
  {
    name: 'revoke an inspiration key',
    method: 'POST',
    url: `${BASE}/inspiration/keys/${KEY_1}/revoke`,
    permission: 'growth.inbox.manage',
    status: 204,
  },
  {
    name: 'list questions for the bot',
    method: 'GET',
    url: `${BASE}/inspiration/questions`,
    permission: 'growth.read',
  },
  {
    name: 'ask the bot',
    method: 'POST',
    url: `${BASE}/inspiration/questions`,
    permission: 'growth.write',
    payload: { question: 'เดือนนี้อยากเน้นเล็บทรงไหน' },
    status: 201,
  },
  {
    name: 'take a question back',
    method: 'POST',
    url: `${BASE}/inspiration/questions/${QUESTION_1}/withdraw`,
    permission: 'growth.write',
  },
  {
    name: 'learn inspiration',
    method: 'POST',
    url: `${BASE}/inspiration/${LINK_1}/learned`,
    permission: 'growth.write',
    payload: { summary: 'รีลเล็บมินิมอล', takeaway: 'ใช้โทนนู้ด' },
  },
  {
    name: 'set inspiration status',
    method: 'POST',
    url: `${BASE}/inspiration/${LINK_1}/status`,
    permission: 'growth.write',
    payload: { status: 'dismissed' },
  },
  { name: 'get settings', method: 'GET', url: `${BASE}/settings`, permission: 'growth.read' },
  {
    name: 'update settings',
    method: 'PUT',
    url: `${BASE}/settings`,
    permission: 'growth.write',
    payload: { halfLifeWeeks: 4 },
  },
];

describe('growth routes', () => {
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
    api.growthPort.calls.length = 0;
    api.growthPort.next = undefined;
    api.growthPort.created = true;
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

  describe('the send-only inbox (ADR 0077)', () => {
    const INBOX = '/v1/public/inspiration-inbox';
    const post = (payload: Record<string, unknown>, authorization?: string) =>
      api.app.inject({
        method: 'POST',
        url: INBOX,
        ...(authorization !== undefined && { headers: { authorization } }),
        payload,
      });

    it('lets only the owner and the client admin manage keys', () => {
      expect(ROLES.filter((role) => roleGrants(role, 'growth.inbox.manage'))).toEqual([
        'agency_owner',
        'client_admin',
      ]);
    });

    it('shows the key once, in the answer that makes it', async () => {
      const made = await send({
        method: 'POST',
        url: `${BASE}/inspiration/keys`,
        payload: { label: 'Grok Bot ของแกม' },
      });
      expect(made.statusCode).toBe(201);
      expect(made.json()).toMatchObject({ key: { id: KEY_1 }, secret: INBOX_KEY });
      const listed = await send({ method: 'GET', url: `${BASE}/inspiration/keys` });
      expect(JSON.stringify(listed.json())).not.toContain(INBOX_KEY);
    });

    it('takes links from a key alone, without a person signed in', async () => {
      const response = await post(
        { text: 'https://www.instagram.com/p/AAA/', note: 'สวย' },
        `Bearer ${INBOX_KEY}`,
      );
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        added: 2,
        duplicates: 1,
        restored: 0,
        rejected: [{ input: 'x', reason: 'invalid' }],
      });
      expect(api.growthPort.calls).toEqual([
        {
          method: 'addFromInspirationKey',
          args: [INBOX_KEY, { text: 'https://www.instagram.com/p/AAA/', note: 'สวย' }],
        },
      ]);
    });

    it('answers a missing, odd or refused key with 401 and nothing more', async () => {
      for (const authorization of [undefined, 'Basic abc', 'Bearer', `Bearer ${INBOX_KEY} extra`]) {
        api.growthPort.next = err(new AppError('UNAUTHENTICATED', 'Unknown inspiration key'));
        const response = await post({ text: 'https://a.com/x' }, authorization);
        expect(response.statusCode).toBe(401);
        expect(JSON.stringify(response.json())).not.toContain('a.com');
      }
    });

    it.each([
      [{}, 'nothing given'],
      [{ text: '  ' }, 'blank text'],
      [{ text: 'https://a.com', source: 'page' }, 'a field the inbox does not take'],
      [{ links: Array.from({ length: 61 }, () => ({ url: 'https://a.com' })) }, 'too many links'],
    ])('refuses %j (%s) before the module is called', async (payload, _why) => {
      const response = await post(payload, `Bearer ${INBOX_KEY}`);
      expect(response.statusCode).toBe(400);
      expect(api.growthPort.calls).toHaveLength(0);
    });

    it('limits one address to 30 calls a minute, and leaves another address alone', async () => {
      // Its own address: the tests run in any order and share one limiter.
      const from = (remoteAddress: string) =>
        api.app.inject({
          method: 'POST',
          url: INBOX,
          remoteAddress,
          headers: { authorization: `Bearer ${INBOX_KEY}` },
          payload: { text: 'https://a.com/x' },
        });
      const statuses: number[] = [];
      for (let call = 0; call < 32; call += 1)
        statuses.push((await from('203.0.113.9')).statusCode);
      expect(statuses.filter((status) => status === 200)).toHaveLength(30);
      expect(statuses.slice(30)).toEqual([429, 429]);
      expect((await from('203.0.113.10')).statusCode).toBe(200);
    });
  });

  describe('questions for the client’s bot (ADR 0083)', () => {
    const QUESTIONS = '/v1/public/inspiration-inbox/questions';
    const bot = (method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>) =>
      api.app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${INBOX_KEY}` },
        ...(payload !== undefined && { payload }),
      });

    it('makes a key that only adds links unless asked for more', async () => {
      for (const extra of [{}, { answersQuestions: true }]) {
        await send({
          method: 'POST',
          url: `${BASE}/inspiration/keys`,
          payload: { label: 'Grok', ...extra },
        });
      }
      expect(api.growthPort.calls.map((call) => call.args[2])).toEqual([
        { label: 'Grok', answersQuestions: false },
        { label: 'Grok', answersQuestions: true },
      ]);
    });

    it('shows a bot the words of the open questions and nothing about who asked', async () => {
      const response = await bot('GET', QUESTIONS);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        questions: [
          {
            id: QUESTION_1,
            question: 'เดือนนี้อยากเน้นเล็บทรงไหน',
            askedAt: '2027-01-02T03:00:00.000Z',
          },
        ],
      });
      expect(api.growthPort.calls).toEqual([{ method: 'questionsForKey', args: [INBOX_KEY] }]);
    });

    it('takes one answer', async () => {
      const response = await bot('POST', `${QUESTIONS}/${QUESTION_1}/answer`, {
        answer: 'ทรงอัลมอนด์',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ answered: true });
      expect(api.growthPort.calls).toEqual([
        { method: 'answerFromKey', args: [INBOX_KEY, QUESTION_1, 'ทรงอัลมอนด์'] },
      ]);
    });

    it('passes on why a key or an answer was refused', async () => {
      api.growthPort.next = err(
        new AppError('FORBIDDEN', 'x', { details: { reason: 'key_sends_only' } }),
      );
      expect((await bot('GET', QUESTIONS)).statusCode).toBe(403);
      api.growthPort.next = err(new AppError('UNAUTHENTICATED', 'Unknown inspiration key'));
      expect((await bot('GET', QUESTIONS)).statusCode).toBe(401);
      api.growthPort.next = err(
        new AppError('CONFLICT', 'x', { details: { reason: 'already_answered' } }),
      );
      const twice = await bot('POST', `${QUESTIONS}/${QUESTION_1}/answer`, { answer: 'อื่น' });
      expect(twice.statusCode).toBe(409);
      expect(twice.json()).toMatchObject({ details: { reason: 'already_answered' } });
    });

    it('refuses a bad id, an empty or long answer and extra fields before the module', async () => {
      const answer = `${QUESTIONS}/${QUESTION_1}/answer`;
      for (const [url, payload] of [
        [`${QUESTIONS}/nope/answer`, { answer: 'x' }],
        [answer, {}],
        [answer, { answer: '' }],
        [answer, { answer: 'ก'.repeat(4_001) }],
        [answer, { answer: 'x', brandId: BRAND_ID }],
      ] as const) {
        expect((await bot('POST', url, payload)).statusCode).toBe(400);
      }
      expect(api.growthPort.calls).toHaveLength(0);
    });

    it('counts calls per address and per route', async () => {
      const from = (url: string, method: 'GET' | 'POST') =>
        api.app.inject({
          method,
          url,
          remoteAddress: '203.0.113.20',
          headers: { authorization: `Bearer ${INBOX_KEY}` },
          ...(method === 'POST' && { payload: { answer: 'x' } }),
        });
      const statuses: number[] = [];
      for (let call = 0; call < 31; call += 1) {
        statuses.push((await from(QUESTIONS, 'GET')).statusCode);
      }
      expect(statuses.slice(29)).toEqual([200, 429]);
      expect((await from(`${QUESTIONS}/${QUESTION_1}/answer`, 'POST')).statusCode).toBe(200);
    });
  });

  describe('inspiration board', () => {
    it('hands the pasted links to the module as the signed-in user, from the page by default', async () => {
      const response = await send({
        method: 'POST',
        url: `${BASE}/inspiration`,
        payload: {
          links: [{ url: 'https://vm.tiktok.com/ZS1/', note: 'สวย' }],
          text: 'x https://a.com/1',
        },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ added: [{ platform: 'instagram' }], rejected: [] });
      expect(api.growthPort.calls).toEqual([
        {
          method: 'addInspiration',
          args: [
            SCOPE,
            BRAND_ID,
            {
              links: [{ url: 'https://vm.tiktok.com/ZS1/', note: 'สวย' }],
              text: 'x https://a.com/1',
              source: 'page',
            },
          ],
        },
      ]);
    });

    it.each([
      [{}, 'nothing given'],
      [{ links: [] }, 'an empty list'],
      [{ text: '   ' }, 'blank text'],
      [{ text: 'https://a.com', source: 'inbox' }, 'a source the caller may not claim'],
      [{ text: 'https://a.com', extra: 1 }, 'an unknown field'],
      [{ links: Array.from({ length: 61 }, () => ({ url: 'https://a.com' })) }, 'too many links'],
    ])('refuses %j (%s)', async (payload, _why) => {
      const response = await send({ method: 'POST', url: `${BASE}/inspiration`, payload });
      expect(response.statusCode).toBe(400);
      expect(api.growthPort.calls).toHaveLength(0);
    });

    it('lists with a status filter and passes the module its errors', async () => {
      const listed = await send({
        method: 'GET',
        url: `${BASE}/inspiration?status=learned&limit=5`,
      });
      expect(listed.json()).toMatchObject({ items: [{ id: LINK_1 }] });
      expect(api.growthPort.calls[0]?.args).toEqual([
        SCOPE,
        BRAND_ID,
        { status: 'learned', limit: 5 },
      ]);
      expect(
        (await send({ method: 'GET', url: `${BASE}/inspiration?status=bogus` })).statusCode,
      ).toBe(400);
      api.growthPort.next = err(new AppError('NOT_FOUND', 'Inspiration link not found'));
      const missing = await send({
        method: 'POST',
        url: `${BASE}/inspiration/${LINK_1}/status`,
        payload: { status: 'dismissed' },
      });
      expect(missing.statusCode).toBe(404);
    });

    it('does not let the status route say a link was learned', async () => {
      const response = await send({
        method: 'POST',
        url: `${BASE}/inspiration/${LINK_1}/status`,
        payload: { status: 'learned' },
      });
      expect(response.statusCode).toBe(400);
    });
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
    });

    it.each(allowed)('%s as %s is allowed', async (_name, role, route) => {
      asRole(role);
      const response = await send(route);
      expect(response.statusCode).toBe(route.status ?? 200);
      expect(api.growthPort.calls).toHaveLength(1);
    });

    it.each(denied)(
      '%s as %s is forbidden before the module is called',
      async (_name, role, route) => {
        asRole(role);
        const response = await send(route);
        expect(response.statusCode).toBe(403);
        expect(response.json()).toMatchObject({ code: 'FORBIDDEN' });
        expect(api.growthPort.calls).toHaveLength(0);
      },
    );

    it('lets every role read, the authors and performance write, and the content approvers sign lessons off', () => {
      expect(ROLES.filter((role) => roleGrants(role, 'growth.read'))).toEqual([...ROLES]);
      expect(ROLES.filter((role) => roleGrants(role, 'growth.write'))).toEqual([
        'agency_owner',
        'strategist',
        'creative',
        'performance',
        'client_admin',
      ]);
    });
  });

  it.each(ROUTES)('$name: anonymous callers get 401 and reach nothing', async (route) => {
    const response = await send(route, false);
    expect(response.statusCode).toBe(401);
    expect(api.growthPort.calls).toHaveLength(0);
  });

  it.each(ROUTES)(
    '$name: a non-member gets 404 for the tenant and reaches nothing',
    async (route) => {
      const response = await send({ ...route, url: route.url.replaceAll(TENANT_A, TENANT_B) });
      expect(response.statusCode).toBe(404);
      expect(api.growthPort.calls).toHaveLength(0);
    },
  );

  it('lists the board with filters and returns signals as the API shows them', async () => {
    const response = await send({
      method: 'GET',
      url: `${BASE}/trends?status=new&state=rising&limit=5`,
    });
    expect(response.json()).toEqual({ items: [trendSignalDto()] });
    expect(api.growthPort.calls[0]?.args).toEqual([
      SCOPE,
      BRAND_ID,
      { status: 'new', state: 'rising', limit: 5 },
    ]);
    expect((await send({ method: 'GET', url: `${BASE}/trends?state=hot` })).statusCode).toBe(400);
  });

  it('answers 201 for a new signal and 200 for a new sighting of a known one', async () => {
    expect(
      (await send({ method: 'POST', url: `${BASE}/trends`, payload: SIGNAL })).statusCode,
    ).toBe(201);
    api.growthPort.created = false;
    const again = await send({ method: 'POST', url: `${BASE}/trends`, payload: SIGNAL });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ created: false, signal: { id: SIGNAL_1 } });
    expect(api.growthPort.calls[0]?.args[2]).toEqual(SIGNAL);
  });

  it.each([
    [
      'a Search Console source (collected by the server)',
      { ...SIGNAL, sourceType: 'search_console_rising' },
    ],
    ['an http source', { ...SIGNAL, sourceUrl: 'http://example.com' }],
    ['a date that is not a date', { ...SIGNAL, observedOn: 'yesterday' }],
    ['an unknown field', { ...SIGNAL, authorEmail: 'a@b.co' }],
    ['a growth below -100%', { ...SIGNAL, growthPct: -101 }],
  ])('refuses a signal with %s before the module is called', async (_name, payload) => {
    const response = await send({ method: 'POST', url: `${BASE}/trends`, payload });
    expect(response.statusCode).toBe(400);
    expect(api.growthPort.calls).toHaveLength(0);
  });

  it('validates the scorecard span and passes the default', async () => {
    await send({ method: 'GET', url: `${BASE}/scorecard` });
    await send({ method: 'GET', url: `${BASE}/scorecard?weeks=26` });
    expect(api.growthPort.calls.map((call) => call.args[2])).toEqual([12, 26]);
    expect((await send({ method: 'GET', url: `${BASE}/scorecard?weeks=3` })).statusCode).toBe(400);
    expect((await send({ method: 'GET', url: `${BASE}/scorecard?weeks=27` })).statusCode).toBe(400);
  });

  it('proposes lessons (brand identity reaches the module, which refuses it) and decides them', async () => {
    const proposed = await send({ method: 'POST', url: `${BASE}/lessons`, payload: LESSON });
    expect(proposed.json()).toEqual(lessonDto());
    await send({
      method: 'POST',
      url: `${BASE}/lessons`,
      payload: { ...LESSON, area: 'brand_identity' },
    });
    expect(api.growthPort.calls[1]?.args[2]).toMatchObject({ area: 'brand_identity' });
    await send({ method: 'POST', url: `${BASE}/lessons/${LESSON_1}/approve`, payload: {} });
    await send({
      method: 'POST',
      url: `${BASE}/lessons/${LESSON_1}/reject`,
      payload: { note: 'ไม่' },
    });
    expect(api.growthPort.calls.slice(2).map((call) => call.args.slice(2))).toEqual([
      [LESSON_1, 'approve', undefined],
      [LESSON_1, 'reject', 'ไม่'],
    ]);
    for (const payload of [
      { ...LESSON, area: 'voice' },
      { ...LESSON, scope: { format: 'tweet' } },
      { ...LESSON, evidence: { reviewerComments: -1 } },
      { ...LESSON, evidenceTo: 'later' },
    ]) {
      expect((await send({ method: 'POST', url: `${BASE}/lessons`, payload })).statusCode).toBe(
        400,
      );
    }
    expect(api.growthPort.calls).toHaveLength(4);
  });

  it('changes settings with https landing pages only', async () => {
    const response = await send({
      method: 'PUT',
      url: `${BASE}/settings`,
      payload: {
        landingPages: {
          default: 'https://brand.example/',
          line_add: null,
          quote_request: 'https://brand.example/survey',
          purchase: 'https://brand.example/shop',
        },
        staleAfterWeeks: 10,
      },
    });
    expect(response.statusCode).toBe(200);
    expect(api.growthPort.calls[0]?.args[2]).toEqual({
      landingPages: {
        default: 'https://brand.example/',
        line_add: null,
        quote_request: 'https://brand.example/survey',
        purchase: 'https://brand.example/shop',
      },
      staleAfterWeeks: 10,
    });
    for (const payload of [
      { landingPages: { default: 'http://brand.example/' } },
      { landingPages: { elsewhere: 'https://x.co/' } },
      { landingPages: { awareness: 'https://x.co/' } },
      { landingPages: { phone_call: 'tel:+6653000000' } },
      { halfLifeWeeks: 0 },
      { staleAfterWeeks: 1 },
    ]) {
      expect((await send({ method: 'PUT', url: `${BASE}/settings`, payload })).statusCode).toBe(
        400,
      );
    }
  });

  it('finds winning examples for a brief, refusing malformed briefs before the module', async () => {
    const brief = {
      topic: 'นอนไม่หลับ',
      format: 'reel_script',
      channel: 'tiktok',
      audience: 'b2c',
      goal: 'line_add',
      limit: 3,
      includeComebacks: true,
    };
    const response = await send({ method: 'POST', url: `${BASE}/examples`, payload: brief });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(winningExamplesDto());
    expect(api.growthPort.calls[0]?.args).toEqual([SCOPE, BRAND_ID, brief]);
    for (const payload of [
      {},
      { topic: '' },
      { topic: 'x', limit: 2 },
      { topic: 'x', limit: 6 },
      { topic: 'x', format: 'poster' },
      { topic: 'x', goal: 'likes' },
      { topic: 'x', authorEmail: 'a@b.co' },
    ]) {
      expect((await send({ method: 'POST', url: `${BASE}/examples`, payload })).statusCode).toBe(
        400,
      );
    }
    expect(api.growthPort.calls).toHaveLength(1);
  });

  it('suggests next tests with the default slots, a channel filter and bounds', async () => {
    const response = await send({ method: 'GET', url: `${BASE}/recommendations` });
    expect(response.json()).toEqual(nextTestsDto());
    await send({ method: 'GET', url: `${BASE}/recommendations?slots=10&channel=tiktok` });
    expect(api.growthPort.calls.map((call) => call.args[2])).toEqual([
      { slots: 5, channel: undefined },
      { slots: 10, channel: 'tiktok' },
    ]);
    for (const query of ['slots=0', 'slots=21', 'channel=myspace']) {
      expect(
        (await send({ method: 'GET', url: `${BASE}/recommendations?${query}` })).statusCode,
      ).toBe(400);
    }
    expect(api.growthPort.calls).toHaveLength(2);
  });

  it.each([
    ['NOT_FOUND', 404],
    ['CONFLICT', 409],
    ['VALIDATION_FAILED', 400],
  ] as const)('turns a module %s into %d without leaking the message', async (code, status) => {
    api.growthPort.next = err(new AppError(code, 'secret internal detail'));
    const response = await send({ method: 'POST', url: `${BASE}/lessons`, payload: LESSON });
    expect(response.statusCode).toBe(status);
    expect(response.json()).toMatchObject({ code });
    expect(response.body).not.toContain('secret internal detail');
  });
});
