import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  saveAreaAction,
  saveBookingSettingsAction,
  saveProviderAction,
  saveServiceAction,
} from '../../../../../../booking-actions';
import { load, requireApi } from '../../../../../../../server/request';
import {
  Badge,
  Card,
  EmptyState,
  CHIP_CLASS,
  Icon,
  ICON,
} from '../../../../../../../ui/components';
import { formatMoney } from '../../../../../../../ui/format';
import {
  AreaForm,
  BookingSettingsForm,
  ProviderForm,
  ServiceForm,
} from '../../../../../../../ui/forms/booking-forms';
import { audienceLabel } from '../../../../../../../ui/labels';

export const metadata: Metadata = { title: 'บริการและผู้ให้บริการ' };

function Inactive({ active }: { readonly active: boolean }): ReactNode {
  return active ? null : <Badge>ปิดรับจอง</Badge>;
}

/** What a brand sells by the session, who delivers it, where, and its cancellation policy. */
export default async function BookingCataloguePage({
  params,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const base = `/t/${tenantId}/brands/${brandId}/booking`;
  const here = `${base}/catalogue`;
  const api = await requireApi(here);
  const [services, providers, areas, settings] = await load(here, () =>
    Promise.all([
      api.listServices(tenantId, brandId),
      api.listProviders(tenantId, brandId),
      api.listAreas(tenantId, brandId),
      api.getBookingSettings(tenantId, brandId),
    ]),
  );

  return (
    <div className="space-y-6">
      <p className="text-sm">
        <Link href={base} className={CHIP_CLASS}>
          <Icon path={ICON.back} className="size-4" />
          กลับไปรายการจอง
        </Link>
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="บริการ">
          {services.length === 0 ? (
            <EmptyState>ยังไม่มีบริการ</EmptyState>
          ) : (
            <ul className="mb-4 divide-y divide-line">
              {services.map((service) => (
                <li key={service.id} className="py-2">
                  <details>
                    <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">{service.name}</span>
                      <span className="text-muted">
                        {service.durationMinutes} นาที ·{' '}
                        {formatMoney(service.priceMinor, service.currency)} ·{' '}
                        {audienceLabel(service.audience)}
                      </span>
                      <Inactive active={service.active} />
                    </summary>
                    <div className="mt-3">
                      <ServiceForm
                        action={saveServiceAction.bind(null, tenantId, brandId, service.id)}
                        service={service}
                        idPrefix={`service-${service.id}`}
                        submitLabel="บันทึกบริการ"
                      />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
          <h3 className="mb-2 text-sm font-semibold">เพิ่มบริการ</h3>
          <ServiceForm
            action={saveServiceAction.bind(null, tenantId, brandId, undefined)}
            idPrefix="new-service"
            submitLabel="เพิ่มบริการ"
          />
        </Card>
        <Card title="ผู้ให้บริการ">
          {providers.length === 0 ? (
            <EmptyState>ยังไม่มีผู้ให้บริการ</EmptyState>
          ) : (
            <ul className="mb-4 divide-y divide-line">
              {providers.map((provider) => (
                <li key={provider.id} className="py-2">
                  <details>
                    <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">{provider.displayName}</span>
                      <span className="text-muted">{provider.serviceIds.length} บริการ</span>
                      <Inactive active={provider.active} />
                    </summary>
                    <div className="mt-3 space-y-3">
                      <Link
                        href={`${base}/providers/${provider.id}`}
                        className="text-sm text-ink underline"
                      >
                        เวลาทำงานและวันหยุด
                      </Link>
                      <ProviderForm
                        action={saveProviderAction.bind(null, tenantId, brandId, provider.id)}
                        provider={provider}
                        services={services}
                        idPrefix={`provider-${provider.id}`}
                        submitLabel="บันทึกผู้ให้บริการ"
                      />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
          <h3 className="mb-2 text-sm font-semibold">เพิ่มผู้ให้บริการ</h3>
          <ProviderForm
            action={saveProviderAction.bind(null, tenantId, brandId, undefined)}
            services={services}
            idPrefix="new-provider"
            submitLabel="เพิ่มผู้ให้บริการ"
          />
        </Card>
        <Card title="พื้นที่ให้บริการ">
          {areas.length === 0 ? (
            <EmptyState>ยังไม่มีพื้นที่</EmptyState>
          ) : (
            <ul className="mb-4 divide-y divide-line">
              {areas.map((area) => (
                <li key={area.id} className="py-2">
                  <details>
                    <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">{area.name}</span>
                      <span className="text-muted">เดินทาง {area.travelMinutes} นาที</span>
                      <Inactive active={area.active} />
                    </summary>
                    <div className="mt-3">
                      <AreaForm
                        action={saveAreaAction.bind(null, tenantId, brandId, area.id)}
                        area={area}
                        idPrefix={`area-${area.id}`}
                        submitLabel="บันทึกพื้นที่"
                      />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
          <h3 className="mb-2 text-sm font-semibold">เพิ่มพื้นที่</h3>
          <AreaForm
            action={saveAreaAction.bind(null, tenantId, brandId, undefined)}
            idPrefix="new-area"
            submitLabel="เพิ่มพื้นที่"
          />
        </Card>
        <Card title="นโยบายการยกเลิก">
          <BookingSettingsForm
            action={saveBookingSettingsAction.bind(null, tenantId, brandId)}
            settings={settings}
          />
        </Card>
      </div>
    </div>
  );
}
