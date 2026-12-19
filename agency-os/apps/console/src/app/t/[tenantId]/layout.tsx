import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { isClientRole, portalBase } from '../../../server/portal/access';
import { load, requireApi } from '../../../server/request';
import { BAR_LINK } from '../../../ui/components';
import { roleLabel } from '../../../ui/labels';

/**
 * Shell for one tenant: who is signed in, the tenant's sections, and sign-out. A client role is
 * sent to the Client Portal (ADR 0039): the console is the agency's workspace. The API still
 * authorizes every call; this only keeps each audience in the area built for it.
 */
export default async function TenantLayout({
  children,
  params,
}: {
  readonly children: ReactNode;
  readonly params: Promise<{ readonly tenantId: string }>;
}): Promise<ReactNode> {
  const { tenantId } = await params;
  const here = `/t/${tenantId}`;
  const api = await requireApi(here);
  const me = await load(here, () => api.me());
  const membership = me.memberships.find((item) => item.tenantId === tenantId);
  if (membership === undefined) notFound();
  if (isClientRole(membership.role)) redirect(portalBase(tenantId));

  return (
    <div className="min-h-screen">
      <header className="text-sm print:hidden">
        <div className="flex flex-wrap items-center gap-x-6 px-[clamp(16px,3vw,44px)] pt-1.5">
          <Link href={here} className="py-2 text-base font-semibold">
            Agency OS
          </Link>
          <nav
            aria-label="เมนูหลัก"
            className="order-last flex w-full gap-5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] sm:order-none sm:w-auto max-sm:in-[body:has(.dock)]:hidden "
          >
            <Link href={here} className={BAR_LINK}>
              แบรนด์
            </Link>
            <Link href={`${here}/approvals`} className={BAR_LINK}>
              คิวอนุมัติ
            </Link>
            <Link href={portalBase(tenantId)} className={BAR_LINK}>
              มุมมองลูกค้า
            </Link>
            {membership.permissions.includes('member.read') ? (
              <Link href={`${here}/members`} className={BAR_LINK}>
                สมาชิก
              </Link>
            ) : null}
            {me.platformOperator ? (
              <Link href="/admin" className={BAR_LINK}>
                ผู้ดูแลแพลตฟอร์ม
              </Link>
            ) : null}
          </nav>
          <div className="ml-auto flex items-center gap-4">
            <span className="hidden text-muted lg:inline">
              {membership.tenantName} · {roleLabel(membership.role)}
            </span>
            {me.memberships.length > 1 ? (
              <Link href="/" className={BAR_LINK}>
                เปลี่ยนลูกค้า
              </Link>
            ) : null}
            <form action="/auth/logout" method="post">
              <button type="submit" className={BAR_LINK}>
                ออกจากระบบ
              </button>
            </form>
          </div>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}
