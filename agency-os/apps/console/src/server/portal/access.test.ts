import { describe, expect, it } from 'vitest';
import type { Membership, Permission } from '../api/client';
import {
  homeRedirect,
  isClientRole,
  portalAccess,
  portalBrandPath,
  portalNav,
  tenantHome,
} from './access';

const TENANT = '01938f3e-0000-7000-8000-000000000001';
const OTHER = '01938f3e-0000-7000-8000-000000000009';
const BRAND = '01938f3e-0000-7000-8000-000000000002';

// What GET /v1/me reports for each client role today (apps/api permissions.ts).
const VIEWER: Permission[] = [
  'tenant.read',
  'approval.read',
  'brand.read',
  'analytics.read',
  'booking.read',
  'pipeline.read',
  'content.read',
  'local_search.read',
];
const APPROVER: Permission[] = [
  ...VIEWER,
  'approval.decide',
  'pipeline.approve',
  'content.approve',
];
const ADMIN: Permission[] = [...APPROVER, 'booking.write', 'booking.manage', 'analytics.manage'];

function membership(role: Membership['role'], permissions: Permission[], tenantId = TENANT) {
  return { tenantId, tenantName: 'Sound Healing', role, permissions } satisfies Membership;
}

describe('isClientRole', () => {
  it.each(['client_admin', 'client_approver', 'client_viewer'])('%s is a client role', (role) => {
    expect(isClientRole(role)).toBe(true);
  });

  it.each(['agency_owner', 'strategist', 'ops', 'creative', '', 'client'])('%j is not', (role) => {
    expect(isClientRole(role)).toBe(false);
  });
});

describe('where users land', () => {
  it('sends a client to the portal and agency staff to the console', () => {
    expect(tenantHome(membership('client_viewer', VIEWER))).toBe(`/portal/t/${TENANT}`);
    expect(tenantHome(membership('strategist', []))).toBe(`/t/${TENANT}`);
  });

  it('goes straight to the only tenant', () => {
    expect(homeRedirect([membership('client_approver', APPROVER)])).toBe(`/portal/t/${TENANT}`);
    expect(homeRedirect([membership('agency_owner', [])])).toBe(`/t/${TENANT}`);
  });

  it('lets a user with several tenants, or none, choose on the home page', () => {
    expect(
      homeRedirect([
        membership('client_viewer', VIEWER),
        membership('client_viewer', VIEWER, OTHER),
      ]),
    ).toBeUndefined();
    expect(homeRedirect([])).toBeUndefined();
  });

  it('builds brand paths under the portal', () => {
    expect(portalBrandPath(TENANT, BRAND, '/reports')).toBe(
      `/portal/t/${TENANT}/brands/${BRAND}/reports`,
    );
  });
});

describe('portalAccess', () => {
  it('lets a client viewer read everything and decide nothing', () => {
    expect(portalAccess(membership('client_viewer', VIEWER))).toEqual({
      preview: false,
      seeReports: true,
      seeProfile: true,
      seeBookings: true,
      manageBookings: false,
      seePipeline: true,
      seeContent: true,
      approveContent: false,
      approvePipeline: false,
      seeApprovals: true,
      seeMedia: false,
      stopAds: false,
      seePromotions: true,
      editPromotions: false,
    });
  });

  it('shows the Google profile figures to whoever holds local_search.read, and no one else', () => {
    expect(portalAccess(membership('client_viewer', VIEWER)).seeProfile).toBe(true);
    expect(portalAccess(membership('client_viewer', ['analytics.read'])).seeProfile).toBe(false);
    expect(portalAccess(membership('client_viewer', ['local_search.read'])).seeProfile).toBe(true);
  });

  it('lets whoever holds brand.promotion.write keep the offers, never without the read (ADR 0058)', () => {
    expect(
      portalAccess(membership('client_approver', [...APPROVER, 'brand.promotion.write'])),
    ).toMatchObject({ seePromotions: true, editPromotions: true });
    expect(portalAccess(membership('client_admin', ['brand.promotion.write']))).toMatchObject({
      seePromotions: false,
      editPromotions: false,
    });
  });

  it('offers the ads kill switch only with media.kill and the read that shows its state', () => {
    expect(
      portalAccess(membership('client_admin', [...ADMIN, 'media.read', 'media.kill'])),
    ).toMatchObject({
      seeMedia: true,
      stopAds: true,
    });
    expect(portalAccess(membership('client_viewer', [...VIEWER, 'media.read']))).toMatchObject({
      seeMedia: true,
      stopAds: false,
    });
    expect(portalAccess(membership('client_admin', ['media.kill'])).stopAds).toBe(false);
  });

  it('lets a client approver decide content and pipeline items but not bookings', () => {
    const access = portalAccess(membership('client_approver', APPROVER));
    expect(access.approveContent).toBe(true);
    expect(access.approvePipeline).toBe(true);
    expect(access.manageBookings).toBe(false);
  });

  it('lets the client admin confirm and cancel bookings', () => {
    expect(portalAccess(membership('client_admin', ADMIN)).manageBookings).toBe(true);
  });

  it('marks agency staff as previewing and follows their own permissions', () => {
    const access = portalAccess(
      membership('creative', ['tenant.read', 'analytics.read', 'content.read', 'content.approve']),
    );
    expect(access.preview).toBe(true);
    expect(access.approveContent).toBe(true);
    expect(access.seeBookings).toBe(false);
    expect(access.seePipeline).toBe(false);
    expect(access.approvePipeline).toBe(false);
  });

  it('never offers a decision without the read that shows the item', () => {
    const access = portalAccess(
      membership('client_admin', ['content.approve', 'pipeline.approve']),
    );
    expect(access.approveContent).toBe(false);
    expect(access.approvePipeline).toBe(false);
    expect(access.seeApprovals).toBe(false);
  });

  it('denies everything for a membership without permissions', () => {
    const access = portalAccess(membership('client_viewer', []));
    expect(Object.entries(access).filter(([, allowed]) => allowed === true)).toEqual([]);
  });
});

describe('portalNav', () => {
  const base = `/portal/t/${TENANT}/brands/${BRAND}`;

  it('shows every section to a client viewer', () => {
    expect(
      portalNav(TENANT, BRAND, portalAccess(membership('client_viewer', VIEWER)), ['booking']),
    ).toEqual([
      { href: base, label: 'ภาพรวม' },
      { href: `${base}/approvals`, label: 'รออนุมัติ' },
      { href: `${base}/approved`, label: 'อนุมัติแล้ว' },
      { href: `${base}/promotions`, label: 'โปรโมชั่น' },
      { href: `${base}/bookings`, label: 'การจอง' },
      { href: `${base}/reports`, label: 'รายงาน' },
    ]);
  });

  it('hides the sections a role cannot read', () => {
    const access = portalAccess(membership('engineer', ['analytics.read']));
    expect(portalNav(TENANT, BRAND, access, []).map((item) => item.label)).toEqual([
      'ภาพรวม',
      'รายงาน',
    ]);
  });

  it('leaves bookings out when the brand does not take them here (ADR 0056)', () => {
    const access = portalAccess(membership('client_viewer', VIEWER));
    expect(portalNav(TENANT, BRAND, access, []).map((item) => item.label)).toEqual([
      'ภาพรวม',
      'รออนุมัติ',
      'อนุมัติแล้ว',
      'โปรโมชั่น',
      'รายงาน',
    ]);
  });
});
