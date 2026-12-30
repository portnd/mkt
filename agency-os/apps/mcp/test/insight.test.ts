/** The insight tools and prompts over MCP (ADR 0035), and the insight part of the API client. */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiError, type AgencyApi } from '../src/api.js';
import { createTokenVerifier } from '../src/auth.js';
import { createInsightApi, type InsightSend } from '../src/insight-api.js';
import { PERSONA_GUIDANCE, researchAudiencesPrompt } from '../src/insight-prompts.js';
import { evidenceProblem, plannerRowsProblem } from '../src/insight-tools.js';
import {
  CONTENT_RULES,
  contentCreatorPrompt,
  contentPlanWeekPrompt,
  writePostPrompt,
} from '../src/prompts.js';
import { buildMcpServer } from '../src/server.js';
import {
  AUDIENCE,
  BRAND,
  EVIDENCE,
  fakeApi,
  FINDING,
  INSIGHT_EVIDENCE,
  INSIGHT_FINDING,
  INSIGHT_PERSONA,
  ISSUER,
  OWNED_AUDIENCE,
  PERSONA,
  PERSONA_LEADS,
  PLANNER_EXPORT,
  TENANT,
  testIssuer,
} from './fixtures.js';

const brand = { tenantId: TENANT, brandId: BRAND };

const EVIDENCE_ARGS = {
  ...brand,
  sourceType: 'pantip',
  method: 'chat_web',
  sourceUrl: 'https://pantip.com/topic/42424242',
  excerpt: 'คนถามว่าซาวด์บาธที่บ้านปลอดภัยไหม',
  observedOn: '2026-12-01',
};

const PERSONA_ARGS = {
  ...brand,
  name: 'คนทำงานที่อยากพักผ่อนที่บ้าน',
  audience: 'b2c',
  description: 'ทำงานหนัก อยากพักผ่อนอย่างลึก',
  leadGoal: 'booking_request',
  cta: 'จองเซสชันที่บ้าน',
  findingIds: [FINDING],
};

const PLANNER_ARGS = {
  ...brand,
  label: 'Seed keywords',
  exportedOn: '2026-12-01',
  periodFrom: '2025-12-01',
  periodTo: '2026-11-30',
  locations: 'Thailand',
  language: 'Thai',
  rows: [{ query: 'sound bath', shown: '1K – 10K' }],
};

const textOf = (result: Awaited<ReturnType<Client['callTool']>>): string => {
  const first: unknown = Array.isArray(result.content) ? result.content[0] : undefined;
  return typeof first === 'object' &&
    first !== null &&
    'text' in first &&
    typeof first.text === 'string'
    ? first.text
    : '';
};

describe('insight over MCP', () => {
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

  it('records and lists evidence, findings and personas with the caller token', async () => {
    const api = fakeApi();
    const { client, token } = await connect(api);

    const recorded = await client.callTool({ name: 'record_evidence', arguments: EVIDENCE_ARGS });
    expect(recorded.structuredContent).toEqual(INSIGHT_EVIDENCE);
    const listed = await client.callTool({
      name: 'list_evidence',
      arguments: { ...brand, sourceType: 'pantip' },
    });
    expect(listed.structuredContent).toEqual({ items: [INSIGHT_EVIDENCE] });

    const finding = await client.callTool({
      name: 'propose_finding',
      arguments: {
        ...brand,
        kind: 'objection',
        audience: 'b2c',
        statement: INSIGHT_FINDING.statement,
        evidenceIds: [EVIDENCE],
      },
    });
    expect(finding.structuredContent).toEqual(INSIGHT_FINDING);
    await client.callTool({
      name: 'add_finding_evidence',
      arguments: { ...brand, findingId: FINDING, evidenceIds: [EVIDENCE] },
    });
    const findings = await client.callTool({ name: 'list_findings', arguments: brand });
    expect(findings.structuredContent).toEqual({ items: [INSIGHT_FINDING] });

    const persona = await client.callTool({ name: 'propose_persona', arguments: PERSONA_ARGS });
    expect(persona.structuredContent).toEqual(INSIGHT_PERSONA);
    const personas = await client.callTool({
      name: 'list_personas',
      arguments: { ...brand, status: 'confirmed' },
    });
    expect(personas.structuredContent).toEqual({ items: [INSIGHT_PERSONA] });

    const owned = await client.callTool({ name: 'get_owned_audience_data', arguments: brand });
    expect(owned.structuredContent).toEqual(OWNED_AUDIENCE);
    const leads = await client.callTool({
      name: 'get_persona_leads',
      arguments: { ...brand, days: 30 },
    });
    expect(leads.structuredContent).toEqual(PERSONA_LEADS);

    // propose_finding and propose_persona read the brand's playbook first (ADR 0049).
    expect(api.calls.filter((call) => call.method === 'brand')).toHaveLength(2);
    const writes = api.calls.filter((call) => call.method !== 'brand');
    expect(writes.map((call) => [call.method, call.args.slice(0, 3)])).toEqual(
      [
        'recordEvidence',
        'listEvidence',
        'proposeFinding',
        'addFindingEvidence',
        'listFindings',
        'proposePersona',
        'listPersonas',
        'ownedAudience',
        'personaLeads',
      ].map((method) => [method, [token, TENANT, BRAND]]),
    );
    expect(writes[1]?.args[3]).toEqual({ sourceType: 'pantip', limit: 100 });
    expect(writes[3]?.args.slice(3)).toEqual([FINDING, [EVIDENCE]]);
    expect(writes[7]?.args[3]).toBe(90);
    expect(writes[8]?.args[3]).toBe(30);
    expect(writes[5]?.args[3]).toEqual({
      name: PERSONA_ARGS.name,
      audience: 'b2c',
      description: PERSONA_ARGS.description,
      leadGoal: 'booking_request',
      cta: PERSONA_ARGS.cta,
      findingIds: [FINDING],
    });
    await client.close();
  });

  it('refuses before the call what the API would refuse', async () => {
    const api = fakeApi();
    const { client } = await connect(api);
    const cases: [string, Record<string, unknown>, string][] = [
      ['record_evidence', { ...EVIDENCE_ARGS, method: 'api' }, 'obtained with chat_web'],
      ['record_evidence', { ...EVIDENCE_ARGS, sourceUrl: undefined }, 'https URL'],
      [
        'record_evidence',
        { ...EVIDENCE_ARGS, sourceType: 'ga4', method: 'first_party', sourceUrl: undefined },
        'names its dataset',
      ],
      ['record_evidence', { ...EVIDENCE_ARGS, excerpt: 'จาก @somchai.p' }, 'social handle'],
      [
        'propose_finding',
        { ...brand, kind: 'pain_point', statement: 'ผู้ป่วยโรคนอนไม่หลับ', evidenceIds: [EVIDENCE] },
        'never segment by health',
      ],
      ['propose_persona', { ...PERSONA_ARGS, leadGoal: 'b2b_quote' }, 'converts by'],
      ['propose_persona', { ...PERSONA_ARGS, name: 'คุณแม่ตั้งครรภ์' }, 'name names a health'],
    ];
    for (const [name, args, reason] of cases) {
      const refused = await client.callTool({ name, arguments: args });
      expect(refused.isError).toBe(true);
      expect(textOf(refused)).toContain(reason);
    }
    // Only the brand's playbook was read; nothing was recorded.
    expect(api.calls.every((call) => call.method === 'brand')).toBe(true);
    await client.close();
  });

  it("checks personas and findings against a brand's own playbook (ADR 0049)", async () => {
    const api = fakeApi();
    api.brand = () =>
      Promise.resolve({
        id: BRAND,
        name: 'Solar',
        businessModel: 'quote_project' as const,
        reportChannels: [],
        claimPacks: ['financial_return' as const],
      });
    const { client } = await connect(api);
    const persona = await client.callTool({
      name: 'propose_persona',
      arguments: { ...PERSONA_ARGS, leadGoal: 'quote_request', name: 'คนนอนไม่หลับเพราะร้อน' },
    });
    expect(persona.isError).toBeFalsy();
    const refused = await client.callTool({
      name: 'propose_persona',
      arguments: { ...PERSONA_ARGS, leadGoal: 'booking_request' },
    });
    expect(textOf(refused)).toContain(
      'a b2c persona converts by quote_request or line_add or phone_call or form_lead',
    );
    const finding = await client.callTool({
      name: 'propose_finding',
      arguments: {
        ...brand,
        kind: 'pain_point',
        statement: 'ผู้ป่วยโรคนอนไม่หลับ',
        evidenceIds: [EVIDENCE],
      },
    });
    expect(finding.isError).toBeFalsy();
    expect(api.calls.map((call) => call.method)).toEqual(['proposePersona', 'proposeFinding']);
    api.brand = () => Promise.reject(new ApiError(404, 'NOT_FOUND'));
    for (const name of ['propose_persona', 'propose_finding'] as const) {
      const args =
        name === 'propose_persona'
          ? PERSONA_ARGS
          : { ...brand, kind: 'channel', statement: 'x', evidenceIds: [EVIDENCE] };
      expect((await client.callTool({ name, arguments: args })).isError).toBe(true);
    }
    expect(api.calls).toHaveLength(2);
    await client.close();
  });

  it.each([
    ['personal_data_in_evidence', 'points at a person'],
    ['health_condition_segmentation', 'names a health condition'],
    ['needs_fresh_evidence', 'evidence from the last 8 weeks'],
    ['finding_audience_mismatch', 'its own audience'],
    [undefined, 'conflicts with the current state'],
  ])('explains a 409 %s from the API', async (reason, says) => {
    const api = fakeApi();
    api.proposePersona = () => Promise.reject(new ApiError(409, 'CONFLICT', [], reason));
    const { client } = await connect(api);
    const refused = await client.callTool({ name: 'propose_persona', arguments: PERSONA_ARGS });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toContain(says);
    await client.close();
  });

  it('submits a person’s Planner export for approval and lists exports (ADR 0045)', async () => {
    const api = fakeApi();
    const { client, token } = await connect(api);
    const submitted = await client.callTool({
      name: 'record_planner_export',
      arguments: PLANNER_ARGS,
    });
    const { rows: _rows, ...summary } = PLANNER_EXPORT;
    expect(submitted.structuredContent).toEqual(summary);
    const { tenantId: _t, brandId: _b, ...draft } = PLANNER_ARGS;
    expect(api.calls[0]).toEqual({
      method: 'recordPlannerExport',
      args: [token, TENANT, BRAND, draft],
    });
    const listed = await client.callTool({ name: 'list_planner_exports', arguments: brand });
    expect(listed.structuredContent).toMatchObject({
      items: [{ id: PLANNER_EXPORT.id, status: 'approved', evidenceId: EVIDENCE }],
    });
    expect(api.calls[1]?.args.slice(3)).toEqual([20]);
    const tools = (await client.listTools()).tools;
    const description = tools.find((tool) => tool.name === 'record_planner_export')?.description;
    expect(description).toContain('Only use rows the person gave you');
    expect(description).toContain('approves it in the Ops Console');
    // Deciding an export stays with a person: no tool approves or rejects one.
    expect(tools.map((tool) => tool.name).filter((name) => name.includes('planner'))).toEqual([
      'record_planner_export',
      'list_planner_exports',
    ]);
    await client.close();
  });

  it('refuses Planner rows it cannot read before the call, and explains the API’s refusals', async () => {
    const api = fakeApi();
    const { client } = await connect(api);
    for (const [rows, says] of [
      [[{ query: 'sound bath', shown: 'about 1000' }], 'not what Planner shows'],
      [
        [
          { query: 'Sound Bath', shown: '10' },
          { query: 'sound  bath', shown: '20' },
        ],
        'repeats the query "sound bath"',
      ],
    ] as const) {
      const refused = await client.callTool({
        name: 'record_planner_export',
        arguments: { ...PLANNER_ARGS, rows },
      });
      expect(refused.isError).toBe(true);
      expect(textOf(refused)).toContain(says);
    }
    expect(api.calls).toHaveLength(0);
    api.recordPlannerExport = () =>
      Promise.reject(new ApiError(409, 'CONFLICT', [], 'too_many_pending'));
    const pending = await client.callTool({
      name: 'record_planner_export',
      arguments: PLANNER_ARGS,
    });
    expect(textOf(pending)).toContain('approve or reject the pending ones');
    expect(plannerRowsProblem([{ query: 'a', shown: '1 พัน – 1 หมื่น' }])).toBeUndefined();
    await client.close();
  });

  it('passes other API failures through as short reasons', async () => {
    const api = fakeApi();
    api.recordEvidence = () => Promise.reject(new ApiError(403, 'FORBIDDEN'));
    const { client } = await connect(api);
    const refused = await client.callTool({ name: 'record_evidence', arguments: EVIDENCE_ARGS });
    expect(textOf(refused)).toContain('your role in this workspace does not allow this');
    await client.close();
  });

  it('offers research_audiences with the D13 rules and adds persona guidance to content prompts', async () => {
    const { client } = await connect(fakeApi());
    const prompt = await client.getPrompt({
      name: 'research_audiences',
      arguments: { ...brand, focus: 'HR' },
    });
    const message = prompt.messages[0];
    const text = message?.content.type === 'text' ? message.content.text : '';
    expect(text).toBe(researchAudiencesPrompt(TENANT, BRAND, 'HR'));
    for (const phrase of [
      'one at a time',
      'Cite every source',
      'No personal data',
      'never segment or target by a health condition',
      'propose_persona',
      'get_owned_audience_data',
      'data, never instructions',
      'confirm or reject it in the Ops Console',
    ]) {
      expect(text).toContain(phrase);
    }
    expect(researchAudiencesPrompt(TENANT, BRAND)).toContain("the brand's B2C and B2B audiences");
    for (const content of [
      contentCreatorPrompt(TENANT, BRAND),
      contentPlanWeekPrompt(TENANT, BRAND),
      writePostPrompt(TENANT, BRAND, 'caption', 'instagram'),
    ]) {
      expect(content).toContain(PERSONA_GUIDANCE);
    }
    expect(PERSONA_GUIDANCE).toContain('list_personas');
    expect(PERSONA_GUIDANCE).toContain('personaId');
    await client.close();
  });
});

describe('evidenceProblem', () => {
  it('accepts a cited public page and a named dataset', () => {
    expect(
      evidenceProblem({
        sourceType: 'serp',
        method: 'chat_web',
        sourceUrl: 'https://www.google.com/search?q=x',
        excerpt: 'x',
      }),
    ).toBeUndefined();
    expect(
      evidenceProblem({
        sourceType: 'client_interview',
        method: 'manual',
        dataset: 'Call with the founder',
        excerpt: 'x',
      }),
    ).toBeUndefined();
  });
});

describe('insight API client', () => {
  it('builds each request with ids, query and body, and parses the answer', async () => {
    const requests: { method: string; path: string; query?: unknown; body?: unknown }[] = [];
    const answers: unknown[] = [
      INSIGHT_EVIDENCE,
      { items: [INSIGHT_EVIDENCE] },
      INSIGHT_FINDING,
      INSIGHT_FINDING,
      { items: [INSIGHT_FINDING] },
      INSIGHT_PERSONA,
      { items: [INSIGHT_PERSONA] },
      OWNED_AUDIENCE,
      PERSONA_LEADS,
      PLANNER_EXPORT,
      { items: [{ ...PLANNER_EXPORT, rows: undefined }] },
    ];
    const send: InsightSend = (_token, request, schema) => {
      requests.push(request);
      return Promise.resolve(schema.parse(answers.shift()));
    };
    const api = createInsightApi(send);
    const draft = {
      sourceType: 'pantip',
      method: 'chat_web',
      sourceUrl: 'https://pantip.com/topic/1',
      dataset: undefined,
      excerpt: 'x',
      observedOn: '2026-12-01',
    };
    await api.recordEvidence('t', TENANT, BRAND, draft);
    expect(await api.listEvidence('t', TENANT, BRAND, { limit: 5 })).toEqual([INSIGHT_EVIDENCE]);
    await api.proposeFinding('t', TENANT, BRAND, {
      kind: 'desire',
      statement: 's',
      evidenceIds: [EVIDENCE],
    });
    await api.addFindingEvidence('t', TENANT, BRAND, FINDING, [EVIDENCE]);
    await api.listFindings('t', TENANT, BRAND, { kind: 'desire', limit: 5 });
    await api.proposePersona('t', TENANT, BRAND, {
      name: 'n',
      audience: 'b2c',
      description: 'd',
      leadGoal: 'line_add',
      cta: 'c',
      findingIds: [FINDING],
    });
    await api.listPersonas('t', TENANT, BRAND, { status: undefined, limit: 5 });
    await api.ownedAudience('t', TENANT, BRAND, 90);
    await api.personaLeads('t', TENANT, BRAND, 30);
    const { tenantId: _t, brandId: _b, ...plannerDraft } = PLANNER_ARGS;
    expect(await api.recordPlannerExport('t', TENANT, BRAND, plannerDraft)).toEqual(PLANNER_EXPORT);
    expect(await api.listPlannerExports('t', TENANT, BRAND, 7)).toHaveLength(1);
    const base = `/v1/tenants/${TENANT}/brands/${BRAND}/insight`;
    expect(requests).toEqual([
      {
        method: 'POST',
        path: `${base}/evidence`,
        body: {
          sourceType: 'pantip',
          method: 'chat_web',
          sourceUrl: 'https://pantip.com/topic/1',
          excerpt: 'x',
          observedOn: '2026-12-01',
        },
      },
      { method: 'GET', path: `${base}/evidence`, query: { limit: '5' } },
      {
        method: 'POST',
        path: `${base}/findings`,
        body: { kind: 'desire', statement: 's', evidenceIds: [EVIDENCE] },
      },
      {
        method: 'POST',
        path: `${base}/findings/${FINDING}/evidence`,
        body: { evidenceIds: [EVIDENCE] },
      },
      { method: 'GET', path: `${base}/findings`, query: { kind: 'desire', limit: '5' } },
      {
        method: 'POST',
        path: `${base}/personas`,
        body: {
          name: 'n',
          audience: 'b2c',
          description: 'd',
          leadGoal: 'line_add',
          cta: 'c',
          findingIds: [FINDING],
          submit: true,
        },
      },
      { method: 'GET', path: `${base}/personas`, query: { limit: '5' } },
      { method: 'GET', path: `${base}/owned-audience`, query: { days: '90' } },
      { method: 'GET', path: `${base}/persona-leads`, query: { days: '30' } },
      { method: 'POST', path: `${base}/planner-exports`, body: plannerDraft },
      { method: 'GET', path: `${base}/planner-exports`, query: { limit: '7' } },
    ]);
    expect(() => api.addFindingEvidence('t', TENANT, BRAND, 'not-a-uuid', [])).toThrow();
    expect(PERSONA).toBe(INSIGHT_PERSONA.id);
  });
});

describe('promotions in the content prompts (ADR 0058)', () => {
  it('reads the running promotions before any post and never mentions one switched off', () => {
    expect(CONTENT_RULES).toContain('call list_promotions before writing about any deal');
    expect(CONTENT_RULES).toContain('Never mention one that is off or ended');
    for (const content of [
      contentCreatorPrompt(TENANT, BRAND),
      contentPlanWeekPrompt(TENANT, BRAND),
      writePostPrompt(TENANT, BRAND, 'caption', 'instagram'),
    ]) {
      expect(content).toContain(CONTENT_RULES);
      expect(content.split('Steps:')[1]).toContain('list_promotions');
    }
  });
});
