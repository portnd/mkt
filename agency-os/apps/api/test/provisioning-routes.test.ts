import { AppError } from '@agency-os/kernel';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ROLES, roleGrants, type Permission, type Role } from '../src/auth/permissions.js';
import { ALICE, createTestApi, TENANT_A, type TestApi } from './fakes.js';
import { INVITATION_1, INVITE_TOKEN, MEMBERSHIP_1 } from './provisioning-fakes.js';

const TENANT_ROUTES: readonly {
  readonly name: string;
  readonly method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  readonly url: string;
  readonly permission: Permission;
  readonly payload?: Record<string, unknown>;
  readonly status: number;
}[] = [
  {
    name: 'list members',
    method: 'GET',
    url: `/v1/tenants/${TENANT_A}/members`,
    permission: 'member.read',
    status: 200,
  },
  {
    name: 'invite',
    method: 'POST',
    url: `/v1/tenants/${TENANT_A}/invitations`,
    permission: 'member.manage',
    payload: { email: 'viewer@je-solar.co.th', role: 'client_viewer' },
    status: 201,
  },
  {
    name: 'revoke invitation',
    method: 'DELETE',
    url: `/v1/tenants/${TENANT_A}/invitations/${INVITATION_1}`,
    permission: 'member.manage',
    status: 200,
  },
  {
    name: 'change role',
    method: 'PATCH',
    url: `/v1/tenants/${TENANT_A}/members/${MEMBERSHIP_1}`,
    permission: 'member.manage',
    payload: { role: 'client_approver' },
    status: 200,
  },
  {
    name: 'remove member',
    method: 'DELETE',
    url: `/v1/tenants/${TENANT_A}/members/${MEMBERSHIP_1}`,
    permission: 'member.manage',
    status: 204,
  },
  {
    name: 'reset a member password',
    method: 'POST',
    url: `/v1/tenants/${TENANT_A}/members/${MEMBERSHIP_1}/password-reset`,
    permission: 'member.manage',
    status: 200,
  },
  {
    name: 'delete a member account',
    method: 'DELETE',
    url: `/v1/tenants/${TENANT_A}/members/${MEMBERSHIP_1}/account`,
    permission: 'member.manage',
    status: 204,
  },
  {
    name: 'budget status',
    method: 'GET',
    url: `/v1/tenants/${TENANT_A}/budget`,
    permission: 'budget.read',
    status: 200,
  },
];

const PLATFORM_ROUTES: readonly {
  readonly name: string;
  readonly method: 'GET' | 'POST' | 'PATCH' | 'PUT';
  readonly url: string;
  readonly payload?: Record<string, unknown>;
  readonly status: number;
}[] = [
  { name: 'list tenants', method: 'GET', url: '/v1/platform/tenants', status: 200 },
  {
    name: 'create tenant',
    method: 'POST',
    url: '/v1/platform/tenants',
    payload: {
      slug: 'je-solar',
      name: 'JE Solar',
      monthlyCapMicros: '20000000',
      invite: { email: 'somchai@je-solar.co.th', role: 'client_admin' },
    },
    status: 201,
  },
  {
    name: 'suspend tenant',
    method: 'PATCH',
    url: `/v1/platform/tenants/${TENANT_A}`,
    payload: { status: 'suspended' },
    status: 200,
  },
  {
    name: 'set budget',
    method: 'PUT',
    url: `/v1/platform/tenants/${TENANT_A}/budget`,
    payload: { monthlyCapMicros: '5000000' },
    status: 200,
  },
  {
    name: 'invite to any tenant',
    method: 'POST',
    url: `/v1/platform/tenants/${TENANT_A}/invitations`,
    payload: { email: 'owner@agency.test', role: 'agency_owner' },
    status: 201,
  },
];

describe('provisioning routes', () => {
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
    api.provisioningPort.calls.length = 0;
    api.provisioningPort.failWith = undefined;
    api.world.operators.clear();
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
    api.logs.length = 0;
  });

  const send = (
    route: { method: string; url: string; payload?: Record<string, unknown> },
    auth = true,
  ) =>
    api.app.inject({
      method: route.method as 'GET',
      url: route.url,
      ...(auth && { headers: { authorization: `Bearer ${token}` } }),
      ...(route.payload !== undefined && { payload: route.payload }),
    });

  describe('tenant routes: every role × every route', () => {
    const cases = TENANT_ROUTES.flatMap((route) =>
      ROLES.map((role) => [route.name, role, route] as const),
    );
    const allowed = cases.filter(([, role, route]) => roleGrants(role, route.permission));
    const denied = cases.filter(([, role, route]) => !roleGrants(role, route.permission));

    it('covers the full matrix', () => {
      expect(allowed.length + denied.length).toBe(TENANT_ROUTES.length * ROLES.length);
      expect(denied.length).toBeGreaterThan(0);
    });

    it.each(allowed)('%s as %s is allowed', async (_name, role: Role, route) => {
      api.world.roles.set(`${ALICE}:${TENANT_A}`, role);
      const response = await send(route);
      expect(response.statusCode).toBe(route.status);
    });

    it.each(denied)('%s as %s is forbidden', async (_name, role: Role, route) => {
      api.world.roles.set(`${ALICE}:${TENANT_A}`, role);
      const response = await send(route);
      expect(response.statusCode).toBe(403);
      expect(api.provisioningPort.calls).toEqual([]);
    });

    it.each(TENANT_ROUTES)('$name answers 404 to a non-member', async (route) => {
      api.world.roles.delete(`${ALICE}:${TENANT_A}`);
      expect((await send(route)).statusCode).toBe(404);
    });

    it.each(TENANT_ROUTES)('$name needs authentication', async (route) => {
      expect((await send(route, false)).statusCode).toBe(401);
    });
  });

  it('passes the manager role to provisioning, so a client admin is held to client roles', async () => {
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'client_admin');
    await send(TENANT_ROUTES[1] ?? { method: 'POST', url: '' });
    expect(api.provisioningPort.calls).toEqual([
      {
        method: 'invite',
        args: [
          { userId: ALICE, role: 'client_admin' },
          TENANT_A,
          { email: 'viewer@je-solar.co.th', role: 'client_viewer' },
        ],
      },
    ]);
  });

  it('answers a refused role with 403 and its reason', async () => {
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'client_admin');
    api.provisioningPort.failWith = new AppError('FORBIDDEN', 'no', {
      details: { reason: 'role_not_manageable' },
    });
    const response = await send({
      method: 'POST',
      url: `/v1/tenants/${TENANT_A}/invitations`,
      payload: { email: 'x@example.com', role: 'strategist' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ details: { reason: 'role_not_manageable' } });
  });

  it('returns the month-to-date budget status', async () => {
    const response = await send({ method: 'GET', url: `/v1/tenants/${TENANT_A}/budget` });
    expect(response.json()).toEqual(api.world.budgetStatus);
  });

  describe('platform routes', () => {
    it.each(PLATFORM_ROUTES)(
      '$name is forbidden to a non-operator, even an agency owner',
      async (route) => {
        const response = await send(route);
        expect(response.statusCode).toBe(403);
        expect(api.provisioningPort.calls).toEqual([]);
      },
    );

    it.each(PLATFORM_ROUTES)('$name needs authentication', async (route) => {
      expect((await send(route, false)).statusCode).toBe(401);
    });

    it.each(PLATFORM_ROUTES)('$name works for a platform operator', async (route) => {
      api.world.operators.add(ALICE);
      expect((await send(route)).statusCode).toBe(route.status);
      expect(api.provisioningPort.calls).toHaveLength(1);
    });

    it('creates a tenant with the cap as an exact integer and joins by default', async () => {
      api.world.operators.add(ALICE);
      const response = await send(PLATFORM_ROUTES[1] ?? { method: 'POST', url: '' });
      expect(response.json()).toMatchObject({ invitation: { token: INVITE_TOKEN } });
      expect(api.provisioningPort.calls[0]?.args).toEqual([
        ALICE,
        {
          slug: 'je-solar',
          name: 'JE Solar',
          monthlyCapMicros: 20_000_000n,
          joinAsOwner: true,
          invite: { email: 'somchai@je-solar.co.th', role: 'client_admin' },
        },
      ]);
    });

    it('invites as a platform operator', async () => {
      api.world.operators.add(ALICE);
      await send(PLATFORM_ROUTES[4] ?? { method: 'POST', url: '' });
      expect(api.provisioningPort.calls[0]?.args[0]).toEqual({
        userId: ALICE,
        role: 'platform_operator',
      });
    });

    it('passes the warning ratio and the after cursor through', async () => {
      api.world.operators.add(ALICE);
      await send({
        method: 'PUT',
        url: `/v1/platform/tenants/${TENANT_A}/budget`,
        payload: { monthlyCapMicros: '5000000', warningRatio: '0.9' },
      });
      await send({ method: 'GET', url: '/v1/platform/tenants?limit=10&after=je-solar' });
      await send({
        method: 'POST',
        url: '/v1/platform/tenants',
        payload: {
          slug: 'x',
          name: 'X',
          monthlyCapMicros: '1',
          warningRatio: '0.5',
          joinAsOwner: false,
        },
      });
      expect(api.provisioningPort.calls.map((call) => call.args)).toEqual([
        [ALICE, TENANT_A, { monthlyCapMicros: 5_000_000n, warningRatio: '0.9' }],
        [{ limit: 10, afterSlug: 'je-solar' }],
        [
          ALICE,
          { slug: 'x', name: 'X', monthlyCapMicros: 1n, warningRatio: '0.5', joinAsOwner: false },
        ],
      ]);
    });

    it.each([
      ['a fractional cap', { slug: 'x', name: 'X', monthlyCapMicros: '1.5' }],
      ['a zero cap', { slug: 'x', name: 'X', monthlyCapMicros: '0' }],
      ['a numeric cap', { slug: 'x', name: 'X', monthlyCapMicros: 20 }],
      ['an upper-case slug', { slug: 'JE', name: 'X', monthlyCapMicros: '1' }],
      [
        'an unknown role',
        { slug: 'x', name: 'X', monthlyCapMicros: '1', invite: { email: 'a@b.co', role: 'owner' } },
      ],
      ['an unknown field', { slug: 'x', name: 'X', monthlyCapMicros: '1', plan: 'gold' }],
    ])('rejects %s before calling provisioning', async (_case, payload) => {
      api.world.operators.add(ALICE);
      const response = await send({ method: 'POST', url: '/v1/platform/tenants', payload });
      expect(response.statusCode).toBe(400);
      expect(api.provisioningPort.calls).toEqual([]);
    });

    it('refuses to set a tenant offboarded', async () => {
      api.world.operators.add(ALICE);
      const response = await send({
        method: 'PATCH',
        url: `/v1/platform/tenants/${TENANT_A}`,
        payload: { status: 'offboarded' },
      });
      expect(response.statusCode).toBe(400);
    });

    it('fails closed when the operator lookup fails', async () => {
      const failing = await createTestApi({
        identity: {
          findUserBySubject: () => Promise.resolve({ userId: ALICE, status: 'active' }),
          findRole: () => Promise.resolve(undefined),
          listMemberships: () => Promise.resolve([]),
          isPlatformOperator: () => Promise.reject(new Error('db down')),
        },
      });
      const response = await failing.app.inject({
        method: 'GET',
        url: '/v1/platform/tenants',
        headers: { authorization: `Bearer ${await failing.tokenFor('idp|alice')}` },
      });
      expect(response.statusCode).toBe(500);
      await failing.app.close();
    });
  });

  describe('public invitation routes', () => {
    it('previews a link without authentication', async () => {
      const response = await send(
        { method: 'POST', url: '/v1/invitations/preview', payload: { token: INVITE_TOKEN } },
        false,
      );
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ tenantName: 'JE Solar', role: 'client_admin' });
    });

    it('accepts a link and returns the one-time password, but never logs it', async () => {
      const response = await send(
        {
          method: 'POST',
          url: '/v1/invitations/accept',
          payload: { token: INVITE_TOKEN, displayName: 'Somchai' },
        },
        false,
      );
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ temporaryPassword: 'One-Time-Pass-1' });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(api.provisioningPort.calls).toEqual([
        { method: 'acceptInvitation', args: [{ token: INVITE_TOKEN, displayName: 'Somchai' }] },
      ]);
      const logged = JSON.stringify(api.logs);
      expect(logged).not.toContain('One-Time-Pass-1');
      expect(logged).not.toContain(INVITE_TOKEN);
    });

    it('passes the chosen username on, and leaves it out for an older console', async () => {
      const withName = await send(
        {
          method: 'POST',
          url: '/v1/invitations/accept',
          payload: { token: INVITE_TOKEN, displayName: 'Somchai', username: 'somchai' },
        },
        false,
      );
      expect(withName.statusCode).toBe(200);
      expect(api.provisioningPort.calls.at(-1)).toEqual({
        method: 'acceptInvitation',
        args: [{ token: INVITE_TOKEN, displayName: 'Somchai', username: 'somchai' }],
      });
    });

    it('refuses a username that is far too long before the service hears of it', async () => {
      const before = api.provisioningPort.calls.length;
      const response = await send(
        {
          method: 'POST',
          url: '/v1/invitations/accept',
          payload: { token: INVITE_TOKEN, displayName: 'Somchai', username: 'x'.repeat(65) },
        },
        false,
      );
      expect(response.statusCode).toBe(400);
      expect(api.provisioningPort.calls.length).toBe(before);
    });

    it('answers a taken username with its reason, so the form can ask for another', async () => {
      api.provisioningPort.failWith = new AppError('CONFLICT', 'That username is taken', {
        details: { reason: 'username_taken' },
      });
      const response = await send(
        {
          method: 'POST',
          url: '/v1/invitations/accept',
          payload: { token: INVITE_TOKEN, displayName: 'Somchai', username: 'somchai' },
        },
        false,
      );
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ details: { reason: 'username_taken' } });
    });

    it('explains an unusable link with its reason', async () => {
      api.provisioningPort.failWith = new AppError('CONFLICT', 'expired', {
        details: { reason: 'invitation_expired' },
      });
      const response = await send(
        { method: 'POST', url: '/v1/invitations/preview', payload: { token: INVITE_TOKEN } },
        false,
      );
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ details: { reason: 'invitation_expired' } });
    });

    it.each([
      [{ token: '' }],
      [{ token: 'x'.repeat(129) }],
      [{ token: INVITE_TOKEN, extra: true }],
      [{}],
    ])('rejects a malformed body %#', async (payload) => {
      const response = await send(
        { method: 'POST', url: '/v1/invitations/preview', payload },
        false,
      );
      expect(response.statusCode).toBe(400);
    });

    it('limits attempts per client', async () => {
      const limited = await createTestApi({
        rateLimit: { max: 1_000, timeWindowMs: 60_000, invitations: { attemptsPerMinute: 2 } },
      });
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const response = await limited.app.inject({
          method: 'POST',
          url: '/v1/invitations/accept',
          payload: { token: INVITE_TOKEN, displayName: 'X' },
        });
        statuses.push(response.statusCode);
      }
      expect(statuses).toEqual([200, 200, 429]);
      await limited.app.close();
    });
  });

  describe('a member’s password and account (ADR 0072)', () => {
    const RESET = `/v1/tenants/${TENANT_A}/members/${MEMBERSHIP_1}/password-reset`;
    const DELETE = `/v1/tenants/${TENANT_A}/members/${MEMBERSHIP_1}/account`;

    it('gives the one-time password once, never cached and never logged', async () => {
      const response = await send({ method: 'POST', url: RESET });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ temporaryPassword: 'One-Time-Pass-2' });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(api.provisioningPort.calls.at(-1)?.method).toBe('resetMemberPassword');
      expect(JSON.stringify(api.logs)).not.toContain('One-Time-Pass-2');
    });

    it('passes on who manages, in which workspace and whose membership', async () => {
      await send({ method: 'DELETE', url: DELETE });
      const call = api.provisioningPort.calls.at(-1);
      expect(call?.method).toBe('deleteMemberAccount');
      expect(call?.args.slice(1)).toEqual([TENANT_A, MEMBERSHIP_1]);
    });

    it.each([
      ['member_in_other_workspaces', 409],
      ['own_membership', 409],
    ])('explains the refusal %s', async (reason, status) => {
      api.provisioningPort.failWith = new AppError('CONFLICT', 'no', { details: { reason } });
      const response = await send({ method: 'DELETE', url: DELETE });
      expect(response.statusCode).toBe(status);
      expect(response.json()).toMatchObject({ details: { reason } });
    });

    it('answers 404 for a member the workspace does not have', async () => {
      api.provisioningPort.failWith = new AppError('NOT_FOUND', 'Member not found');
      expect((await send({ method: 'POST', url: RESET })).statusCode).toBe(404);
    });

    it('refuses a bad membership id before the service hears of it', async () => {
      const before = api.provisioningPort.calls.length;
      const bad = `/v1/tenants/${TENANT_A}/members/not-an-id/password-reset`;
      expect((await send({ method: 'POST', url: bad })).statusCode).toBe(400);
      expect(api.provisioningPort.calls.length).toBe(before);
    });

    it('refuses someone without member.manage, even a client viewer', async () => {
      api.world.roles.set(`${ALICE}:${TENANT_A}`, 'client_viewer');
      expect((await send({ method: 'POST', url: RESET })).statusCode).toBe(403);
      expect((await send({ method: 'DELETE', url: DELETE })).statusCode).toBe(403);
    });
  });

  describe('GET /v1/me', () => {
    it('tells the console whether the user is a platform operator', async () => {
      const before = await send({ method: 'GET', url: '/v1/me' });
      expect(before.json()).toMatchObject({ platformOperator: false });
      api.world.operators.add(ALICE);
      const after = await send({ method: 'GET', url: '/v1/me' });
      expect(after.json()).toMatchObject({ platformOperator: true });
    });
  });
});
