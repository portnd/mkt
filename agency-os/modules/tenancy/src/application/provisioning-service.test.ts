import {
  AppError,
  err,
  ok,
  type MembershipId,
  type Result,
  type TenantId,
  type UserId,
} from '@agency-os/kernel';
import { ManualClock, SequentialIdGenerator } from '@agency-os/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { INVITATION_TTL_MS, type Invitation, type InvitationId } from '../domain/invitation.js';
import { hashInviteToken, type InviteToken } from '../domain/invite-token.js';
import type { MemberRole } from '../domain/roles.js';
import type { Budget, TenantStatus } from '../domain/values.js';
import type {
  IdentityAccount,
  IdentityProviderAdmin,
  MemberRecord,
  ProvisioningScope,
  ProvisioningTransaction,
  ProvisioningUnitOfWork,
  TenantRecord,
  UserRecord,
} from './ports.js';
import { createProvisioningService, type Manager } from './provisioning-service.js';

const OPERATOR = '00000000-0000-7000-8000-0000000000a1' as UserId;
const OWNER = '00000000-0000-7000-8000-0000000000a2' as UserId;
const CLIENT_ADMIN = '00000000-0000-7000-8000-0000000000a3' as UserId;
const TENANT = '00000000-0000-7000-8000-00000000000a' as TenantId;
const START = '2026-12-04T03:00:00.000Z';

interface AuditRow {
  readonly tenantId: TenantId;
  readonly action: string;
  readonly actorId: string;
  readonly targetId?: string;
  readonly metadata?: Record<string, unknown>;
}

interface World {
  tenants: Map<string, TenantRecord>;
  budgets: Map<string, Budget>;
  users: Map<string, UserRecord>;
  members: Map<string, MemberRecord>;
  invitations: Map<string, { invitation: Invitation; hash: string }>;
  audit: AuditRow[];
}

function emptyWorld(): World {
  return {
    tenants: new Map(),
    budgets: new Map(),
    users: new Map(),
    members: new Map(),
    invitations: new Map(),
    audit: [],
  };
}

const duplicate = (reason: string) =>
  err(new AppError('CONFLICT', 'duplicate', { details: { reason } }));

/** An in-memory unit of work that enforces the scope and rolls back when the work throws. */
function fakeUnitOfWork(state: {
  world: World;
  scopes: ProvisioningScope[];
}): ProvisioningUnitOfWork {
  return {
    async run(scope, work) {
      state.scopes.push(scope);
      const snapshot = structuredClone(state.world);
      const w = state.world;
      const inScope = (tenantId: TenantId) => {
        if (scope.tenantId !== tenantId) throw new Error(`write outside scope: ${tenantId}`);
      };
      const scoped = <T extends { tenantId: TenantId }>(rows: Iterable<T>) =>
        [...rows].filter((row) => row.tenantId === scope.tenantId);
      const tx: ProvisioningTransaction = {
        tenants: {
          list: (limit, afterSlug) =>
            Promise.resolve(
              [...w.tenants.values()]
                .filter((t) => afterSlug === undefined || t.slug > afterSlug)
                .sort((a, b) => a.slug.localeCompare(b.slug))
                .slice(0, limit)
                .map((t) => {
                  const budget = w.budgets.get(t.id);
                  return budget ? { ...t, budget } : t;
                }),
            ),
          find: (id) => Promise.resolve(w.tenants.get(id)),
          insert: (tenant) => {
            inScope(tenant.id);
            if ([...w.tenants.values()].some((t) => t.slug === tenant.slug)) {
              return Promise.resolve(duplicate('slug_taken'));
            }
            w.tenants.set(tenant.id, { ...tenant, status: 'active', createdAt: new Date(START) });
            return Promise.resolve(ok(undefined));
          },
          setStatus: (id, status) => {
            inScope(id);
            const tenant = w.tenants.get(id);
            if (tenant) w.tenants.set(id, { ...tenant, status });
            return Promise.resolve();
          },
        },
        budgets: {
          upsert: (tenantId, budget) => {
            inScope(tenantId);
            w.budgets.set(tenantId, budget);
            return Promise.resolve();
          },
        },
        users: {
          findByEmail: (email) =>
            Promise.resolve([...w.users.values()].find((u) => u.email === email)),
          findById: (id) => Promise.resolve(w.users.get(id)),
          // Across tenants, as the real store does through its one-person probe.
          membershipCount: (id) =>
            Promise.resolve([...w.members.values()].filter((m) => m.userId === id).length),
          markDeleted: (id) => {
            const user = w.users.get(id);
            if (user) {
              w.users.set(id, {
                ...user,
                idpSubject: `deleted:${id}`,
                email: `deleted-${id}@deleted.invalid`,
                displayName: 'ผู้ใช้ที่ถูกลบ',
                status: 'deleted',
              });
            }
            return Promise.resolve();
          },
          insert: (user) => {
            if (
              [...w.users.values()].some(
                (u) => u.idpSubject === user.idpSubject || u.email === user.email,
              )
            ) {
              return Promise.resolve(duplicate('identity_taken'));
            }
            w.users.set(user.id, { ...user, status: 'active' });
            return Promise.resolve(ok(undefined));
          },
        },
        members: {
          list: (limit) =>
            Promise.resolve(
              scoped(w.members.values())
                .slice(0, limit)
                .map((m) => {
                  const user = w.users.get(m.userId);
                  return { ...m, email: user?.email ?? '', displayName: user?.displayName ?? '' };
                }),
            ),
          findForUpdate: (id) =>
            Promise.resolve(scoped(w.members.values()).find((m) => m.id === id)),
          findByUser: (userId) =>
            Promise.resolve(scoped(w.members.values()).find((m) => m.userId === userId)),
          insert: (member) => {
            inScope(member.tenantId);
            if (scoped(w.members.values()).some((m) => m.userId === member.userId)) {
              return Promise.resolve(duplicate('already_member'));
            }
            w.members.set(member.id, member);
            return Promise.resolve(ok(undefined));
          },
          setRole: (id, role) => {
            const member = w.members.get(id);
            if (member) {
              inScope(member.tenantId);
              w.members.set(id, { ...member, role });
            }
            return Promise.resolve();
          },
          remove: (id) => {
            const member = w.members.get(id);
            if (member) inScope(member.tenantId);
            w.members.delete(id);
            return Promise.resolve();
          },
        },
        invitations: {
          insert: (invitation, hash) => {
            inScope(invitation.tenantId);
            w.invitations.set(invitation.id, { invitation, hash });
            return Promise.resolve();
          },
          findForUpdate: (id) =>
            Promise.resolve(
              scoped([...w.invitations.values()].map((row) => row.invitation)).find(
                (i) => i.id === id,
              ),
            ),
          findPresented: () =>
            Promise.resolve(
              [...w.invitations.values()].find((row) => row.hash === scope.invitationTokenSha256)
                ?.invitation,
            ),
          listOpen: (limit) =>
            Promise.resolve(
              scoped([...w.invitations.values()].map((row) => row.invitation))
                .filter((i) => !i.accepted && !i.revokedAt)
                .slice(0, limit),
            ),
          findOpenForUpdate: (email) =>
            Promise.resolve(
              scoped([...w.invitations.values()].map((row) => row.invitation)).find(
                (i) => i.email === email && !i.accepted && !i.revokedAt,
              ),
            ),
          update: (invitation) => {
            inScope(invitation.tenantId);
            const row = w.invitations.get(invitation.id);
            if (row) w.invitations.set(invitation.id, { ...row, invitation });
            return Promise.resolve();
          },
        },
        audit: (event) => {
          if (scope.tenantId === undefined) throw new Error('audit outside a tenant scope');
          w.audit.push({
            tenantId: scope.tenantId,
            action: event.action,
            actorId: event.actor.id,
            ...(event.target && { targetId: event.target.id }),
            ...(event.metadata && { metadata: event.metadata }),
          });
          return Promise.resolve(ok({} as never));
        },
      };
      try {
        return await work(tx);
      } catch (error) {
        state.world = snapshot;
        throw error;
      }
    },
  };
}

interface Harness {
  readonly state: { world: World; scopes: ProvisioningScope[] };
  readonly clock: ManualClock;
  readonly idp: {
    calls: Parameters<IdentityProviderAdmin['ensureAccount']>[0][];
    result: () => Result<IdentityAccount, AppError>;
    /** What was done to existing accounts, in order. */
    accounts: string[];
    resetResult: () => Result<{ readonly temporaryPassword: string }, AppError>;
    deleteResult: () => Result<void, AppError>;
  };
  readonly service: ReturnType<typeof createProvisioningService>;
}

function harness(): Harness {
  const state = { world: emptyWorld(), scopes: [] as ProvisioningScope[] };
  const clock = new ManualClock(START);
  let counter = 0;
  const idp: Harness['idp'] = {
    calls: [],
    result: () =>
      ok({ subject: 'kc-new-user', username: 'somchai', temporaryPassword: 'Temp-Password-123' }),
    accounts: [],
    resetResult: () => ok({ temporaryPassword: 'Reset-Password-456' }),
    deleteResult: () => ok(undefined),
  };
  const service = createProvisioningService({
    uow: fakeUnitOfWork(state),
    identityProvider: {
      ensureAccount: (input) => {
        idp.calls.push(input);
        return Promise.resolve(idp.result());
      },
      resetPassword: (subject) => {
        idp.accounts.push(`reset ${subject}`);
        return Promise.resolve(idp.resetResult());
      },
      deleteAccount: (subject) => {
        idp.accounts.push(`delete ${subject}`);
        return Promise.resolve(idp.deleteResult());
      },
    },
    random: {
      bytes: (length) => {
        counter += 1;
        return new Uint8Array(length).fill(counter);
      },
    },
    ids: new SequentialIdGenerator(),
    clock,
  });
  return { state, clock, idp, service };
}

const operator: Manager = { userId: OPERATOR, as: { kind: 'operator' } };
const owner: Manager = { userId: OWNER, as: { kind: 'member', role: 'agency_owner' } };
const clientAdmin: Manager = { userId: CLIENT_ADMIN, as: { kind: 'member', role: 'client_admin' } };

function seedTenant(w: World, status: TenantStatus = 'active'): void {
  w.tenants.set(TENANT, {
    id: TENANT,
    slug: 'je-solar',
    name: 'JE Solar',
    status,
    createdAt: new Date(START),
  });
}

function seedMember(
  w: World,
  userId: UserId,
  role: MemberRole,
  email = `${userId.slice(-4)}@example.com`,
): MembershipId {
  const id = `00000000-0000-7000-8000-0000000${userId.slice(-5)}` as MembershipId;
  w.users.set(userId, {
    id: userId,
    idpSubject: `kc-${userId}`,
    email,
    displayName: 'Member',
    status: 'active',
  });
  w.members.set(id, { id, tenantId: TENANT, userId, role, createdAt: new Date(START) });
  return id;
}

const reasonOf = (result: Result<unknown, AppError>) =>
  result.ok ? undefined : result.error.details?.['reason'];
const codeOf = (result: Result<unknown, AppError>) => (result.ok ? undefined : result.error.code);

function expectOk<T>(result: Result<T, AppError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

let h: Harness;
beforeEach(() => {
  h = harness();
});

describe('listTenants', () => {
  beforeEach(() => {
    for (const slug of ['c-tenant', 'a-tenant', 'b-tenant']) {
      h.state.world.tenants.set(slug, {
        id: slug as TenantId,
        slug,
        name: slug,
        status: 'active',
        createdAt: new Date(START),
      });
    }
    h.state.world.budgets.set('a-tenant', {
      monthlyCapMicros: 1n,
      currency: 'USD',
      warningRatio: '0.80',
    });
  });

  it('pages by slug with a keyset cursor', async () => {
    const first = await h.service.listTenants({ limit: 2 });
    expect(first.items.map((t) => t.slug)).toEqual(['a-tenant', 'b-tenant']);
    expect(first.items[0]?.budget?.monthlyCapMicros).toBe(1n);
    expect(first.nextAfter).toBe('b-tenant');
    const second = await h.service.listTenants({ limit: 2, afterSlug: 'b-tenant' });
    expect(second).toEqual({ items: [expect.objectContaining({ slug: 'c-tenant' })] });
  });

  it('clamps the page size to 1–100 and reads outside any tenant scope', async () => {
    expect((await h.service.listTenants({ limit: 0 })).items).toHaveLength(1);
    expect((await h.service.listTenants({ limit: 10_000 })).items).toHaveLength(3);
    expect(h.state.scopes.every((scope) => scope.tenantId === undefined)).toBe(true);
  });
});

describe('createTenant', () => {
  const command = {
    slug: 'je-solar',
    name: '  JE Solar ',
    budget: { monthlyCapMicros: 20_000_000n },
    joinAsOwner: true,
    invite: { email: 'Somchai@JE-Solar.co.th', role: 'client_admin' as const },
  };

  it('creates the tenant, its budget, the operator membership and a one-time invite, all audited', async () => {
    const created = expectOk(await h.service.createTenant(OPERATOR, command));
    const w = h.state.world;
    expect(created.tenant).toMatchObject({ slug: 'je-solar', name: 'JE Solar', status: 'active' });
    expect(w.budgets.get(created.tenant.id)).toEqual({
      monthlyCapMicros: 20_000_000n,
      currency: 'USD',
      warningRatio: '0.80',
    });
    expect([...w.members.values()]).toEqual([
      expect.objectContaining({
        tenantId: created.tenant.id,
        userId: OPERATOR,
        role: 'agency_owner',
      }),
    ]);
    const issued = created.invitation;
    expect(issued?.invitation).toMatchObject({
      email: 'somchai@je-solar.co.th',
      role: 'client_admin',
    });
    expect(issued?.invitation.expiresAt.getTime()).toBe(Date.parse(START) + INVITATION_TTL_MS);
    // Only the hash is stored, and it is the hash of the token handed back.
    const stored = issued && w.invitations.get(issued.invitation.id);
    expect(stored?.hash).toBe(issued && hashInviteToken(issued.token));
    expect(JSON.stringify([...w.invitations.values()])).not.toContain(issued?.token);
    expect(w.audit.map((row) => [row.tenantId, row.action, row.actorId])).toEqual([
      [created.tenant.id, 'tenant.created', OPERATOR],
      [created.tenant.id, 'budget.set', OPERATOR],
      [created.tenant.id, 'member.added', OPERATOR],
      [created.tenant.id, 'member.invited', OPERATOR],
    ]);
    // No personal data in the audit chain.
    expect(JSON.stringify(w.audit)).not.toContain('somchai');
  });

  it('works in the new tenant scope only', async () => {
    const created = expectOk(await h.service.createTenant(OPERATOR, command));
    expect(h.state.scopes).toEqual([{ tenantId: created.tenant.id }]);
  });

  it('may create a tenant without joining it or inviting anyone', async () => {
    const created = expectOk(
      await h.service.createTenant(OPERATOR, {
        ...command,
        joinAsOwner: false,
        invite: undefined,
      } as never),
    );
    expect(created.invitation).toBeUndefined();
    expect(h.state.world.members.size).toBe(0);
    expect(h.state.world.audit.map((row) => row.action)).toEqual(['tenant.created', 'budget.set']);
  });

  it.each([
    ['slug', { slug: 'JE Solar' }],
    ['name', { name: '   ' }],
    ['monthlyCapMicros', { budget: { monthlyCapMicros: 0n } }],
    ['email', { invite: { email: 'not-an-email', role: 'client_admin' } }],
  ])('rejects an invalid %s before writing anything', async (field, overrides) => {
    const result = await h.service.createTenant(OPERATOR, { ...command, ...overrides } as never);
    expect(result.ok ? undefined : result.error.details?.['field']).toBe(field);
    expect(h.state.scopes).toEqual([]);
  });

  it('rolls the whole tenant back when the first invite is for the operator who just joined', async () => {
    h.state.world.users.set(OPERATOR, {
      id: OPERATOR,
      idpSubject: 'kc-operator',
      email: 'operator@agency.test',
      displayName: 'Operator',
      status: 'active',
    });
    const result = await h.service.createTenant(OPERATOR, {
      ...command,
      invite: { email: 'operator@agency.test', role: 'agency_owner' },
    });
    expect(reasonOf(result)).toBe('already_member');
    expect(h.state.world.tenants.size).toBe(0);
    expect(h.state.world.members.size).toBe(0);
    expect(h.state.world.audit).toEqual([]);
  });

  it('treats an audit event the chain rejects as a bug and writes nothing', async () => {
    const uow = fakeUnitOfWork(h.state);
    const service = createProvisioningService({
      uow: {
        run: (scope, work) =>
          uow.run(scope, (tx) =>
            work({
              ...tx,
              audit: () => Promise.resolve(err(new AppError('VALIDATION_FAILED', 'bad event'))),
            }),
          ),
      },
      identityProvider: {
        ensureAccount: () => Promise.resolve(ok({ subject: 's', username: 's' })),
        resetPassword: () => Promise.resolve(ok({ temporaryPassword: 'x' })),
        deleteAccount: () => Promise.resolve(ok(undefined)),
      },
      random: { bytes: (length) => new Uint8Array(length) },
      ids: new SequentialIdGenerator(),
      clock: h.clock,
    });
    await expect(service.createTenant(OPERATOR, command)).rejects.toThrow('bad event');
    expect(h.state.world.tenants.size).toBe(0);
  });

  it('refuses a slug in use and leaves nothing behind', async () => {
    seedTenant(h.state.world);
    const result = await h.service.createTenant(OPERATOR, command);
    expect(reasonOf(result)).toBe('slug_taken');
    expect(h.state.world.tenants.size).toBe(1);
    expect(h.state.world.audit).toEqual([]);
  });
});

describe('setTenantStatus', () => {
  it('suspends and reactivates with an audit event each time', async () => {
    seedTenant(h.state.world);
    expect(expectOk(await h.service.setTenantStatus(OPERATOR, TENANT, 'suspended')).status).toBe(
      'suspended',
    );
    expect(expectOk(await h.service.setTenantStatus(OPERATOR, TENANT, 'active')).status).toBe(
      'active',
    );
    expect(h.state.world.audit.map((row) => row.action)).toEqual([
      'tenant.suspended',
      'tenant.reactivated',
    ]);
  });

  it('changes nothing and audits nothing when the status is already set', async () => {
    seedTenant(h.state.world);
    expect(expectOk(await h.service.setTenantStatus(OPERATOR, TENANT, 'active')).status).toBe(
      'active',
    );
    expect(h.state.world.audit).toEqual([]);
  });

  it('answers NOT_FOUND for an unknown tenant and CONFLICT for an offboarded one', async () => {
    expect(codeOf(await h.service.setTenantStatus(OPERATOR, TENANT, 'suspended'))).toBe(
      'NOT_FOUND',
    );
    seedTenant(h.state.world, 'offboarded');
    expect(reasonOf(await h.service.setTenantStatus(OPERATOR, TENANT, 'active'))).toBe(
      'tenant_offboarded',
    );
  });
});

describe('setBudget', () => {
  it('sets the cap and ratio and audits it without personal data', async () => {
    seedTenant(h.state.world);
    const budget = expectOk(
      await h.service.setBudget(OPERATOR, TENANT, {
        monthlyCapMicros: 5_000_000n,
        warningRatio: '0.9',
      }),
    );
    expect(budget).toEqual({ monthlyCapMicros: 5_000_000n, currency: 'USD', warningRatio: '0.90' });
    expect(h.state.world.audit).toEqual([
      expect.objectContaining({
        action: 'budget.set',
        metadata: { monthlyCapMicros: '5000000', currency: 'USD', warningRatio: '0.90' },
      }),
    ]);
  });

  it('rejects an invalid budget and an unknown tenant', async () => {
    expect(codeOf(await h.service.setBudget(OPERATOR, TENANT, { monthlyCapMicros: -1n }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(codeOf(await h.service.setBudget(OPERATOR, TENANT, { monthlyCapMicros: 1n }))).toBe(
      'NOT_FOUND',
    );
  });
});

describe('inviteMember', () => {
  beforeEach(() => {
    seedTenant(h.state.world);
  });

  it('issues a link for a role the manager may grant', async () => {
    const issued = expectOk(
      await h.service.inviteMember(clientAdmin, TENANT, {
        email: 'viewer@je-solar.co.th',
        role: 'client_viewer',
      }),
    );
    expect(issued.invitation).toMatchObject({
      tenantId: TENANT,
      role: 'client_viewer',
      createdBy: CLIENT_ADMIN,
    });
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('never lets a client admin invite an agency role', async () => {
    const result = await h.service.inviteMember(clientAdmin, TENANT, {
      email: 'x@example.com',
      role: 'strategist',
    });
    expect(codeOf(result)).toBe('FORBIDDEN');
    expect(h.state.scopes).toEqual([]);
  });

  it('replaces the open link for the same person, recording which one it supersedes', async () => {
    const first = expectOk(
      await h.service.inviteMember(owner, TENANT, { email: 'a@example.com', role: 'creative' }),
    );
    const second = expectOk(
      await h.service.inviteMember(owner, TENANT, { email: 'A@example.com', role: 'ops' }),
    );
    expect(h.state.world.invitations.get(first.invitation.id)?.invitation.revokedAt).toEqual(
      new Date(START),
    );
    expect(second.token).not.toBe(first.token);
    expect(h.state.world.audit.at(-1)?.metadata).toMatchObject({
      role: 'ops',
      supersedes: first.invitation.id,
    });
  });

  it('refuses someone who is already a member', async () => {
    seedMember(h.state.world, OWNER, 'agency_owner', 'owner@example.com');
    const result = await h.service.inviteMember(operator, TENANT, {
      email: 'owner@example.com',
      role: 'ops',
    });
    expect(reasonOf(result)).toBe('already_member');
  });

  it('refuses an unknown or inactive tenant and an invalid email', async () => {
    const other = '00000000-0000-7000-8000-00000000000b' as TenantId;
    expect(
      codeOf(await h.service.inviteMember(operator, other, { email: 'a@b.co', role: 'ops' })),
    ).toBe('NOT_FOUND');
    expect(
      codeOf(await h.service.inviteMember(operator, TENANT, { email: 'nope', role: 'ops' })),
    ).toBe('VALIDATION_FAILED');
    seedTenant(h.state.world, 'suspended');
    expect(
      reasonOf(await h.service.inviteMember(operator, TENANT, { email: 'a@b.co', role: 'ops' })),
    ).toBe('tenant_inactive');
  });
});

describe('listMembers', () => {
  it('lists members and open invitations with their status', async () => {
    seedTenant(h.state.world);
    seedMember(h.state.world, OWNER, 'agency_owner');
    expectOk(
      await h.service.inviteMember(owner, TENANT, {
        email: 'new@example.com',
        role: 'client_viewer',
      }),
    );
    h.clock.advance(INVITATION_TTL_MS);
    const listed = await h.service.listMembers(TENANT);
    expect(listed.members).toEqual([
      expect.objectContaining({ userId: OWNER, role: 'agency_owner' }),
    ]);
    expect(listed.invitations).toEqual([
      expect.objectContaining({ email: 'new@example.com', status: 'expired' }),
    ]);
  });
});

describe('changeMemberRole and removeMember', () => {
  let ownerMembership: MembershipId;
  let viewerMembership: MembershipId;
  const VIEWER = '00000000-0000-7000-8000-0000000000a4' as UserId;
  const STRATEGIST = '00000000-0000-7000-8000-0000000000a5' as UserId;
  let strategistMembership: MembershipId;

  beforeEach(() => {
    seedTenant(h.state.world);
    ownerMembership = seedMember(h.state.world, OWNER, 'agency_owner');
    seedMember(h.state.world, CLIENT_ADMIN, 'client_admin');
    viewerMembership = seedMember(h.state.world, VIEWER, 'client_viewer');
    strategistMembership = seedMember(h.state.world, STRATEGIST, 'strategist');
  });

  it('changes a role and audits from and to', async () => {
    const changed = expectOk(
      await h.service.changeMemberRole(clientAdmin, TENANT, viewerMembership, 'client_approver'),
    );
    expect(changed.role).toBe('client_approver');
    expect(h.state.world.audit).toEqual([
      expect.objectContaining({
        action: 'member.role_changed',
        metadata: { from: 'client_viewer', to: 'client_approver', userId: VIEWER },
      }),
    ]);
  });

  it('does nothing when the role is unchanged', async () => {
    expectOk(await h.service.changeMemberRole(owner, TENANT, viewerMembership, 'client_viewer'));
    expect(h.state.world.audit).toEqual([]);
  });

  it('never lets a client admin promote to or touch agency roles', async () => {
    expect(
      codeOf(await h.service.changeMemberRole(clientAdmin, TENANT, viewerMembership, 'strategist')),
    ).toBe('FORBIDDEN');
    expect(
      codeOf(
        await h.service.changeMemberRole(
          clientAdmin,
          TENANT,
          strategistMembership,
          'client_viewer',
        ),
      ),
    ).toBe('FORBIDDEN');
    expect(codeOf(await h.service.removeMember(clientAdmin, TENANT, strategistMembership))).toBe(
      'FORBIDDEN',
    );
  });

  it('refuses changing or removing your own membership', async () => {
    expect(
      reasonOf(await h.service.changeMemberRole(owner, TENANT, ownerMembership, 'strategist')),
    ).toBe('own_membership');
    expect(reasonOf(await h.service.removeMember(owner, TENANT, ownerMembership))).toBe(
      'own_membership',
    );
  });

  it('answers NOT_FOUND for a membership outside the tenant', async () => {
    const missing = '00000000-0000-7000-8000-0000000000ff' as MembershipId;
    expect(codeOf(await h.service.changeMemberRole(owner, TENANT, missing, 'ops'))).toBe(
      'NOT_FOUND',
    );
    expect(codeOf(await h.service.removeMember(owner, TENANT, missing))).toBe('NOT_FOUND');
  });

  it('removes a member and audits it', async () => {
    expectOk(await h.service.removeMember(owner, TENANT, strategistMembership));
    expect(h.state.world.members.has(strategistMembership)).toBe(false);
    expect(h.state.world.audit).toEqual([
      expect.objectContaining({
        action: 'member.removed',
        metadata: { role: 'strategist', userId: STRATEGIST },
      }),
    ]);
  });
});

describe('resetMemberPassword and deleteMemberAccount (ADR 0072)', () => {
  const VIEWER = '00000000-0000-7000-8000-0000000000a4' as UserId;
  const STRATEGIST = '00000000-0000-7000-8000-0000000000a5' as UserId;
  let ownerMembership: MembershipId;
  let viewerMembership: MembershipId;
  let strategistMembership: MembershipId;
  const OTHER_TENANT = '00000000-0000-7000-8000-0000000000e2' as TenantId;

  beforeEach(() => {
    seedTenant(h.state.world);
    ownerMembership = seedMember(h.state.world, OWNER, 'agency_owner');
    seedMember(h.state.world, CLIENT_ADMIN, 'client_admin');
    viewerMembership = seedMember(h.state.world, VIEWER, 'client_viewer');
    strategistMembership = seedMember(h.state.world, STRATEGIST, 'strategist');
  });

  describe('resetMemberPassword', () => {
    it('gives the new password once, for that account, and audits it without the password', async () => {
      const reset = expectOk(await h.service.resetMemberPassword(owner, TENANT, viewerMembership));
      expect(reset).toEqual({ temporaryPassword: 'Reset-Password-456' });
      expect(h.idp.accounts).toEqual([`reset kc-${VIEWER}`]);
      expect(h.state.world.audit).toEqual([
        expect.objectContaining({
          action: 'member.password_reset',
          actorId: OWNER,
          metadata: { role: 'client_viewer', userId: VIEWER },
        }),
      ]);
      expect(JSON.stringify(h.state.world.audit)).not.toContain('Reset-Password-456');
    });

    it('lets a client admin reset a client member, never an agency one', async () => {
      expectOk(await h.service.resetMemberPassword(clientAdmin, TENANT, viewerMembership));
      expect(
        codeOf(await h.service.resetMemberPassword(clientAdmin, TENANT, strategistMembership)),
      ).toBe('FORBIDDEN');
      expect(h.idp.accounts).toEqual([`reset kc-${VIEWER}`]);
    });

    it('refuses your own account and a member the workspace does not have', async () => {
      expect(reasonOf(await h.service.resetMemberPassword(owner, TENANT, ownerMembership))).toBe(
        'own_membership',
      );
      const missing = '00000000-0000-7000-8000-0000000000ff' as MembershipId;
      expect(codeOf(await h.service.resetMemberPassword(owner, TENANT, missing))).toBe('NOT_FOUND');
      expect(h.idp.accounts).toEqual([]);
    });

    it('answers NOT_FOUND when the identity provider has no such account, and audits nothing', async () => {
      h.idp.resetResult = () => err(new AppError('NOT_FOUND', 'Account not found'));
      expect(codeOf(await h.service.resetMemberPassword(owner, TENANT, viewerMembership))).toBe(
        'NOT_FOUND',
      );
      expect(h.state.world.audit).toEqual([]);
    });

    it('passes on an identity provider failure and audits nothing', async () => {
      h.idp.resetResult = () => err(new AppError('DEPENDENCY_UNAVAILABLE', 'down'));
      expect(codeOf(await h.service.resetMemberPassword(owner, TENANT, viewerMembership))).toBe(
        'DEPENDENCY_UNAVAILABLE',
      );
      expect(h.state.world.audit).toEqual([]);
    });

    it('answers NOT_FOUND when the member has no person behind them', async () => {
      h.state.world.users.delete(VIEWER);
      expect(codeOf(await h.service.resetMemberPassword(owner, TENANT, viewerMembership))).toBe(
        'NOT_FOUND',
      );
      expect(codeOf(await h.service.deleteMemberAccount(owner, TENANT, viewerMembership))).toBe(
        'NOT_FOUND',
      );
      expect(h.idp.accounts).toEqual([]);
    });

    it('does not reset the account of someone already deleted', async () => {
      expectOk(await h.service.deleteMemberAccount(owner, TENANT, viewerMembership));
      h.idp.accounts.length = 0;
      expect(codeOf(await h.service.resetMemberPassword(owner, TENANT, viewerMembership))).toBe(
        'NOT_FOUND',
      );
      expect(h.idp.accounts).toEqual([]);
    });
  });

  describe('deleteMemberAccount', () => {
    it('deletes the account first, then anonymises the row and removes the place, with an audit', async () => {
      expectOk(await h.service.deleteMemberAccount(owner, TENANT, viewerMembership));
      expect(h.idp.accounts).toEqual([`delete kc-${VIEWER}`]);
      expect(h.state.world.users.get(VIEWER)).toEqual({
        id: VIEWER,
        idpSubject: `deleted:${VIEWER}`,
        email: `deleted-${VIEWER}@deleted.invalid`,
        displayName: 'ผู้ใช้ที่ถูกลบ',
        status: 'deleted',
      });
      expect(h.state.world.members.has(viewerMembership)).toBe(false);
      expect(h.state.world.audit).toEqual([
        expect.objectContaining({
          action: 'member.account_deleted',
          actorId: OWNER,
          metadata: { role: 'client_viewer', userId: VIEWER },
        }),
      ]);
      // The audit event keeps the person's id and role, never their address or name.
      expect(JSON.stringify(h.state.world.audit)).not.toContain('example.com');
    });

    it('frees the address: the same email can be invited again and makes a new account', async () => {
      const email = h.state.world.users.get(VIEWER)?.email ?? '';
      expectOk(await h.service.deleteMemberAccount(owner, TENANT, viewerMembership));
      const invited = expectOk(
        await h.service.inviteMember(owner, TENANT, { email, role: 'client_viewer' }),
      );
      const accepted = expectOk(
        await h.service.acceptInvitation({ token: invited.token, displayName: 'Back' }),
      );
      expect(accepted.temporaryPassword).toBe('Temp-Password-123');
      expect(h.idp.calls.at(-1)?.email).toBe(email);
    });

    it('refuses while the person is in another workspace, without naming it or touching anything', async () => {
      const elsewhere = '00000000-0000-7000-8000-0000000000f1' as MembershipId;
      h.state.world.members.set(elsewhere, {
        id: elsewhere,
        tenantId: OTHER_TENANT,
        userId: VIEWER,
        role: 'client_viewer',
        createdAt: new Date(START),
      });
      const result = await h.service.deleteMemberAccount(owner, TENANT, viewerMembership);
      expect(reasonOf(result)).toBe('member_in_other_workspaces');
      expect(JSON.stringify(result)).not.toContain(OTHER_TENANT);
      expect(h.idp.accounts).toEqual([]);
      expect(h.state.world.users.get(VIEWER)?.status).toBe('active');
      expect(h.state.world.members.has(viewerMembership)).toBe(true);
    });

    it('keeps a client admin to client roles, and yourself out', async () => {
      expect(
        codeOf(await h.service.deleteMemberAccount(clientAdmin, TENANT, strategistMembership)),
      ).toBe('FORBIDDEN');
      expect(reasonOf(await h.service.deleteMemberAccount(owner, TENANT, ownerMembership))).toBe(
        'own_membership',
      );
      expectOk(await h.service.deleteMemberAccount(clientAdmin, TENANT, viewerMembership));
    });

    it('answers NOT_FOUND for a membership outside the workspace', async () => {
      const missing = '00000000-0000-7000-8000-0000000000ff' as MembershipId;
      expect(codeOf(await h.service.deleteMemberAccount(owner, TENANT, missing))).toBe('NOT_FOUND');
    });

    it('changes nothing in our database when the identity provider fails', async () => {
      h.idp.deleteResult = () => err(new AppError('DEPENDENCY_UNAVAILABLE', 'down'));
      expect(codeOf(await h.service.deleteMemberAccount(owner, TENANT, viewerMembership))).toBe(
        'DEPENDENCY_UNAVAILABLE',
      );
      expect(h.state.world.users.get(VIEWER)?.status).toBe('active');
      expect(h.state.world.members.has(viewerMembership)).toBe(true);
      expect(h.state.world.audit).toEqual([]);
    });

    it('finishes quietly when the membership went away while the account was deleted', async () => {
      h.idp.deleteResult = () => {
        h.state.world.members.delete(viewerMembership);
        return ok(undefined);
      };
      expectOk(await h.service.deleteMemberAccount(owner, TENANT, viewerMembership));
      expect(h.state.world.audit).toEqual([]);
    });

    it('can be tried again after a failure, and then finishes', async () => {
      h.idp.deleteResult = () => err(new AppError('DEPENDENCY_UNAVAILABLE', 'down'));
      await h.service.deleteMemberAccount(owner, TENANT, viewerMembership);
      h.idp.deleteResult = () => ok(undefined);
      expectOk(await h.service.deleteMemberAccount(owner, TENANT, viewerMembership));
      expect(h.state.world.users.get(VIEWER)?.status).toBe('deleted');
    });

    it('rolls the database step back as one: nothing is anonymised if the audit fails', async () => {
      const uow = fakeUnitOfWork(h.state);
      const service = createProvisioningService({
        uow: {
          run: (scope, work) =>
            uow.run(scope, (tx) =>
              work({
                ...tx,
                audit: () => Promise.resolve(err(new AppError('VALIDATION_FAILED', 'bad event'))),
              }),
            ),
        },
        identityProvider: {
          ensureAccount: () => Promise.resolve(ok({ subject: 's', username: 's' })),
          resetPassword: () => Promise.resolve(ok({ temporaryPassword: 'x' })),
          deleteAccount: () => Promise.resolve(ok(undefined)),
        },
        random: { bytes: (length) => new Uint8Array(length) },
        ids: new SequentialIdGenerator(),
        clock: h.clock,
      });
      await expect(service.deleteMemberAccount(owner, TENANT, viewerMembership)).rejects.toThrow();
      expect(h.state.world.users.get(VIEWER)?.status).toBe('active');
      expect(h.state.world.members.has(viewerMembership)).toBe(true);
    });
  });
});

describe('revokeInvitation', () => {
  beforeEach(() => {
    seedTenant(h.state.world);
  });

  it('revokes an open link so it no longer works', async () => {
    const issued = expectOk(
      await h.service.inviteMember(owner, TENANT, {
        email: 'a@example.com',
        role: 'client_viewer',
      }),
    );
    const revoked = expectOk(
      await h.service.revokeInvitation(clientAdmin, TENANT, issued.invitation.id),
    );
    expect(revoked.status).toBe('revoked');
    expect(h.state.world.audit.at(-1)?.action).toBe('invite.revoked');
    expect(reasonOf(await h.service.previewInvitation(issued.token))).toBe('invitation_revoked');
  });

  it('refuses a role the manager may not manage, an unknown link and a second revoke', async () => {
    const issued = expectOk(
      await h.service.inviteMember(owner, TENANT, { email: 'a@example.com', role: 'engineer' }),
    );
    expect(
      codeOf(await h.service.revokeInvitation(clientAdmin, TENANT, issued.invitation.id)),
    ).toBe('FORBIDDEN');
    expect(
      codeOf(
        await h.service.revokeInvitation(
          owner,
          TENANT,
          '00000000-0000-7000-8000-0000000000ee' as InvitationId,
        ),
      ),
    ).toBe('NOT_FOUND');
    expectOk(await h.service.revokeInvitation(owner, TENANT, issued.invitation.id));
    expect(reasonOf(await h.service.revokeInvitation(owner, TENANT, issued.invitation.id))).toBe(
      'invitation_revoked',
    );
  });
});

describe('previewInvitation and acceptInvitation', () => {
  let token: InviteToken;
  let invitationId: InvitationId;

  beforeEach(async () => {
    seedTenant(h.state.world);
    const issued = expectOk(
      await h.service.inviteMember(operator, TENANT, {
        email: 'somchai@je-solar.co.th',
        role: 'client_admin',
      }),
    );
    token = issued.token;
    invitationId = issued.invitation.id;
    h.state.scopes.length = 0;
    h.state.world.audit.length = 0;
  });

  it('previews the workspace, address and role behind a link, read by token only', async () => {
    expect(expectOk(await h.service.previewInvitation(token))).toEqual({
      tenantName: 'JE Solar',
      email: 'somchai@je-solar.co.th',
      role: 'client_admin',
      expiresAt: new Date(Date.parse(START) + INVITATION_TTL_MS),
    });
    expect(h.state.scopes).toEqual([{ invitationTokenSha256: hashInviteToken(token) }]);
  });

  it.each(['', 'garbage', 'A'.repeat(43)])(
    'answers NOT_FOUND for a malformed or unknown token %j',
    async (bad) => {
      expect(codeOf(await h.service.previewInvitation(bad))).toBe('NOT_FOUND');
      expect(codeOf(await h.service.acceptInvitation({ token: bad, displayName: 'X' }))).toBe(
        'NOT_FOUND',
      );
    },
  );

  it('refuses an expired link and a suspended workspace', async () => {
    h.clock.advance(INVITATION_TTL_MS);
    expect(reasonOf(await h.service.previewInvitation(token))).toBe('invitation_expired');
    h.clock.set(START);
    seedTenant(h.state.world, 'suspended');
    expect(reasonOf(await h.service.acceptInvitation({ token, displayName: 'Somchai' }))).toBe(
      'tenant_inactive',
    );
    expect(h.idp.calls).toEqual([]);
  });

  it('creates the account, the identity and the membership, and returns the one-time password once', async () => {
    const accepted = expectOk(
      await h.service.acceptInvitation({
        token,
        displayName: ' Somchai Jaidee ',
        username: ' Somchai ',
      }),
    );
    expect(accepted).toEqual({
      tenantId: TENANT,
      tenantName: 'JE Solar',
      username: 'somchai',
      role: 'client_admin',
      temporaryPassword: 'Temp-Password-123',
    });
    expect(h.idp.calls).toEqual([
      {
        email: 'somchai@je-solar.co.th',
        username: 'somchai',
        displayName: 'Somchai Jaidee',
        unusedSince: new Date(START),
      },
    ]);
    const user = [...h.state.world.users.values()].find((u) => u.idpSubject === 'kc-new-user');
    expect(user).toMatchObject({ email: 'somchai@je-solar.co.th', displayName: 'Somchai Jaidee' });
    expect([...h.state.world.members.values()]).toEqual([
      expect.objectContaining({ userId: user?.id, role: 'client_admin' }),
    ]);
    expect(h.state.world.invitations.get(invitationId)?.invitation.accepted?.by).toBe(user?.id);
    expect(h.state.world.audit).toEqual([
      expect.objectContaining({
        tenantId: TENANT,
        action: 'invite.accepted',
        actorId: user?.id,
        metadata: expect.objectContaining({
          role: 'client_admin',
          oneTimePasswordIssued: true,
        }) as unknown,
      }),
    ]);
    // The password never reaches the database or the audit chain.
    expect(
      JSON.stringify(h.state.world, (_key, value: unknown) =>
        typeof value === 'bigint' ? '' : value,
      ),
    ).not.toContain('Temp-Password-123');
  });

  it('signs in by the email when no username is sent, as before usernames existed', async () => {
    h.idp.result = () => ok({ subject: 'kc-new-user', username: 'somchai@je-solar.co.th' });
    const accepted = expectOk(await h.service.acceptInvitation({ token, displayName: 'Somchai' }));
    expect(h.idp.calls[0]?.username).toBe('somchai@je-solar.co.th');
    expect(accepted.username).toBe('somchai@je-solar.co.th');
  });

  it.each(['ab', 'a'.repeat(33), 'som chai', 'somchai@x.co', '-somchai', 'somchai.', 'สมชาย', ''])(
    'refuses the username %j before any account is made',
    async (username) => {
      const result = await h.service.acceptInvitation({ token, displayName: 'Somchai', username });
      expect(codeOf(result)).toBe('VALIDATION_FAILED');
      expect(h.idp.calls).toEqual([]);
      expect(h.state.world.users.size).toBe(0);
      expect(h.state.world.invitations.get(invitationId)?.invitation.accepted).toBeUndefined();
    },
  );

  it('passes on a taken username and leaves the invitation open for another try', async () => {
    h.idp.result = () =>
      err(
        new AppError('CONFLICT', 'That username is taken', {
          details: { reason: 'username_taken' },
        }),
      );
    expect(
      reasonOf(
        await h.service.acceptInvitation({ token, displayName: 'Somchai', username: 'somchai' }),
      ),
    ).toBe('username_taken');
    expect(h.state.world.users.size).toBe(0);
    expect(h.state.world.members.size).toBe(0);
    h.idp.result = () => ok({ subject: 'kc-new-user', username: 'somchai2' });
    expect(
      expectOk(
        await h.service.acceptInvitation({ token, displayName: 'Somchai', username: 'somchai2' }),
      ).username,
    ).toBe('somchai2');
  });

  it('is single use', async () => {
    expectOk(await h.service.acceptInvitation({ token, displayName: 'Somchai' }));
    expect(reasonOf(await h.service.acceptInvitation({ token, displayName: 'Somchai' }))).toBe(
      'invitation_accepted',
    );
    expect(h.idp.calls).toHaveLength(1);
  });

  it('only links someone who already has an Agency OS identity: no IdP call, no password', async () => {
    const existing = '00000000-0000-7000-8000-0000000000c1' as UserId;
    h.state.world.users.set(existing, {
      id: existing,
      idpSubject: 'kc-existing',
      email: 'somchai@je-solar.co.th',
      displayName: 'Somchai',
      status: 'active',
    });
    const accepted = expectOk(await h.service.acceptInvitation({ token, displayName: 'Somchai' }));
    expect(accepted.temporaryPassword).toBeUndefined();
    expect(h.idp.calls).toEqual([]);
    expect([...h.state.world.members.values()]).toEqual([
      expect.objectContaining({ userId: existing }),
    ]);
  });

  it('refuses an invitee who is already a member', async () => {
    seedMember(h.state.world, OWNER, 'agency_owner', 'somchai@je-solar.co.th');
    expect(reasonOf(await h.service.acceptInvitation({ token, displayName: 'Somchai' }))).toBe(
      'already_member',
    );
    expect(h.idp.calls).toEqual([]);
  });

  it('writes nothing when the identity provider is unavailable', async () => {
    h.idp.result = () => err(new AppError('DEPENDENCY_UNAVAILABLE', 'keycloak down'));
    expect(codeOf(await h.service.acceptInvitation({ token, displayName: 'Somchai' }))).toBe(
      'DEPENDENCY_UNAVAILABLE',
    );
    expect(h.state.world.users.size).toBe(0);
    expect(h.state.world.audit).toEqual([]);
  });

  it('rolls everything back when the link is revoked while the account is being made', async () => {
    h.idp.result = () => {
      const row = h.state.world.invitations.get(invitationId);
      if (row) row.invitation = { ...row.invitation, revokedAt: new Date(START) };
      return ok({ subject: 'kc-new-user', username: 'somchai', temporaryPassword: 'x' });
    };
    expect(reasonOf(await h.service.acceptInvitation({ token, displayName: 'Somchai' }))).toBe(
      'invitation_revoked',
    );
    expect(h.state.world.users.size).toBe(0);
    expect(h.state.world.members.size).toBe(0);
  });

  it('answers NOT_FOUND when the link disappears while the account is being made', async () => {
    h.idp.result = () => {
      h.state.world.invitations.delete(invitationId);
      return ok({ subject: 'kc-new-user', username: 'somchai', temporaryPassword: 'x' });
    };
    expect(codeOf(await h.service.acceptInvitation({ token, displayName: 'Somchai' }))).toBe(
      'NOT_FOUND',
    );
    expect(h.state.world.users.size).toBe(0);
  });

  it('rolls back when the account is already linked to someone else', async () => {
    const other = '00000000-0000-7000-8000-0000000000c2' as UserId;
    h.state.world.users.set(other, {
      id: other,
      idpSubject: 'kc-new-user',
      email: 'someone-else@example.com',
      displayName: 'Other',
      status: 'active',
    });
    expect(reasonOf(await h.service.acceptInvitation({ token, displayName: 'Somchai' }))).toBe(
      'identity_taken',
    );
    expect(h.state.world.members.size).toBe(0);
    expect(h.state.world.invitations.get(invitationId)?.invitation.accepted).toBeUndefined();
  });

  it('rejects an empty display name before any lookup', async () => {
    expect(codeOf(await h.service.acceptInvitation({ token, displayName: '  ' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(h.state.scopes).toEqual([]);
  });

  it('surfaces an unexpected failure instead of hiding it', async () => {
    const broken = createProvisioningService({
      uow: { run: () => Promise.reject(new Error('database down')) },
      identityProvider: {
        ensureAccount: () => Promise.resolve(ok({ subject: 's', username: 's' })),
        resetPassword: () => Promise.resolve(ok({ temporaryPassword: 'x' })),
        deleteAccount: () => Promise.resolve(ok(undefined)),
      },
      random: { bytes: (length) => new Uint8Array(length) },
      ids: new SequentialIdGenerator(),
      clock: h.clock,
    });
    await expect(broken.setBudget(OPERATOR, TENANT, { monthlyCapMicros: 1n })).rejects.toThrow(
      'database down',
    );
  });
});
