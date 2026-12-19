import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { acknowledgeAnomalyAction } from '../../../../../actions';
import { recentWindow } from '../../../../../../server/content/calendar-query';
import { load, membershipOf, requireApi } from '../../../../../../server/request';
import {
  nextWeekStart,
  reportsHref,
  reportsView,
  type AnomalyFilter,
} from '../../../../../../server/reports/view';
import { AnomalyList } from '../../../../../../ui/anomaly-list';
import { buttonClass, Card, EmptyState } from '../../../../../../ui/components';
import { ContentSummaryTable } from '../../../../../../ui/content-view';
import { formatDate } from '../../../../../../ui/format';
import {
  CampaignMoversTable,
  ChannelMoversTable,
  FreshnessList,
  WeeklyMetricsTable,
} from '../../../../../../ui/weekly-report';

export const metadata: Metadata = { title: 'รายงาน' };

const FILTERS: readonly { readonly value: AnomalyFilter; readonly label: string }[] = [
  { value: 'open', label: 'รอรับทราบ' },
  { value: 'all', label: 'ทั้งหมด' },
];

/**
 * The brand's weekly summary and anomalies (ADR 0034 §6): week navigation, an incomplete-week
 * warning, freshness, the metric and mover tables, and the anomaly list with "รับทราบ". Every
 * figure is the API's own; the page formats and computes none.
 */
export default async function ReportsPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
  readonly searchParams: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const now = new Date();
  const shown = reportsView(await searchParams, now);
  const base = `/t/${tenantId}/brands/${brandId}/reports`;
  const here =
    shown.weekStart !== undefined
      ? reportsHref(base, shown.weekStart, shown.anomalies)
      : shown.anomalies === 'all'
        ? `${base}?anomalies=all`
        : base;
  const [api, { permissions }] = await Promise.all([requireApi(here), membershipOf(tenantId)]);
  const window = recentWindow(now, 90);
  const [summary, anomalies, content] = await load(here, () =>
    Promise.all([
      api.weeklySummary(tenantId, brandId, shown.weekStart),
      api.listAnomalies(tenantId, brandId, shown.anomalies === 'open' ? 'open' : undefined),
      permissions.includes('content.read')
        ? api.contentSummary(tenantId, brandId, window.from, window.to)
        : undefined,
    ]),
  );
  const next = nextWeekStart(summary.week.start, now);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={reportsHref(base, summary.previousWeek.start, shown.anomalies)}
          className={buttonClass('secondary')}
        >
          ← สัปดาห์ก่อน
        </Link>
        {next === undefined ? null : (
          <Link
            href={reportsHref(base, next, shown.anomalies)}
            className={buttonClass('secondary')}
          >
            สัปดาห์ถัดไป →
          </Link>
        )}
        <span className="text-sm text-ink">
          {formatDate(summary.week.start)} – {formatDate(summary.week.end)}
        </span>
      </div>

      <Card title="สรุปรายสัปดาห์">
        <div className="space-y-4">
          {summary.complete ? null : (
            <p className="rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
              ข้อมูลสัปดาห์นี้ยังไม่ครบ บางแหล่งยังดึงข้อมูลไม่ถึงวันสุดท้ายของสัปดาห์ ตัวเลขอาจเปลี่ยนเมื่อซิงก์ครบ
            </p>
          )}
          {summary.freshness.length === 0 ? null : <FreshnessList freshness={summary.freshness} />}
          {summary.metrics.length === 0 ? (
            <EmptyState>ยังไม่ได้เชื่อมแหล่งข้อมูล เชื่อมได้ที่ ตั้งค่า &gt; เชื่อมข้อมูล</EmptyState>
          ) : (
            <WeeklyMetricsTable metrics={summary.metrics} />
          )}
          <p className="text-xs text-muted">
            เทียบกับสัปดาห์ {formatDate(summary.previousWeek.start)} –{' '}
            {formatDate(summary.previousWeek.end)} และค่าเฉลี่ยรายสัปดาห์ของ{' '}
            {formatDate(summary.averageWeeks.start)} – {formatDate(summary.averageWeeks.end)}
          </p>
        </div>
      </Card>

      {summary.channels.length === 0 ? null : (
        <Card title="ช่องทางที่เปลี่ยนมากที่สุด">
          <ChannelMoversTable channels={summary.channels} />
        </Card>
      )}
      {summary.campaigns.length === 0 ? null : (
        <Card title="แคมเปญที่เปลี่ยนมากที่สุด">
          <CampaignMoversTable campaigns={summary.campaigns} />
        </Card>
      )}

      {content === undefined ? null : (
        <Card title="ผลของคอนเทนต์ 90 วันล่าสุด">
          <ContentSummaryTable rows={content} />
        </Card>
      )}

      <Card title="ความผิดปกติ">
        <nav aria-label="ตัวกรองความผิดปกติ" className="mb-4 flex gap-1">
          {FILTERS.map((filter) => (
            <Link
              key={filter.value}
              href={reportsHref(base, summary.week.start, filter.value)}
              aria-current={filter.value === shown.anomalies ? 'page' : undefined}
              className={`rounded px-3 py-1 text-sm ${
                filter.value === shown.anomalies
                  ? 'bg-ink text-paper'
                  : 'bg-panel text-ink transition-colors hover:bg-ink/25'
              }`}
            >
              {filter.label}
            </Link>
          ))}
        </nav>
        {anomalies.length === 0 ? (
          <EmptyState>
            {shown.anomalies === 'open' ? 'ไม่มีความผิดปกติที่รอรับทราบ' : 'ยังไม่พบความผิดปกติ'}
          </EmptyState>
        ) : (
          <AnomalyList
            anomalies={anomalies}
            acknowledge={(anomalyId) =>
              acknowledgeAnomalyAction.bind(null, tenantId, brandId, anomalyId)
            }
          />
        )}
      </Card>
    </div>
  );
}
