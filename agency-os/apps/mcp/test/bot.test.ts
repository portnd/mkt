import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, createAgencyApi, type AgencyApi } from '../src/api.js';
import { buildMcpServer } from '../src/server.js';
import { BRAND, fakeApi, INBOX_QUESTION, ISSUER, TENANT } from './fixtures.js';

const KEY = `ik_${'A'.repeat(43)}`;
const CALLER = { key: KEY, clientIp: '127.0.0.1' };
const open: { close(): Promise<unknown> }[] = [];

afterEach(async () => {
  for (const item of open.splice(0).reverse()) await item.close();
});

async function serve(api: AgencyApi): Promise<FastifyInstance> {
  const app = await buildMcpServer({
    publicUrl: new URL('https://mcp.example.test'),
    issuer: ISSUER,
    // The bot's door never asks the sign-in check, and the key never passes it.
    verify: () =>
      Promise.resolve({ ok: false, error: 'invalid_token', description: 'not a person' }),
    api,
    version: '1.2.3',
  });
  open.push(app);
  return app;
}

async function connect(api: AgencyApi): Promise<Client> {
  const app = await serve(api);
  const base = await app.listen({ host: '127.0.0.1', port: 0 });
  const client = new Client({ name: 'grok', version: '0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/bot`), {
      requestInit: { headers: { authorization: `Bearer ${KEY}` } },
    }),
  );
  open.push(client);
  return client;
}

describe('the connector for a client’s own bot (ADR 0083)', () => {
  it('offers three tools, no prompts, and says what the bot may and may not do', async () => {
    const client = await connect(fakeApi());
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'answer_question',
      'get_questions',
      'send_posts',
    ]);
    expect(client.getServerCapabilities()).not.toHaveProperty('prompts');
    const instructions = client.getInstructions() ?? '';
    expect(instructions).toContain('never answer for them');
    expect(instructions).toContain('passwords');
    // A real Grok Bot put a Thai note into English and added to it: the person's words go as said.
    expect(instructions).toContain("in the person's own words and language");
    const described = (name: string) => tools.find((tool) => tool.name === name)?.description;
    expect(described('send_posts')).toContain('in their own words and language');
    expect(described('answer_question')).toContain('do not translate it');
  });

  it('sends posts, hands over the questions and carries the answer back with the key', async () => {
    const api = fakeApi();
    const client = await connect(api);
    const sent = await client.callTool({
      name: 'send_posts',
      arguments: { posts: [{ url: 'https://www.instagram.com/p/AAA/', why: 'นู้ดขอบทอง' }] },
    });
    expect(sent.structuredContent).toEqual({ added: 2, alreadySent: 2, rejected: [] });
    const got = await client.callTool({ name: 'get_questions', arguments: {} });
    expect(got.structuredContent).toEqual({
      questions: [
        {
          id: INBOX_QUESTION.id,
          question: INBOX_QUESTION.question,
          askedAt: INBOX_QUESTION.askedAt,
        },
      ],
    });
    const answered = await client.callTool({
      name: 'answer_question',
      arguments: { questionId: INBOX_QUESTION.id, answer: ' ทรงอัลมอนด์ ' },
    });
    expect(answered.structuredContent).toEqual({ answered: true });
    expect(api.calls).toEqual([
      {
        method: 'botSendLinks',
        args: [CALLER, [{ url: 'https://www.instagram.com/p/AAA/', note: 'นู้ดขอบทอง' }]],
      },
      { method: 'botQuestions', args: [CALLER] },
      { method: 'botAnswer', args: [CALLER, INBOX_QUESTION.id, 'ทรงอัลมอนด์'] },
    ]);
  });

  it('puts the account of an Instagram post into its address, so the post can be found', async () => {
    const api = fakeApi();
    const client = await connect(api);
    const posts = [
      { url: 'https://www.instagram.com/p/AAAAA/?igsh=x', why: 'ชอบสี', account: '@Some.One' },
      { url: 'https://a.com/x', why: 'สวย', account: 'some.one' },
    ];
    await client.callTool({ name: 'send_posts', arguments: { posts } });
    expect(api.calls[0]?.args[1]).toEqual([
      { url: 'https://www.instagram.com/some.one/p/AAAAA/', note: 'ชอบสี' },
      { url: 'https://a.com/x', note: 'สวย' },
    ]);
    expect(client.getInstructions()).toContain('give the account that posted it');
  });

  it('refuses bad input before the API is called', async () => {
    const api = fakeApi();
    const client = await connect(api);
    for (const [name, args] of [
      ['send_posts', { posts: [] }],
      ['send_posts', { posts: [{ url: 'http://a.com/x', why: 'x' }] }],
      ['send_posts', { posts: [{ url: 'https://a.com/x', why: '  ' }] }],
      ['answer_question', { questionId: 'nope', answer: 'x' }],
      ['answer_question', { questionId: INBOX_QUESTION.id, answer: ' ' }],
      ['answer_question', { questionId: INBOX_QUESTION.id, answer: 'ก'.repeat(2_001) }],
    ] as const) {
      expect((await client.callTool({ name, arguments: args })).isError).toBe(true);
    }
    expect(api.calls).toEqual([]);
  });

  it.each([
    [new ApiError(401, 'UNAUTHENTICATED'), 'this key does not work'],
    [new ApiError(403, 'FORBIDDEN'), 'only sends posts'],
    [new ApiError(404, 'NOT_FOUND'), 'no such question'],
    [new ApiError(409, 'CONFLICT', [], 'already_answered'), 'already has an answer'],
    [new ApiError(409, 'CONFLICT', [], 'question_withdrawn'), 'took this question back'],
    [new ApiError(400, 'VALIDATION_FAILED'), 'phone numbers'],
    [new ApiError(429, 'RATE_LIMITED'), 'in a minute'],
    [new ApiError(500, 'INTERNAL'), 'could not be reached'],
    [new Error('socket secrets'), 'could not be reached'],
  ])('says in plain words why it was refused: %s', async (error, words) => {
    const api = fakeApi();
    const client = await connect({ ...api, botAnswer: () => Promise.reject(error) });
    const answer = await client.callTool({
      name: 'answer_question',
      arguments: { questionId: INBOX_QUESTION.id, answer: 'x' },
    });
    expect(answer.isError).toBe(true);
    expect(JSON.stringify(answer.content)).toContain(words);
    expect(JSON.stringify(answer.content)).not.toContain('secrets');
  });

  it('opens with a key only, never points a bot at the login page, and keeps the doors apart', async () => {
    const api = fakeApi();
    const app = await serve(api);
    const post = (url: string, authorization?: string) =>
      app.inject({
        method: 'POST',
        url,
        ...(authorization !== undefined && { headers: { authorization } }),
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      });
    for (const authorization of [undefined, 'Bearer x.y.z', `Bearer ${KEY}x`, `Helper ${KEY}`]) {
      const refused = await post('/bot', authorization);
      expect(refused.statusCode).toBe(401);
      expect(refused.headers['www-authenticate']).not.toContain('resource_metadata');
    }
    // The bot's key does not open the team's door.
    expect((await post('/mcp', `Bearer ${KEY}`)).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/bot' })).statusCode).toBe(405);
    expect(api.calls).toEqual([]);
  });

  it('calls the public inbox with the key and the address the bot called from', async () => {
    const seen: { url: string; init: RequestInit | undefined }[] = [];
    const replies = [
      { added: 1, duplicates: 0, restored: 0, rejected: [] },
      { questions: [] },
      { answered: true },
    ];
    const api = createAgencyApi({
      baseUrl: new URL('http://api.internal:8080'),
      fetch: vi.fn((url: URL, init?: RequestInit) => {
        seen.push({ url: url.href, init });
        return Promise.resolve(Response.json(replies[seen.length - 1]));
      }) as unknown as typeof fetch,
    });
    const caller = { key: KEY, clientIp: '203.0.113.7' };
    await api.botSendLinks(caller, [{ url: 'https://a.com/1', note: 'x' }]);
    await api.botQuestions(caller);
    await api.botAnswer(caller, INBOX_QUESTION.id, 'x');
    const inbox = 'http://api.internal:8080/v1/public/inspiration-inbox';
    expect(seen.map(({ url, init }) => [init?.method, url])).toEqual([
      ['POST', inbox],
      ['GET', `${inbox}/questions`],
      ['POST', `${inbox}/questions/${INBOX_QUESTION.id}/answer`],
    ]);
    for (const { init } of seen) {
      expect(init?.headers).toMatchObject({
        authorization: `Bearer ${KEY}`,
        'x-forwarded-for': '203.0.113.7',
      });
    }
  });
});

describe('the team’s side of the questions', () => {
  it('asks, lists and takes back through the API as the signed-in person', async () => {
    const seen: [string | undefined, string, unknown][] = [];
    const api = createAgencyApi({
      baseUrl: new URL('http://api.internal:8080'),
      fetch: vi.fn((url: URL, init?: RequestInit) => {
        seen.push([init?.method, url.pathname + url.search, init?.body]);
        return Promise.resolve(
          Response.json(init?.method === 'GET' ? { items: [INBOX_QUESTION] } : INBOX_QUESTION),
        );
      }) as unknown as typeof fetch,
    });
    await api.askInboxQuestion('t', TENANT, BRAND, 'ชอบทรงไหน');
    expect(await api.inboxQuestions('t', TENANT, BRAND, 5)).toEqual([INBOX_QUESTION]);
    await api.withdrawInboxQuestion('t', TENANT, BRAND, INBOX_QUESTION.id);
    const base = `/v1/tenants/${TENANT}/brands/${BRAND}/growth/inspiration/questions`;
    expect(seen).toEqual([
      ['POST', base, JSON.stringify({ question: 'ชอบทรงไหน' })],
      ['GET', `${base}?limit=5`, undefined],
      ['POST', `${base}/${INBOX_QUESTION.id}/withdraw`, undefined],
    ]);
  });
});
