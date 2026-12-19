import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  addTimeOffAction,
  removeTimeOffAction,
  saveWeeklyHoursAction,
} from '../../../../../../../booking-actions';
import { load, requireApi } from '../../../../../../../../server/request';
import { Card, EmptyState, CHIP_CLASS, Icon, ICON } from '../../../../../../../../ui/components';
import { formatDateTime } from '../../../../../../../../ui/format';
import { ActionButton } from '../../../../../../../../ui/forms/action-button';
import { TimeOffForm, WeeklyHoursForm } from '../../../../../../../../ui/forms/booking-forms';

export const metadata: Metadata = { title: 'เวลาทำงานของผู้ให้บริการ' };

/** One provider's recurring working hours and absences (Bangkok time). */
export default async function ProviderSchedulePage({
  params,
}: {
  readonly params: Promise<{
    readonly tenantId: string;
    readonly brandId: string;
    readonly providerId: string;
  }>;
}): Promise<ReactNode> {
  const { tenantId, brandId, providerId } = await params;
  const base = `/t/${tenantId}/brands/${brandId}/booking`;
  const here = `${base}/providers/${providerId}`;
  const api = await requireApi(here);
  const [providers, windows, timeOff] = await load(here, () =>
    Promise.all([
      api.listProviders(tenantId, brandId),
      api.getWeeklyHours(tenantId, brandId, providerId),
      api.listTimeOff(tenantId, brandId, providerId),
    ]),
  );
  const provider = providers.find((candidate) => candidate.id === providerId);
  if (provider === undefined) notFound();

  return (
    <div className="space-y-6">
      <p className="text-sm">
        <Link href={`${base}/catalogue`} className={CHIP_CLASS}>
          <Icon path={ICON.back} className="size-4" />
          บริการและผู้ให้บริการ
        </Link>
      </p>
      <h2 className="text-lg font-semibold">{provider.displayName}</h2>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="เวลาทำงานประจำสัปดาห์">
          <p className="mb-3 text-sm text-muted">
            รวมเวลาเดินทางแล้ว ระบบจะเสนอเวลาว่างเฉพาะที่การเดินทาง session และเวลาเก็บของอยู่ในช่วงนี้ทั้งหมด
          </p>
          <WeeklyHoursForm
            action={saveWeeklyHoursAction.bind(null, tenantId, brandId, providerId)}
            windows={windows}
          />
        </Card>
        <Card title="วันหยุดและช่วงที่ไม่ว่าง">
          {timeOff.length === 0 ? (
            <EmptyState>ไม่มีวันหยุดที่กำลังจะถึง</EmptyState>
          ) : (
            <ul className="mb-4 divide-y divide-line">
              {timeOff.map((absence) => (
                <li key={absence.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <span>
                    {formatDateTime(absence.startsAt)} – {formatDateTime(absence.endsAt)}
                  </span>
                  {absence.note === undefined ? null : (
                    <span className="text-muted">{absence.note}</span>
                  )}
                  <ActionButton
                    action={removeTimeOffAction.bind(
                      null,
                      tenantId,
                      brandId,
                      providerId,
                      absence.id,
                    )}
                    label="ลบ"
                    pendingLabel="กำลังลบ…"
                  />
                </li>
              ))}
            </ul>
          )}
          <TimeOffForm action={addTimeOffAction.bind(null, tenantId, brandId, providerId)} />
        </Card>
      </div>
    </div>
  );
}
