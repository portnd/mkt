/** The launch tools and prompt over MCP (ADR 0044 as amended by ADR 0047), and the launch API client. */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiError, type AgencyApi } from '../src/api.js';
import { createTokenVerifier } from '../src/auth.js';
import { createLaunchApi, type LaunchSend } from '../src/launch-api.js';
import { launchIntakePrompt } from '../src/launch-prompts.js';
import { resolvePlaybook } from '@agency-os/onboarding/contract';
import { brandPlaybook, conversionProblem, intakeProblem } from '../src/launch-tools.js';
import { buildMcpServer } from '../src/server.js';
import { AUDIENCE, BRAND, fakeApi, ISSUER, LAUNCH_VIEW, TENANT, testIssuer } from './fixtures.js';

const brand = { tenantId: TENANT, brandId: BRAND };

const INTAKE = {
  goals: ['เพิ่มการจอง session ที่บ้าน'],
  audiences: [
    { audience: 'b2c', primaryConversion: 'booking_request', description: 'คนทำงานที่เครียดสะสม' },
  ],
  currentSiteUrl: 'https://brand.example/',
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

describe('launch over MCP', () => {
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

  it('runs the launch tools with the caller token and returns what the API gave', async () => {
    const api = fakeApi();
    const { client, token } = await connect(api);
    for (const [name, args] of [
      ['get_launch_project', brand],
      ['save_launch_intake', { ...brand, ...INTAKE }],
    ] as const) {
      const answer = await client.callTool({ name, arguments: args });
      expect(answer.isError).toBeFalsy();
      expect(answer.structuredContent).toEqual(LAUNCH_VIEW);
    }
    expect(api.calls.map((call) => [call.method, ...call.args.slice(0, 3)])).toEqual([
      ['getLaunchProject', token, TENANT, BRAND],
      // The brand's playbook is read first, for the pre-call check (ADR 0049).
      ['brand', token, TENANT, BRAND],
      ['saveLaunchIntake', token, TENANT, BRAND],
    ]);
    expect(api.calls[2]?.args[3]).toEqual(INTAKE);
    await client.close();
  });

  it('refuses before the call an intake the API would refuse', async () => {
    const api = fakeApi();
    const { client } = await connect(api);
    const cases: [Record<string, unknown>, string][] = [
      [
        {
          ...brand,
          ...INTAKE,
          audiences: [{ audience: 'b2b', primaryConversion: 'line_add', description: 'HR' }],
        },
        "converts by b2b_quote under the brand's playbook",
      ],
      [
        { ...brand, ...INTAKE, audiences: [INTAKE.audiences[0], INTAKE.audiences[0]] },
        'each audience once',
      ],
      [{ ...brand, ...INTAKE, goals: ['ช่วยคนนอนไม่หลับ'] }, 'names a health condition'],
    ];
    for (const [args, reason] of cases) {
      const refused = await client.callTool({ name: 'save_launch_intake', arguments: args });
      expect(refused.isError).toBe(true);
      expect(textOf(refused)).toContain(reason);
    }
    for (const args of [
      { ...brand, ...INTAKE, goals: [] },
      { ...brand, ...INTAKE, currentSiteUrl: 'http://brand.example/' },
    ]) {
      expect((await client.callTool({ name: 'save_launch_intake', arguments: args })).isError).toBe(
        true,
      );
    }
    expect(
      (
        await client.callTool({
          name: 'get_launch_project',
          arguments: { tenantId: 'not-a-uuid', brandId: BRAND },
        })
      ).isError,
    ).toBe(true);
    // Only the brand's playbook was read; nothing was saved.
    expect(new Set(api.calls.map((call) => call.method))).toEqual(new Set(['brand']));
    await client.close();
  });

  it("follows the brand's playbook: a solar brand saves a quote audience, health terms pass", async () => {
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
    const answer = await client.callTool({
      name: 'save_launch_intake',
      arguments: {
        ...brand,
        ...INTAKE,
        goals: ['ลดค่าไฟให้คนนอนไม่หลับเพราะร้อน'],
        audiences: [{ audience: 'b2c', primaryConversion: 'quote_request', description: 'บ้าน' }],
      },
    });
    expect(answer.isError).toBeFalsy();
    // The overridden brand read is not recorded; the intake reached the API.
    expect(api.calls.map((call) => call.method)).toEqual(['saveLaunchIntake']);
    await client.close();
  });

  it('passes a failure to read the brand on', async () => {
    const api = fakeApi();
    api.brand = () => Promise.reject(new ApiError(404, 'NOT_FOUND'));
    const { client } = await connect(api);
    const refused = await client.callTool({
      name: 'save_launch_intake',
      arguments: { ...brand, ...INTAKE },
    });
    expect(refused.isError).toBe(true);
    expect(api.calls).toHaveLength(0);
    await client.close();
  });

  it.each([
    ['brief_locked', 'go back to intake'],
    ['research_not_approved', 'วิจัยแบรนด์'],
    ['invalid_stage_transition', 'not at the stage'],
    [undefined, 'conflicts with the current state'],
  ])('explains a 409 %s from the API', async (reason, says) => {
    const api = fakeApi();
    api.saveLaunchIntake = () => Promise.reject(new ApiError(409, 'CONFLICT', [], reason));
    const { client } = await connect(api);
    const refused = await client.callTool({
      name: 'save_launch_intake',
      arguments: { ...brand, ...INTAKE },
    });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toContain(says);
    await client.close();
  });

  it('tells the chat to save the intake when there is no project, and passes other failures on', async () => {
    const api = fakeApi();
    api.getLaunchProject = () =>
      Promise.reject(new ApiError(404, 'NOT_FOUND', [], 'launch_project_not_found'));
    const { client } = await connect(api);
    const answer = textOf(await client.callTool({ name: 'get_launch_project', arguments: brand }));
    expect(answer).toContain('save_launch_intake');
    expect(answer).toContain('research does not need one');
    api.getLaunchProject = () => Promise.reject(new ApiError(403, 'FORBIDDEN'));
    expect(
      textOf(await client.callTool({ name: 'get_launch_project', arguments: brand })),
    ).toContain('your role in this workspace does not allow this');
    await client.close();
  });

  it('offers launch_intake, which waits for approved brand research instead of running it', async () => {
    const { client } = await connect(fakeApi());
    const intake = await client.getPrompt({ name: 'launch_intake', arguments: brand });
    const intakeText =
      intake.messages[0]?.content.type === 'text' ? intake.messages[0].content.text : '';
    expect(intakeText).toBe(launchIntakePrompt(TENANT, BRAND));
    for (const phrase of [
      'get_launch_project',
      'save_launch_intake',
      'get_research_program',
      'get_client_read',
      'waits at research until the brand research is approved',
      "a primary conversion the brand's playbook allows",
      'playbook.conversionsByAudience',
      'never a health condition',
    ]) {
      expect(intakeText).toContain(phrase);
    }
    expect(intakeText).not.toContain('line_add or booking_request');
    expect(intakeText).not.toContain('personas_confirmed');
    await client.close();
  });
});

describe('intake pre-call checks', () => {
  const legacy = resolvePlaybook({ businessModel: null, claimPacks: [] });
  const solar = resolvePlaybook({ businessModel: 'quote_project', claimPacks: [] });

  it('accepts a sound intake', () => {
    expect(
      intakeProblem(
        {
          goals: ['x'],
          audiences: [{ audience: 'b2b', primaryConversion: 'b2b_quote', description: 'HR' }],
        },
        legacy,
      ),
    ).toBeUndefined();
  });

  it("checks conversions against the brand's playbook (ADR 0049)", () => {
    const quote = {
      goals: ['x'],
      audiences: [
        {
          audience: 'b2c' as const,
          primaryConversion: 'quote_request' as const,
          description: 'บ้าน',
        },
      ],
    };
    expect(intakeProblem(quote, solar)).toBeUndefined();
    expect(intakeProblem(quote, legacy)).toBe(
      "a b2c audience converts by line_add or booking_request under the brand's playbook",
    );
    expect(
      conversionProblem(
        resolvePlaybook({ businessModel: 'b2b_sales', claimPacks: [] }),
        'b2c',
        'form_lead',
        'persona',
      ),
    ).toBe("the brand's business model serves no b2c persona");
  });

  it('runs the health check only with the health_wellness claim pack', () => {
    const health = {
      goals: ['Reach people with insomnia'],
      audiences: [
        { audience: 'b2c' as const, primaryConversion: 'quote_request' as const, description: 'x' },
      ],
    };
    expect(intakeProblem(health, solar)).toBeUndefined();
    expect(intakeProblem(health, { ...solar, claimPacks: ['health_wellness'] })).toContain(
      'names a health condition',
    );
  });

  it("reads the brand's playbook from the API", async () => {
    const playbook = await brandPlaybook(
      {
        brand: () =>
          Promise.resolve({
            id: BRAND,
            name: 'Solar',
            businessModel: 'quote_project',
            claimPacks: ['financial_return'],
            reportChannels: [],
          }),
      },
      't',
      TENANT,
      BRAND,
    );
    expect(playbook).toMatchObject({ model: 'quote_project', claimPacks: ['financial_return'] });
  });
});

describe('launch API client', () => {
  it('builds each request with ids and body, and parses the answer', async () => {
    const requests: { method: string; path: string; body?: unknown }[] = [];
    const send: LaunchSend = (_token, request, schema) => {
      requests.push(request);
      return Promise.resolve(schema.parse(LAUNCH_VIEW));
    };
    const api = createLaunchApi(send);
    await api.getLaunchProject('t', TENANT, BRAND);
    await api.saveLaunchIntake('t', TENANT, BRAND, { ...INTAKE, constraints: undefined });
    const base = `/v1/tenants/${TENANT}/brands/${BRAND}/launch`;
    expect(requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      `GET ${base}`,
      `PUT ${base}/intake`,
    ]);
    expect(requests[1]?.body).toEqual(INTAKE);
    expect(() => api.getLaunchProject('t', 'not-a-uuid', BRAND)).toThrow();
  });
});
