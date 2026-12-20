/**
 * Provisioning end to end (ADR 0048): the HTTP API on real PostgreSQL with RLS, the application
 * pool as agency_app and the provisioning pool as agency_provisioner, real JWT verification and
 * real audit chains. Only the identity provider is local: a fake Keycloak admin that hands out
 * subjects (its real adapter has a contract test against the dev Keycloak in modules/tenancy).
 */
import { createDatabase, type Database } from '@agency-os/db';
import { ok, uuidV7Generator, type UserId } from '@agency-os/kernel';
import {
  createKyselyProvisioningUnitOfWork,
  createProvisioningService,
  type IdentityProviderAdmin,
} from '@agency-os/tenancy';
import { withClient } from '@agency-os/testing';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createPostgresAdapters } from '../src/adapters/postgres.js';
import { createProvisioningAdapter } from '../src/adapters/tenancy.js';
import { createTestApi, type TestApi } from './fakes.js';
import { NOW } from './tokens.js';

const { adminUrl, appUrl, provisionerUrl } = inject('postgres');

function connect(url: string, name: string): Database {
  return createDatabase({
    connectionString: url,
    applicationName: name,
    maxConnections: 4,
    connectionTimeoutMs: 5_000,
    idleTimeoutMs: 1_000,
    statementTimeoutMs: 5_000,
    lockTimeoutMs: 2_000,
    idleInTransactionTimeoutMs: 10_000,
    tls: 'disabled',
  });
}

const suffix = () => randomBytes(4).toString('hex');

async function seedUser(options: { operator: boolean }): Promise<{ id: UserId; subject: string }> {
  const user = { id: uuidV7Generator.next<'UserId'>(), subject: `kc-${suffix()}` };
  await withClient(adminUrl, async (client) => {
    await client.query(
      'INSERT INTO core.users (id, idp_subject, email, display_name) VALUES ($1, $2, $3, $4)',
      [user.id, user.subject, `user-${suffix()}@agency.test`, 'User'],
    );
    if (options.operator) {
      // Operators are granted by SQL only (provision-founder.sql), never through the API.
      await client.query('INSERT INTO core.platform_operators (user_id) VALUES ($1)', [user.id]);
    }
  });
  return user;
}

describe('provisioning end to end (PostgreSQL + RLS, agency_provisioner)', () => {
  let app: Database;
  let provisioner: Database;
  let api: TestApi;
  const issuedSubjects: string[] = [];
  /** What the fake identity provider was asked to do with existing accounts, in order. */
  const accountCalls: string[] = [];
  const identityProvider: IdentityProviderAdmin = {
    resetPassword: (subject) => {
      accountCalls.push(`reset ${subject}`);
      return Promise.resolve(ok({ temporaryPassword: 'One-Time-Pass-3' }));
    },
    deleteAccount: (subject) => {
      accountCalls.push(`delete ${subject}`);
      return Promise.resolve(ok(undefined));
    },
    ensureAccount: ({ username }) => {
      const subject = `kc-invitee-${suffix()}`;
      issuedSubjects.push(subject);
      return Promise.resolve(ok({ subject, username, temporaryPassword: 'One-Time-Pass-1' }));
    },
  };

  beforeAll(async () => {
    app = connect(appUrl, 'api-provisioning-e2e');
    provisioner = connect(provisionerUrl, 'api-provisioning-e2e-provisioner');
    const postgres = createPostgresAdapters(app, { now: () => NOW });
    api = await createTestApi({
      identity: postgres.identity,
      tenants: postgres.tenants,
      audit: postgres.audit,
      provisioning: createProvisioningAdapter(
        createProvisioningService({
          uow: createKyselyProvisioningUnitOfWork(provisioner, uuidV7Generator),
          identityProvider,
          random: { bytes: (length) => new Uint8Array(randomBytes(length)) },
          ids: uuidV7Generator,
          // Invitations expire 72 h after now; JWTs are minted at NOW, so use the real clock.
          clock: { now: () => new Date() },
        }),
      ),
    });
  });

  afterAll(async () => {
    await api.app.close();
    await app.destroy();
    await provisioner.destroy();
  });

  const call = async (
    subject: string | undefined,
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    payload?: Record<string, unknown>,
  ) =>
    api.app.inject({
      method,
      url,
      ...(subject !== undefined && {
        headers: { authorization: `Bearer ${await api.tokenFor(subject)}` },
      }),
      ...(payload !== undefined && { payload }),
    });

  it('creates a tenant, invites by one-time link, and the invitee then sees it in /v1/me', async () => {
    const operator = await seedUser({ operator: true });
    const slug = `je-solar-${suffix()}`;

    // The operator is no member of anything yet, but /v1/me says they may provision.
    expect((await call(operator.subject, 'GET', '/v1/me')).json()).toMatchObject({
      platformOperator: true,
      memberships: [],
    });

    const created = await call(operator.subject, 'POST', '/v1/platform/tenants', {
      slug,
      name: 'JE Solar',
      monthlyCapMicros: '20000000',
      invite: { email: `somchai-${suffix()}@je-solar.test`, role: 'client_admin' },
    });
    expect(created.statusCode).toBe(201);
    const { tenant, invitation } = created.json<{
      tenant: { id: string; status: string; budget: unknown };
      invitation: { token: string; role: string };
    }>();
    expect(tenant).toMatchObject({
      status: 'active',
      budget: { monthlyCapMicros: '20000000', currency: 'USD', warningRatio: '0.80' },
    });

    const preview = await call(undefined, 'POST', '/v1/invitations/preview', {
      token: invitation.token,
    });
    expect(preview.json()).toMatchObject({ tenantName: 'JE Solar', role: 'client_admin' });

    const accepted = await call(undefined, 'POST', '/v1/invitations/accept', {
      token: invitation.token,
      displayName: 'Somchai Jaidee',
      username: 'Somchai.J',
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({
      tenantId: tenant.id,
      username: 'somchai.j',
      role: 'client_admin',
      temporaryPassword: 'One-Time-Pass-1',
    });
    const reused = await call(undefined, 'POST', '/v1/invitations/accept', {
      token: invitation.token,
      displayName: 'Somchai Jaidee',
    });
    expect(reused.statusCode).toBe(409);

    // The invitee signs in with the subject Keycloak gave them and sees the new workspace.
    const invitee = issuedSubjects.at(-1) ?? '';
    const me = await call(invitee, 'GET', '/v1/me');
    expect(me.json()).toMatchObject({
      platformOperator: false,
      memberships: [
        expect.objectContaining({
          tenantId: tenant.id,
          tenantName: 'JE Solar',
          role: 'client_admin',
        }),
      ],
    });

    // The operator joined as agency owner by default: the member list shows both people.
    const members = await call(operator.subject, 'GET', `/v1/tenants/${tenant.id}/members`);
    expect(
      members
        .json<{ members: { role: string }[] }>()
        .members.map((m) => m.role)
        .sort(),
    ).toEqual(['agency_owner', 'client_admin']);

    // Every step is in the tenant's own audit chain, and the chain verifies.
    const audit = await call(
      operator.subject,
      'GET',
      `/v1/tenants/${tenant.id}/audit/verification`,
    );
    expect(audit.json()).toEqual({ verified: true, lastVerifiedSeq: '5' });

    // The budget the operator set is what the tenant reads back.
    const budget = await call(operator.subject, 'GET', `/v1/tenants/${tenant.id}/budget`);
    expect(budget.json()).toMatchObject({
      kind: 'budgeted',
      capMicros: '20000000',
      spentMicros: '0',
    });
  });

  it('lets a client admin run the client team but never grant agency roles', async () => {
    const operator = await seedUser({ operator: true });
    const created = await call(operator.subject, 'POST', '/v1/platform/tenants', {
      slug: `client-team-${suffix()}`,
      name: 'Client team',
      monthlyCapMicros: '1000000',
      joinAsOwner: false,
      invite: { email: `admin-${suffix()}@client.test`, role: 'client_admin' },
    });
    const { tenant, invitation } = created.json<{
      tenant: { id: string };
      invitation: { token: string };
    }>();
    await call(undefined, 'POST', '/v1/invitations/accept', {
      token: invitation.token,
      displayName: 'Client Admin',
    });
    const clientAdmin = issuedSubjects.at(-1) ?? '';

    const agencyRole = await call(clientAdmin, 'POST', `/v1/tenants/${tenant.id}/invitations`, {
      email: `x-${suffix()}@client.test`,
      role: 'strategist',
    });
    expect(agencyRole.statusCode).toBe(403);
    const clientRole = await call(clientAdmin, 'POST', `/v1/tenants/${tenant.id}/invitations`, {
      email: `viewer-${suffix()}@client.test`,
      role: 'client_viewer',
    });
    expect(clientRole.statusCode).toBe(201);
    // Budgets are the agency's view: a client admin cannot read them.
    expect((await call(clientAdmin, 'GET', `/v1/tenants/${tenant.id}/budget`)).statusCode).toBe(
      403,
    );
  });

  describe('deleting an account and resetting a password (ADR 0072)', () => {
    /** A workspace with an operator who manages it and one client admin who joined by link. */
    async function workspaceWithAdmin(email: string) {
      const operator = await seedUser({ operator: true });
      const created = await call(operator.subject, 'POST', '/v1/platform/tenants', {
        slug: `del-${suffix()}`,
        name: 'Delete test',
        monthlyCapMicros: '1000000',
        // The operator joins as the agency owner, so they manage the team through the tenant's
        // own member routes, as the founder does.
        invite: { email, role: 'client_admin' },
      });
      const { tenant, invitation } = created.json<{
        tenant: { id: string };
        invitation: { token: string };
      }>();
      return { operator, tenantId: tenant.id, token: invitation.token };
    }
    const accept = (token: string, name: string, username: string) =>
      call(undefined, 'POST', '/v1/invitations/accept', {
        token,
        displayName: name,
        username,
      });
    const membersOf = async (operator: string, tenantId: string) =>
      (await call(operator, 'GET', `/v1/tenants/${tenantId}/members`)).json<{
        members: { id: string; email: string; role: string }[];
      }>().members;
    const userRow = (email: string) =>
      withClient(adminUrl, async (client) => {
        const { rows } = await client.query<{
          id: string;
          idp_subject: string;
          email: string;
          display_name: string;
          status: string;
        }>('SELECT id, idp_subject, email, display_name, status FROM core.users WHERE email = $1', [
          email,
        ]);
        return rows[0];
      });

    it('resets a password, ends nothing else, and records who did it without the password', async () => {
      const email = `reset-${suffix()}@client.test`;
      const { operator, tenantId, token } = await workspaceWithAdmin(email);
      await accept(token, 'Reset Me', `reset-${suffix()}`);
      const subject = issuedSubjects.at(-1) ?? '';
      const member = (await membersOf(operator.subject, tenantId)).find((m) => m.email === email);

      const reset = await call(
        operator.subject,
        'POST',
        `/v1/tenants/${tenantId}/members/${member?.id ?? ''}/password-reset`,
      );
      expect(reset.statusCode).toBe(200);
      expect(reset.json()).toEqual({ temporaryPassword: 'One-Time-Pass-3' });
      expect(accountCalls.at(-1)).toBe(`reset ${subject}`);

      const { rows } = await withClient(adminUrl, (client) =>
        client.query<{ action: string; metadata: unknown }>(
          `SELECT action, metadata FROM core.audit_events
            WHERE tenant_id = $1 AND action = 'member.password_reset'`,
          [tenantId],
        ),
      );
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain('One-Time-Pass-3');
      // Their sign-in link is untouched: they are still a member and the same person.
      expect((await userRow(email))?.status).toBe('active');
    });

    it('refuses to reset or delete your own account', async () => {
      const email = `self-${suffix()}@client.test`;
      const { operator, tenantId, token } = await workspaceWithAdmin(email);
      await accept(token, 'Self', `self-${suffix()}`);
      const self = issuedSubjects.at(-1) ?? '';
      const mine = (await membersOf(operator.subject, tenantId)).find((m) => m.email === email);
      const asSelf = (method: 'POST' | 'DELETE', tail: string) =>
        call(self, method, `/v1/tenants/${tenantId}/members/${mine?.id ?? ''}/${tail}`);
      for (const response of [
        await asSelf('POST', 'password-reset'),
        await asSelf('DELETE', 'account'),
      ]) {
        expect(response.statusCode).toBe(409);
        expect(response.json()).toMatchObject({ details: { reason: 'own_membership' } });
      }
    });

    it('deletes the account, anonymises the row, frees the address and keeps the history', async () => {
      const email = `gone-${suffix()}@client.test`;
      const { operator, tenantId, token } = await workspaceWithAdmin(email);
      await accept(token, 'Gone Soon', `gone-${suffix()}`);
      const oldSubject = issuedSubjects.at(-1) ?? '';
      const member = (await membersOf(operator.subject, tenantId)).find((m) => m.email === email);
      const before = await userRow(email);

      const deleted = await call(
        operator.subject,
        'DELETE',
        `/v1/tenants/${tenantId}/members/${member?.id ?? ''}/account`,
      );
      expect(deleted.statusCode).toBe(204);
      expect(accountCalls.at(-1)).toBe(`delete ${oldSubject}`);

      // The row stays (history points at it) but holds nothing about the person.
      expect(await userRow(email)).toBeUndefined();
      const tomb = await withClient(adminUrl, async (client) => {
        const { rows } = await client.query<Record<string, string>>(
          'SELECT idp_subject, email, display_name, status FROM core.users WHERE id = $1',
          [before?.id],
        );
        return rows[0];
      });
      expect(tomb).toEqual({
        idp_subject: `deleted:${before?.id ?? ''}`,
        email: `deleted-${before?.id ?? ''}@deleted.invalid`,
        display_name: 'ผู้ใช้ที่ถูกลบ',
        status: 'deleted',
      });
      // No longer a member, and the old sign-in no longer finds anyone.
      expect((await membersOf(operator.subject, tenantId)).map((m) => m.email)).not.toContain(
        email,
      );
      expect((await call(oldSubject, 'GET', '/v1/me')).statusCode).toBe(401);
      const actions = await withClient(adminUrl, async (client) => {
        const { rows } = await client.query<{ action: string; metadata: unknown }>(
          `SELECT action, metadata FROM core.audit_events
            WHERE tenant_id = $1 AND action = 'member.account_deleted'`,
          [tenantId],
        );
        return rows;
      });
      expect(actions).toHaveLength(1);
      expect(JSON.stringify(actions)).not.toContain(email);

      // The same address can be invited again and gets a brand new account.
      const again = await call(operator.subject, 'POST', `/v1/tenants/${tenantId}/invitations`, {
        email,
        role: 'client_admin',
      });
      expect(again.statusCode).toBe(201);
      const accepted = await accept(
        again.json<{ token: string }>().token,
        'Back Again',
        `back-${suffix()}`,
      );
      expect(accepted.json()).toMatchObject({ temporaryPassword: 'One-Time-Pass-1' });
      const fresh = await userRow(email);
      expect(fresh?.id).not.toBe(before?.id);
      expect(fresh?.idp_subject).toBe(issuedSubjects.at(-1));
    });

    it('does not delete someone who belongs to another workspace, until they are removed there', async () => {
      const email = `two-${suffix()}@client.test`;
      const first = await workspaceWithAdmin(email);
      await accept(first.token, 'Two Places', `two-${suffix()}`);
      const subject = issuedSubjects.at(-1) ?? '';
      // The same person is invited to a second workspace and takes the place there too.
      const second = await workspaceWithAdmin(`other-${suffix()}@client.test`);
      const invite = await call(
        second.operator.subject,
        'POST',
        `/v1/tenants/${second.tenantId}/invitations`,
        { email, role: 'client_viewer' },
      );
      await accept(invite.json<{ token: string }>().token, 'Two Places', `two-${suffix()}`);

      const member = (await membersOf(first.operator.subject, first.tenantId)).find(
        (m) => m.email === email,
      );
      const blocked = await call(
        first.operator.subject,
        'DELETE',
        `/v1/tenants/${first.tenantId}/members/${member?.id ?? ''}/account`,
      );
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json()).toMatchObject({ details: { reason: 'member_in_other_workspaces' } });
      expect(JSON.stringify(blocked.json())).not.toContain('otherWorkspaces');
      expect(accountCalls).not.toContain(`delete ${subject}`);
      expect((await userRow(email))?.status).toBe('active');

      // Removed from the other workspace, the delete goes through.
      const there = (await membersOf(second.operator.subject, second.tenantId)).find(
        (m) => m.email === email,
      );
      await call(
        second.operator.subject,
        'DELETE',
        `/v1/tenants/${second.tenantId}/members/${there?.id ?? ''}`,
      );
      const ok = await call(
        first.operator.subject,
        'DELETE',
        `/v1/tenants/${first.tenantId}/members/${member?.id ?? ''}/account`,
      );
      expect(ok.statusCode).toBe(204);
    });

    it('keeps a client admin to their own team, and never lets them delete an agency account', async () => {
      const email = `ca-${suffix()}@client.test`;
      const { operator, tenantId, token } = await workspaceWithAdmin(email);
      await accept(token, 'Client Admin', `ca-${suffix()}`);
      const clientAdmin = issuedSubjects.at(-1) ?? '';
      const owner = await call(operator.subject, 'POST', `/v1/tenants/${tenantId}/invitations`, {
        email: `owner-${suffix()}@agency.test`,
        role: 'strategist',
      });
      await accept(owner.json<{ token: string }>().token, 'Agency', `ag-${suffix()}`);
      const strategist = (await membersOf(operator.subject, tenantId)).find((m) =>
        m.email.startsWith('owner-'),
      );
      const response = await call(
        clientAdmin,
        'DELETE',
        `/v1/tenants/${tenantId}/members/${strategist?.id ?? ''}/account`,
      );
      expect(response.statusCode).toBe(403);
      expect(
        (
          await call(
            clientAdmin,
            'POST',
            `/v1/tenants/${tenantId}/members/${strategist?.id ?? ''}/password-reset`,
          )
        ).statusCode,
      ).toBe(403);
    });
  });

  it('denies every platform route to a non-operator, including a tenant agency owner', async () => {
    const outsider = await seedUser({ operator: false });
    for (const [method, url, payload] of [
      ['GET', '/v1/platform/tenants', undefined],
      ['POST', '/v1/platform/tenants', { slug: `x-${suffix()}`, name: 'X', monthlyCapMicros: '1' }],
    ] as const) {
      const response = await call(outsider.subject, method, url, payload);
      expect(response.statusCode).toBe(403);
    }
    expect((await call(undefined, 'GET', '/v1/platform/tenants')).statusCode).toBe(401);
  });

  it('closes a suspended tenant to its members while the operator still manages it', async () => {
    const operator = await seedUser({ operator: true });
    const created = await call(operator.subject, 'POST', '/v1/platform/tenants', {
      slug: `suspend-${suffix()}`,
      name: 'Suspended',
      monthlyCapMicros: '1000000',
    });
    const { tenant } = created.json<{ tenant: { id: string } }>();
    expect((await call(operator.subject, 'GET', `/v1/tenants/${tenant.id}`)).statusCode).toBe(200);

    const suspended = await call(operator.subject, 'PATCH', `/v1/platform/tenants/${tenant.id}`, {
      status: 'suspended',
    });
    expect(suspended.json()).toMatchObject({ status: 'suspended' });
    expect((await call(operator.subject, 'GET', `/v1/tenants/${tenant.id}`)).statusCode).toBe(404);
    // Listed by slug in a database the other suites fill too, so start right before this one.
    const list = await call(
      operator.subject,
      'GET',
      '/v1/platform/tenants?limit=100&after=suspend',
    );
    expect(list.json<{ items: { id: string; status: string }[] }>().items).toContainEqual(
      expect.objectContaining({ id: tenant.id, status: 'suspended' }),
    );

    const budget = await call(operator.subject, 'PUT', `/v1/platform/tenants/${tenant.id}/budget`, {
      monthlyCapMicros: '3000000',
      warningRatio: '0.9',
    });
    expect(budget.json()).toEqual({
      monthlyCapMicros: '3000000',
      currency: 'USD',
      warningRatio: '0.90',
    });

    await call(operator.subject, 'PATCH', `/v1/platform/tenants/${tenant.id}`, {
      status: 'active',
    });
    expect((await call(operator.subject, 'GET', `/v1/tenants/${tenant.id}`)).statusCode).toBe(200);
  });
});
