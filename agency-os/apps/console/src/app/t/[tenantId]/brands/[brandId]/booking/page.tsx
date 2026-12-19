import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  cancelBookingAction,
  confirmWithCustomerAction,
  moveBookingAction,
} from '../../../../../booking-actions';
import type { Booking } from '../../../../../../server/api/client';
import { load, requireApi } from '../../../../../../server/request';
import { bookingListView, bookingsByDay } from '../../../../../../server/booking/view';
import { Badge, buttonClass, Card, EmptyState } from '../../../../../../ui/components';
import { formatDay, formatMoney, formatTime } from '../../../../../../ui/format';
import { ActionButton } from '../../../../../../ui/forms/action-button';
import {
  CancelBookingForm,
  ConfirmWithCustomerForm,
} from '../../../../../../ui/forms/booking-forms';
import {
  bookingStatusLabel,
  cancellationReasonLabel,
  channelLabel,
} from '../../../../../../ui/labels';

export const metadata: Metadata = { title: 'การจอง' };

const STATUS_TONE = {
  requested: 'warning',
  confirmed: 'info',
  completed: 'success',
  cancelled: 'neutral',
  no_show: 'danger',
} as const;

/**
 * A brand's bookings for a day or a week (Bangkok time), with what a person does next: confirm a
 * request (adding the customer if chat did not know them), mark a session done or a no-show, or
 * cancel. Customers show as a link only; opening one is audited (ADR 0032 §5).
 */
export default async function BookingsPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
  readonly searchParams: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const shown = bookingListView(await searchParams, new Date());
  const base = `/t/${tenantId}/brands/${brandId}/booking`;
  const here = `${base}?date=${shown.firstDay}&view=${shown.view}`;
  const api = await requireApi(here);
  const [bookings, services, providers, areas] = await load(here, () =>
    Promise.all([
      api.listBookings(tenantId, brandId, shown.range),
      api.listServices(tenantId, brandId),
      api.listProviders(tenantId, brandId),
      api.listAreas(tenantId, brandId),
    ]),
  );
  const name = (list: readonly { id: string; name?: string; displayName?: string }[], id: string) =>
    list.find((item) => item.id === id)?.name ??
    list.find((item) => item.id === id)?.displayName ??
    '-';
  const grouped = bookingsByDay(shown.days, bookings);
  const viewLink = (date: string, view: string) => `${base}?date=${date}&view=${view}`;

  function Actions({ booking }: { readonly booking: Booking }): ReactNode {
    if (booking.status === 'requested') {
      return (
        <div className="space-y-2">
          {booking.customerId === undefined ? (
            <details className="rounded-md border border-line p-2">
              <summary className="cursor-pointer text-sm text-ink">เพิ่มข้อมูลลูกค้าแล้วยืนยัน</summary>
              <div className="mt-2">
                <ConfirmWithCustomerForm
                  action={confirmWithCustomerAction.bind(null, tenantId, brandId, booking.id)}
                  idPrefix={`confirm-${booking.id}`}
                />
              </div>
            </details>
          ) : (
            <ActionButton
              action={moveBookingAction.bind(null, tenantId, brandId, booking.id, 'confirm')}
              label="ยืนยันการจอง"
              pendingLabel="กำลังยืนยัน…"
            />
          )}
          <CancelBookingForm
            action={cancelBookingAction.bind(null, tenantId, brandId, booking.id)}
            idPrefix={`cancel-${booking.id}`}
          />
        </div>
      );
    }
    if (booking.status === 'confirmed') {
      return (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <ActionButton
              action={moveBookingAction.bind(null, tenantId, brandId, booking.id, 'complete')}
              label="ให้บริการแล้ว"
              pendingLabel="กำลังบันทึก…"
            />
            <ActionButton
              action={moveBookingAction.bind(null, tenantId, brandId, booking.id, 'no_show')}
              label="ลูกค้าไม่มา"
              pendingLabel="กำลังบันทึก…"
            />
          </div>
          <CancelBookingForm
            action={cancelBookingAction.bind(null, tenantId, brandId, booking.id)}
            idPrefix={`cancel-${booking.id}`}
          />
        </div>
      );
    }
    return null;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={viewLink(shown.previous, shown.view)} className={buttonClass('secondary')}>
          ← ก่อนหน้า
        </Link>
        <Link href={viewLink(shown.next, shown.view)} className={buttonClass('secondary')}>
          ถัดไป →
        </Link>
        <nav aria-label="มุมมอง" className="flex gap-1">
          {(['day', 'week'] as const).map((view) => (
            <Link
              key={view}
              href={viewLink(shown.firstDay, view)}
              aria-current={view === shown.view ? 'page' : undefined}
              className={`rounded px-3 py-1 text-sm ${
                view === shown.view
                  ? 'bg-ink text-paper'
                  : 'bg-panel text-ink transition-colors hover:bg-ink/25'
              }`}
            >
              {view === 'day' ? 'วัน' : 'สัปดาห์'}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex gap-2">
          <Link href={`${base}/catalogue`} className={buttonClass('secondary')}>
            บริการและผู้ให้บริการ
          </Link>
          <Link href={`${base}/new?date=${shown.firstDay}`} className={buttonClass()}>
            จองใหม่
          </Link>
        </div>
      </div>
      {[...grouped.entries()].map(([day, list]) => (
        <Card key={day} title={formatDay(day)}>
          {list.length === 0 ? (
            <EmptyState>ไม่มีการจองในวันนี้</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {list.map((booking) => (
                <li key={booking.id} className="grid gap-3 py-3 md:grid-cols-[1fr_auto]">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">
                        {formatTime(booking.startsAt)}–{formatTime(booking.endsAt)}
                      </span>
                      <span>{name(services, booking.serviceId)}</span>
                      <Badge tone={STATUS_TONE[booking.status]}>
                        {bookingStatusLabel(booking.status)}
                      </Badge>
                      {booking.cancellation?.late === true ? (
                        <Badge tone="danger">ยกเลิกช้า</Badge>
                      ) : null}
                    </div>
                    <p className="text-sm text-muted">
                      {name(providers, booking.providerId)} · {name(areas, booking.areaId)} ·{' '}
                      {formatMoney(booking.priceMinor, booking.currency)} · จาก{' '}
                      {channelLabel(booking.channel)}
                    </p>
                    <p className="text-xs text-muted">
                      ออกเดินทาง {formatTime(booking.blockedFrom)} · ว่างอีกครั้ง{' '}
                      {formatTime(booking.blockedUntil)}
                    </p>
                    {booking.customerId === undefined ? (
                      <p className="text-xs text-warn">ยังไม่มีข้อมูลลูกค้า</p>
                    ) : (
                      <Link
                        href={`${base}/customers/${booking.customerId}`}
                        className="text-xs text-ink underline"
                      >
                        ดูข้อมูลลูกค้า (บันทึกการเปิดดู)
                      </Link>
                    )}
                    {booking.notes === undefined ? null : (
                      <p className="text-sm text-ink">หมายเหตุ: {booking.notes}</p>
                    )}
                    {booking.cancellation === undefined ? null : (
                      <p className="text-xs text-muted">
                        เหตุผล: {cancellationReasonLabel(booking.cancellation.reason)}
                      </p>
                    )}
                  </div>
                  <Actions booking={booking} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      ))}
    </div>
  );
}
