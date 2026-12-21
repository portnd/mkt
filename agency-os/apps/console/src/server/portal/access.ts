import type { Brand, Membership, Permission } from '../api/client';

/**
 * Who sees what in the Client Portal (ADR 0039). The API decides every call; these rules only
 * keep a page from offering what the API would refuse, from the permissions it reports for the
 * membership (GET /v1/me), never from a copy of its role table.
 */

export const CLIENT_ROLES = ['client_admin', 'client_approver', 'client_viewer'] as const;

export function isClientRole(role: string): boolean {
  return (CLIENT_ROLES as readonly string[]).includes(role);
}

/** Where a membership's own area starts: the portal for the client, the console for the agency. */
export function tenantHome(membership: Pick<Membership, 'tenantId' | 'role'>): string {
  return isClientRole(membership.role)
    ? `/portal/t/${membership.tenantId}`
    : `/t/${membership.tenantId}`;
}

/**
 * Where `/` sends a user: straight to their area when they belong to one tenant; undefined when
 * they must choose (several tenants) or have none.
 */
export function homeRedirect(memberships: readonly Membership[]): string | undefined {
  const [only] = memberships;
  return memberships.length === 1 && only !== undefined ? tenantHome(only) : undefined;
}

export function portalBase(tenantId: string): string {
  return `/portal/t/${tenantId}`;
}

export function portalBrandPath(tenantId: string, brandId: string, rest = ''): string {
  return `${portalBase(tenantId)}/brands/${brandId}${rest}`;
}

export interface PortalAccess {
  /** An agency member looking at the portal as their own role, not a client. */
  readonly preview: boolean;
  readonly seeReports: boolean;
  /** The brand's Google profile figures in the reports (local_search.read, every role has it). */
  readonly seeProfile: boolean;
  readonly seeBookings: boolean;
  readonly manageBookings: boolean;
  readonly seePipeline: boolean;
  readonly seeContent: boolean;
  readonly approveContent: boolean;
  readonly approvePipeline: boolean;
  /** Anything to show on the approvals page (decided or read-only). */
  readonly seeApprovals: boolean;
  /** The ads kill switch's state (ADR 0042): shown on the home page when stopped. */
  readonly seeMedia: boolean;
  /** Stop or resume the ads kill switch from the home page (media.kill). */
  readonly stopAds: boolean;
  /** The brand's offers and what each is today (ADR 0058). */
  readonly seePromotions: boolean;
  /** Add offers and switch them on and off (brand.promotion.write). */
  readonly editPromotions: boolean;
}

export function portalAccess(membership: Pick<Membership, 'role' | 'permissions'>): PortalAccess {
  const has = (permission: Permission) => membership.permissions.includes(permission);
  return {
    preview: !isClientRole(membership.role),
    seeReports: has('analytics.read'),
    seeProfile: has('local_search.read'),
    seeBookings: has('booking.read'),
    manageBookings: has('booking.read') && has('booking.write'),
    seePipeline: has('pipeline.read'),
    seeContent: has('content.read'),
    approveContent: has('content.read') && has('content.approve'),
    approvePipeline: has('pipeline.read') && has('pipeline.approve'),
    seeApprovals: has('content.read') || has('pipeline.read'),
    seeMedia: has('media.read'),
    stopAds: has('media.read') && has('media.kill'),
    seePromotions: has('brand.read'),
    editPromotions: has('brand.read') && has('brand.promotion.write'),
  };
}

export interface NavItem {
  readonly href: string;
  readonly label: string;
}

/** The brand's sections the user may open, in the order a client reads them (ADR 0056). */
export function portalNav(
  tenantId: string,
  brandId: string,
  access: PortalAccess,
  tools: Brand['tools'],
): NavItem[] {
  const base = portalBrandPath(tenantId, brandId);
  return [
    { href: base, label: 'ภาพรวม', show: true },
    { href: `${base}/approvals`, label: 'รออนุมัติ', show: access.seeApprovals },
    { href: `${base}/approved`, label: 'อนุมัติแล้ว', show: access.seeContent },
    { href: `${base}/promotions`, label: 'โปรโมชั่น', show: access.seePromotions },
    {
      href: `${base}/bookings`,
      label: 'การจอง',
      show: access.seeBookings && tools.includes('booking'),
    },
    { href: `${base}/reports`, label: 'รายงาน', show: access.seeReports },
  ]
    .filter((item) => item.show)
    .map(({ href, label }) => ({ href, label }));
}
