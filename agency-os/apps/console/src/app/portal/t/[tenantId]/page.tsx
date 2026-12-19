import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { portalBrandPath } from '../../../../server/portal/access';
import { load, requireApi } from '../../../../server/request';
import { EmptyState, ICON, Icon, PageHeader } from '../../../../ui/components';

export const metadata: Metadata = { title: 'พอร์ทัลลูกค้า' };

/** The client's brands: straight to the only one, or a choice. */
export default async function PortalBrandsPage({
  params,
}: {
  readonly params: Promise<{ readonly tenantId: string }>;
}): Promise<ReactNode> {
  const { tenantId } = await params;
  const here = `/portal/t/${tenantId}`;
  const api = await requireApi(here);
  const brands = await load(here, () => api.listBrands(tenantId));
  const [only] = brands;
  if (brands.length === 1 && only !== undefined) redirect(portalBrandPath(tenantId, only.id));

  return (
    <>
      <PageHeader title="แบรนด์ของคุณ" description="เลือกแบรนด์เพื่อดูผลงาน งานที่รออนุมัติ การจอง และรายงาน" />
      {brands.length === 0 ? (
        <EmptyState>ยังไม่มีแบรนด์ ทีมงานกำลังตั้งค่าให้</EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-panel">
          {brands.map((brand) => (
            <li key={brand.id}>
              <Link
                href={portalBrandPath(tenantId, brand.id)}
                className="flex min-h-14 items-center justify-between gap-3 p-4 font-medium transition-colors hover:bg-ink/10"
              >
                {brand.name}
                <Icon path={ICON.next} className="size-6 text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
