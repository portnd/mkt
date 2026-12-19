import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  parseCalendarQuery,
  shiftCalendarDate,
} from '../../../../../../../server/content/calendar-query';
import { load, requireApi } from '../../../../../../../server/request';
import { buttonClass, Card } from '../../../../../../../ui/components';
import { ContentCalendarView } from '../../../../../../../ui/content-view';

export const metadata: Metadata = { title: 'ปฏิทินคอนเทนต์' };

/** Planned posts by week or month in Thai time (ADR 0037). Nothing posts by itself. */
export default async function ContentCalendarPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
  readonly searchParams: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const query = parseCalendarQuery(await searchParams, new Date());
  const content = `/t/${tenantId}/brands/${brandId}/content`;
  const base = `${content}/calendar`;
  const link = (period: 'week' | 'month', date: string) => `${base}?period=${period}&date=${date}`;
  const here = link(query.period, query.date);
  const api = await requireApi(here);
  const calendar = await load(here, () =>
    api.contentCalendar(tenantId, brandId, query.period, query.date),
  );

  return (
    <Card title="ปฏิทินคอนเทนต์ (เวลาไทย)">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav aria-label="มุมมอง" className="flex gap-1">
          {(['week', 'month'] as const).map((period) => (
            <Link
              key={period}
              href={link(period, query.date)}
              aria-current={period === query.period ? 'page' : undefined}
              className={`rounded px-3 py-1 text-sm ${
                period === query.period
                  ? 'bg-ink text-paper'
                  : 'bg-panel text-ink transition-colors hover:bg-ink/25'
              }`}
            >
              {period === 'week' ? 'สัปดาห์' : 'เดือน'}
            </Link>
          ))}
        </nav>
        <Link
          href={link(query.period, shiftCalendarDate(query, -1))}
          className={buttonClass('ghost')}
        >
          ← ก่อนหน้า
        </Link>
        <Link
          href={link(query.period, shiftCalendarDate(query, 1))}
          className={buttonClass('ghost')}
        >
          ถัดไป →
        </Link>
        <Link href={content} className={buttonClass('secondary')}>
          กลับไปงานที่ทำอยู่
        </Link>
      </div>
      <ContentCalendarView calendar={calendar} itemHref={(id) => `${content}/${id}`} />
    </Card>
  );
}
