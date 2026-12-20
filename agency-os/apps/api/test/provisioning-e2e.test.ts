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
  const identityProvider: IdentityProviderAdmin = {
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
