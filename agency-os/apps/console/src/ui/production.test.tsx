// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HelperPresence, ProductionJob } from '../server/api/content-production-client';
import {
  holdUp,
  isOpen,
  LearnedView,
  placeInLine,
  ordersToShow,
  QueueSummary,
  WorkStatus,
  workTitle,
} from './production';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(cleanup);

const AT = '2026-12-18T03:00:00.000Z';
/** A computer that is on, with room, doing nothing, and this order first in line. */
const ON: HelperPresence = {
  online: true,
  lastSeenAt: AT,
  diskFreeGb: 120,
  running: 0,
  waitingJobIds: ['j1'],
};
const OFF: HelperPresence = { ...ON, online: false };
const presence = (over: Partial<HelperPresence> = {}): HelperPresence => ({ ...ON, ...over });
const job = (over: Partial<ProductionJob> = {}): ProductionJob => ({
  id: 'j1',
  brandId: 'b',
  itemId: 'i1',
  kind: 'make',
  status: 'queued',
  attempt: 0,
  steps: [],
  requestedAt: AT,
  ...over,
});
const steps = [
  { at: '2026-12-18T03:05:00.000Z', note: 'ดูผลโพสต์เก่า' },
  { at: '2026-12-18T03:20:00.000Z', note: 'สำรวจคู่แข่ง' },
];

describe('workTitle', () => {
  it('says what Claude does, for each kind of order', () => {
    expect(workTitle(job())).toBe('รอ Claude มารับงาน');
    expect(workTitle(job({ status: 'working', kind: 'ideas' }))).toBe('Claude กำลังคิดคอนเทนต์ใหม่');
    expect(workTitle(job({ status: 'working', kind: 'fix' }))).toBe('Claude กำลังแก้ชิ้นนี้');
    expect(workTitle(job({ status: 'working', kind: 'template' }))).toBe(
      'Claude กำลังเตรียมแม่แบบจากชิ้นนี้',
    );
    expect(workTitle(job({ status: 'blocked' }))).toBe('Claude ทำต่อไม่ได้');
  });

  it('knows which orders still run', () => {
    const open = (status: ProductionJob['status']) => isOpen(job({ status }));
    expect([open('queued'), open('working'), open('blocked'), open('done')]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(isOpen(null)).toBe(false);
  });
});

describe('WorkStatus', () => {
  it('lists what was done, with Thai times, and how long ago the latest line was', () => {
    const now = new Date('2026-12-18T03:26:10.000Z');
    render(
      <WorkStatus job={job({ status: 'working', takenAt: AT, steps })} presence={ON} now={now} />,
    );
    const done = screen.getAllByRole('listitem').map((line) => line.textContent);
    expect(done).toEqual(['10:05ดูผลโพสต์เก่า', '10:20สำรวจคู่แข่ง · 6 นาทีที่แล้ว']);
    expect(screen.getByText('· 6 นาทีที่แล้ว', { exact: false }).className).toContain('text-muted');
  });

  it('shows what the team told Claude, only when they said something', () => {
    const { rerender } = render(
      <WorkStatus
        job={job({ status: 'blocked', note: 'x', instruction: 'ลองหาจาก Pixabay ด้วย' })}
        presence={ON}
      />,
    );
    expect(screen.getByText('ทีมบอก Claude:')).toBeTruthy();
    expect(screen.getByText(/ลองหาจาก Pixabay ด้วย/)).toBeTruthy();
    rerender(<WorkStatus job={job({ status: 'blocked', note: 'x' })} presence={ON} />);
    expect(screen.queryByText('ทีมบอก Claude:')).toBeNull();
  });

  it('says nothing of time once the order stopped', () => {
    const now = new Date('2026-12-18T05:00:00.000Z');
    render(
      <WorkStatus job={job({ status: 'blocked', note: 'x', steps })} presence={ON} now={now} />,
    );
    expect(screen.queryByText(/ที่แล้ว/)).toBeNull();
  });

  it('counts the time from now when it is not given', () => {
    vi.useFakeTimers({ now: new Date('2026-12-18T03:20:30.000Z'), toFake: ['Date'] });
    try {
      render(<WorkStatus job={job({ status: 'working', steps })} presence={ON} />);
      expect(screen.getAllByRole('listitem')[1]?.textContent).toBe('10:20สำรวจคู่แข่ง · เมื่อสักครู่');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the idea Claude chose, once there is one', () => {
    const look = { ground: '#fbe571', typeface: 'Mono', motion: 'prints', opening: 'a receipt' };
    const plan = {
      format: 'thing from life',
      message: 'สีเจล 750',
      idea: 'ใบเสร็จที่พิมพ์แล้วหยุดที่ 750',
      rejected: ['ก', 'ข'],
      look,
      material: ['รูปของร้าน'],
      facts: [],
    };
    render(<WorkStatus job={job({ status: 'working', plan, steps })} presence={ON} />);
    expect(screen.getByText('ใบเสร็จที่พิมพ์แล้วหยุดที่ 750')).toBeTruthy();
  });

  it('names the style the piece is made in, and none for ideas', () => {
    render(<WorkStatus job={job({ style: 'cutout-poster' })} presence={ON} />);
    expect(screen.getByText('สไตล์:').parentElement?.textContent).toBe('สไตล์: Cutout Poster');
    cleanup();
    render(<WorkStatus job={job({ kind: 'ideas' })} presence={ON} />);
    expect(screen.queryByText(/สไตล์/)).toBeNull();
  });

  it('says whether the piece starts from a template or is made new', () => {
    render(<WorkStatus job={job({ style: 'cutout-poster', basis: 'template' })} presence={ON} />);
    expect(screen.getByText('สไตล์:').parentElement?.textContent).toBe(
      'สไตล์: Cutout Poster · จากแม่แบบ',
    );
    cleanup();
    render(<WorkStatus job={job({ style: 'cutout-poster', basis: 'new' })} presence={ON} />);
    expect(screen.getByText('สไตล์:').parentElement?.textContent).toBe(
      'สไตล์: Cutout Poster · สร้างใหม่',
    );
  });

  it('says it started before the first report, and how long ago', () => {
    const now = new Date('2026-12-18T03:06:00.000Z');
    render(<WorkStatus job={job({ status: 'working', takenAt: AT })} presence={ON} now={now} />);
    expect(screen.getByText('Claude รับงานแล้วเมื่อ 10:00 · ผ่านไป 6 นาที')).toBeTruthy();
    // No guess at what it is doing before it said so.
    expect(screen.queryByText(/อ่านข้อมูลแบรนด์/)).toBeNull();
    cleanup();
    render(<WorkStatus job={job({ status: 'working' })} presence={ON} now={now} />);
    expect(screen.getByText('Claude รับงานแล้ว')).toBeTruthy();
  });

  it('says the work starts at once when the computer is on', () => {
    render(<WorkStatus job={job()} presence={ON} />);
    expect(screen.getByText('ส่งให้ Claude แล้ว เริ่มทำทันที')).toBeTruthy();
  });

  it('gives the place in line, and how much Claude already has', () => {
    render(
      <WorkStatus job={job()} presence={presence({ waitingJobIds: ['j0', 'j1'], running: 2 })} />,
    );
    expect(screen.getAllByText(/.+/, { selector: 'p' }).map((line) => line.textContent)).toEqual([
      'รอคิว ลำดับที่ 2',
      'Claude กำลังทำ 2 งาน',
    ]);
  });

  it('says plainly when the computer is off, and keeps the place in line', () => {
    render(
      <WorkStatus job={job()} presence={{ ...OFF, running: 2, waitingJobIds: ['j0', 'j1'] }} />,
    );
    const lines = screen.getAllByText(/.+/, { selector: 'p' });
    expect(lines.map((line) => line.textContent)).toEqual([
      'เครื่องที่มี Claude ยังไม่ได้เปิด เปิดเครื่องแล้วงานจะเริ่มเอง',
      'รอคิว ลำดับที่ 2',
    ]);
    expect(lines[0]?.className).toBe('text-warn');
  });

  it('says why nothing starts when the disk is nearly full', () => {
    render(<WorkStatus job={job()} presence={presence({ diskFreeGb: 14.9 })} />);
    expect(screen.getByText('ดิสก์ของเครื่องที่ทำงานใกล้เต็ม งานจะยังไม่เริ่มจนกว่าจะเคลียร์พื้นที่')).toBeTruthy();
  });

  it('says nothing about waiting once Claude took the order', () => {
    render(<WorkStatus job={job({ status: 'working', takenAt: AT })} presence={OFF} />);
    expect(screen.queryByText(/ยังไม่ได้เปิด/)).toBeNull();
  });

  it('shows what is missing, and what was done before it stopped', () => {
    render(
      <WorkStatus job={job({ status: 'blocked', note: 'ไม่มีรูปงานจริง', steps })} presence={ON} />,
    );
    expect(screen.getByRole('alert').textContent).toBe('ไม่มีรูปงานจริง');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });
});

describe('holdUp and placeInLine', () => {
  it('names what stops waiting work: off first, then a full disk', () => {
    expect(holdUp(ON)).toBeUndefined();
    expect(holdUp(presence({ diskFreeGb: 15 }))).toBeUndefined();
    expect(holdUp(presence({ diskFreeGb: 14.9 }))).toMatch(/ดิสก์/);
    expect(holdUp({ ...OFF, diskFreeGb: 1 })).toMatch(/ยังไม่ได้เปิด/);
    expect(holdUp({ online: false, waitingJobIds: [] })).toMatch(/ยังไม่ได้เปิด/);
  });

  it('counts from one, and zero for an order that does not wait', () => {
    expect(placeInLine(job({ id: 'j3' }), presence({ waitingJobIds: ['j1', 'j2', 'j3'] }))).toBe(3);
    expect(placeInLine(job({ id: 'jx' }), ON)).toBe(0);
  });
});

describe('ordersToShow', () => {
  const blocked = job({ id: 'b1', status: 'blocked', note: 'ส่งตรวจไม่ได้' });
  const statusOf = (status: string | undefined) => (id: string) =>
    id === 'i1' ? status : undefined;

  it.each(['idea', 'draft', 'changes_requested'])(
    'keeps a stopped order while its piece is %s',
    (status) => {
      expect(ordersToShow([blocked], statusOf(status))).toEqual([blocked]);
    },
  );

  it.each(['in_review', 'client_review', 'approved', 'scheduled', 'published', 'archived'])(
    'drops a stopped order once its piece is %s',
    (status) => {
      expect(ordersToShow([blocked], statusOf(status))).toEqual([]);
    },
  );

  it('drops a stopped order whose piece is no longer listed', () => {
    expect(ordersToShow([blocked], statusOf(undefined))).toEqual([]);
  });

  it('keeps orders in the queue or at work, and an order for the whole brand', () => {
    const { itemId: _none, ...brandWide } = job({ id: 'b2', kind: 'ideas', status: 'blocked' });
    const others = [
      job({ id: 'q', status: 'queued' }),
      job({ id: 'w', status: 'working' }),
      brandWide,
    ];
    expect(ordersToShow(others, statusOf('in_review'))).toEqual(others);
  });
});

describe('QueueSummary', () => {
  const show = (jobs: readonly ProductionJob[], helper = ON, now?: Date) =>
    render(
      <QueueSummary
        jobs={jobs}
        titleOf={(id) => (id === 'i1' ? 'เล็บสุภาพ' : undefined)}
        base="/content"
        presence={helper}
        {...(now !== undefined && { now })}
      />,
    );

  it('is not there when nothing is ordered', () => {
    expect(show([]).container.innerHTML).toBe('');
  });

  it('links to the work and counts what waits', () => {
    const { itemId: _none, ...brandJob } = job({ id: 'j2', kind: 'ideas', status: 'working' });
    show([
      job({ status: 'blocked', note: 'ไม่มีรูปงานจริง' }),
      brandJob,
      job({ id: 'j3' }),
      job({ id: 'j4' }),
    ]);
    expect(
      screen.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['Claude ทำต่อไม่ได้: เล็บสุภาพ', '/content/i1'],
      ['Claude กำลังคิดคอนเทนต์ใหม่', '/content/new'],
    ]);
    expect(screen.getByText('ไม่มีรูปงานจริง')).toBeTruthy();
    expect(screen.getByText('ส่งให้ Claude แล้ว 2 งาน · เริ่มทำทันที')).toBeTruthy();
    // Each is a bordered, 44 px pill with an arrow, never bare or underlined text.
    for (const link of screen.getAllByRole('link')) {
      expect(link.className).toContain('border');
      expect(link.className).toContain('min-h-11');
      expect(link.className).not.toContain('underline');
      expect(link.querySelector('svg')).not.toBeNull();
    }
  });

  it('says how long ago Claude last said what it does', () => {
    const now = new Date('2026-12-18T04:30:00.000Z');
    show([job({ status: 'working', note: 'สำรวจคู่แข่ง', steps })], ON, now);
    expect(screen.getByText('สำรวจคู่แข่ง · 1 ชั่วโมง 10 นาทีที่แล้ว')).toBeTruthy();
  });

  it('says how much Claude has going', () => {
    show([job()], presence({ running: 3 }));
    expect(screen.getByText('ส่งให้ Claude แล้ว 1 งาน · Claude กำลังทำ 3 งาน')).toBeTruthy();
  });

  it('says why the queue stands still', () => {
    show([job()], OFF);
    const line = screen.getByText(/รอ 1 งาน/);
    expect(line.textContent).toBe('รอ 1 งาน · เครื่องที่มี Claude ยังไม่ได้เปิด เปิดเครื่องแล้วงานจะเริ่มเอง');
    expect(line.className).toBe('text-warn');
  });
});

describe('LearnedView', () => {
  it('leaves out what there is nothing to say about', () => {
    render(<LearnedView learned={{ worked: ['คลิปก่อนและหลัง'], notWorked: [], gaps: ['โฆษณา'] }} />);
    expect(screen.getAllByRole('heading').map((title) => title.textContent)).toEqual([
      'ที่ได้ผลดี',
      'ข้อมูลที่ยังขาด',
    ]);
  });
});
