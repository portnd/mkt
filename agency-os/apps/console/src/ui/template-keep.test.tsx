// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HelperPresence, ProductionJob } from '../server/api/content-production-client';
import {
  KeepAsTemplate,
  keepablePieces,
  parseTemplateWay,
  PreparingTemplates,
  TemplateWays,
} from './template-keep';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(cleanup);

const AT = '2026-12-19T03:00:00.000Z';
const ON: HelperPresence = {
  online: true,
  lastSeenAt: AT,
  diskFreeGb: 120,
  running: 1,
  waitingJobIds: [],
};
const job = (over: Partial<ProductionJob> = {}): ProductionJob => ({
  id: 'j1',
  style: 'cutout-poster',
  brandId: 'b',
  itemId: 'p1',
  kind: 'template',
  status: 'working',
  attempt: 1,
  steps: [],
  requestedAt: AT,
  template: { title: 'ถาม-ตอบราคา', use: 'ลูกค้าถามราคา', group: 'care' },
  ...over,
});
type Item = Parameters<typeof keepablePieces>[0][number];
const item = (id: string, over: Partial<Item> = {}): Item => ({
  id,
  title: `ชิ้น ${id}`,
  status: 'approved',
  decision: { at: '2026-12-10T03:00:00.000Z' },
  ...over,
});

describe('keepablePieces', () => {
  const items = [
    item('p1', { media: { coverId: 'c1' } as NonNullable<Item['media']> }),
    item('p2', { decision: { at: '2026-12-18T03:00:00.000Z' } }),
    item('p3', { status: 'draft' }),
    item('p4'),
    item('01a2-kept'),
    item('p6', { status: 'published', media: { clipId: 'v6' } as NonNullable<Item['media']> }),
    item('p7'),
  ];
  const sheets = new Set(['p1', 'p2', 'p3', '01a2-kept', 'p6', 'p7']);
  const cards = [{ pieceHint: '01a2' }, { piece: 'nowhere' }];

  it('offers ready pieces Claude made that are not templates or being kept, newest first', () => {
    const jobs = [job({ itemId: 'p7' }), job({ itemId: 'p2', kind: 'make' })];
    const pieces = keepablePieces(items, { cards, sheets }, jobs, '/m');
    expect(pieces.map(({ id }) => id)).toEqual(['p2', 'p1', 'p6']);
    expect(pieces[1]?.cover).toEqual({ src: '/m/c1', clip: false });
    expect(pieces[1]?.when).toBe('อนุมัติ 10 ธ.ค. 2569');
    expect(pieces[2]?.cover).toEqual({ src: '/m/v6', clip: true });
    expect(pieces[0]?.cover).toBeUndefined();
  });

  it('offers a piece again once its template order is stuck', () => {
    const pieces = keepablePieces(
      items,
      { cards, sheets },
      [job({ itemId: 'p7', status: 'blocked' })],
      '/m',
    );
    expect(pieces.map(({ id }) => id)).toContain('p7');
  });
});

describe('the two ways to a new template', () => {
  it('reads only the ways it has', () => {
    expect([parseTemplateWay('piece'), parseTemplateWay('story')]).toEqual(['piece', 'story']);
    expect([parseTemplateWay('other'), parseTemplateWay(undefined)]).toEqual([
      undefined,
      undefined,
    ]);
  });

  it('opens each as a whole card with its words', () => {
    render(<TemplateWays base="/new" />);
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/new?from=piece',
      '/new?from=story',
    ]);
    expect(links[0]?.textContent).toContain('จากชิ้นที่อนุมัติแล้ว');
    expect(links[1]?.textContent).toContain('ยังไม่มีชิ้นที่ใช่');
  });
});

describe('PreparingTemplates', () => {
  it('lists template orders in hand with what each will be and its piece', () => {
    render(
      <PreparingTemplates
        jobs={[job(), job({ id: 'j2', kind: 'make', itemId: 'p2' })]}
        titleOf={(id) => (id === 'p1' ? 'ราคาเล็บเจล' : undefined)}
        pieceHref={(id) => `/c/${id}`}
        presence={ON}
      />,
    );
    const section = screen.getByRole('region', { name: 'กำลังเตรียม (1)' });
    expect(within(section).getByText('ถาม-ตอบราคา')).toBeTruthy();
    expect(within(section).getByText('Claude กำลังเตรียมแม่แบบจากชิ้นนี้')).toBeTruthy();
    expect(section.textContent).not.toContain('สไตล์');
    expect(within(section).getByRole('link').getAttribute('href')).toBe('/c/p1');
    expect(within(section).getByRole('link').textContent).toContain('ราคาเล็บเจล');
  });

  it('shows nothing when no template is being prepared', () => {
    const { container } = render(
      <PreparingTemplates
        jobs={[]}
        titleOf={() => undefined}
        pieceHref={(id) => id}
        presence={ON}
      />,
    );
    expect(container.innerHTML).toBe('');
  });
});

describe('KeepAsTemplate', () => {
  const props = { newHref: '/new?piece=p1', templatesHref: '/t', presence: ON };

  it('offers to keep a piece Claude made', () => {
    render(<KeepAsTemplate job={job({ kind: 'make', status: 'done' })} {...props} />);
    expect(screen.getByRole('link', { name: 'เก็บเป็นแม่แบบ' }).getAttribute('href')).toBe(
      '/new?piece=p1',
    );
  });

  it('says how the keeping goes, and offers it again once stuck', () => {
    render(<KeepAsTemplate job={job()} {...props} />);
    expect(screen.getByText('Claude กำลังเตรียมแม่แบบจากชิ้นนี้')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    cleanup();
    render(<KeepAsTemplate job={job({ status: 'blocked', note: 'ไม่มีไฟล์' })} {...props} />);
    expect(screen.getByRole('link', { name: 'ลองเก็บอีกครั้ง' })).toBeTruthy();
  });

  it('opens the template once kept', () => {
    const kept = job({
      status: 'done',
      template: { title: 'ถาม-ตอบราคา', use: 'u', group: 'care', name: 'price-qa' },
    });
    render(<KeepAsTemplate job={kept} {...props} />);
    expect(screen.getByText('ชิ้นนี้เป็นแม่แบบ “ถาม-ตอบราคา” แล้ว')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'เปิดแม่แบบ' }).getAttribute('href')).toBe('/t/price-qa');
  });

  it('says nothing for a piece a person made', () => {
    const { container } = render(<KeepAsTemplate job={null} {...props} />);
    expect(container.innerHTML).toBe('');
  });
});
