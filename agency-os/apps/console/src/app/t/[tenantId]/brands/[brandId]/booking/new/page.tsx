import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { createBookingAction } from '../../../../../../booking-actions';
import { load, requireApi } from '../../../../../../../server/request';
import { newBookingQuery } from '../../../../../../../server/booking/view';
import {
  Button,
  Card,
  EmptyState,
  Field,
  INPUT_CLASS,
  CHIP_CLASS,
  Icon,
  ICON,
} from '../../../../../../../ui/components';
import { formatDay } from '../../../../../../../ui/format';
import { NewBookingForm } from '../../../../../../../ui/forms/booking-forms';

export const metadata: Metadata = { title: 'จองใหม่' };

/**
 * A new booking: pick the service, area and day (a plain GET form), then one of the free slots the
 * API computes for that day, and the customer.
 */
export default async function NewBookingPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
  readonly searchParams: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const query = newBookingQuery(await searchParams, new Date());
  const base = `/t/${tenantId}/brands/${brandId}/booking`;
  const here = `${base}/new`;
  const api = await requireApi(here);
  const [services, areas, providers] = await load(here, () =>
    Promise.all([
      api.listServices(tenantId, brandId),
      api.listAreas(tenantId, brandId),
      api.listProviders(tenantId, brandId),
    ]),
  );
  const activeServices = services.filter((service) => service.active);
  const activeAreas = areas.filter((area) => area.active);
  const chosen =
    query.serviceId !== undefined && query.areaId !== undefined
      ? { serviceId: query.serviceId, areaId: query.areaId }
      : undefined;
  const slots =
    chosen === undefined
      ? undefined
      : await load(here, () =>
          api.findAvailability(tenantId, brandId, { ...chosen, from: query.date, to: query.date }),
        );
  const providerNames = Object.fromEntries(
    providers.map((provider) => [provider.id, provider.displayName]),
  );

  return (
    <div className="space-y-6">
      <p className="text-sm">
        <Link href={base} className={CHIP_CLASS}>
          <Icon path={ICON.back} className="size-4" />
          กลับไปรายการจอง
        </Link>
      </p>
      <Card title="1. เลือกบริการ พื้นที่ และวัน">
        {activeServices.length === 0 || activeAreas.length === 0 ? (
          <EmptyState>
            ต้องมีบริการและพื้นที่ที่เปิดรับจองก่อน{' '}
            <Link href={`${base}/catalogue`} className="underline">
              ไปตั้งค่า
            </Link>
          </EmptyState>
        ) : (
          <form method="get" className="grid items-end gap-3 sm:grid-cols-4">
            <Field id="pick-service" label="บริการ" error={undefined}>
              <select
                id="pick-service"
                name="serviceId"
                defaultValue={query.serviceId ?? activeServices[0]?.id}
                className={INPUT_CLASS}
              >
                {activeServices.map((service) => (
                  <option key={service.id} value={service.id}>
                    {service.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="pick-area" label="พื้นที่" error={undefined}>
              <select
                id="pick-area"
                name="areaId"
                defaultValue={query.areaId ?? activeAreas[0]?.id}
                className={INPUT_CLASS}
              >
                {activeAreas.map((area) => (
                  <option key={area.id} value={area.id}>
                    {area.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="pick-date" label="วันที่" error={undefined}>
              <input
                id="pick-date"
                name="date"
                type="date"
                defaultValue={query.date}
                className={INPUT_CLASS}
              />
            </Field>
            <Button type="submit" variant="secondary">
              ดูเวลาว่าง
            </Button>
          </form>
        )}
      </Card>
      {chosen === undefined || slots === undefined ? null : (
        <Card title={`2. เลือกเวลา ${formatDay(query.date)}`}>
          {slots.length === 0 ? (
            <EmptyState>ไม่มีเวลาว่างในวันนี้ ลองวันอื่น</EmptyState>
          ) : (
            <NewBookingForm
              action={createBookingAction.bind(null, tenantId, brandId)}
              serviceId={chosen.serviceId}
              areaId={chosen.areaId}
              slots={slots}
              providerNames={providerNames}
            />
          )}
        </Card>
      )}
    </div>
  );
}
