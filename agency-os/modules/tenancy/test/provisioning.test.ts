/**
 * The provisioning service on its real adapter: PostgreSQL with RLS on, connected as the
 * agency_provisioner login role (migration 0049), audit events in each tenant's own hash chain.
 * Only the identity provider is a fake (its adapter has its own contract test).
 */
import { verifyAuditChain } from '@agency-os/audit';
import { createDatabase, withAccessScope, type Database } from '@agency-os/db';
import {
  ok,
  uuidV7Generator,
  type AppError,
  type Result,
  type TenantId,
  type UserId,
} from '@agency-os/kernel';
import { ManualClock, withClient } from '@agency-os/testing';
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { IdentityAccount } from '../src/application/ports.js';
import {
  createProvisioningService,
  type Manager,
  type ProvisioningService,
} from '../src/application/provisioning-service.js';
import { INVITATION_TTL_MS } from '../src/domain/invitation.js';
import { createKyselyProvisioningUnitOfWork } from '../src/infrastructure/kysely-provisioning.js';

const { adminUrl, appUrl, provisionerUrl } = inject('postgres');

function connect(url: string, name: string): Database {
  return createDatabase({
    connectionString: url,
    applicationName: name,
    maxConnections: 4,
    connectionTimeoutMs: 5_000,
    idleTimeoutMs: 1_000,
    statementTimeoutMs: 10_000,
    lockTimeoutMs: 2_000,
    idleInTransactionTimeoutMs: 10_000,
    tls: 'disabled',
  });
}

let provisioner: Database;
let app: Database;
let service: ProvisioningService;
let operatorId: UserId;
const clock = new ManualClock('2026-12-04T03:00:00.000Z');
const idp = {
  next: (): Result<IdentityAccount, AppError> =>
    ok({
      subject: `kc-${randomBytes(6).toString('hex')}`,
      username: 'somchai',
      temporaryPassword: 'One-Time-Pass-1',
    }),
};

const suffix = () => randomBytes(4).toString('hex');

/** The columns a tombstone replaces, read as the owner sees them. */
const rowOf = (id: UserId) =>
  withClient(adminUrl, async (client) => {
    const { rows } = await client.query<Record<string, string>>(
      'SELECT idp_subject, email, display_name, status FROM core.users WHERE id = $1',
      [id],
    );
    return rows[0];
  });

function expectOk<T>(result: Result<T, AppError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

beforeAll(async () => {
  provisioner = connect(provisionerUrl, 'tenancy-tests');
  app = connect(appUrl, 'tenancy-tests-app');
  operatorId = uuidV7Generator.next<'UserId'>();
  await withClient(adminUrl, (client) =>
    client.query(
      'INSERT INTO core.users (id, idp_subject, email, display_name) VALUES ($1, $2, $3, $4)',
      [operatorId, `kc-operator-${suffix()}`, `operator-${suffix()}@agency.test`, 'Operator'],
    ),
  );
  service = createProvisioningService({
    uow: createKyselyProvisioningUnitOfWork(provisioner, uuidV7Generator),
    identityProvider: {
      ensureAccount: () => Promise.resolve(idp.next()),
      resetPassword: () => Promise.resolve(ok({ temporaryPassword: 'Reset-Pass-1' })),
      deleteAccount: () => Promise.resolve(ok(undefined)),
    },
    random: { bytes: (length) => new Uint8Array(randomBytes(length)) },
    ids: uuidV7Generator,
    clock,
  });
});

afterAll(async () => {
  await provisioner.destroy();
  await app.destroy();
});

const operator = (): Manager => ({ userId: operatorId, as: { kind: 'operator' } });

async function auditActions(tenantId: TenantId): Promise<string[]> {
  return withClient(adminUrl, async (client) => {
    const result = await client.query<{ action: string }>(
      'SELECT action FROM core.audit_events WHERE tenant_id = $1 ORDER BY seq',
      [tenantId],
    );
    return result.rows.map((row) => row.action);
  });
}

describe('provisioning on PostgreSQL as agency_provisioner', () => {
  it('creates a tenant, invites, accepts once, and keeps a verifiable audit chain', async () => {
    const slug = `je-solar-${suffix()}`;
    const created = expectOk(
      await service.createTenant(operatorId, {
        slug,
        name: 'JE Solar',
        budget: { monthlyCapMicros: 20_000_000n },
        joinAsOwner: true,
        invite: { email: `owner-${suffix()}@je-solar.test`, role: 'client_admin' },
      }),
    );
    const tenantId = created.tenant.id;
    const issued = created.invitation;
    if (!issued) throw new Error('no invitation');

    // Only the token's SHA-256 is stored.
    const stored = await withClient(adminUrl, (client) =>
      client.query<{ token_sha256: Buffer; expires_at: Date; created_at: Date }>(
        'SELECT token_sha256, expires_at, created_at FROM core.invitations WHERE id = $1',
        [issued.invitation.id],
      ),
    );
    expect(stored.rows[0]?.token_sha256.toString('hex')).toBe(
      createHash('sha256').update(issued.token).digest('hex'),
    );
    expect(stored.rows[0]?.expires_at.getTime()).toBe(clock.now().getTime() + INVITATION_TTL_MS);
    // Both stamps come from the service clock, never the database's now().
    expect(stored.rows[0]?.created_at.getTime()).toBe(clock.now().getTime());

    expect(expectOk(await service.previewInvitation(issued.token))).toMatchObject({
      tenantName: 'JE Solar',
      role: 'client_admin',
    });
    const accepted = expectOk(
      await service.acceptInvitation({ token: issued.token, displayName: 'Somchai Jaidee' }),
    );
    expect(accepted).toMatchObject({
      tenantId,
      role: 'client_admin',
      temporaryPassword: 'One-Time-Pass-1',
    });

    // Single use.
    const again = await service.acceptInvitation({ token: issued.token, displayName: 'Somchai' });
    expect(again.ok ? undefined : again.error.details?.['reason']).toBe('invitation_accepted');

    // The new member signs in as an ordinary application user and sees the tenant.
    const members = await service.listMembers(tenantId);
    expect(members.members.map((m) => m.role).sort()).toEqual(['agency_owner', 'client_admin']);
    expect(members.invitations).toEqual([]);
    const invitee = members.members.find((m) => m.role === 'client_admin');
    if (!invitee) throw new Error('no invitee');
    const visible = await withAccessScope(app, { userId: invitee.userId }, (trx) =>
      trx.selectFrom('core.tenants').select('id').execute(),
    );
    expect(visible).toEqual([{ id: tenantId }]);

    expect(await auditActions(tenantId)).toEqual([
      'tenant.created',
      'budget.set',
      'member.added',
      'member.invited',
      'invite.accepted',
    ]);
    const chain = await withAccessScope(app, { tenantId }, (trx) =>
      verifyAuditChain(trx, tenantId),
    );
    expect(chain.ok && chain.value.seq).toBe(5n);
  });

  it('accepts a link exactly once when two people race with it', async () => {
    const created = expectOk(
      await service.createTenant(operatorId, {
        slug: `race-${suffix()}`,
        name: 'Race',
        budget: { monthlyCapMicros: 1_000_000n },
        joinAsOwner: false,
        invite: { email: `race-${suffix()}@example.test`, role: 'client_viewer' },
      }),
    );
    const token = created.invitation?.token ?? '';
    const results = await Promise.all([
      service.acceptInvitation({ token, displayName: 'First' }),
      service.acceptInvitation({ token, displayName: 'Second' }),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    const memberships = await withClient(adminUrl, (client) =>
      client.query('SELECT 1 FROM core.memberships WHERE tenant_id = $1', [created.tenant.id]),
    );
    expect(memberships.rowCount).toBe(1);
  });

  it('manages members, invitations, status and budget, all within the tenant', async () => {
    const created = expectOk(
      await service.createTenant(operatorId, {
        slug: `manage-${suffix()}`,
        name: 'Managed',
        budget: { monthlyCapMicros: 5_000_000n },
        joinAsOwner: true,
      }),
    );
    const tenantId = created.tenant.id;
    const owner: Manager = { userId: operatorId, as: { kind: 'member', role: 'agency_owner' } };

    const viewerInvite = expectOk(
      await service.inviteMember(owner, tenantId, {
        email: `viewer-${suffix()}@example.test`,
        role: 'client_viewer',
      }),
    );
    // A second invite to the same address supersedes the first.
    const replaced = expectOk(
      await service.inviteMember(owner, tenantId, {
        email: viewerInvite.invitation.email,
        role: 'client_approver',
      }),
    );
    const listed = await service.listMembers(tenantId);
    expect(listed.invitations.map((i) => i.id)).toEqual([replaced.invitation.id]);
    expect((await service.previewInvitation(viewerInvite.token)).ok).toBe(false);

    expectOk(await service.acceptInvitation({ token: replaced.token, displayName: 'Approver' }));
    const approver = (await service.listMembers(tenantId)).members.find(
      (m) => m.role === 'client_approver',
    );
    if (!approver) throw new Error('no approver');
    expect(
      expectOk(await service.changeMemberRole(owner, tenantId, approver.id, 'client_viewer')).role,
    ).toBe('client_viewer');
    expectOk(await service.removeMember(owner, tenantId, approver.id));

    const pending = expectOk(
      await service.inviteMember(operator(), tenantId, {
        email: `later-${suffix()}@example.test`,
        role: 'ops',
      }),
    );
    expect(
      expectOk(await service.revokeInvitation(owner, tenantId, pending.invitation.id)).status,
    ).toBe('revoked');

    expect(
      expectOk(
        await service.setBudget(operatorId, tenantId, {
          monthlyCapMicros: 9_000_000n,
          warningRatio: '0.5',
        }),
      ),
    ).toEqual({ monthlyCapMicros: 9_000_000n, currency: 'USD', warningRatio: '0.50' });
    expect(expectOk(await service.setTenantStatus(operatorId, tenantId, 'suspended')).status).toBe(
      'suspended',
    );

    const page = await service.listTenants({ limit: 100 });
    expect(page.items.find((t) => t.id === tenantId)).toMatchObject({
      status: 'suspended',
      budget: { monthlyCapMicros: 9_000_000n, currency: 'USD', warningRatio: '0.50' },
    });

    expect(await auditActions(tenantId)).toEqual([
      'tenant.created',
      'budget.set',
      'member.added',
      'member.invited',
      'member.invited',
      'invite.accepted',
      'member.role_changed',
      'member.removed',
      'member.invited',
      'invite.revoked',
      'budget.set',
      'tenant.suspended',
    ]);
    const chain = await withAccessScope(app, { tenantId }, (trx) =>
      verifyAuditChain(trx, tenantId),
    );
    expect(chain.ok).toBe(true);
  });

  it('refuses a taken slug and leaves no half-created tenant behind', async () => {
    const slug = `taken-${suffix()}`;
    expectOk(
      await service.createTenant(operatorId, {
        slug,
        name: 'First',
        budget: { monthlyCapMicros: 1n },
        joinAsOwner: false,
      }),
    );
    const second = await service.createTenant(operatorId, {
      slug,
      name: 'Second',
      budget: { monthlyCapMicros: 1n },
      joinAsOwner: true,
    });
    expect(second.ok ? undefined : second.error.details?.['reason']).toBe('slug_taken');
    const rows = await withClient(adminUrl, (client) =>
      client.query('SELECT 1 FROM core.tenants WHERE name = $1', ['Second']),
    );
    expect(rows.rowCount).toBe(0);
  });

  it('links an existing Agency OS user without calling the identity provider', async () => {
    const created = expectOk(
      await service.createTenant(operatorId, {
        slug: `link-${suffix()}`,
        name: 'Link',
        budget: { monthlyCapMicros: 1n },
        joinAsOwner: false,
      }),
    );
    const email = await withClient(adminUrl, async (client) => {
      const result = await client.query<{ email: string }>(
        'SELECT email FROM core.users WHERE id = $1',
        [operatorId],
      );
      return result.rows[0]?.email ?? '';
    });
    const issued = expectOk(
      await service.inviteMember(operator(), created.tenant.id, { email, role: 'agency_owner' }),
    );
    const accepted = expectOk(
      await service.acceptInvitation({ token: issued.token, displayName: 'Operator' }),
    );
    expect(accepted.temporaryPassword).toBeUndefined();
    const members = await service.listMembers(created.tenant.id);
    expect(members.members).toEqual([
      expect.objectContaining({ userId: operatorId, role: 'agency_owner' }),
    ]);
  });

  it('may anonymise only into a tombstone, and only a person of the workspace it acts for (ADR 0072)', async () => {
    const a = expectOk(
      await service.createTenant(operatorId, {
        slug: `tomb-a-${suffix()}`,
        name: 'Tomb A',
        budget: { monthlyCapMicros: 1n },
        joinAsOwner: true,
      }),
    );
    const b = expectOk(
      await service.createTenant(operatorId, {
        slug: `tomb-b-${suffix()}`,
        name: 'Tomb B',
        budget: { monthlyCapMicros: 1n },
        joinAsOwner: false,
      }),
    );
    const owner: Manager = { userId: operatorId, as: { kind: 'member', role: 'agency_owner' } };
    // A person in workspace B only.
    const inviteB = expectOk(
      await service.inviteMember(owner, b.tenant.id, {
        email: `b-${suffix()}@example.test`,
        role: 'client_viewer',
      }),
    );
    const joined = expectOk(
      await service.acceptInvitation({ token: inviteB.token, displayName: 'B' }),
    );
    expect(joined.tenantId).toBe(b.tenant.id);
    const { rows } = await withClient(adminUrl, (client) =>
      client.query<{ id: string }>('SELECT id FROM core.users WHERE email = $1', [
        inviteB.invitation.email,
      ]),
    );
    const personB = rows[0]?.id as UserId;
    const unit = createKyselyProvisioningUnitOfWork(provisioner, uuidV7Generator);
    const tomb = (id: UserId) => ({
      idp_subject: `deleted:${id}`,
      email: `deleted-${id}@deleted.invalid`,
      display_name: 'ผู้ใช้ที่ถูกลบ',
      status: 'deleted',
    });

    // Acting for workspace A, someone who is only in B is out of reach: no row is changed.
    await unit.run({ tenantId: a.tenant.id }, async (tx) => {
      await tx.users.markDeleted(personB);
    });
    expect(await rowOf(personB)).toMatchObject({ status: 'active' });

    // Acting for their own workspace, the same call anonymises them.
    await unit.run({ tenantId: b.tenant.id }, async (tx) => {
      await tx.users.markDeleted(personB);
    });
    expect(await rowOf(personB)).toEqual(tomb(personB));

    // Even in scope, the role cannot turn a row into anything but a tombstone, nor reactivate one.
    const owner2 = expectOk(
      await service.inviteMember(owner, b.tenant.id, {
        email: `c-${suffix()}@example.test`,
        role: 'client_viewer',
      }),
    );
    expectOk(await service.acceptInvitation({ token: owner2.token, displayName: 'C' }));
    const c = (
      await withClient(adminUrl, (client) =>
        client.query<{ id: string }>('SELECT id FROM core.users WHERE email = $1', [
          owner2.invitation.email,
        ]),
      )
    ).rows[0]?.id;
    await expect(
      withAccessScope(provisioner, { tenantId: b.tenant.id }, (trx) =>
        trx
          .updateTable('core.users')
          .set({ status: 'disabled' })
          .where('id', '=', c ?? '')
          .execute(),
      ),
    ).rejects.toThrow();
    await expect(
      withAccessScope(provisioner, { tenantId: b.tenant.id }, (trx) =>
        trx.updateTable('core.users').set({ status: 'active' }).where('id', '=', personB).execute(),
      ),
    ).rejects.toThrow();
  });

  it('counts a person’s workspaces across tenants, one person at a time', async () => {
    const first = expectOk(
      await service.createTenant(operatorId, {
        slug: `cnt-a-${suffix()}`,
        name: 'Cnt A',
        budget: { monthlyCapMicros: 1n },
        joinAsOwner: true,
      }),
    );
    const second = expectOk(
      await service.createTenant(operatorId, {
        slug: `cnt-b-${suffix()}`,
        name: 'Cnt B',
        budget: { monthlyCapMicros: 1n },
        joinAsOwner: true,
      }),
    );
    const unit = createKyselyProvisioningUnitOfWork(provisioner, uuidV7Generator);
    const counted = await unit.run({ tenantId: first.tenant.id }, async (tx) => ({
      operator: await tx.users.membershipCount(operatorId),
      // Counting does not widen what the unit of work can read afterwards.
      visible: (await tx.members.list(100)).map((m) => m.tenantId),
    }));
    expect(counted.operator).toBeGreaterThanOrEqual(2);
    expect(new Set(counted.visible)).toEqual(new Set([first.tenant.id]));
    expect(second.tenant.id).not.toBe(first.tenant.id);
    expect(await unit.run({}, (tx) => tx.users.membershipCount(operatorId))).toBeGreaterThanOrEqual(
      2,
    );
  });

  it('pages the tenant list by slug', async () => {
    // Tests run in random order: make sure there are at least two tenants to page through.
    for (const name of ['Page A', 'Page B']) {
      expectOk(
        await service.createTenant(operatorId, {
          slug: `page-${suffix()}`,
          name,
          budget: { monthlyCapMicros: 1n },
          joinAsOwner: false,
        }),
      );
    }
    const first = await service.listTenants({ limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.nextAfter).toBe(first.items[0]?.slug);
    const second = await service.listTenants({ limit: 1, afterSlug: first.nextAfter ?? '' });
    expect(second.items[0]?.slug.localeCompare(first.items[0]?.slug ?? '')).toBe(1);
  });
});
