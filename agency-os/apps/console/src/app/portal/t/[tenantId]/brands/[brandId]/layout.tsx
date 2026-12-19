import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  portalAccess,
  portalBase,
  portalBrandPath,
  portalNav,
} from '../../../../../../server/portal/access';
import { pendingApprovals, pendingCount } from '../../../../../../server/portal/loaders';
import { load, membershipOf, requireApi } from '../../../../../../server/request';
import { BrandMark, PortalTabs } from '../../../../../../ui/brand-nav';
import { CHIP_CLASS, ICON, Icon } from '../../../../../../ui/components';
import { mediaFolder } from '../../../../../../ui/content-media';
import { brandLight } from '../../../../../../ui/piece-page';
import { BrandLight } from '../../../../../../ui/room-light';

/** One brand in the portal: its name and the sections the user may open. */
export default async function PortalBrandLayout({
  children,
  params,
}: {
  readonly children: ReactNode;
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const here = portalBrandPath(tenantId, brandId);
  const membership = await membershipOf(tenantId);
  const access = portalAccess(membership);
  const api = await requireApi(here);
  const [brand, pending, brands, work] = await load(here, () =>
    Promise.all([
      api.getBrand(tenantId, brandId),
      pendingApprovals(api, tenantId, brandId, access),
      api.listBrands(tenantId),
      access.seeContent ? api.listContent(tenantId, brandId) : [],
    ]),
  );
  const nav = portalNav(tenantId, brandId, access, brand.tools);

  return (
    <>
      <BrandLight light={brandLight(work, mediaFolder(tenantId, brandId))} />
      {/* The header already names a client with one brand of the same name: say it once. */}
      {brands.length < 2 && brand.name === membership.tenantName ? (
        <h1 className="sr-only">{brand.name}</h1>
      ) : (
        <BrandMark name={brand.name}>
          {brands.length < 2 ? null : (
            <Link href={portalBase(tenantId)} className={CHIP_CLASS}>
              <Icon path={ICON.swap} className="size-4" />
              เปลี่ยนแบรนด์
            </Link>
          )}
        </BrandMark>
      )}
      {children}
      <PortalTabs
        items={nav}
        home={here}
        waiting={{ href: `${here}/approvals`, count: pendingCount(pending) }}
      />
    </>
  );
}
