import Link from 'next/link';
import type { ReactNode } from 'react';
import { brandMenus } from '../../../../../server/brand/navigation';
import { portalBrandPath } from '../../../../../server/portal/access';
import { load, membershipOf, requireApi } from '../../../../../server/request';
import { BrandMark, BrandMenu, BrandPages } from '../../../../../ui/brand-nav';
import { CHIP_CLASS, Icon, ICON } from '../../../../../ui/components';
import { mediaFolder } from '../../../../../ui/content-media';
import { brandLight } from '../../../../../ui/piece-page';
import { BrandLight } from '../../../../../ui/room-light';

/** One brand (ADR 0056): its six menus and the tools it uses, with the open menu's pages. */
export default async function BrandLayout({
  children,
  params,
}: {
  readonly children: ReactNode;
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const base = `/t/${tenantId}/brands/${brandId}`;
  const [api, { permissions }] = await Promise.all([requireApi(base), membershipOf(tenantId)]);
  const [brand, waiting, work] = await load(base, () =>
    Promise.all([
      api.getBrand(tenantId, brandId),
      permissions.includes('content.draft.read')
        ? api.listContent(tenantId, brandId, 'in_review')
        : [],
      permissions.includes('content.read') ? api.listContent(tenantId, brandId) : [],
    ]),
  );
  const menus = brandMenus(base, brand.tools, permissions);
  return (
    <div className="mx-auto w-full max-w-[1500px] px-[clamp(16px,3vw,44px)] pb-32 print:p-0">
      <BrandLight light={brandLight(work, mediaFolder(tenantId, brandId))} />
      <div className="mb-1.5 print:hidden">
        <BrandMark name={brand.name}>
          <Link href={portalBrandPath(tenantId, brandId)} className={CHIP_CLASS}>
            <Icon path={ICON.people} className="size-4" />
            ดูแบบที่ลูกค้าเห็น
          </Link>
        </BrandMark>
      </div>
      <BrandPages menus={menus} />
      {children}
      <BrandMenu menus={menus} waiting={waiting.length} />
    </div>
  );
}
