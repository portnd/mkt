import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { createBrandAction } from '../../actions';
import { load, requireApi } from '../../../server/request';
import { BusinessModelBadge } from '../../../ui/business-model-view';
import { Card, EmptyState, PageFrame, PageHeader } from '../../../ui/components';
import { formatDateTime } from '../../../ui/format';
import { CreateBrandForm } from '../../../ui/forms/create-brand-form';

export const metadata: Metadata = { title: 'แบรนด์' };

export default async function BrandsPage({
  params,
}: {
  readonly params: Promise<{ readonly tenantId: string }>;
}): Promise<ReactNode> {
  const { tenantId } = await params;
  const here = `/t/${tenantId}`;
  const api = await requireApi(here);
  const brands = await load(here, () => api.listBrands(tenantId));

  return (
    <PageFrame>
      <PageHeader title="แบรนด์" description="เลือกแบรนด์ที่จะทำงานด้วย" />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="แบรนด์ทั้งหมด">
            {brands.length === 0 ? (
              <EmptyState>ยังไม่มีแบรนด์ เริ่มจากสร้างแบรนด์แรกทางขวา</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {brands.map((brand) => (
                  <li key={brand.id}>
                    <Link
                      href={`${here}/brands/${brand.id}`}
                      className="-mx-3 flex items-center justify-between rounded-xl px-3 py-3 transition-colors hover:bg-ink/10"
                    >
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{brand.name}</span>
                        <BusinessModelBadge brand={brand} />
                      </span>
                      <span className="text-xs text-muted">
                        สร้างเมื่อ {formatDateTime(brand.createdAt)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <Card title="สร้างแบรนด์ใหม่">
          <CreateBrandForm action={createBrandAction.bind(null, tenantId)} />
        </Card>
      </div>
    </PageFrame>
  );
}
