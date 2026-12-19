import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { REPORT_PERIODS, parseReportPeriod } from '../../../../../../server/seo/period';
import { load, requireApi } from '../../../../../../server/request';
import { buttonClass, Card, EmptyState } from '../../../../../../ui/components';
import { PageTwoTable } from '../../../../../../ui/page-two-table';

export const metadata: Metadata = { title: 'โอกาส SEO' };

/**
 * Search terms on Google's second page (Sprint 7 item 5): small on-page work often moves them to
 * page one, where nearly all clicks are. A ready list to hand the client, also as CSV.
 */
export default async function SeoOpportunitiesPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
  readonly searchParams: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const days = parseReportPeriod((await searchParams)['days']);
  const base = `/t/${tenantId}/brands/${brandId}/seo`;
  const here = `${base}?days=${String(days)}`;
  const api = await requireApi(here);
  const report = await load(here, () => api.pageTwoKeywords(tenantId, brandId, days));
  const totalGain = report.items.reduce((sum, item) => sum + item.potentialClicks, 0);

  return (
    <Card title="คำค้นที่อยู่หน้า 2 ของ Google">
      <p className="mb-4 text-sm text-muted">
        คำค้นที่เว็บติดอันดับเฉลี่ย 11–20 จาก Search Console ปรับหน้าเว็บเล็กน้อย (ชื่อหน้า หัวข้อ ลิงก์ภายใน
        หรือคำตอบที่ตรงขึ้น) มักดันขึ้นหน้าแรกได้ ตัวเลข &ldquo;คลิกที่อาจได้เพิ่ม&rdquo; คือคลิกในช่วงนี้ที่น่าจะได้ ถ้าขึ้นอันดับ{' '}
        {report.targetPosition} ใช้จัดลำดับงาน ไม่ใช่คำสัญญา
      </p>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav aria-label="ช่วงเวลา" className="flex gap-1">
          {REPORT_PERIODS.map((period) => (
            <Link
              key={period}
              href={`${base}?days=${String(period)}`}
              aria-current={period === days ? 'page' : undefined}
              className={`rounded px-3 py-1 text-sm ${
                period === days
                  ? 'bg-ink text-paper'
                  : 'bg-panel text-ink transition-colors hover:bg-ink/25'
              }`}
            >
              {period} วัน
            </Link>
          ))}
        </nav>
        {report.items.length === 0 ? null : (
          <a
            href={`${base}/export?days=${String(days)}`}
            download
            className={`${buttonClass('secondary')} ml-auto`}
          >
            ดาวน์โหลด CSV
          </a>
        )}
      </div>
      {report.window === undefined ? (
        <EmptyState>ยังไม่มีข้อมูล Search Console ของแบรนด์นี้ เชื่อมได้ที่หน้าเชื่อมข้อมูล</EmptyState>
      ) : report.items.length === 0 ? (
        <EmptyState>
          ช่วง {report.window.start} ถึง {report.window.end} ยังไม่มีคำค้นที่อยู่หน้า 2 ที่มีการแสดงผลพอจะทำต่อ
        </EmptyState>
      ) : (
        <>
          <p className="mb-3 text-sm text-ink">
            ข้อมูล {report.window.start} ถึง {report.window.end} · {report.items.length} คำค้น ·
            คลิกที่อาจได้เพิ่มรวม <strong>+{totalGain.toLocaleString('th-TH')}</strong>
          </p>
          <PageTwoTable items={report.items} targetPosition={report.targetPosition} />
        </>
      )}
    </Card>
  );
}
