import type { ReactNode } from 'react';
import type { PerformanceView } from '../server/api/local-search-client';
import { EmptyState } from './components';
import { formatNumber } from './format';
import { formatPeriod } from './gbp-performance';
import { FIGURE_LABELS, formatFigureChange, NOT_COMPARABLE } from './local-search-labels';

/**
 * The brand's Google profile figures as the client reads them (ADR 0074): the four numbers a
 * client understands, for the latest period against the one before. Nothing internal: no data
 * status notice, no search terms, no bookings column (the shop does not take bookings there).
 */
const CLIENT_FIGURES = ['profileViews', 'calls', 'directions', 'websiteClicks'] as const;

export function GoogleProfileTiles({ view }: { readonly view: PerformanceView }): ReactNode {
  // Several listings: the one with the newest period leads.
  const periods = new Map(view.periods.map((period) => [period.id, period]));
  const latest = [...view.comparisons]
    .map((comparison) => ({ comparison, current: periods.get(comparison.currentPeriodId) }))
    .filter((row) => row.current !== undefined)
    .sort((a, b) => (b.current?.periodEnd ?? '').localeCompare(a.current?.periodEnd ?? ''))[0];
  const current = latest?.current;
  if (latest === undefined || current === undefined) {
    return <EmptyState>ยังไม่มีตัวเลขโปรไฟล์ Google ทีมงานจะนำเข้าให้ทุกเดือน</EmptyState>;
  }
  const { comparison } = latest;
  const previous =
    comparison.previousPeriodId === undefined
      ? undefined
      : periods.get(comparison.previousPeriodId);
  const now = {
    profileViews: current.profileViews,
    calls: current.counts.calls,
    directions: current.counts.directions,
    websiteClicks: current.counts.websiteClicks,
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        {`ช่วง ${formatPeriod(current)}`}
        {previous === undefined
          ? ''
          : comparison.figures === undefined
            ? ' · ช่วงก่อนหน้ายาวต่างกัน ยังเทียบไม่ได้'
            : ` · เทียบกับ ${formatPeriod(previous)}`}
      </p>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {CLIENT_FIGURES.map((key) => {
          const figure = comparison.figures?.[key];
          return (
            <li
              key={key}
              className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-5"
            >
              <h4 className="font-medium text-ink">{FIGURE_LABELS[key]}</h4>
              <p className="text-4xl font-semibold tracking-tight tabular-nums">
                {formatNumber(now[key])}
              </p>
              <p className="text-sm text-muted">
                {figure !== undefined
                  ? formatFigureChange(figure)
                  : previous === undefined
                    ? 'ยังไม่มีช่วงก่อนหน้าให้เทียบ'
                    : NOT_COMPARABLE}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
