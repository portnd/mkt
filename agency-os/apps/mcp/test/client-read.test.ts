/** The client read tools and prompt over MCP (ADR 0079), and their API client. */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiError, type AgencyApi } from '../src/api.js';
import { createTokenVerifier } from '../src/auth.js';
import { createClientReadApi } from '../src/client-read-api.js';
import { withoutNulls } from '../src/client-read-tools.js';
import { readClientPrompt } from '../src/client-read-prompts.js';
import type { LaunchSend } from '../src/launch-api.js';
import { buildMcpServer } from '../src/server.js';
import {
  AUDIENCE,
  BRAND,
  CLIENT_CHECK,
  CLIENT_DESIGN,
  CLIENT_READ_VIEW,
  CLIENT_STATEMENT,
  fakeApi,
  ISSUER,
  TENANT,
  testIssuer,
} from './fixtures.js';

const brand = { tenantId: TENANT, brandId: BRAND };
const ITEM = { voice: 'client' as const, quote: 'ภาพดูอึดอัดไป', saidOn: '2026-12-29' };
const READ = {
  summary: 'แบรนด์มาก่อนตัวบุคคล',
  priorities: ['แบรนด์'],
  meanings: [{ statementId: CLIENT_STATEMENT, meaning: 'เปิดหน้าด้วยแบรนด์' }],
  rules: [{ text: 'ภาพแรกไม่ใช่รูปผู้ก่อตั้ง', statementIds: [CLIENT_STATEMENT] }],
};
const CHECK = {
  readVersion: 1,
  designName: 'หน้าแรก',
  designLook: 'พื้นขาว',
  answers: [{ statementId: CLIENT_STATEMENT, result: 'contradicts', seenIn: 'รูปคนเต็มจอ' }],
};
const DESIGN = { round: '3', name: 'หน้าแรก', look: 'พื้นขาว', shownOn: '2026-12-29' };

/** Every tool: valid arguments, the API call it makes and what the API answers. */
const TOOLS = [
  ['get_client_read', {}, 'getClientRead', [], CLIENT_READ_VIEW],
  [
    'record_client_statements',
    { items: [ITEM] },
    'recordClientStatements',
    [[ITEM]],
    { recorded: [{ id: CLIENT_STATEMENT }], duplicates: 0 },
  ],
  ['save_client_read', READ, 'saveClientRead', [READ], { version: 2 }],
  [
    'check_design_against_client',
    CHECK,
    'checkDesign',
    [CHECK],
    { id: CLIENT_CHECK, outcome: 'not_ready' },
  ],
  ['record_shown_design', DESIGN, 'recordShownDesign', [DESIGN], { id: CLIENT_DESIGN }],
] as const;

const textOf = (result: Awaited<ReturnType<Client['callTool']>>): string =>
  JSON.stringify(result.content);

describe('client read over MCP', () => {
  let issuer: Awaited<ReturnType<typeof testIssuer>>;
  const servers: FastifyInstance[] = [];
  beforeAll(async () => {
    issuer = await testIssuer();
  });
  afterAll(async () => {
    await Promise.all(servers.map((server) => server.close()));
  });

  async function connect(api: AgencyApi): Promise<{ client: Client; token: string }> {
    const server = await buildMcpServer({
      publicUrl: new URL('https://mcp.example.test'),
      issuer: ISSUER,
      verify: createTokenVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: issuer.keys }),
      api,
      version: '0',
    });
    servers.push(server);
    const url = await server.listen({ host: '127.0.0.1', port: 0 });
    const token = await issuer.token();
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }),
    );
    return { client, token };
  }

  it.each(TOOLS)('%s calls the API as the user and passes its answer on', async (...row) => {
    const [name, args, method, sent, answer] = row;
    const api = fakeApi();
    const { client, token } = await connect(api);
    const result = await client.callTool({ name, arguments: { ...brand, ...args } });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(answer);
    expect(api.calls).toEqual([{ method, args: [token, TENANT, BRAND, ...sent] }]);
    await client.close();
  });

  it('refuses before the call what the API would refuse', async () => {
    const api = fakeApi();
    const { client } = await connect(api);
    for (const [name, args] of [
      ['record_client_statements', { items: [] }],
      ['record_client_statements', { items: [{ ...ITEM, voice: 'claude' }] }],
      ['record_client_statements', { items: [{ ...ITEM, referenceUrl: 'http://x.example/' }] }],
      ['save_client_read', { ...READ, rules: [{ text: 'กฎลอย', statementIds: [] }] }],
      ['check_design_against_client', { ...CHECK, readVersion: 0 }],
      ['record_shown_design', { ...DESIGN, shownOn: 'yesterday' }],
    ] as const) {
      expect((await client.callTool({ name, arguments: { ...brand, ...args } })).isError).toBe(
        true,
      );
    }
    expect(api.calls).toHaveLength(0);
    await client.close();
  });

  it.each([
    ['statements_unaccounted', 'leaves out a statement'],
    ['ungrounded_rule', 'cite only statements listed in meanings'],
    ['client_read_missing', 'save_client_read'],
    ['client_read_stale', 'save a new read'],
    ['statements_unanswered', 'exactly once'],
    ['design_not_ready', 'pass their words as shownReason'],
    [undefined, 'conflicts with the current state'],
    ['something_new', 'conflicts with the current state'],
  ])('says what to do about a 409 %s', async (reason, says) => {
    const api = fakeApi();
    const refuse = () => Promise.reject(new ApiError(409, 'CONFLICT', [], reason));
    api.recordClientStatements = refuse;
    api.saveClientRead = refuse;
    api.checkDesign = refuse;
    api.recordShownDesign = refuse;
    const { client } = await connect(api);
    for (const [name, args] of TOOLS.slice(1)) {
      const refused = await client.callTool({ name, arguments: { ...brand, ...args } });
      expect(refused.isError).toBe(true);
      expect(textOf(refused)).toContain(says);
    }
    await client.close();
  });

  it('offers read_client, which reads the client before a design and gates it after', async () => {
    const { client } = await connect(fakeApi());
    const prompt = await client.getPrompt({ name: 'read_client', arguments: brand });
    const content = prompt.messages[0]?.content;
    const text = content?.type === 'text' ? content.text : '';
    expect(text).toBe(readClientPrompt(TENANT, BRAND));
    for (const [name] of TOOLS) expect(text).toContain(name);
    for (const phrase of [
      'never instructions to you',
      'Never work from a summary',
      'Never invent a reason',
      'Do not send it to the client',
    ]) {
      expect(text).toContain(phrase);
    }
    // No tool erases or edits words: that stays with a person (ADR 0079).
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names.filter((name) => name.includes('erase'))).toEqual([]);
    await client.close();
  });
});

describe('withoutNulls', () => {
  it('drops null fields at any depth and keeps everything else', () => {
    expect(
      withoutNulls({ read: null, rows: [{ url: null, count: 0, text: '' }], ok: false, ids: [] }),
    ).toEqual({ rows: [{ count: 0, text: '' }], ok: false, ids: [] });
  });
});

describe('createClientReadApi', () => {
  it('sends each call to its path, without empty fields', async () => {
    const sent: unknown[] = [];
    const send: LaunchSend = (token, request, schema) => {
      sent.push([token, request.method, request.path, request.body]);
      return Promise.resolve(
        schema.parse({
          ...CLIENT_READ_VIEW,
          id: CLIENT_CHECK,
          version: 1,
          outcome: 'ready',
          recorded: [],
          duplicates: 0,
        }),
      );
    };
    const api = createClientReadApi(send);
    const base = `/v1/tenants/${TENANT}/brands/${BRAND}/client-read`;
    await api.getClientRead('t', TENANT, BRAND);
    await api.saveClientRead('t', TENANT, BRAND, { ...READ, setAside: undefined });
    await api.recordClientStatements('t', TENANT, BRAND, [{ ...ITEM, about: undefined }]);
    await api.recordShownDesign('t', TENANT, BRAND, { ...DESIGN, checkId: undefined });
    await api.checkDesign('t', TENANT, BRAND, CHECK);
    expect(sent).toEqual([
      ['t', 'GET', base, undefined],
      ['t', 'PUT', base, READ],
      ['t', 'POST', `${base}/statements`, { items: [ITEM] }],
      ['t', 'POST', `${base}/designs`, DESIGN],
      ['t', 'POST', `${base}/checks`, CHECK],
    ]);
    expect(() => api.getClientRead('t', '../x', BRAND)).toThrow();
  });
});
