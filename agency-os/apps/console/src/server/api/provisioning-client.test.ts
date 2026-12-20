import { describe, expect, it } from 'vitest';
import { createApiClient } from './client';
import { ApiProblem } from './problem';
import { createInvitationClient } from './provisioning-client';

const TENANT = '01938f3e-0000-7000-8000-000000000001';
const MEMBER = '01938f3e-0000-7000-8000-000000000002';
const INVITATION = '01938f3e-0000-7000-8000-000000000003';
const TOKEN = 'a'.repeat(43);

interface Recorded {
  method: string;
  url: URL;
  authorization: string | null;
  body: unknown;
}

function recorder(respond: (request: Recorded) => Response) {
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
  return { calls, fetch };
}

function fakeApi(respond: (request: Recorded) => Response = () => Response.json({ ok: true })) {
  const { calls, fetch } = recorder(respond);
  const api = createApiClient({
    baseUrl: new URL('http://api.internal:8080/'),
    accessToken: 'token-123',
    fetch,
  });
  return { api, calls };
}

type Api = ReturnType<typeof createApiClient>;

describe('platform and members clients', () => {
  it.each([
    [
      'list tenants',
      (api: Api) => api.platform.listTenants(),
      'GET',
      '/v1/platform/tenants?limit=100',
      undefined,
    ],
    [
      'list the next page',
      (api: Api) => api.platform.listTenants('je-solar'),
      'GET',
      '/v1/platform/tenants?limit=100&after=je-solar',
      undefined,
    ],
    [
      'create a tenant',
      (api: Api) =>
        api.platform.createTenant({
          slug: 'je-solar',
          name: 'JE Solar',
          monthlyCapMicros: '20000000',
          joinAsOwner: true,
        }),
      'POST',
      '/v1/platform/tenants',
      { slug: 'je-solar', name: 'JE Solar', monthlyCapMicros: '20000000', joinAsOwner: true },
    ],
    [
      'suspend',
      (api: Api) => api.platform.setStatus(TENANT, 'suspended'),
      'PATCH',
      `/v1/platform/tenants/${TENANT}`,
      { status: 'suspended' },
    ],
    [
      'set a budget',
      (api: Api) => api.platform.setBudget(TENANT, '5000000'),
      'PUT',
      `/v1/platform/tenants/${TENANT}/budget`,
      { monthlyCapMicros: '5000000' },
    ],
    [
      'set a budget with a ratio',
      (api: Api) => api.platform.setBudget(TENANT, '5000000', '0.9'),
      'PUT',
      `/v1/platform/tenants/${TENANT}/budget`,
      { monthlyCapMicros: '5000000', warningRatio: '0.9' },
    ],
    [
      'invite as operator',
      (api: Api) => api.platform.invite(TENANT, 'a@b.co', 'agency_owner'),
      'POST',
      `/v1/platform/tenants/${TENANT}/invitations`,
      { email: 'a@b.co', role: 'agency_owner' },
    ],
    [
      'list members',
      (api: Api) => api.members.list(TENANT),
      'GET',
      `/v1/tenants/${TENANT}/members`,
      undefined,
    ],
    [
      'invite as member',
      (api: Api) => api.members.invite(TENANT, 'a@b.co', 'client_viewer'),
      'POST',
      `/v1/tenants/${TENANT}/invitations`,
      { email: 'a@b.co', role: 'client_viewer' },
    ],
    [
      'revoke',
      (api: Api) => api.members.revokeInvitation(TENANT, INVITATION),
      'DELETE',
      `/v1/tenants/${TENANT}/invitations/${INVITATION}`,
      undefined,
    ],
    [
      'change role',
      (api: Api) => api.members.changeRole(TENANT, MEMBER, 'client_approver'),
      'PATCH',
      `/v1/tenants/${TENANT}/members/${MEMBER}`,
      { role: 'client_approver' },
    ],
    [
      'budget status',
      (api: Api) => api.members.budget(TENANT),
      'GET',
      `/v1/tenants/${TENANT}/budget`,
      undefined,
    ],
  ] as const)('%s', async (_name, call, method, path, body) => {
    const { api, calls } = fakeApi();
    expect(await call(api)).toEqual({ ok: true });
    expect(calls[0]?.method).toBe(method);
    expect(`${calls[0]?.url.pathname ?? ''}${calls[0]?.url.search ?? ''}`).toBe(path);
    expect(calls[0]?.body).toEqual(body);
    expect(calls[0]?.authorization).toBe('Bearer token-123');
  });

  it('removes a member (204, no body)', async () => {
    const { api, calls } = fakeApi(() => new Response(null, { status: 204 }));
    await expect(api.members.remove(TENANT, MEMBER)).resolves.toBeUndefined();
    expect(calls[0]?.method).toBe('DELETE');
  });

  it('asks for a new one-time password and returns it', async () => {
    const { api, calls } = fakeApi(() =>
      Response.json({ temporaryPassword: 'Reset-Password-456' }),
    );
    await expect(api.members.resetPassword(TENANT, MEMBER)).resolves.toEqual({
      temporaryPassword: 'Reset-Password-456',
    });
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url.pathname).toBe(`/v1/tenants/${TENANT}/members/${MEMBER}/password-reset`);
    expect(calls[0]?.authorization).toBe('Bearer token-123');
  });

  it('deletes a member account (204, no body), apart from removing the membership', async () => {
    const { api, calls } = fakeApi(() => new Response(null, { status: 204 }));
    await expect(api.members.deleteAccount(TENANT, MEMBER)).resolves.toBeUndefined();
    expect(calls[0]?.method).toBe('DELETE');
    expect(calls[0]?.url.pathname).toBe(`/v1/tenants/${TENANT}/members/${MEMBER}/account`);
  });

  it('turns refusals into ApiProblems carrying the reason', async () => {
    const problem = () =>
      Response.json(
        {
          status: 403,
          code: 'FORBIDDEN',
          requestId: 'r1',
          details: { reason: 'role_not_manageable' },
        },
        { status: 403 },
      );
    const { api } = fakeApi(problem);
    const refused = api.members.invite(TENANT, 'a@b.co', 'strategist');
    await expect(refused).rejects.toBeInstanceOf(ApiProblem);
    await expect(api.members.invite(TENANT, 'a@b.co', 'strategist')).rejects.toMatchObject({
      reason: 'role_not_manageable',
    });
    await expect(api.members.remove(TENANT, MEMBER)).rejects.toMatchObject({ status: 403 });
  });
});

describe('createInvitationClient', () => {
  it('previews and accepts with the token in the body and no access token', async () => {
    const { calls, fetch } = recorder(() => Response.json({ tenantName: 'JE Solar' }));
    const client = createInvitationClient({ baseUrl: new URL('http://api.internal:8080'), fetch });
    await client.preview(TOKEN);
    await client.accept(TOKEN, 'Somchai', 'somchai');
    expect(
      calls.map((call) => [call.method, call.url.pathname, call.body, call.authorization]),
    ).toEqual([
      ['POST', '/v1/invitations/preview', { token: TOKEN }, null],
      [
        'POST',
        '/v1/invitations/accept',
        { token: TOKEN, displayName: 'Somchai', username: 'somchai' },
        null,
      ],
    ]);
    expect(calls.every((call) => !call.url.href.includes(TOKEN))).toBe(true);
  });

  it('works with the global fetch when no test seam is given', () => {
    expect(
      createInvitationClient({ baseUrl: new URL('http://api.internal:8080/') }),
    ).toHaveProperty('accept');
  });
});
