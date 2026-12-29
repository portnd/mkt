import { describe, expect, it } from 'vitest';
import {
  grantedPermissions,
  isRole,
  PERMISSIONS,
  roleGrants,
  ROLES,
  type Permission,
  type Role,
} from './permissions.js';

describe('isRole', () => {
  it.each(ROLES)('accepts %s', (role) => {
    expect(isRole(role)).toBe(true);
  });

  it.each(['admin', 'AGENCY_OWNER', '', 'client_admin '])('rejects %j', (value) => {
    expect(isRole(value)).toBe(false);
  });
});

describe('roleGrants', () => {
  const T = true;
  const F = false;
  // The full matrix, written out so any grant change shows up in review.
  // tenant.read, audit.verify, approval.read, approval.decide,
  // brand.read, brand.write, brand.profile.approve, brand.erase, brand.promotion.write,
  // analytics.read, analytics.manage,
  // booking.read, booking.write, booking.manage, booking.customer.read,
  // pipeline.read, pipeline.write, pipeline.approve,
  // content.read, content.draft.read, content.write, content.review, content.approve,
  // content.publish.manage,
  // feedback.read, feedback.write, feedback.approve,
  // growth.read, growth.write, growth.inbox.manage,
  // insight.read, insight.write,
  // media.read, media.write, media.approve, media.kill,
  // web.launch.read, web.launch.manage, web.client_read.read, web.client_read.write,
  // research.read, research.write, research.manage,
  // local_search.read, local_search.write, local_search.approve,
  // member.read, member.manage, budget.read
  type Row = [
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
  ];
  const rows: Record<Role, Row> = {
    agency_owner: [
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
    ],
    strategist: [
      T,
      F,
      T,
      T,
      T,
      T,
      F,
      F,
      T,
      T,
      T,
      T,
      F,
      F,
      F,
      T,
      T,
      T,
      T,
      T,
      T,
      F,
      F,
      F,
      T,
      T,
      F,
      T,
      T,
      F,
      T,
      T,
      T,
      T,
      F,
      F,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      F,
      T,
      F,
      T,
    ],
    creative: [
      T,
      F,
      T,
      T,
      T,
      T,
      T,
      F,
      T,
      T,
      F,
      F,
      F,
      F,
      F,
      T,
      F,
      F,
      T,
      T,
      T,
      T,
      T,
      F,
      T,
      T,
      T,
      T,
      T,
      F,
      T,
      T,
      T,
      F,
      F,
      F,
      T,
      F,
      T,
      T,
      T,
      F,
      F,
      T,
      T,
      T,
      F,
      F,
      F,
    ],
    engineer: [
      T,
      T,
      T,
      F,
      T,
      F,
      F,
      F,
      F,
      T,
      F,
      T,
      F,
      F,
      F,
      F,
      F,
      F,
      T,
      T,
      F,
      F,
      F,
      F,
      T,
      F,
      F,
      T,
      F,
      F,
      T,
      F,
      T,
      F,
      F,
      F,
      T,
      F,
      T,
      F,
      T,
      F,
      F,
      T,
      F,
      F,
      F,
      F,
      T,
    ],
    performance: [
      T,
      F,
      T,
      T,
      T,
      F,
      F,
      F,
      F,
      T,
      T,
      T,
      F,
      F,
      F,
      F,
      F,
      F,
      T,
      T,
      F,
      F,
      F,
      F,
      T,
      F,
      F,
      T,
      T,
      F,
      T,
      F,
      T,
      T,
      T,
      T,
      T,
      F,
      F,
      F,
      T,
      F,
      F,
      T,
      F,
      F,
      F,
      F,
      T,
    ],
    ops: [
      T,
      F,
      T,
      T,
      T,
      F,
      F,
      F,
      F,
      T,
      F,
      T,
      T,
      T,
      T,
      T,
      T,
      F,
      T,
      T,
      F,
      F,
      F,
      F,
      T,
      T,
      F,
      T,
      F,
      F,
      T,
      F,
      T,
      F,
      F,
      F,
      T,
      F,
      F,
      F,
      T,
      F,
      F,
      T,
      T,
      F,
      F,
      F,
      F,
    ],
    client_admin: [
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      F,
      F,
      F,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      T,
      F,
      T,
      T,
      T,
      T,
      T,
      F,
      F,
      F,
      T,
      F,
      F,
      T,
      T,
      T,
      T,
      T,
      F,
    ],
    client_approver: [
      T,
      F,
      T,
      T,
      T,
      F,
      T,
      F,
      T,
      T,
      F,
      T,
      F,
      F,
      F,
      T,
      F,
      T,
      T,
      F,
      F,
      F,
      T,
      F,
      T,
      F,
      T,
      T,
      F,
      F,
      T,
      F,
      T,
      F,
      F,
      F,
      T,
      F,
      F,
      F,
      T,
      F,
      F,
      T,
      F,
      T,
      F,
      F,
      F,
    ],
    client_viewer: [
      T,
      F,
      T,
      F,
      T,
      F,
      F,
      F,
      F,
      T,
      F,
      T,
      F,
      F,
      F,
      T,
      F,
      F,
      T,
      F,
      F,
      F,
      F,
      F,
      T,
      F,
      F,
      T,
      F,
      F,
      T,
      F,
      T,
      F,
      F,
      F,
      T,
      F,
      F,
      F,
      T,
      F,
      F,
      T,
      F,
      F,
      F,
      F,
      F,
    ],
  };

  it('covers every permission in the matrix', () => {
    expect(PERMISSIONS).toHaveLength(49);
  });
  const matrix = Object.fromEntries(
    Object.entries(rows).map(([role, grants]) => [
      role,
      Object.fromEntries(PERMISSIONS.map((permission, index) => [permission, grants[index]])),
    ]),
  ) as Record<Role, Record<Permission, boolean>>;

  const cases = ROLES.flatMap((role) =>
    PERMISSIONS.map((permission) => [role, permission, matrix[role][permission]] as const),
  );

  it.each(cases)('%s → %s = %s', (role, permission, expected) => {
    expect(roleGrants(role, permission)).toBe(expected);
  });
});

describe('grantedPermissions', () => {
  it.each(ROLES)('lists exactly what %s is granted, in catalogue order', (role) => {
    expect(grantedPermissions(role)).toEqual(
      PERMISSIONS.filter((permission) => roleGrants(role, permission)),
    );
  });

  it('gives the client viewer read access only', () => {
    expect(grantedPermissions('client_viewer')).toEqual([
      'tenant.read',
      'approval.read',
      'brand.read',
      'analytics.read',
      'booking.read',
      'pipeline.read',
      'content.read',
      'feedback.read',
      'growth.read',
      'insight.read',
      'media.read',
      'web.launch.read',
      'research.read',
      'local_search.read',
    ]);
  });
});

describe('content review grants (ADR 0055)', () => {
  const holders = (permission: Permission) => ROLES.filter((role) => roleGrants(role, permission));

  it('shows unfinished work to the agency only', () => {
    expect(holders('content.draft.read')).toEqual(
      ROLES.filter((role) => !role.startsWith('client_')),
    );
  });

  it('lets the agency make the work and its Creative Director side pass it on', () => {
    expect(holders('content.write')).toEqual(['agency_owner', 'strategist', 'creative']);
    expect(holders('content.review')).toEqual(['agency_owner', 'creative']);
  });
});

describe('local search grants (ADR 0050)', () => {
  const holders = (permission: Permission) => ROLES.filter((role) => roleGrants(role, permission));

  it('lets every role read listings, de-identified reviews, replies, requests and the GEO view', () => {
    expect(holders('local_search.read')).toEqual([...ROLES]);
  });

  it('lets the people who run the brand’s reputation record, draft, submit and mark done', () => {
    expect(holders('local_search.write')).toEqual([
      'agency_owner',
      'strategist',
      'creative',
      'ops',
      'client_admin',
    ]);
  });

  it('signs public replies and requests off with the people who approve content', () => {
    expect(holders('local_search.approve')).toEqual(holders('content.approve'));
  });
});

/*
 * The Client Portal (ADR 0039) adds no grant; it relies on these. A change here changes what a
 * client sees or may do in the portal, so it has to be a decision, not a side effect.
 */
describe('media engine grants (ADR 0042)', () => {
  const holders = (permission: Permission) => ROLES.filter((role) => roleGrants(role, permission));

  it('lets every role read the performance view, guardrails and proposals', () => {
    expect(holders('media.read')).toEqual([...ROLES]);
  });

  it('lets the media planners and the client admin draft proposals', () => {
    expect(holders('media.write')).toEqual([
      'agency_owner',
      'strategist',
      'performance',
      'client_admin',
    ]);
  });

  it('keeps approving money and setting guardrails to the narrowest set', () => {
    expect(holders('media.approve')).toEqual(['agency_owner', 'performance', 'client_admin']);
  });

  it('lets those who run the ads, and the client, stop them', () => {
    expect(holders('media.kill')).toEqual(['agency_owner', 'performance', 'client_admin']);
  });
});

describe('client portal capabilities', () => {
  const clientRoles = ['client_admin', 'client_approver', 'client_viewer'] as const;
  const holders = (permission: Permission) =>
    clientRoles.filter((role) => roleGrants(role, permission));

  it.each([
    // Home, reports and the CSV downloads.
    ['analytics.read', clientRoles],
    // The bookings list, without personal data.
    ['booking.read', clientRoles],
    // The pipeline headline and the outreach and proposals waiting for approval.
    ['pipeline.read', clientRoles],
    // Content the team has let through (ADR 0055); never the unfinished work, never writing it.
    ['content.read', clientRoles],
    ['content.draft.read', []],
    ['content.review', []],
    ['content.write', []],
    // Deciding: the client signs off what goes out in its name (ACTION_PLAN §4.4).
    ['content.approve', ['client_admin', 'client_approver']],
    // Connecting the brand's own pages and switching auto-posting (ADR 0053).
    ['content.publish.manage', ['client_admin']],
    ['pipeline.approve', ['client_admin', 'client_approver']],
    // Confirming and cancelling bookings: the client's booking desk.
    ['booking.write', ['client_admin']],
    // Acknowledging anomalies stays with whoever runs the account's marketing.
    ['analytics.manage', ['client_admin']],
    // Customers' personal data is never shown in the portal; only the admin could open it.
    ['booking.customer.read', ['client_admin']],
    // The kill switch state and the budget proposals, read-only (ADR 0042).
    ['media.read', clientRoles],
    // The client can always stop its own ads: its admin, on the portal home.
    ['media.kill', ['client_admin']],
    // Budgets are the client's money: only its admin drafts, approves or sets guardrails.
    ['media.write', ['client_admin']],
    ['media.approve', ['client_admin']],
    // The shop keeps its own offers: who approves the work knows which offers still run (ADR 0058).
    ['brand.promotion.write', ['client_admin', 'client_approver']],
  ] as const)('%s is held by %j', (permission, roles) => {
    expect(holders(permission)).toEqual(roles);
  });
});

describe('insight grants (ADR 0035)', () => {
  const holders = (permission: Permission) => ROLES.filter((role) => roleGrants(role, permission));

  it('lets every role read evidence, findings, personas and leads per persona', () => {
    expect(holders('insight.read')).toEqual([...ROLES]);
  });

  it('lets the people who research and author strategy record and propose', () => {
    expect(holders('insight.write')).toEqual(['agency_owner', 'strategist', 'creative']);
  });

  it('has personas confirmed by the profile approvers: the Creative Director side and the client', () => {
    expect(holders('brand.profile.approve')).toEqual([
      'agency_owner',
      'creative',
      'client_admin',
      'client_approver',
    ]);
  });
});

describe('web launch grants (ADR 0044, ADR 0047)', () => {
  const holders = (permission: Permission) => ROLES.filter((role) => roleGrants(role, permission));

  it('lets every role read the launch project and the research it consumes', () => {
    expect(holders('web.launch.read')).toEqual([...ROLES]);
  });

  it('lets the people who run the launch manage it (§8.15.9)', () => {
    expect(holders('web.launch.manage')).toEqual(['agency_owner', 'strategist']);
  });

  it('has no launch-level persona gate any more: personas are confirmed one by one', () => {
    expect((PERMISSIONS as readonly string[]).includes('web.launch.approve_client')).toBe(false);
  });
});

describe('client read grants (ADR 0079)', () => {
  const holders = (permission: Permission) => ROLES.filter((role) => roleGrants(role, permission));

  it('keeps our private read of the client away from every client role', () => {
    expect(holders('web.client_read.read')).toEqual([
      'agency_owner',
      'strategist',
      'creative',
      'engineer',
    ]);
    expect(holders('web.client_read.write')).toEqual(['agency_owner', 'strategist', 'creative']);
  });
});

describe('brand research grants (ADR 0047)', () => {
  const holders = (permission: Permission) => ROLES.filter((role) => roleGrants(role, permission));

  it('lets every role read the research program, its artefacts and the dossier', () => {
    expect(holders('research.read')).toEqual([...ROLES]);
  });

  it('lets the people who research the market record it, submit it and decide its gate', () => {
    expect(holders('research.write')).toEqual(['agency_owner', 'strategist']);
    expect(holders('research.manage')).toEqual(['agency_owner', 'strategist']);
  });

  it('moves research with the same role spread the launch permissions had', () => {
    expect(holders('research.read')).toEqual(holders('web.launch.read'));
    expect(holders('research.write')).toEqual(holders('web.launch.manage'));
  });
});
