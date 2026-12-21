// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Approval, ContentItem } from '../server/api/client';
import { moduleDecisionHref } from './approval-links';
import {
  contentActionLabel,
  contentAudienceLabel,
  contentLanguageLabel,
  contentStatusLabel,
  findingFieldLabel,
} from './content-labels';
import {
  bangkokDate,
  bangkokTime,
  ContentArchive,
  ContentBrief,
  ContentCalendarView,
  ContentPreview,
  ContentSummaryTable,
  datesBetween,
  engagementRate,
  GuardrailFindings,
  mergeSpans,
  segments,
} from './content-view';

afterEach(cleanup);

const T = '01938f3e-0000-7000-8000-000000000001';
const B = '01938f3e-0000-7000-8000-000000000002';

function item(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id: '01938f3e-0000-7000-8000-0000000000c1',
    brandId: B,
    format: 'caption',
    channel: 'instagram',
    audience: 'b2c',
    language: 'th',
    title: 'Sound bath วันอาทิตย์',
    body: 'มาพักกับเสียงชามร้อง ช่วยรักษาโรคนอนไม่หลับ',
    hashtags: ['soundbath', 'รักษา'],
    mediaLinks: [],
    status: 'draft',
    allowedActions: ['submit', 'archive'],
    trendSignalIds: [],
    campaign: 'ct-0000000000c1',
    createdBy: { type: 'user', id: 'u' },
    createdAt: '2026-12-02T03:00:00.000Z',
    updatedAt: '2026-12-02T03:00:00.000Z',
    ...overrides,
  };
}

const BODY_AT = item().body.indexOf('รักษาโรค');
const CHECKED = item({
  status: 'in_review',
  mediaNotes: 'คลิปรักษา',
  guardrailCheck: {
    profileVersion: 3,
    checkedAt: '2026-12-02T03:00:00.000Z',
    findings: [
      { kind: 'avoid_term', term: 'รักษา', field: 'body', start: BODY_AT, end: BODY_AT + 5 },
      {
        kind: 'prohibited_claim',
        term: 'รักษาโรค',
        field: 'body',
        start: BODY_AT,
        end: BODY_AT + 8,
      },
      { kind: 'avoid_term', term: 'รักษา', field: 'hashtags', index: 1, start: 0, end: 5 },
      { kind: 'avoid_term', term: 'รักษา', field: 'media_notes', start: 4, end: 9 },
      { kind: 'avoid_term', term: 'Sound', field: 'title', start: 0, end: 5 },
    ],
    missingDisclaimers: ['ไม่ใช่การรักษาทางการแพทย์'],
    truncated: true,
  },
});

describe('spans and segments', () => {
  it('merges overlapping and repeated spans and clips them to the text', () => {
    expect(
      mergeSpans(
        [
          { start: 5, end: 9 },
          { start: 0, end: 2 },
          { start: 1, end: 3 },
          { start: 5, end: 9 },
          { start: 8, end: 40 },
          { start: -3, end: 0 },
        ],
        12,
      ),
    ).toEqual([
      { start: 0, end: 3 },
      { start: 5, end: 12 },
    ]);
  });

  it('cuts the text into plain and marked pieces in order', () => {
    expect(segments('abcdef', [{ start: 1, end: 3 }])).toEqual([
      { text: 'a', marked: false },
      { text: 'bc', marked: true },
      { text: 'def', marked: false },
    ]);
    expect(segments('abc', [{ start: 0, end: 3 }])).toEqual([{ text: 'abc', marked: true }]);
    expect(segments('abc', [])).toEqual([{ text: 'abc', marked: false }]);
  });
});

describe('Bangkok dates', () => {
  it('reads dates and times in Bangkok and lists the days of a window', () => {
    expect(bangkokDate('2026-12-06T17:30:00.000Z')).toBe('2026-12-07');
    expect(bangkokTime('2026-12-06T12:05:00.000Z')).toBe('19:05');
    expect(datesBetween('2026-11-30', '2026-12-03')).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
  });
});

describe('ContentArchive', () => {
  it('lists archived items, or says there are none', () => {
    render(<ContentArchive items={[item({ status: 'archived' })]} itemHref={(id) => id} />);
    expect(screen.getByRole('list', { name: 'คอนเทนต์ในคลัง' })).toBeTruthy();
    cleanup();
    render(<ContentArchive items={[]} itemHref={(id) => id} />);
    expect(screen.getByText('ยังไม่มีคอนเทนต์ในคลัง')).toBeTruthy();
  });
});

describe('what is posted', () => {
  it('leaves the title and the notes for the maker out of the caption', () => {
    const { container } = render(<ContentPreview item={CHECKED} captionOnly />);
    expect(container.textContent).toContain('มาพักกับเสียงชามร้อง');
    expect(container.textContent).not.toContain('Sound bath วันอาทิตย์');
    expect(container.textContent).not.toContain('คลิปรักษา');
    cleanup();
    render(<ContentBrief item={CHECKED} />);
    expect(screen.getByText('คลิปรักษา')).toBeTruthy();
  });
});

describe('GuardrailFindings', () => {
  it('shows every finding with its words, the cut and the missing disclaimers', () => {
    render(<GuardrailFindings item={CHECKED} />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('พบคำที่ต้องตรวจ 5 จุด (แสดง 100 จุดแรก)');
    expect(alert.textContent).toContain('คำกล่าวอ้างต้องห้าม');
    expect(alert.textContent).toContain('ในแฮชแท็ก');
    expect(within(alert).getAllByText('รักษาโรค', { selector: 'q' })).toHaveLength(1);
    expect(screen.getByText('ไม่ใช่การรักษาทางการแพทย์')).toBeTruthy();
    expect(screen.getByText(/โปรไฟล์แบรนด์เวอร์ชัน 3/)).toBeTruthy();
  });

  it('says when the item is clean, and when it was never checked', () => {
    render(
      <GuardrailFindings
        item={item({
          guardrailCheck: {
            profileVersion: 1,
            checkedAt: '2026-12-02T03:00:00.000Z',
            findings: [],
            missingDisclaimers: [],
            truncated: false,
          },
        })}
      />,
    );
    expect(screen.getByRole('status').textContent).toBe('ไม่พบคำต้องห้าม และมีข้อความกำกับครบ');
    cleanup();
    render(<GuardrailFindings item={item()} />);
    expect(screen.getByText(/ยังไม่ได้ตรวจคำต้องห้าม/)).toBeTruthy();
  });
});

describe('ContentPreview', () => {
  it('marks the findings in the title, body, hashtags and media notes', () => {
    render(<ContentPreview item={{ ...CHECKED, mediaLinks: ['https://drive.example.com/a'] }} />);
    const marks = screen.getAllByLabelText(/^คำที่ต้องตรวจ: /).map((mark) => mark.textContent);
    expect(marks).toEqual(['Sound', 'รักษาโรค', 'รักษา', 'รักษา']);
    expect(screen.getByRole('link', { name: 'https://drive.example.com/a' })).toBeTruthy();
  });

  it('says when there are no words yet', () => {
    render(<ContentPreview item={item({ body: '', hashtags: [] })} />);
    expect(screen.getByText('ยังไม่มีเนื้อหา')).toBeTruthy();
  });
});

describe('ContentCalendarView', () => {
  it('places items on their Bangkok day with the time, Monday first', () => {
    render(
      <ContentCalendarView
        calendar={{
          period: 'week',
          from: '2026-11-30',
          to: '2026-12-07',
          items: [
            item({ plannedAt: '2026-12-06T16:30:00.000Z', title: 'Sunday night' }),
            item({ id: 'x3', plannedAt: '2026-11-29T17:30:00.000Z', title: 'Monday early' }),
            item({ id: 'x4', title: 'Unplanned' }),
          ],
        }}
        itemHref={(id) => `/items/${id}`}
      />,
    );
    const days = within(screen.getByRole('list', { name: 'ปฏิทินคอนเทนต์' })).getAllByRole('listitem');
    expect(days).toHaveLength(7);
    expect(days[0]?.textContent).toContain('00:30');
    expect(days[0]?.textContent).toContain('Monday early');
    expect(days[6]?.textContent).toContain('23:30');
    expect(screen.queryByText('Unplanned')).toBeNull();
  });

  it('pads a month so its first day sits under its weekday', () => {
    render(
      <ContentCalendarView
        calendar={{ period: 'month', from: '2026-12-01', to: '2027-01-01', items: [] }}
        itemHref={(id) => id}
      />,
    );
    const cells = screen.getByRole('list', { name: 'ปฏิทินคอนเทนต์' }).querySelectorAll('li');
    // 1 December 2026 is a Tuesday: one blank Monday, then 31 days.
    expect(cells).toHaveLength(32);
    expect(cells[0]?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('ContentSummaryTable', () => {
  it('shows results per format and channel with the engagement rate', () => {
    render(
      <ContentSummaryTable
        rows={[
          {
            format: 'reel_script',
            channel: 'tiktok',
            published: 3,
            measured: 2,
            reach: 5000,
            engagements: 400,
            linkClicks: 30,
            bookings: 3,
            saves: 55,
            shares: 8,
          },
        ]}
      />,
    );
    const row = screen.getAllByRole('row')[1];
    expect(row?.textContent).toContain('สคริปต์ Reel / คลิปสั้น');
    expect(row?.textContent).toContain('TikTok');
    expect(row?.textContent).toContain('55');
    expect(row?.textContent).toContain('8.0%');
  });

  it('says when nothing was published', () => {
    render(<ContentSummaryTable rows={[]} />);
    expect(screen.getByText('ยังไม่มีคอนเทนต์ที่เผยแพร่ในช่วงนี้')).toBeTruthy();
  });

  it('computes the engagement rate only with reach', () => {
    expect(engagementRate({ reach: 0, engagements: 3 })).toBe('-');
    expect(engagementRate({ reach: 3, engagements: 1 })).toBe('33.3%');
  });
});

describe('labels and links', () => {
  it('names every status, action and field in Thai, unknown values as-is', () => {
    expect(contentStatusLabel('changes_requested')).toBe('ต้องแก้');
    expect(contentActionLabel('revise')).toBe('นำกลับมาแก้ไข');
    expect(contentAudienceLabel('b2b')).toBe('องค์กร (B2B)');
    expect(contentLanguageLabel('en')).toBe('อังกฤษ');
    expect(findingFieldLabel('media_notes')).toBe('บันทึกสื่อ');
    expect(contentStatusLabel('teleported')).toBe('teleported');
  });

  it('links a content review to its item page, and nothing else', () => {
    const approval = (overrides: Partial<Approval>): Approval => ({
      id: '01938f3e-0000-7000-8000-0000000000a1',
      kind: 'content.review',
      subject: { type: 'content_item', id: '01938f3e-0000-7000-8000-0000000000c1' },
      status: 'pending',
      requestedBy: { type: 'user', id: 'u' },
      payload: { brandId: B },
      createdAt: '2026-12-02T03:00:00.000Z',
      ...overrides,
    });
    expect(moduleDecisionHref(T, approval({}))).toBe(
      `/t/${T}/brands/${B}/content/01938f3e-0000-7000-8000-0000000000c1`,
    );
    expect(moduleDecisionHref(T, approval({ kind: 'media.budget_change' }))).toBeUndefined();
    const lesson = '01938f3e-0000-7000-8000-0000000000d3';
    expect(
      moduleDecisionHref(
        T,
        approval({ kind: 'growth.lesson', subject: { type: 'lesson', id: lesson } }),
      ),
    ).toBe(`/t/${T}/brands/${B}/growth#lesson-${lesson}`);
    expect(
      moduleDecisionHref(
        T,
        approval({ kind: 'growth.lesson', subject: { type: 'lesson', id: 'nope' } }),
      ),
    ).toBeUndefined();
    const persona = '01938f3e-0000-7000-8000-0000000000e3';
    expect(
      moduleDecisionHref(
        T,
        approval({ kind: 'insight.persona', subject: { type: 'persona', id: persona } }),
      ),
    ).toBe(`/t/${T}/brands/${B}/audience#persona-${persona}`);
    expect(
      moduleDecisionHref(
        T,
        approval({ kind: 'insight.persona', subject: { type: 'persona', id: 'nope' } }),
      ),
    ).toBeUndefined();
    const plannerExport = '01938f3e-0000-7000-8000-0000000000f7';
    expect(
      moduleDecisionHref(
        T,
        approval({
          kind: 'insight.planner_export',
          subject: { type: 'planner_export', id: plannerExport },
        }),
      ),
    ).toBe(`/t/${T}/brands/${B}/audience#planner-export-${plannerExport}`);
    expect(
      moduleDecisionHref(
        T,
        approval({
          kind: 'insight.planner_export',
          subject: { type: 'planner_export', id: '../x#y' },
        }),
      ),
    ).toBeUndefined();
    for (const kind of [
      'web.research.dossier_approved',
      'web.launch.research_approved',
      'web.launch.personas_confirmed',
    ]) {
      expect(
        moduleDecisionHref(
          T,
          approval({ kind, subject: { type: 'research_program', id: persona } }),
        ),
      ).toBe(`/t/${T}/brands/${B}/research#gate`);
    }
    expect(moduleDecisionHref(T, approval({ payload: { brandId: '../x' } }))).toBeUndefined();
    expect(moduleDecisionHref(T, approval({ payload: {} }))).toBeUndefined();
    expect(
      moduleDecisionHref(T, approval({ subject: { type: 'content_item', id: 'post-1' } })),
    ).toBeUndefined();
  });
});

describe('ContentBrief', () => {
  it('shows the brief, the campaign and the tracking link to copy', () => {
    render(
      <ContentBrief
        item={item({
          goal: 'booking_request',
          hook: 'ปีนี้เหนื่อยไหม?',
          hookType: 'question',
          trendSignalIds: ['01938f3e-0000-7000-8000-0000000000f1'],
          variantGroup: 'ny-hook',
          variantLabel: 'a',
          trackingLink: 'https://brand.example/book?utm_campaign=ct-0000000000c1',
        })}
      />,
    );
    expect(screen.getByText('ขอจอง')).toBeTruthy();
    expect(screen.getByText('คำถาม')).toBeTruthy();
    expect(screen.getByText('ny-hook · เวอร์ชัน a')).toBeTruthy();
    expect(screen.getByText('ct-0000000000c1')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(/ลิงก์ติดตาม/).value).toBe(
      'https://brand.example/book?utm_campaign=ct-0000000000c1',
    );
  });

  it('explains a missing link: website items never carry UTM, others need a landing page', () => {
    const { unmount } = render(
      <ContentBrief item={item({ channel: 'website', format: 'blog_post', variantGroup: 'g' })} />,
    );
    expect(screen.getByText(/ไม่ใส่ UTM/)).toBeTruthy();
    expect(screen.getByText('g')).toBeTruthy();
    unmount();
    render(<ContentBrief item={item()} />);
    expect(screen.getByText(/ตั้งหน้า landing/)).toBeTruthy();
  });
});
