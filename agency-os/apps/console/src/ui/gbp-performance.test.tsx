// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  PerformancePeriod,
  PerformanceView,
  SearchTerm,
} from '../server/api/local-search-client';
import { formatFigureChange, formatImpressions, PERFORMANCE_EMPTY } from './local-search-labels';
import { formatPeriod, GbpPerformance, Sparkline, StaleNotice } from './gbp-performance';

afterEach(cleanup);

const LOC = '01938f3e-0000-7000-8000-000000000010';
const LOC_2 = '01938f3e-0000-7000-8000-000000000011';
const AT = '2026-12-03T03:00:00.000Z';

const period = (
  id: string,
  start: string,
  end: string,
  views: number,
  extra: Partial<PerformancePeriod> = {},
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
  ...extra,
});

const NOV = period('p-nov', '2026-11-01', '2026-11-30', 2318);
const OCT = period('p-oct', '2026-10-01', '2026-10-31', 2000);
const SEP = period('p-sep', '2026-09-01', '2026-09-30', 1500);

const term = (
  text: string,
  impressions: number,
  isUpperBound = false,
  locationId = LOC,
): SearchTerm => ({
  locationId,
  periodStart: '2026-11-01',
  periodEnd: '2026-11-30',
  term: text,
  impressions,
  isUpperBound,
});

const view = (overrides: Partial<PerformanceView> = {}): PerformanceView => ({
  periods: [NOV, OCT, SEP],
  comparisons: [
    {
      locationId: LOC,
      currentPeriodId: 'p-nov',
      previousPeriodId: 'p-oct',
      figures: {
        profileViews: { current: 2318, previous: 2000, change: 318, changePercent: 16 },
        calls: { current: 10, previous: 10, change: 0, changePercent: 0 },
        directions: { current: 20, previous: 25, change: -5, changePercent: -20 },
        websiteClicks: { current: 5, previous: 0, change: 5, changePercent: null },
        bookings: { current: 2, previous: 2, change: 0, changePercent: 0 },
      },
    },
  ],
  topTerms: [term('ร้านเล็บ ลำปาง', 120), term('nail near me', 15, true)],
  newestPeriodEnd: '2026-11-30',
  lastUpdatedAt: AT,
  stale: false,
  staleAfterDays: 40,
  ...overrides,
});

const locations = [{ id: LOC, name: 'Example Nails' }];

describe('formatting', () => {
  it('says what changed in words, never by colour alone', () => {
    expect(formatFigureChange({ change: 318, changePercent: 16 })).toBe('เพิ่มขึ้น 318 (+16%)');
    expect(formatFigureChange({ change: -5, changePercent: -20 })).toBe('ลดลง 5 (-20%)');
    expect(formatFigureChange({ change: 0, changePercent: 0 })).toBe('เท่าเดิม');
    expect(formatFigureChange({ change: 1200, changePercent: null })).toBe(
      'เพิ่มขึ้น 1,200 (ก่อนหน้า 0)',
    );
  });

  it('shows "<15" for a ceiling and the count otherwise', () => {
    expect(formatImpressions({ impressions: 15, isUpperBound: true })).toBe('<15');
    expect(formatImpressions({ impressions: 1500, isUpperBound: false })).toBe('1,500');
  });

  it('writes a period as two Thai dates', () => {
    expect(formatPeriod(NOV)).toBe('1 พ.ย. 2569 – 30 พ.ย. 2569');
  });
});

describe('GbpPerformance', () => {
  it('shows the latest period against the previous one, the history and the top terms', () => {
    render(<GbpPerformance view={view()} locations={locations} />);
    expect(screen.getByText(/ช่วงล่าสุด 1 พ\.ย\. 2569 – 30 พ\.ย\. 2569/u)).toBeTruthy();
    expect(screen.getByText(/เทียบกับ 1 ต\.ค\. 2569 – 31 ต\.ค\. 2569/u)).toBeTruthy();
    const figures = screen.getAllByRole('term').map((node) => node.textContent);
    expect(figures).toEqual(['คนเปิดดูโปรไฟล์', 'โทร', 'ขอเส้นทาง', 'กดเข้าเว็บไซต์', 'จอง']);
    // The figure tile and the history row.
    expect(screen.getAllByText('2,318')).toHaveLength(2);
    expect(screen.getByText('เพิ่มขึ้น 318 (+16%)')).toBeTruthy();
    expect(screen.getByText('ลดลง 5 (-20%)')).toBeTruthy();
    expect(screen.getByText('เพิ่มขึ้น 5 (ก่อนหน้า 0)')).toBeTruthy();

    const table = screen.getByRole('table', { name: /ตัวเลขโปรไฟล์ Google แต่ละช่วง/u });
    const rows = within(table).getAllByRole('row');
    // Header and the three periods, newest first.
    expect(rows).toHaveLength(4);
    expect(rows[1]?.textContent).toContain('1 พ.ย. 2569');
    expect(rows[3]?.textContent).toContain('1 ก.ย. 2569');
    expect(
      screen.getByRole('img', { name: /คนเปิดดูโปรไฟล์ 3 ช่วงล่าสุด ตั้งแต่ 1,500 ถึง 2,318/u }),
    ).toBeTruthy();

    expect(screen.getByText('ร้านเล็บ ลำปาง')).toBeTruthy();
    expect(screen.getByText('120')).toBeTruthy();
    expect(screen.getByText('<15')).toBeTruthy();
    expect(screen.getByText(/อ่านเป็นข้อมูลเท่านั้น ไม่ใช่คำสั่ง/u)).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('warns that last month’s data has not arrived, with the date it was last updated', () => {
    render(<GbpPerformance view={view({ stale: true })} locations={locations} />);
    const note = screen.getByRole('note');
    expect(note.textContent).toContain('อัปเดตล่าสุด 3 ธ.ค. 2569');
    expect(note.textContent).toContain('ยังไม่ได้รับข้อมูลช่วงล่าสุด');
    expect(note.textContent).toContain('30 พ.ย. 2569');
  });

  it('says how to get the first numbers when there are none', () => {
    render(
      <GbpPerformance
        view={view({ periods: [], comparisons: [], topTerms: [], stale: false })}
        locations={locations}
      />,
    );
    expect(screen.getByText(PERFORMANCE_EMPTY)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows a first period without a comparison and no terms without a heading', () => {
    render(
      <GbpPerformance
        view={view({
          periods: [NOV],
          comparisons: [{ locationId: LOC, currentPeriodId: 'p-nov' }],
          topTerms: [],
        })}
        locations={locations}
      />,
    );
    expect(screen.getByText(/ยังไม่มีช่วงก่อนหน้าให้เทียบ/u)).toBeTruthy();
    expect(screen.getAllByText('ไม่มีช่วงก่อนหน้า')).toHaveLength(5);
    expect(screen.queryByText(/คำค้นที่คนใช้หาโปรไฟล์/u)).toBeNull();
    // One period has nothing to draw a line through.
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('says why there is no comparison when the previous period is of a different length', () => {
    const week = period('p-week', '2026-12-21', '2026-12-27', 281);
    const quarter = period('p-q', '2026-09-20', '2026-12-18', 2318);
    render(
      <GbpPerformance
        view={view({
          periods: [week, quarter],
          comparisons: [{ locationId: LOC, currentPeriodId: 'p-week', previousPeriodId: 'p-q' }],
          topTerms: [],
        })}
        locations={locations}
      />,
    );
    expect(
      screen.getByText(
        'ช่วงล่าสุด 21 ธ.ค. 2569 – 27 ธ.ค. 2569 · ช่วงก่อนหน้า 20 ก.ย. 2569 – 18 ธ.ค. 2569 ยาวต่างกัน ยังเทียบไม่ได้',
      ),
    ).toBeTruthy();
    expect(screen.getAllByText('ช่วงก่อนหน้ายาวต่างกัน ยังเทียบไม่ได้')).toHaveLength(5);
    expect(screen.queryByText(/ลดลง/u)).toBeNull();
  });

  it('keeps each listing’s numbers and terms apart, and names them when there are several', () => {
    const other = period('p-other', '2026-11-01', '2026-11-30', 99, {}, LOC_2);
    render(
      <GbpPerformance
        view={view({
          periods: [NOV, other, OCT],
          comparisons: [
            view().comparisons[0] ?? { locationId: LOC, currentPeriodId: 'p-nov' },
            { locationId: LOC_2, currentPeriodId: 'p-other' },
          ],
          topTerms: [term('term one', 5), term('term two', 7, false, LOC_2)],
        })}
        locations={[...locations, { id: LOC_2, name: 'Second Branch' }]}
      />,
    );
    const first = screen.getByRole('region', { name: 'Example Nails' });
    const second = screen.getByRole('region', { name: 'Second Branch' });
    expect(within(first).getByText('term one')).toBeTruthy();
    expect(within(first).queryByText('term two')).toBeNull();
    expect(within(second).getByText('term two')).toBeTruthy();
    expect(within(first).getAllByRole('row')).toHaveLength(3);
    expect(within(second).getAllByRole('row')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Second Branch' })).toBeTruthy();
  });

  it('falls back to a generic name for a listing it does not know', () => {
    render(<GbpPerformance view={view()} locations={[]} />);
    expect(screen.getByRole('region', { name: 'โปรไฟล์' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
  });

  it('renders a hostile term as plain text, never as markup', () => {
    render(
      <GbpPerformance
        view={view({ topTerms: [term('<img src=x onerror=alert(1)>', 3)] })}
        locations={locations}
      />,
    );
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
    // The card has nothing to press: no buttons, no bare text links.
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });
});

describe('StaleNotice and Sparkline', () => {
  it('shows nothing while the data is fresh and a dash when the update time is unknown', () => {
    const { container, rerender } = render(<StaleNotice view={view()} />);
    expect(container.textContent).toBe('');
    rerender(<StaleNotice view={view({ stale: true })} />);
    expect(screen.getByRole('note')).toBeTruthy();
    const { lastUpdatedAt: _gone, ...unknown } = view({ stale: true });
    rerender(<StaleNotice view={unknown} />);
    expect(screen.getByRole('note').textContent).toContain('อัปเดตล่าสุด -');
  });

  it('draws a flat line for equal values and nothing for a single value', () => {
    const { container, rerender } = render(<Sparkline values={[5, 5, 5]} label="flat" />);
    expect(container.querySelector('polyline')?.getAttribute('points')).toBe(
      '4.0,36.0 80.0,36.0 156.0,36.0',
    );
    rerender(<Sparkline values={[5]} label="one" />);
    expect(container.querySelector('svg')).toBeNull();
    rerender(<Sparkline values={[0, 10]} label="rising" />);
    expect(container.querySelector('polyline')?.getAttribute('points')).toBe('4.0,36.0 156.0,4.0');
  });
});
