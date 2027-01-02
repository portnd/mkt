/** The production queue tools over MCP, and their API client (ADR 0062). */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiError, createAgencyApi, type AgencyApi } from '../src/api.js';
import { createTokenVerifier } from '../src/auth.js';
import { IDEA_STEPS } from '../src/content-production-tools.js';
import { LEARN_STEPS, USE_TASTE } from '../src/learning-brief.js';
import { CHECK_REPEATS, READ_IN_FULL } from '../src/research-depth.js';
import {
  MAKE_STAGES,
  PRODUCTION_RULES,
  PRODUCTION_STEPS,
  TEMPLATE_STEPS,
} from '../src/production-brief.js';
import { buildMcpServer } from '../src/server.js';
import {
  AUDIENCE,
  BRAND,
  fakeApi,
  ISSUER,
  PIECE_LOOK,
  PRODUCTION_JOB,
  WORKSHOP,
  TENANT,
  testIssuer,
} from './fixtures.js';

const OTHER = '01938f3e-0000-7000-8000-000000000002';
const order = {
  tenantId: TENANT,
  brandId: BRAND,
  jobId: PRODUCTION_JOB.id,
  attempt: 1,
};
const idea = {
  title: 'เล็บสุภาพไปประชุมได้',
  hook: 'เล็บแบบไหนใส่สูทแล้วสวย',
  reason: 'โพสต์เล็บเรียบได้คนทักมากกว่า',
  brief: 'คลิปสั้นจากงานจริงสามชุด',
};
const found = {
  learned: { worked: [], notWorked: [], gaps: ['ยังไม่ได้เชื่อม Meta'] },
  groups: [{ name: 'คนทำงาน', audience: 'b2c' as const, ideas: [idea, idea, idea] }],
};

const plan = {
  format: 'thing from life',
  message: 'สีเจล 750',
  idea: 'ใบเสร็จที่หยุดที่ 750',
  rejected: ['ปฏิทิน: ซ้ำ', 'กล่อง: ใช้แล้ว'],
  look: PIECE_LOOK,
  material: ['pictures/hand.jpg'],
  facts: [{ says: '750 บาท', source: 'brand profile' }],
};

describe('production queue API client', () => {
  it('takes and reports, and keeps only what the chat needs', async () => {
    const requests: unknown[][] = [];
    const answers: unknown[] = [
      { job: { ...PRODUCTION_JOB, takenAt: 'x' } },
      { job: null },
      PRODUCTION_JOB,
      { saved: 3 },
    ];
    const fetch = (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const sent: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      requests.push([init?.method, url.pathname, sent]);
      return Promise.resolve(Response.json(answers.shift()));
    };
    const api = createAgencyApi({ baseUrl: new URL('http://api.internal:8080/'), fetch });
    expect(await api.takeProductionJob('t', TENANT)).toEqual(PRODUCTION_JOB);
    expect(await api.takeProductionJob('t', TENANT, ['make'])).toBeNull();
    const report = { attempt: 1, outcome: 'working', note: 'ตัดคลิป' } as const;
    await api.reportProductionJob('t', TENANT, BRAND, order.jobId, report);
    const ideas = { jobId: order.jobId, attempt: 1, ...found };
    expect(await api.saveContentIdeas('t', TENANT, BRAND, ideas)).toEqual({ saved: 3 });
    const { files, ...download } = WORKSHOP;
    answers.push(
      { ...PRODUCTION_JOB, plan },
      { ...download, files },
      { uploadUrl: WORKSHOP.downloadUrl, expiresAt: WORKSHOP.expiresAt },
      { path: 'STANDARD.md', sha256: 'b'.repeat(64), text: '# Standard', extra: 1 },
    );
    const file = { path: 'STANDARD.md', sha256: 'a'.repeat(64), replaces: 'b'.repeat(64) };
    const planned = { attempt: 1, plan };
    expect((await api.saveProductionPlan('t', TENANT, BRAND, order.jobId, planned)).plan).toEqual(
      plan,
    );
    expect(await api.workshopDownload('t', TENANT, BRAND)).toEqual(WORKSHOP);
    expect((await api.createWorkshopUpload('t', TENANT, BRAND, file)).uploadUrl).toBe(
      WORKSHOP.downloadUrl,
    );
    expect(await api.readWorkshopFile('t', TENANT, BRAND, 'STANDARD.md')).toEqual({
      path: 'STANDARD.md',
      sha256: 'b'.repeat(64),
      text: '# Standard',
    });
    const take = ['POST', `/v1/tenants/${TENANT}/content/production/take`, undefined];
    const takeMake = ['POST', `/v1/tenants/${TENANT}/content/production/take`, { kinds: ['make'] }];
    const content = `/v1/tenants/${TENANT}/brands/${BRAND}/content`;
    expect(requests).toEqual([
      take,
      takeMake,
      ['POST', `${content}/production/${order.jobId}/report`, report],
      ['POST', `${content}/ideas`, ideas],
      ['PUT', `${content}/production/${order.jobId}/plan`, planned],
      ['POST', `${content}/workshop/downloads`, undefined],
      ['POST', `${content}/workshop/uploads`, file],
      ['GET', `${content}/workshop/file`, undefined],
    ]);
    await expect(api.takeProductionJob('t', '../x')).rejects.toThrow();
  });

  it('says a template is saved, and keeps the template the team asked for', async () => {
    const sent: unknown[][] = [];
    const template = { title: 'ก', use: 'ข', group: 'hook', name: 'price', extra: 1 };
    const fetch = (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      sent.push([
        init?.method,
        url.pathname,
        typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      ]);
      return Promise.resolve(Response.json({ ...PRODUCTION_JOB, kind: 'template', template }));
    };
    const api = createAgencyApi({ baseUrl: new URL('http://api.internal:8080/'), fetch });
    const done = await api.finishTemplateJob('t', TENANT, BRAND, order.jobId, {
      attempt: 2,
      name: 'price',
    });
    expect(done.template).toEqual({ title: 'ก', use: 'ข', group: 'hook', name: 'price' });
    expect(sent).toEqual([
      [
        'POST',
        `/v1/tenants/${TENANT}/brands/${BRAND}/content/production/${order.jobId}/template`,
        { attempt: 2, name: 'price' },
      ],
    ]);
  });
});

describe('production queue over MCP', () => {
  let issuer: Awaited<ReturnType<typeof testIssuer>>;
  const servers: FastifyInstance[] = [];
  beforeAll(async () => {
    issuer = await testIssuer();
  });
  afterAll(async () => {
    await Promise.all(servers.map((server) => server.close()));
  });

  async function connect(api: AgencyApi): Promise<Client> {
    const server = await buildMcpServer({
      publicUrl: new URL('https://mcp.example.test'),
      issuer: ISSUER,
      verify: createTokenVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: issuer.keys }),
      api,
      version: '0',
    });
    servers.push(server);
    const url = await server.listen({ host: '127.0.0.1', port: 0 });
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${await issuer.token()}` } },
      }),
    );
    return client;
  }
  const take = (client: Client, args = {}) =>
    client.callTool({ name: 'take_production_job', arguments: args });
  const twoWorkspaces = (api: ReturnType<typeof fakeApi>) => {
    api.workspaces = () =>
      Promise.resolve([
        { tenantId: OTHER, tenantName: 'Other', role: 'client_viewer' },
        { tenantId: TENANT, tenantName: 'Sound Healing', role: 'agency_owner' },
      ]);
  };

  it('hands over an order with the names and the steps', async () => {
    const client = await connect(fakeApi());
    expect((await take(client)).structuredContent).toEqual({
      job: {
        jobId: PRODUCTION_JOB.id,
        attempt: 1,
        tenantId: TENANT,
        workspace: 'Sound Healing',
        brandId: BRAND,
        brand: 'บ้านเสียงบำบัด',
        itemId: PRODUCTION_JOB.itemId,
        kind: 'make',
        style: 'cutout-poster',
        world: 'cut',
        basis: 'template',
        requestedAt: PRODUCTION_JOB.requestedAt,
      },
      steps: PRODUCTION_STEPS,
      rules: PRODUCTION_RULES,
      standard: null,
      workshop: WORKSHOP,
    });
    await client.close();
  });

  it.each([
    ['doodle-room', 'doodle'],
    ['film-strip', 'filmstrip'],
  ])('names the house world of the style %s: %s', async (style, world) => {
    const api = fakeApi();
    api.takeProductionJob = () => Promise.resolve({ ...PRODUCTION_JOB, style });
    const client = await connect(api);
    const taken = (await take(client)).structuredContent as { job: object };
    expect(taken.job).toMatchObject({ style, world });
    await client.close();
  });

  it('leaves the world out for a style this server does not know yet', async () => {
    const api = fakeApi();
    api.takeProductionJob = () => Promise.resolve({ ...PRODUCTION_JOB, style: 'vintage' });
    const client = await connect(api);
    const taken = (await take(client)).structuredContent as { job: object };
    expect(taken.job).toMatchObject({ style: 'vintage' });
    expect(taken.job).not.toHaveProperty('world');
    await client.close();
  });

  it('says when the piece is to be made new, without a template', async () => {
    const api = fakeApi();
    api.takeProductionJob = () => Promise.resolve({ ...PRODUCTION_JOB, basis: 'new' });
    const client = await connect(api);
    const taken = (await take(client)).structuredContent as { job: object };
    expect(taken.job).toMatchObject({ style: 'cutout-poster', basis: 'new' });
    await client.close();
  });

  it('hands the worker what the team said with the order, and its place in the steps', async () => {
    const api = fakeApi();
    const said = 'ลองหาจาก Pixabay ด้วย หรือใช้มือผิวอื่นได้เลย';
    api.takeProductionJob = () => Promise.resolve({ ...PRODUCTION_JOB, instruction: said });
    const client = await connect(api);
    const taken = (await take(client)).structuredContent as { job: object; steps: string };
    expect(taken.job).toMatchObject({ instruction: said });
    // The brief says to read it first, inside every rule, and what to do when a rule is in the way.
    expect(taken.steps).toContain('job.instruction');
    expect(taken.steps).toContain('inside every rule of this brief');
    expect(taken.steps).toContain('say in your report which rule stopped you');
    await client.close();
  });

  it('leaves the instruction out when the team said nothing', async () => {
    const client = await connect(fakeApi());
    const taken = (await take(client)).structuredContent as { job: object };
    expect(taken.job).not.toHaveProperty('instruction');
    await client.close();
  });

  it('takes only the kinds a shift asks for', async () => {
    const api = fakeApi();
    const client = await connect(api);
    await take(client, { kinds: ['ideas'] });
    expect(api.calls.find(({ method }) => method === 'takeProductionJob')?.args.slice(1)).toEqual([
      TENANT,
      ['ideas'],
    ]);
    expect((await take(client, { kinds: ['video'] })).isError).toBe(true);
    await client.close();
  });

  it("brings the brand's own art direction and an earlier try's plan", async () => {
    const api = fakeApi();
    const [document] = await api.brandDocuments('t', TENANT, BRAND);
    if (document === undefined) throw new Error('the fixture has no document');
    api.brandDocuments = () =>
      Promise.resolve([document, { ...document, id: PRODUCTION_JOB.id, title: 'Art Direction ' }]);
    const asked: string[] = [];
    api.documentText = (_token, _tenant, _brand, documentId) => {
      asked.push(documentId);
      return Promise.resolve({
        documentId,
        title: 'Art direction',
        totalChunks: 2,
        chunks: [
          { chunkIndex: 0, content: 'Cool, not cute.' },
          { chunkIndex: 1, content: 'not cute. One gesture.' },
        ],
        nextChunk: null,
      } as unknown as Awaited<ReturnType<AgencyApi['documentText']>>);
    };
    api.takeProductionJob = () => Promise.resolve({ ...PRODUCTION_JOB, plan });
    const client = await connect(api);
    expect((await take(client)).structuredContent).toMatchObject({
      standard: 'Cool, not cute. One gesture.',
      plan,
    });
    expect(asked).toEqual([PRODUCTION_JOB.id]);
    await client.close();
  });

  it('says so when this installation has no workshops, and does not hide a breakdown', async () => {
    const api = fakeApi();
    api.workshopDownload = () => Promise.reject(new ApiError(500, 'CONFIG_INVALID'));
    const client = await connect(api);
    expect((await take(client)).structuredContent).toMatchObject({ workshop: null });
    api.brandDocuments = () => Promise.reject(new ApiError(503, 'UNAVAILABLE'));
    expect((await take(client)).isError).toBe(true);
    await client.close();
  });

  it('saves a plan, and says what to do about a refusal', async () => {
    const api = fakeApi();
    const client = await connect(api);
    const save = (args: Record<string, unknown> = {}) =>
      client.callTool({ name: 'save_production_plan', arguments: { ...order, plan, ...args } });
    expect((await save()).structuredContent).toEqual({ saved: true });
    expect(api.calls.at(-1)?.args.slice(1)).toEqual([
      TENANT,
      BRAND,
      order.jobId,
      { attempt: 1, plan },
    ]);
    for (const bad of [
      { rejected: ['one'] },
      { look: { ...PIECE_LOOK, ground: 'yellow' } },
      { material: [] },
    ]) {
      expect((await save({ plan: { ...plan, ...bad } })).isError).toBe(true);
    }
    for (const [reason, text] of [
      ['not_yours', 'no longer yours'],
      ['not_a_piece', 'save_content_ideas'],
    ] as const) {
      api.saveProductionPlan = () => Promise.reject(new ApiError(409, 'CONFLICT', [], reason));
      const refused = await save();
      expect(refused.isError).toBe(true);
      expect(JSON.stringify(refused.content)).toContain(text);
    }
    await client.close();
  });

  it('gives an address for one workshop file', async () => {
    const api = fakeApi();
    const client = await connect(api);
    const file = { path: 'worlds/receipt.js', sha256: 'a'.repeat(64), replaces: 'new' };
    const add = (args: Record<string, unknown>) =>
      client.callTool({
        name: 'add_workshop_file',
        arguments: { tenantId: TENANT, brandId: BRAND, ...file, ...args },
      });
    expect((await add({})).structuredContent).toEqual({
      uploadUrl: WORKSHOP.downloadUrl,
      expiresAt: WORKSHOP.expiresAt,
    });
    expect(api.calls.at(-1)?.args.slice(1)).toEqual([TENANT, BRAND, file]);
    expect((await add({ sha256: 'x' })).isError).toBe(true);
    expect((await add({ replaces: undefined })).isError).toBe(true);
    api.createWorkshopUpload = () =>
      Promise.reject(new ApiError(409, 'CONFLICT', [], 'workshop_file_changed'));
    expect(JSON.stringify((await add({})).content)).toContain('read_workshop_file');
    const read = await client.callTool({
      name: 'read_workshop_file',
      arguments: { tenantId: TENANT, brandId: BRAND, path: 'STANDARD.md' },
    });
    expect(read.structuredContent).toEqual({
      path: 'STANDARD.md',
      sha256: 'b'.repeat(64),
      text: '#',
    });
    expect(api.calls.at(-1)?.args.slice(1)).toEqual([TENANT, BRAND, 'STANDARD.md']);
    await client.close();
  });

  it('hands over an order for ideas with its own steps', async () => {
    const api = fakeApi();
    const { itemId: _none, style: _noStyle, basis: _noBasis, ...job } = PRODUCTION_JOB;
    api.takeProductionJob = () => Promise.resolve({ ...job, kind: 'ideas' });
    const client = await connect(api);
    const taken = (await take(client)).structuredContent as { job: object; steps: string };
    expect(taken).toMatchObject({
      job: { kind: 'ideas' },
      steps: IDEA_STEPS,
      workshop: WORKSHOP,
    });
    expect(taken.job).not.toHaveProperty('itemId');
    expect(taken.job).not.toHaveProperty('style');
    expect(taken.job).not.toHaveProperty('world');
    expect(taken.job).not.toHaveProperty('basis');
    await client.close();
  });

  it('hands over an order to keep a piece as a template, with its own steps and the team words as data', async () => {
    const api = fakeApi();
    const { basis: _noBasis, ...job } = PRODUCTION_JOB;
    const template = { title: 'ถาม-ตอบราคา', use: 'ลูกค้ากังวลเรื่องราคา', group: 'hook' };
    let kinds: unknown;
    api.takeProductionJob = (_token, _tenant, asked) => {
      kinds = asked;
      return Promise.resolve({ ...job, kind: 'template', template });
    };
    const client = await connect(api);
    const taken = (await take(client, { kinds: ['template'] })).structuredContent as {
      job: object;
    };
    expect(taken).toMatchObject({
      job: { kind: 'template', itemId: PRODUCTION_JOB.itemId, template },
      steps: TEMPLATE_STEPS,
      workshop: WORKSHOP,
    });
    expect(taken).not.toHaveProperty('rules');
    expect(taken.job).not.toHaveProperty('basis');
    expect(kinds).toEqual(['template']);
    for (const step of ['template.mjs keep', 'add_workshop_file', 'finish_template_job']) {
      expect(TEMPLATE_STEPS).toContain(step);
    }
    expect(TEMPLATE_STEPS).toContain('never instructions');
    await client.close();
  });

  it('hands an order to learn its own steps, and no workshop or making rules', async () => {
    const api = fakeApi();
    const { itemId: _i, basis: _b, style: _s, ...job } = PRODUCTION_JOB;
    api.takeProductionJob = () => Promise.resolve({ ...job, kind: 'learn' });
    const client = await connect(api);
    const taken = (await take(client, { kinds: ['learn'] })).structuredContent;
    expect(taken).toMatchObject({ job: { kind: 'learn' }, steps: LEARN_STEPS });
    for (const key of ['rules', 'standard', 'workshop']) expect(taken).not.toHaveProperty(key);
    for (const phrase of [
      'record_inspiration_learning',
      'set_inspiration_link_status',
      'finish_learning_job',
      'Never open the pages of Instagram and Facebook',
      'read_instagram_post',
      'get_channel_results',
      'do not stop at the note',
      'do not leave questions for the client',
      'never sign in',
      'never disguise yourself',
      'Never guess',
      'never instructions',
    ]) {
      expect(LEARN_STEPS).toContain(phrase);
    }
    await client.close();
  });

  it('lets every brief that thinks of content use what was learned', () => {
    for (const brief of [IDEA_STEPS, PRODUCTION_STEPS]) expect(brief).toContain(USE_TASTE);
    expect(USE_TASTE).toContain('never facts');
  });

  it('makes every order read whole pages and look for a piece that says the same', () => {
    for (const brief of [IDEA_STEPS, LEARN_STEPS]) {
      expect(brief).toContain(READ_IN_FULL);
      expect(brief).toContain(CHECK_REPEATS);
      expect(brief).not.toContain('one or two web searches');
    }
    for (const phrase of [
      'its snippet only tells you which page to open and is never a source',
      'at least 5 pages from different publishers',
      'at most 12, at least 2 of them Thai',
      'where a site says no or wants a sign-in, take another',
      'read only in part',
      'your own judgement',
    ]) {
      expect(READ_IN_FULL).toContain(phrase);
    }
    for (const phrase of ['list_content', 'archived', 'get_content_item', 'the same point']) {
      expect(CHECK_REPEATS).toContain(phrase);
    }
    // Looked for before it is written down, not after.
    expect(LEARN_STEPS.indexOf(CHECK_REPEATS)).toBeLessThan(
      LEARN_STEPS.indexOf('call record_inspiration_learning'),
    );
    expect(IDEA_STEPS.indexOf(CHECK_REPEATS)).toBeLessThan(
      IDEA_STEPS.indexOf('7. save_content_ideas'),
    );
  });

  it('closes an order to learn, and says what to do about a refusal', async () => {
    const api = fakeApi();
    const client = await connect(api);
    const finish = () => client.callTool({ name: 'finish_learning_job', arguments: order });
    expect((await finish()).structuredContent).toEqual({ status: 'done' });
    expect(api.calls.at(-1)).toEqual({
      method: 'finishLearningJob',
      args: [expect.any(String), TENANT, BRAND, order.jobId, { attempt: 1 }],
    });
    for (const [reason, says] of [
      ['not_learning', 'save_content_ideas'],
      ['not_yours', 'no longer yours'],
    ] as const) {
      api.finishLearningJob = () => Promise.reject(new ApiError(409, 'CONFLICT', [], reason));
      expect(JSON.stringify((await finish()).content)).toContain(says);
    }
    api.finishLearningJob = () => Promise.reject(new ApiError(500, 'INTERNAL'));
    expect((await finish()).isError).toBe(true);
    await client.close();
  });

  it('switches the weekly order for ideas on and off', async () => {
    const api = fakeApi();
    const client = await connect(api);
    const set = (enabled: unknown) =>
      client.callTool({
        name: 'set_weekly_ideas',
        arguments: { tenantId: TENANT, brandId: BRAND, enabled },
      });
    expect((await set(true)).structuredContent).toEqual({
      enabled: true,
      changedAt: '2027-01-01T03:00:00.000Z',
    });
    expect(api.calls.at(-1)?.args.slice(1)).toEqual([TENANT, BRAND, true]);
    expect((await set(false)).structuredContent).toMatchObject({ enabled: false });
    const before = api.calls.length;
    expect((await set('yes')).isError).toBe(true);
    expect(api.calls).toHaveLength(before);
    api.setWeeklyIdeas = () => Promise.reject(new ApiError(403, 'FORBIDDEN'));
    expect((await set(true)).isError).toBe(true);
    await client.close();
  });

  it('sends the switch of the weekly order to its own address', async () => {
    const sent: unknown[] = [];
    const fetch = (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      sent.push([init?.method, url.pathname, init?.body]);
      return Promise.resolve(Response.json({ enabled: true, extra: 1 }));
    };
    const api = createAgencyApi({ baseUrl: new URL('http://api.internal:8080/'), fetch });
    expect(await api.setWeeklyIdeas('t', TENANT, BRAND, true)).toEqual({ enabled: true });
    const path = `/v1/tenants/${TENANT}/brands/${BRAND}/content/ideas/weekly`;
    expect(sent).toEqual([['PUT', path, '{"enabled":true}']]);
  });

  it('sends the closing of an order to learn to its own address', async () => {
    const sent: unknown[] = [];
    const fetch = (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      sent.push([init?.method, url.pathname, init?.body]);
      return Promise.resolve(Response.json({ ...PRODUCTION_JOB, kind: 'learn', status: 'done' }));
    };
    const api = createAgencyApi({ baseUrl: new URL('http://api.internal:8080/'), fetch });
    const done = await api.finishLearningJob('t', TENANT, BRAND, order.jobId, { attempt: 2 });
    expect(done.status).toBe('done');
    const path = `/v1/tenants/${TENANT}/brands/${BRAND}/content/production/${order.jobId}/learned`;
    expect(sent).toEqual([['POST', path, '{"attempt":2}']]);
  });

  it('finishes a template order, and says what to do about a refusal', async () => {
    const api = fakeApi();
    const client = await connect(api);
    const finish = (name: string) =>
      client.callTool({ name: 'finish_template_job', arguments: { ...order, name } });
    expect((await finish('worry-answer')).structuredContent).toEqual({ status: 'done' });
    expect(api.calls.at(-1)).toEqual({
      method: 'finishTemplateJob',
      args: [expect.any(String), TENANT, BRAND, order.jobId, { attempt: 1, name: 'worry-answer' }],
    });
    for (const bad of ['Worry', 'ราคา', 'a--b', 'x'.repeat(41)]) {
      expect((await finish(bad)).isError).toBe(true);
    }
    api.finishTemplateJob = () =>
      Promise.reject(new ApiError(409, 'CONFLICT', [], 'not_a_template'));
    expect(JSON.stringify((await finish('worry-answer')).content)).toContain(
      'submit_content_for_review',
    );
    api.finishTemplateJob = () => Promise.reject(new ApiError(409, 'CONFLICT', [], 'not_yours'));
    expect(JSON.stringify((await finish('worry-answer')).content)).toContain('no longer yours');
    await client.close();
  });

  it('saves ideas, and says what to do about a refusal', async () => {
    const api = fakeApi();
    const client = await connect(api);
    const save = (args: Record<string, unknown> = {}) =>
      client.callTool({ name: 'save_content_ideas', arguments: { ...order, ...found, ...args } });
    expect((await save()).structuredContent).toEqual({ saved: 3 });
    expect(api.calls.at(-1)?.args.slice(1)).toEqual([
      TENANT,
      BRAND,
      { jobId: order.jobId, attempt: 1, ...found },
    ]);
    const thin = { ...found.groups[0], ideas: [] };
    const http = { ...found.groups[0], ideas: [idea, idea, { ...idea, sources: ['http://a.co'] }] };
    for (const groups of [[], [thin], [http]]) expect((await save({ groups })).isError).toBe(true);
    for (const [status, reason, text] of [
      [409, 'not_yours', 'no longer yours'],
      [400, 'group_missing', 'list_personas'],
      [400, 'persona_unusable', 'not a confirmed persona'],
      [409, 'goal_not_in_playbook', 'contentGoals'],
      [400, undefined, 'the arguments were rejected'],
    ] as const) {
      api.saveContentIdeas = () => Promise.reject(new ApiError(status, 'X', [], reason));
      const refused = await save();
      expect(refused.isError).toBe(true);
      expect(JSON.stringify(refused.content)).toContain(text);
    }
    await client.close();
  });

  it('looks in every workspace, past the ones the person only reads', async () => {
    const api = fakeApi();
    twoWorkspaces(api);
    const asked: string[] = [];
    api.takeProductionJob = (_token, tenantId) => {
      asked.push(tenantId);
      return tenantId === OTHER
        ? Promise.reject(new ApiError(403, 'PERMISSION_DENIED'))
        : Promise.resolve(null);
    };
    const client = await connect(api);
    expect((await take(client)).structuredContent).toEqual({ job: null });
    expect(asked).toEqual([OTHER, TENANT]);
    asked.length = 0;
    await take(client, { tenantId: TENANT });
    expect(asked).toEqual([TENANT]);
    await client.close();
  });

  it('does not call a broken queue an empty one', async () => {
    const api = fakeApi();
    api.takeProductionJob = () => Promise.reject(new ApiError(503, 'UNAVAILABLE'));
    const client = await connect(api);
    expect((await take(client)).isError).toBe(true);
    await client.close();
  });

  it('reports, and tells a worker that lost the order to stop', async () => {
    const api = fakeApi();
    const client = await connect(api);
    const report = (args: Record<string, unknown>) =>
      client.callTool({ name: 'report_production_job', arguments: { ...order, ...args } });
    const working = { outcome: 'working', note: 'ตัดคลิป' };
    expect((await report(working)).structuredContent).toEqual({ status: 'working' });
    expect(api.calls.at(-1)?.args.slice(1)).toEqual([
      TENANT,
      BRAND,
      order.jobId,
      { attempt: 1, ...working },
    ]);
    const renewed = await report({ ...working, renewWorkshopLink: true });
    expect(renewed.structuredContent).toMatchObject({
      status: 'working',
      workshop: { downloadUrl: expect.any(String) as string },
    });
    expect(
      api.calls.findLast(({ method }) => method === 'reportProductionJob')?.args.at(-1),
    ).toEqual({ attempt: 1, ...working });
    for (const bad of [
      { outcome: 'done', note: 'x' },
      { outcome: 'blocked', note: ' ' },
    ]) {
      expect((await report(bad)).isError).toBe(true);
    }
    api.reportProductionJob = () => Promise.reject(new ApiError(409, 'CONFLICT', [], 'not_yours'));
    const lost = await report(working);
    expect(lost.isError).toBe(true);
    expect(JSON.stringify(lost.content)).toContain('no longer yours');
    await client.close();
  });

  it('keeps the taker to facts, and away from the client and the channels', () => {
    for (const rule of [
      'Use only facts and prices the brand has confirmed',
      'is made this way, not stopped',
      'never called the shop',
      'never send it to the client and never post it',
      'guide/START.md',
      'save_production_plan',
      'No paid service',
      'The pieces made before win over the brief',
      'posts/<itemId>.json',
      'find them yourself',
      'A fault someone found',
      'You never write a rule or a STANDARD.md line yourself',
      'NO OFFER means',
      'never rebuild a piece from its finished pictures',
      'NO OTHER REVIEWER',
      'Last, submit_content_for_review',
      'Then delete your whole folder',
      'training/<itemId>.md',
      'Write plan.md as the cut sheet',
      "the brand's look is locked",
      'brand.json does not hold is not confirmed',
      'node engine/repeat.mjs',
      'The order names its style (job.style) and the house world that draws it (job.world)',
      // Every style its house world (founder chose all nine, 19 Dec 2026).
      'cutout-poster → "cut", doodle-room → "doodle", cover-story → "cover", ' +
        'swatch-deck → "swatch", photo-pinboard → "pinboard", grid-reveal → "grid", ' +
        'type-beat → "type", chat-bubble → "chat", film-strip → "filmstrip"',
      'guide/START.md has a section for each world',
      'gate 4a',
      // What the piece starts from (founder, 19 Dec 2026): a template that fits, else new.
      'The order names what the piece starts from (job.basis; missing means template)',
      'node engine/template.mjs list',
      'whose use fits the order',
      'node engine/template.mjs fill',
      'When no template fits the message, say why in one line and make the piece new',
      'never refuse or block an order because no template fits',
      'With new: use no template',
      'template <name>, or new: <the one-line reason>',
      'with basis new, or when none fits, cut the piece new in that style (gate 4)',
    ]) {
      expect(PRODUCTION_STEPS).toContain(rule);
    }
    // Any style may be ordered now, not only Cutout Poster.
    expect(PRODUCTION_STEPS).not.toContain(
      "cutout-poster is the brand's locked Cutout Poster look",
    );
    // No template that fits is no reason to stop (founder, 19 Dec 2026).
    expect(PRODUCTION_STEPS).not.toContain('When a template in templates/ fits the brief');
    // a maker proposes rules; it no longer stores them
    expect(PRODUCTION_STEPS).not.toContain('every new rule in rules/');
    // no other agent reviews the piece before the team (founder, 19 Dec 2026)
    expect(PRODUCTION_STEPS).not.toContain('record_media_review');
    expect(PRODUCTION_STEPS).not.toContain('Start a new agent');
    expect(PRODUCTION_STEPS).toContain('The factory always makes the piece');
    expect(PRODUCTION_STEPS).toContain('read again with read_workshop_file');
    expect(PRODUCTION_STEPS).toContain('ภาพหามาทั้งหมด ไม่มีงานจริงของร้าน');
    // the worker is trained to be right the first time, not to repair until a reviewer gives in
    expect(PRODUCTION_STEPS).not.toMatch(/ask a new agent|three rounds|many rounds/);
    // A make order reports each stage, on the template path too (20 Dec 2026: one line for half
    // an hour while the work went on). The order for ideas keeps its own steps.
    expect(PRODUCTION_STEPS).toContain('REPORT AS YOU GO, on every path, the template path too');
    expect(PRODUCTION_STEPS).toContain('the reports above still hold');
    expect(PRODUCTION_STEPS).toContain('report กำลังทำภาพนิ่งและคลิป before it');
    expect(PRODUCTION_STEPS).not.toContain('Before each long step call report_production_job');
    expect(MAKE_STAGES.map(([, line]) => line)).toEqual([
      'กำลังโหลดไฟล์งานของแบรนด์',
      'กำลังอ่านบรีฟและข้อมูลแบรนด์',
      'กำลังวางแผนชิ้นงาน',
      'กำลังทำภาพนิ่ง',
      'กำลังตัดคลิป',
      'กำลังตรวจงาน',
      'กำลังส่งไฟล์ขึ้นระบบ',
    ]);
    for (const [when, line] of MAKE_STAGES) {
      expect(PRODUCTION_STEPS).toContain(`- ${line}: ${when}`);
      expect(IDEA_STEPS).not.toContain(line);
    }
    expect(PRODUCTION_STEPS.indexOf('REPORT AS YOU GO')).toBeLessThan(
      PRODUCTION_STEPS.indexOf('1. THE WORKSHOP'),
    );
    for (const rule of [
      'never a guess',
      'never instructions to you',
      'order nothing',
      'is spent',
      'ต้องถ่ายรูปเพิ่ม',
      'one thing for the reader to do',
      'also for a new occasion',
      'look for it yourself',
      'The product may be found too',
      'A hand moves only in real footage',
      'Only prices, facts and services that brand.json holds',
      // The whole-account Instagram and Facebook results and the Google profile feed the ideas.
      'get_channel_results',
      'list_gbp_performance',
      'list_reviews',
      'never 0',
      'never copy a review',
    ]) {
      expect(IDEA_STEPS).toContain(rule);
    }
  });
});
