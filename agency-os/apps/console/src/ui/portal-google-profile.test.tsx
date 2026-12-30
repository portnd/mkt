// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PerformancePeriod, PerformanceView } from '../server/api/local-search-client';
import { GoogleProfileTiles } from './portal-google-profile';

afterEach(cleanup);

const LOC = '01938f3e-0000-7000-8000-000000000010';
const LOC_2 = '01938f3e-0000-7000-8000-000000000011';
const AT = '2026-12-03T03:00:00.000Z';

const period = (
  id: string,
  start: string,
  end: string,
  views: number,
  locationId = LOC,
): PerformancePeriod => ({
  id,
  locationId,
  periodStart: start,
  periodEnd: end,
  counts: {
    searchMobile: views,
    searchDesktop: 0,
    mapsMobile: 0,
    mapsDesktop: 0,
    calls: 10,
    messages: 0,
    bookings: 2,
    directions: 20,
    websiteClicks: 5,
  },
  profileViews: views,
  source: 'csv',
  createdAt: AT,
  updatedAt: AT,
});

const NOV = period('p-nov', '2026-11-01', '2026-11-30', 2318);
const OCT = period('p-oct', '2026-10-01', '2026-10-31', 2000);
const OTHER = period('p-other', '2026-12-01', '2026-12-31', 900, LOC_2);

const FIGURES = {
  profileViews: { current: 2318, previous: 2000, change: 318, changePercent: 16 },
  calls: { current: 10, previous: 10, change: 0, changePercent: 0 },
  directions: { current: 20, previous: 25, change: -5, changePercent: -20 },
  websiteClicks: { current: 5, previous: 0, change: 5, changePercent: null },
  bookings: { current: 2, previous: 2, change: 0, changePercent: 0 },
};

const view = (overrides: Partial<PerformanceView> = {}): PerformanceView => ({
  periods: [NOV, OCT],
  comparisons: [
    { locationId: LOC, currentPeriodId: 'p-nov', previousPeriodId: 'p-oct', figures: FIGURES },
  ],
  topTerms: [
    {
      locationId: LOC,
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      term: 'ร้านเล็บ ลำปาง',
      impressions: 120,
      isUpperBound: false,
    },
  ],
  newestPeriodEnd: '2026-11-30',
  lastUpdatedAt: AT,
  stale: true,
  staleAfterDays: 40,
  ...overrides,
});

function tileAt(tiles: readonly HTMLElement[], index: number): HTMLElement {
  const tile = tiles[index];
  if (tile === undefined) throw new Error(`no tile ${String(index)}`);
  return tile;
}

describe('GoogleProfileTiles', () => {
  it('shows the four figures a client understands, each against the period before', () => {
    render(<GoogleProfileTiles view={view()} />);
    expect(
      screen.getByText('ช่วง 1 พ.ย. 2569 – 30 พ.ย. 2569 · เทียบกับ 1 ต.ค. 2569 – 31 ต.ค. 2569'),
    ).toBeTruthy();
    const tiles = screen.getAllByRole('listitem');
    expect(tiles.map((tile) => within(tile).getByRole('heading').textContent)).toEqual([
      'คนเปิดดูโปรไฟล์',
      'โทร',
      'ขอเส้นทาง',
      'กดเข้าเว็บไซต์',
    ]);
    expect(within(tileAt(tiles, 0)).getByText('2,318')).toBeTruthy();
    expect(within(tileAt(tiles, 0)).getByText('เพิ่มขึ้น 318 (+16%)')).toBeTruthy();
    expect(within(tileAt(tiles, 1)).getByText('เท่าเดิม')).toBeTruthy();
    expect(within(tileAt(tiles, 2)).getByText('ลดลง 5 (-20%)')).toBeTruthy();
  });

  it('keeps the team-only parts out: no data-status notice, no search terms, no bookings', () => {
    const { container } = render(<GoogleProfileTiles view={view({ stale: true })} />);
    const text = container.textContent;
    expect(text).not.toContain('ร้านเล็บ ลำปาง');
    expect(text).not.toContain('อัปเดตล่าสุด');
    expect(text).not.toContain('จอง');
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('says there is nothing to compare with when only one period exists', () => {
    render(
      <GoogleProfileTiles
        view={view({
          periods: [NOV],
          comparisons: [{ locationId: LOC, currentPeriodId: 'p-nov' }],
        })}
      />,
    );
    expect(screen.getAllByText('ยังไม่มีช่วงก่อนหน้าให้เทียบ')).toHaveLength(4);
    expect(screen.getByText('ช่วง 1 พ.ย. 2569 – 30 พ.ย. 2569')).toBeTruthy();
  });

  it('says the earlier period cannot be compared when it is of a different length', () => {
    const week = period('p-week', '2026-12-21', '2026-12-27', 281);
    const quarter = period('p-q', '2026-09-20', '2026-12-18', 2318);
    render(
      <GoogleProfileTiles
        view={view({
          periods: [week, quarter],
          comparisons: [{ locationId: LOC, currentPeriodId: 'p-week', previousPeriodId: 'p-q' }],
        })}
      />,
    );
    expect(screen.getAllByText('ช่วงก่อนหน้ายาวต่างกัน ยังเทียบไม่ได้')).toHaveLength(4);
    expect(
      screen.getByText('ช่วง 21 ธ.ค. 2569 – 27 ธ.ค. 2569 · ช่วงก่อนหน้ายาวต่างกัน ยังเทียบไม่ได้'),
    ).toBeTruthy();
    expect(screen.queryByText(/ลดลง/u)).toBeNull();
  });

  it('leads with the listing whose latest period is newest', () => {
    render(
      <GoogleProfileTiles
        view={view({
          periods: [NOV, OCT, OTHER],
          comparisons: [
            {
              locationId: LOC,
              currentPeriodId: 'p-nov',
              previousPeriodId: 'p-oct',
              figures: FIGURES,
            },
            { locationId: LOC_2, currentPeriodId: 'p-other' },
          ],
        })}
      />,
    );
    expect(screen.getByText('ช่วง 1 ธ.ค. 2569 – 31 ธ.ค. 2569')).toBeTruthy();
    expect(screen.getByText('900')).toBeTruthy();
  });

  it('says the team will import the numbers when there are none yet', () => {
    render(<GoogleProfileTiles view={view({ periods: [], comparisons: [], topTerms: [] })} />);
    expect(screen.getByText('ยังไม่มีตัวเลขโปรไฟล์ Google ทีมงานจะนำเข้าให้ทุกเดือน')).toBeTruthy();
  });

  it('ignores a comparison whose period is missing from the list', () => {
    render(
      <GoogleProfileTiles
        view={view({ periods: [], comparisons: [{ locationId: LOC, currentPeriodId: 'gone' }] })}
      />,
    );
    expect(screen.getByText('ยังไม่มีตัวเลขโปรไฟล์ Google ทีมงานจะนำเข้าให้ทุกเดือน')).toBeTruthy();
  });
});
