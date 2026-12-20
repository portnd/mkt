import Link from 'next/link';
import type { ReactNode } from 'react';
import { portalAccess, portalBase } from '../../../../server/portal/access';
import { currentMe, membershipOf } from '../../../../server/request';
import { CHIP_CLASS, ICON, Icon } from '../../../../ui/components';
import { roleLabel } from '../../../../ui/labels';
import { PreviewBanner } from '../../../../ui/portal-view';

/**
 * The Client Portal's shell (ADR 0039): the client's company, sign-out, and for agency staff a
 * banner that they are previewing with their own permissions. Narrow and simple for phones.
 */
export default async function PortalLayout({
  children,
  params,
}: {
  readonly children: ReactNode;
  readonly params: Promise<{ readonly tenantId: string }>;
}): Promise<ReactNode> {
  const { tenantId } = await params;
  const membership = await membershipOf(tenantId);
  const me = await currentMe();
  const access = portalAccess(membership);

  return (
    <div className="min-h-screen">
      {access.preview ? (
        <PreviewBanner role={roleLabel(membership.role)} consoleHref={`/t/${tenantId}`} />
      ) : null}
      <header className="text-sm">
        <div className="flex flex-wrap items-center gap-x-4 px-[clamp(16px,3vw,44px)] pt-1.5">
          <span className="text-base font-semibold break-words">{membership.tenantName}</span>
          <span className="hidden text-xs text-muted sm:inline">
            พอร์ทัลลูกค้า · {roleLabel(membership.role)}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-2 py-1.5">
            <Link href={portalBase(tenantId)} className={CHIP_CLASS}>
              <Icon path={ICON.home} className="size-4" />
              หน้าหลัก
            </Link>
            {membership.permissions.includes('member.read') ? (
              <Link href={`${portalBase(tenantId)}/members`} className={CHIP_CLASS}>
                <Icon path={ICON.people} className="size-4" />
                ทีม
              </Link>
            ) : null}
            {me.memberships.length > 1 ? (
              <Link href="/" className={CHIP_CLASS}>
                <Icon path={ICON.swap} className="size-4" />
                เปลี่ยนบัญชี
              </Link>
            ) : null}
            <form action="/auth/logout" method="post">
              <button type="submit" className={`${CHIP_CLASS} cursor-pointer`}>
                <Icon path={ICON.signOut} className="size-4" />
                ออกจากระบบ
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] px-[clamp(16px,3vw,44px)] pb-32">{children}</main>
    </div>
  );
}
