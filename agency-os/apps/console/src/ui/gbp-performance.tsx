import type { ReactNode } from 'react';
import type {
  LocationView,
  PerformanceComparison,
  PerformancePeriod,
  PerformanceView,
  SearchTerm,
} from '../server/api/local-search-client';
import { EmptyState } from './components';
import { formatDate, formatNumber, formatOnDay } from './format';
import {
  FIGURE_LABELS,
  FIGURE_ORDER,
  formatFigureChange,
  formatImpressions,
  NOT_COMPARABLE,
  PERFORMANCE_EMPTY,
  PERFORMANCE_NOTE,
  TERMS_NOTE,
} from './local-search-labels';

/**
 * The Google profile performance card (ADR 0074): the latest period against the one before it,
 * a history of the periods, the top search terms of the latest period, and a notice when the
 * monthly Insights file is late. The numbers come from a file a person downloads from the profile
 * manager; search terms are typed by the public and are rendered as text only.
 */

/** "1 ต.ค. 2569 – 31 ต.ค. 2569". */
export function formatPeriod(period: {
  readonly periodStart: string;
  readonly periodEnd: string;
}): string {
  return `${formatDate(period.periodStart)} – ${formatDate(period.periodEnd)}`;
}

/** The notice shown when the newest period ended more than `staleAfterDays` days ago. */
export function StaleNotice({ view }: { readonly view: PerformanceView }): ReactNode {
  if (!view.stale) return null;
  const updated = view.lastUpdatedAt === undefined ? '-' : formatOnDay(view.lastUpdatedAt);
  return (
    <p role="note" className="rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
      {`อัปเดตล่าสุด ${updated} · ยังไม่ได้รับข้อมูลช่วงล่าสุด (ข้อมูลล่าสุดถึง ${formatDate(view.newestPeriodEnd)}) ดาวน์โหลดรายงาน Insights ช่วงล่าสุดแล้วส่งให้ Claude นำเข้า`}
    </p>
  );
}

const WIDTH = 160;
const HEIGHT = 40;
const PAD = 4;

/** Profile views by period, oldest to newest, drawn as a line; the table below says the same in numbers. */
export function Sparkline({
  values,
  label,
}: {
  readonly values: readonly number[];
  readonly label: string;
}): ReactNode {
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max === min ? 1 : max - min;
  const points = values.map((value, index) => {
    const x = PAD + (index * (WIDTH - 2 * PAD)) / (values.length - 1);
    const y = HEIGHT - PAD - ((value - min) * (HEIGHT - 2 * PAD)) / span;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
      className="h-10 w-40 text-ink"
    >
      <polyline
        points={points.join(' ')}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Figures({
  comparison,
  periods,
}: {
  readonly comparison: PerformanceComparison;
  readonly periods: ReadonlyMap<string, PerformancePeriod>;
}): ReactNode {
  const current = periods.get(comparison.currentPeriodId);
  if (current === undefined) return null;
  const previous =
    comparison.previousPeriodId === undefined
      ? undefined
      : periods.get(comparison.previousPeriodId);
  const now = {
    profileViews: current.profileViews,
    calls: current.counts.calls,
    directions: current.counts.directions,
    websiteClicks: current.counts.websiteClicks,
    bookings: current.counts.bookings,
  };
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted">
        {`ช่วงล่าสุด ${formatPeriod(current)}`}
        {previous === undefined
          ? ' · ยังไม่มีช่วงก่อนหน้าให้เทียบ'
          : comparison.figures === undefined
            ? ` · ช่วงก่อนหน้า ${formatPeriod(previous)} ยาวต่างกัน ยังเทียบไม่ได้`
            : ` · เทียบกับ ${formatPeriod(previous)}`}
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {FIGURE_ORDER.map((key) => {
          const figure = comparison.figures?.[key];
          return (
            <div key={key} className="rounded-xl border border-line px-3 py-3">
              <dt className="text-xs text-muted">{FIGURE_LABELS[key]}</dt>
              <dd className="text-2xl font-semibold text-ink">{formatNumber(now[key])}</dd>
              <dd className="text-xs text-muted">
                {figure !== undefined
                  ? formatFigureChange(figure)
                  : previous === undefined
                    ? 'ไม่มีช่วงก่อนหน้า'
                    : NOT_COMPARABLE}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

function History({ periods }: { readonly periods: readonly PerformancePeriod[] }): ReactNode {
  // Oldest to newest for the line; the table lists the newest first.
  const oldestFirst = [...periods].reverse().map((period) => period.profileViews);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <h4 className="text-sm font-medium text-ink">ย้อนหลัง</h4>
        <Sparkline
          values={oldestFirst}
          label={`คนเปิดดูโปรไฟล์ ${String(periods.length)} ช่วงล่าสุด ตั้งแต่ ${formatNumber(oldestFirst[0] ?? 0)} ถึง ${formatNumber(oldestFirst.at(-1) ?? 0)}`}
        />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">ตัวเลขโปรไฟล์ Google แต่ละช่วง ใหม่ไปเก่า</caption>
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className="py-2 pr-3 font-medium">
                ช่วงเวลา
              </th>
              {FIGURE_ORDER.map((key) => (
                <th key={key} scope="col" className="px-3 py-2 text-right font-medium">
                  {FIGURE_LABELS[key]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {periods.map((period) => (
              <tr key={period.id}>
                <th scope="row" className="py-2 pr-3 font-normal whitespace-nowrap text-ink">
                  {formatPeriod(period)}
                </th>
                <td className="px-3 py-2 text-right">{formatNumber(period.profileViews)}</td>
                <td className="px-3 py-2 text-right">{formatNumber(period.counts.calls)}</td>
                <td className="px-3 py-2 text-right">{formatNumber(period.counts.directions)}</td>
                <td className="px-3 py-2 text-right">
                  {formatNumber(period.counts.websiteClicks)}
                </td>
                <td className="px-3 py-2 text-right">{formatNumber(period.counts.bookings)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Terms({ terms }: { readonly terms: readonly SearchTerm[] }): ReactNode {
  if (terms.length === 0) return null;
  const [first] = terms;
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-medium text-ink">
        {`คำค้นที่คนใช้หาโปรไฟล์ (${first === undefined ? '' : formatPeriod(first)})`}
      </h4>
      <p className="text-xs text-muted">{TERMS_NOTE}</p>
      <ol className="grid gap-x-6 sm:grid-cols-2">
        {terms.map((term) => (
          <li
            key={term.term}
            className="flex justify-between gap-3 border-b border-line py-2 text-sm"
          >
            <span className="min-w-0 break-words text-ink">{term.term}</span>
            <span className="shrink-0 text-muted">
              {formatImpressions(term)}
              {term.isUpperBound ? (
                <span className="sr-only"> (Google แสดงเป็นน้อยกว่าค่านี้)</span>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * The card's body. One block per listing that has numbers (a brand usually has one); the Console
 * page puts it inside a titled card.
 */
export function GbpPerformance({
  view,
  locations,
}: {
  readonly view: PerformanceView;
  readonly locations: readonly Pick<LocationView, 'id' | 'name'>[];
}): ReactNode {
  if (view.periods.length === 0) return <EmptyState>{PERFORMANCE_EMPTY}</EmptyState>;
  const byId = new Map(view.periods.map((period) => [period.id, period]));
  const name = (id: string): string => locations.find((row) => row.id === id)?.name ?? 'โปรไฟล์';
  return (
    <div className="space-y-6">
      <StaleNotice view={view} />
      <p className="text-xs text-muted">{PERFORMANCE_NOTE}</p>
      {view.comparisons.map((comparison) => {
        const periods = view.periods.filter(
          (period) => period.locationId === comparison.locationId,
        );
        const terms = view.topTerms.filter((term) => term.locationId === comparison.locationId);
        return (
          <section
            key={comparison.locationId}
            aria-label={name(comparison.locationId)}
            className="space-y-4"
          >
            {view.comparisons.length > 1 ? (
              <h3 className="font-medium text-ink">{name(comparison.locationId)}</h3>
            ) : null}
            <Figures comparison={comparison} periods={byId} />
            <History periods={periods} />
            <Terms terms={terms} />
          </section>
        );
      })}
    </div>
  );
}
