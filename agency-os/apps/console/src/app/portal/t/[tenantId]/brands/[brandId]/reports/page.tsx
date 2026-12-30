import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { portalAccess, portalBrandPath } from '../../../../../../../server/portal/access';
import { dailyRange } from '../../../../../../../server/portal/view';
import {
  hasResults,
  reportChannels,
  reportSummary,
  socialChannels,
} from '../../../../../../../server/reports/channels';
import { nextWeekStart, reportsView } from '../../../../../../../server/reports/view';
import { load, membershipOf, requireApi } from '../../../../../../../server/request';
import { AnomalyList } from '../../../../../../../ui/anomaly-list';
import { ChannelReport, SOCIAL_NAME } from '../../../../../../../ui/channel-results';
import {
  AllClear,
  CampaignCards,
  ChannelBars,
  MetricTiles,
  ReportSection,
} from '../../../../../../../ui/client-report';
import {
  EmptyState,
  GO_CLASS,
  ICON,
  Icon,
  INPUT_CLASS,
  ROUND_CLASS,
  ROUND_OFF_CLASS,
} from '../../../../../../../ui/components';
import { mediaFolder } from '../../../../../../../ui/content-media';
import { formatDate } from '../../../../../../../ui/format';
import { listLight } from '../../../../../../../ui/piece-page';
import { GoogleProfileTiles } from '../../../../../../../ui/portal-google-profile';
import { RoomLight } from '../../../../../../../ui/room-light';

export const metadata: Metadata = { title: 'รายงาน' };

/** Enough periods for the latest of each listing and the one before it. */
const PROFILE_PERIODS = 6;

/**
 * The week as the client reads it, about the channels the brand chose (ADR 0080): the website and
 * the ads as tiles and bars, each social account with its best posts, open anomalies read-only, and
 * the downloads (this week's summary and the daily figures for a chosen range, as CSV). The room
 * takes its light from the brand's own work, like the other pages.
 */
export default async function PortalReportsPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly tenantId: string; readonly brandId: string }>;
  readonly searchParams: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}): Promise<ReactNode> {
  const { tenantId, brandId } = await params;
  const base = portalBrandPath(tenantId, brandId, '/reports');
  const access = portalAccess(await membershipOf(tenantId));
  if (!access.seeReports) notFound();
  const now = new Date();
  const shown = reportsView(await searchParams, now);
  const here = shown.weekStart === undefined ? base : `${base}?week=${shown.weekStart}`;
  const api = await requireApi(here);
  const [brand, week, results, anomalies, pieces, profile] = await load(here, () =>
    Promise.all([
      api.getBrand(tenantId, brandId),
      api.weeklySummary(tenantId, brandId, shown.weekStart),
      // An extra, like the profile below: without it the rest of the report still shows.
      api.contentPublishing.results(tenantId, brandId, shown.weekStart).catch(() => undefined),
      api.listAnomalies(tenantId, brandId, 'open'),
      api.listContent(tenantId, brandId),
      // An extra for the reader: if it cannot be read, the rest of the report still shows.
      access.seeProfile
        ? api.localSearch.listPerformance(tenantId, brandId, PROFILE_PERIODS).catch(() => undefined)
        : Promise.resolve(undefined),
    ]),
  );
  const channels = reportChannels(brand);
  const web = channels.includes('web');
  const summary = { ...week, ...reportSummary(week, channels) };
  const social = socialChannels(channels).flatMap((channel) => {
    const result = results?.channels.find((row) => row.channel === channel);
    return result !== undefined && hasResults(result) ? [result] : [];
  });
  // The website's part waits for its first figures only while nothing else has any to show.
  const figures = summary.metrics.length > 0 || (web && social.length === 0);
  const next = nextWeekStart(summary.week.start, now);
  const range = dailyRange({}, now);

  const folder = mediaFolder(tenantId, brandId);
  const earlier = `${base}?week=${summary.previousWeek.start}`;

  return (
    <div className="space-y-10">
      <RoomLight light={listLight(pieces, folder)} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-3xl font-semibold">รายงาน</h2>
          <p className="mt-1 text-muted">ผลของแต่ละสัปดาห์ เทียบกับสัปดาห์ก่อน</p>
        </div>
        <nav aria-label="เลือกสัปดาห์" className="flex items-center gap-3">
          <Link href={earlier} aria-label="สัปดาห์ก่อน" className={ROUND_CLASS}>
            <Icon path={ICON.previous} />
          </Link>
          <p className="min-w-44 text-center">
            <span className="block text-xs text-muted">
              {next === undefined ? 'สัปดาห์ล่าสุด' : 'สัปดาห์'}
            </span>
            <span className="font-semibold tabular-nums">
              {formatDate(summary.week.start)} – {formatDate(summary.week.end)}
            </span>
          </p>
          {next === undefined ? (
            <span aria-hidden="true" className={ROUND_OFF_CLASS}>
              <Icon path={ICON.next} />
            </span>
          ) : (
            <Link href={`${base}?week=${next}`} aria-label="สัปดาห์ถัดไป" className={ROUND_CLASS}>
              <Icon path={ICON.next} />
            </Link>
          )}
        </nav>
      </div>

      {figures ? (
        <ReportSection title={web ? 'เว็บและโฆษณา' : 'โฆษณา'}>
          {!summary.lagging ? null : (
            <p className="flex items-center gap-2 text-sm text-warn">
              <Icon path={ICON.clock} className="size-4" />
              ข้อมูลสัปดาห์นี้ยังเข้ามาไม่ครบ ตัวเลขอาจเปลี่ยนได้อีก
            </p>
          )}
          {summary.metrics.length === 0 ? (
            <EmptyState>ยังไม่มีตัวเลขของสัปดาห์นี้ ทีมงานกำลังเชื่อมแหล่งข้อมูลให้</EmptyState>
          ) : (
            <MetricTiles metrics={summary.metrics} />
          )}
        </ReportSection>
      ) : null}
      {!figures && social.length === 0 ? (
        <EmptyState>ยังไม่มีตัวเลขของสัปดาห์นี้ ทีมงานกำลังเชื่อมช่องทางของร้านให้</EmptyState>
      ) : null}

      {summary.channels.length === 0 ? null : (
        <ReportSection title="คนเข้าเว็บมาจากไหน" hint="จำนวนครั้งที่เข้าเว็บในสัปดาห์นี้ แยกตามช่องทาง">
          <div className="rounded-2xl border border-line bg-panel p-5">
            <ChannelBars channels={summary.channels} />
          </div>
        </ReportSection>
      )}
      {summary.campaigns.length === 0 ? null : (
        <ReportSection title="โฆษณาที่เปลี่ยนมากที่สุด" hint="เทียบกับสัปดาห์ก่อน">
          <CampaignCards campaigns={summary.campaigns} />
        </ReportSection>
      )}

      {social.map((result) => (
        <ReportSection key={result.channel} title={SOCIAL_NAME[result.channel]} hint={result.name}>
          <ChannelReport result={result} postDays={results?.postDays ?? 0} />
        </ReportSection>
      ))}

      {profile === undefined ? null : (
        <ReportSection
          title="โปรไฟล์ร้านบน Google"
          hint="ตัวเลขรายเดือนจากโปรไฟล์ธุรกิจของ Google เทียบกับเดือนก่อน"
        >
          <GoogleProfileTiles view={profile} />
        </ReportSection>
      )}

      {figures || anomalies.length > 0 ? (
        <ReportSection title="สิ่งที่ผิดปกติ">
          {anomalies.length === 0 ? (
            <AllClear />
          ) : (
            <div className="rounded-2xl border border-line bg-panel px-5 py-2">
              <AnomalyList anomalies={anomalies} />
            </div>
          )}
        </ReportSection>
      ) : null}

      {figures ? (
        <ReportSection title="ดาวน์โหลดตัวเลข" hint="ไฟล์ CSV เปิดได้ใน Excel หรือ Google Sheets">
          <div className="grid gap-3 app:grid-cols-2">
            <div className="flex flex-col gap-4 rounded-2xl border border-line bg-panel p-5">
              <div>
                <h4 className="font-medium">สรุปสัปดาห์นี้</h4>
                <p className="text-sm text-muted">
                  {formatDate(summary.week.start)} – {formatDate(summary.week.end)}
                </p>
              </div>
              <a
                href={`${base}/export/weekly?week=${summary.week.start}`}
                className={`${GO_CLASS} mt-auto self-start`}
                download
              >
                <Icon path={ICON.download} />
                ดาวน์โหลดสรุปสัปดาห์
              </a>
            </div>
            {web ? (
              <form
                action={`${base}/export/daily`}
                method="get"
                className="flex flex-col gap-4 rounded-2xl border border-line bg-panel p-5"
              >
                <div>
                  <h4 className="font-medium">ตัวเลขรายวัน</h4>
                  <p className="text-sm text-muted">
                    วันละหนึ่งแถว จาก Google Search และ GA4 เลือกได้สูงสุด 366 วัน
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="daily-from" className="block text-sm font-medium text-ink">
                      ตั้งแต่วันที่
                    </label>
                    <input
                      id="daily-from"
                      name="from"
                      type="date"
                      defaultValue={range.from}
                      max={range.to}
                      required
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="daily-to" className="block text-sm font-medium text-ink">
                      ถึงวันที่
                    </label>
                    <input
                      id="daily-to"
                      name="to"
                      type="date"
                      defaultValue={range.to}
                      required
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
                <button type="submit" className={`${GO_CLASS} cursor-pointer self-start`}>
                  <Icon path={ICON.download} />
                  ดาวน์โหลดตัวเลขรายวัน
                </button>
              </form>
            ) : null}
          </div>
        </ReportSection>
      ) : null}
    </div>
  );
}
