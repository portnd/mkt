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
import {
  hasResults,
  reportChannels,
  reportSummary,
  socialChannels,
} from '../../../../../../server/reports/channels';
import { readErrorText } from '../../../../../../server/content/publishing-messages';
import { AnomalyList } from '../../../../../../ui/anomaly-list';
import { ChannelReport, SOCIAL_NAME } from '../../../../../../ui/channel-results';
import {
  buttonClass,
  Card,
  EmptyState,
  GO_CLASS,
  Icon,
  ICON,
} from '../../../../../../ui/components';
import { ContentSummaryTable } from '../../../../../../ui/content-view';
import { formatDate, formatDateTime } from '../../../../../../ui/format';
import { GoogleProfileTiles } from '../../../../../../ui/portal-google-profile';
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

/** Enough periods for the latest of each listing and the one before it. */
const PROFILE_PERIODS = 6;

/**
 * The brand's week, about the channels the brand chose (ADR 0080): the website's summary and
 * movers (ADR 0034 §6), each social account with its best posts, the Google profile, the results of
 * our content and the anomaly list with "รับทราบ". Every figure is the API's own.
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
  const [brand, week, results, anomalies, content, profile] = await load(here, () =>
    Promise.all([
      api.getBrand(tenantId, brandId),
      api.weeklySummary(tenantId, brandId, shown.weekStart),
      api.contentPublishing.results(tenantId, brandId, shown.weekStart),
      api.listAnomalies(tenantId, brandId, shown.anomalies === 'open' ? 'open' : undefined),
      permissions.includes('content.read')
        ? api.contentSummary(tenantId, brandId, window.from, window.to)
        : undefined,
      permissions.includes('local_search.read')
        ? api.localSearch.listPerformance(tenantId, brandId, PROFILE_PERIODS)
        : undefined,
    ]),
  );
  const channels = reportChannels(brand);
  const web = channels.includes('web');
  const summary = { ...week, ...reportSummary(week, channels) };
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

      {web || summary.metrics.length > 0 ? (
        <Card title={web ? 'เว็บและโฆษณา' : 'โฆษณา'}>
          <div className="space-y-4">
            {!summary.lagging ? null : (
              <p className="rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
                ข้อมูลสัปดาห์นี้ยังไม่ครบ บางแหล่งยังดึงข้อมูลไม่ถึงวันสุดท้ายของสัปดาห์ ตัวเลขอาจเปลี่ยนเมื่อซิงก์ครบ
              </p>
            )}
            {summary.freshness.length === 0 ? null : (
              <FreshnessList freshness={summary.freshness} />
            )}
            {summary.metrics.length === 0 ? (
              <div className="space-y-3">
                <EmptyState>ยังไม่ได้เชื่อมข้อมูลเว็บ</EmptyState>
                <Link href={`/t/${tenantId}/brands/${brandId}/data`} className={GO_CLASS}>
                  <Icon path={ICON.add} />
                  เชื่อมข้อมูลเว็บ
                </Link>
              </div>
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
      ) : null}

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

      {socialChannels(channels).map((channel) => {
        const result = results.channels.find((row) => row.channel === channel);
        return (
          <Card key={channel} title={SOCIAL_NAME[channel]}>
            {result === undefined ? (
              <div className="space-y-3">
                <EmptyState>
                  ยังไม่ได้เชื่อม {SOCIAL_NAME[channel]} เชื่อมแล้วระบบจะดึงตัวเลขและโพสต์มาให้เอง
                </EmptyState>
                {permissions.includes('content.read') ? (
                  <Link
                    href={`/t/${tenantId}/brands/${brandId}/content/channels`}
                    className={GO_CLASS}
                  >
                    <Icon path={ICON.add} />
                    เชื่อม {SOCIAL_NAME[channel]}
                  </Link>
                ) : null}
              </div>
            ) : (
              <div className="space-y-5">
                <p className="text-sm text-muted">
                  {result.name}
                  {result.readAt === undefined
                    ? ' · รอระบบดึงข้อมูลรอบแรก'
                    : ` · ดึงล่าสุด ${formatDateTime(result.readAt)}`}
                </p>
                {result.error === undefined ? null : (
                  <p className="rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
                    {readErrorText(result.error)}
                  </p>
                )}
                {hasResults(result) ? (
                  <ChannelReport result={result} postDays={results.postDays} />
                ) : null}
              </div>
            )}
          </Card>
        );
      })}

      {profile === undefined || profile.comparisons.length === 0 ? null : (
        <Card title="โปรไฟล์ร้านบน Google">
          <GoogleProfileTiles view={profile} />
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
              className={`inline-flex min-h-11 items-center rounded-full border border-ink/35 px-4 text-sm ${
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
