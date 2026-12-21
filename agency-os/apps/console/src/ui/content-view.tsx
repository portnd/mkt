import Link from 'next/link';
import type { ReactNode } from 'react';
import type {
  ContentCalendar,
  ContentItem,
  ContentSummaryRow,
  GuardrailFinding,
} from '../server/api/client';
import { Badge, Card, EmptyState, INPUT_CLASS } from './components';
import {
  contentChannelLabel,
  contentFormatLabel,
  contentGoalLabel,
  contentStatusLabel,
  findingFieldLabel,
  findingKindLabel,
  hookTypeLabel,
  STATUS_TONE,
} from './content-labels';
import { formatDateTime, formatNumber } from './format';

/**
 * The Content Engine's views (ADR 0037): the guardrail findings marked in
 * the text, the calendar in Bangkok time and results per format and channel.
 */

interface Span {
  readonly start: number;
  readonly end: number;
}

/** Sorted, non-overlapping spans inside the text (findings may overlap or repeat). */
export function mergeSpans(spans: readonly Span[], length: number): Span[] {
  const sorted = spans
    .map((span) => ({ start: Math.max(0, span.start), end: Math.min(length, span.end) }))
    .filter((span) => span.start < span.end)
    .sort((a, b) => (a.start === b.start ? a.end - b.end : a.start - b.start));
  const merged: Span[] = [];
  for (const span of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && span.start <= last.end) {
      merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, span.end) };
    } else {
      merged.push(span);
    }
  }
  return merged;
}

/** The text cut into plain and marked pieces, in order. */
export function segments(
  text: string,
  spans: readonly Span[],
): { readonly text: string; readonly marked: boolean }[] {
  const pieces: { text: string; marked: boolean }[] = [];
  let at = 0;
  for (const span of mergeSpans(spans, text.length)) {
    if (span.start > at) pieces.push({ text: text.slice(at, span.start), marked: false });
    pieces.push({ text: text.slice(span.start, span.end), marked: true });
    at = span.end;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), marked: false });
  return pieces;
}

/** Text with the given spans marked, for the reviewer's eye and for screen readers. */
export function HighlightedText({
  text,
  spans,
}: {
  readonly text: string;
  readonly spans: readonly Span[];
}): ReactNode {
  return (
    <>
      {segments(text, spans).map((piece, index) =>
        piece.marked ? (
          <mark
            // Pieces never move within one render, so the index identifies them.
            key={index}
            className="rounded bg-bad-soft px-0.5 text-bad"
            aria-label={`คำที่ต้องตรวจ: ${piece.text}`}
          >
            {piece.text}
          </mark>
        ) : (
          <span key={index}>{piece.text}</span>
        ),
      )}
    </>
  );
}

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

/** The Bangkok calendar date (YYYY-MM-DD) of an ISO time. */
export function bangkokDate(iso: string): string {
  return new Date(new Date(iso).getTime() + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
}

/** The Bangkok clock time (HH:mm) of an ISO time. */
export function bangkokTime(iso: string): string {
  return new Date(new Date(iso).getTime() + BANGKOK_OFFSET_MS).toISOString().slice(11, 16);
}

/** Every date from `from` up to, not including, `to` (YYYY-MM-DD). */
export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (
    let day = new Date(`${from}T00:00:00Z`);
    day.toISOString().slice(0, 10) < to && dates.length < 62;
    day = new Date(day.getTime() + 24 * 60 * 60 * 1000)
  ) {
    dates.push(day.toISOString().slice(0, 10));
  }
  return dates;
}

const WEEKDAY = new Intl.DateTimeFormat('th-TH', { weekday: 'short', timeZone: 'UTC' });
const DAY_MONTH = new Intl.DateTimeFormat('th-TH', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

function ItemCard({
  item,
  href,
  showTime = false,
}: {
  readonly item: ContentItem;
  readonly href: string;
  readonly showTime?: boolean;
}): ReactNode {
  const findings = item.guardrailCheck?.findings.length ?? 0;
  return (
    <Link
      href={href}
      className="block rounded-md border border-line bg-panel p-3 text-sm hover:border-ink"
    >
      <span className="block font-medium text-ink">{item.title}</span>
      <span className="mt-1 block text-xs text-muted">
        {showTime && item.plannedAt !== undefined ? `${bangkokTime(item.plannedAt)} · ` : ''}
        {contentFormatLabel(item.format)} · {contentChannelLabel(item.channel)}
      </span>
      <span className="mt-2 flex flex-wrap gap-1">
        {showTime ? (
          <Badge tone={STATUS_TONE[item.status]}>{contentStatusLabel(item.status)}</Badge>
        ) : null}
        {findings > 0 ? <Badge tone="danger">พบคำที่ต้องตรวจ {findings}</Badge> : null}
        {!showTime && item.plannedAt !== undefined ? (
          <Badge tone="info">{formatDateTime(item.plannedAt)}</Badge>
        ) : null}
      </span>
    </Link>
  );
}

/** Archived items, newest first; they keep their history and their live URL. */
export function ContentArchive({
  items,
  itemHref,
}: {
  readonly items: readonly ContentItem[];
  readonly itemHref: (id: string) => string;
}): ReactNode {
  if (items.length === 0) return <EmptyState>ยังไม่มีคอนเทนต์ในคลัง</EmptyState>;
  return (
    <ul className="grid gap-2 md:grid-cols-3" aria-label="คอนเทนต์ในคลัง">
      {items.map((item) => (
        <li key={item.id}>
          <ItemCard item={item} href={itemHref(item.id)} />
        </li>
      ))}
    </ul>
  );
}

function fieldText(item: ContentItem, finding: GuardrailFinding): string {
  if (finding.field === 'title') return item.title;
  if (finding.field === 'body') return item.body;
  if (finding.field === 'media_notes') return item.mediaNotes ?? '';
  return item.hashtags[finding.index ?? 0] ?? '';
}

/**
 * The last guardrail check, prominently: each finding with its words in context, and the
 * required disclaimers the text lacks. A safety net under the reviewer's own reading.
 */
export function GuardrailFindings({ item }: { readonly item: ContentItem }): ReactNode {
  const check = item.guardrailCheck;
  if (check === undefined) {
    return (
      <p className="rounded-md bg-panel px-3 py-2 text-sm text-muted">
        ยังไม่ได้ตรวจคำต้องห้ามกับโปรไฟล์แบรนด์ฉบับที่อนุมัติ (ระบบตรวจให้อัตโนมัติเมื่อส่งตรวจ)
      </p>
    );
  }
  const clean = check.findings.length === 0 && check.missingDisclaimers.length === 0;
  return (
    <section aria-label="ผลตรวจคำต้องห้าม" className="space-y-3">
      <p className="text-xs text-muted">
        ตรวจกับโปรไฟล์แบรนด์เวอร์ชัน {check.profileVersion} เมื่อ {formatDateTime(check.checkedAt)}
      </p>
      {clean ? (
        <p role="status" className="rounded-md bg-ok-soft px-3 py-2 text-sm text-ok">
          ไม่พบคำต้องห้าม และมีข้อความกำกับครบ
        </p>
      ) : null}
      {check.findings.length > 0 ? (
        <div role="alert" className="rounded-md border border-bad/40 bg-bad-soft p-3">
          <p className="mb-2 text-sm font-semibold text-bad">
            พบคำที่ต้องตรวจ {check.findings.length} จุด
            {check.truncated ? ' (แสดง 100 จุดแรก)' : ''}
          </p>
          <ul className="space-y-1 text-sm text-bad">
            {check.findings.map((finding, index) => (
              <li
                key={`${finding.field}-${String(finding.index ?? 0)}-${String(finding.start)}-${String(index)}`}
              >
                <Badge tone="danger">{findingKindLabel(finding.kind)}</Badge> &ldquo;{finding.term}
                &rdquo; ใน{findingFieldLabel(finding.field)}:{' '}
                <q>{fieldText(item, finding).slice(finding.start, finding.end)}</q>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {check.missingDisclaimers.length > 0 ? (
        <div className="rounded-md border border-warn/40 bg-warn-soft p-3 text-sm text-warn">
          <p className="mb-1 font-semibold">ยังไม่มีข้อความกำกับที่แบรนด์กำหนด</p>
          <ul className="list-disc pl-5">
            {check.missingDisclaimers.map((disclaimer) => (
              <li key={disclaimer}>{disclaimer}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** The item's words with every finding marked where it is. */
export function ContentPreview({
  item,
  captionOnly = false,
}: {
  readonly item: ContentItem;
  /** Only what is posted: the page shows the title itself, and the notes are for the maker. */
  readonly captionOnly?: boolean;
}): ReactNode {
  const findings = item.guardrailCheck?.findings ?? [];
  const spansIn = (field: GuardrailFinding['field'], index?: number) =>
    findings.filter(
      (finding) => finding.field === field && (index === undefined || finding.index === index),
    );
  return (
    <div className="space-y-3">
      {captionOnly ? null : (
        <h3 className="text-lg font-semibold">
          <HighlightedText text={item.title} spans={spansIn('title')} />
        </h3>
      )}
      {item.body === '' ? (
        <p className="text-sm text-muted">ยังไม่มีเนื้อหา</p>
      ) : (
        <div className="text-sm leading-relaxed whitespace-pre-wrap text-ink">
          <HighlightedText text={item.body} spans={spansIn('body')} />
        </div>
      )}
      {item.hashtags.length > 0 ? (
        <p className="flex flex-wrap gap-2 text-sm text-accent">
          {item.hashtags.map((tag, index) => (
            <span key={tag}>
              #<HighlightedText text={tag} spans={spansIn('hashtags', index)} />
            </span>
          ))}
        </p>
      ) : null}
      {captionOnly || item.mediaNotes === undefined ? null : (
        <p className="rounded-md bg-panel p-3 text-sm text-ink">
          <span className="font-medium">สื่อที่ใช้: </span>
          <HighlightedText text={item.mediaNotes} spans={spansIn('media_notes')} />
        </p>
      )}
      {item.mediaLinks.length > 0 ? (
        <ul className="list-disc pl-5 text-sm">
          {item.mediaLinks.map((link) => (
            <li key={link}>
              <a
                href={link}
                rel="noopener noreferrer"
                target="_blank"
                className="text-accent underline"
              >
                {link}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * The creator brief and how results come back (ADR 0040): the lead goal, the hook, the trends it
 * builds on, the A/B variant, and the tagged link to post so GA4 attributes visits to the item.
 */
export function ContentBrief({ item }: { readonly item: ContentItem }): ReactNode {
  const rows: readonly (readonly [string, string])[] = [
    ['โจทย์งาน', item.mediaNotes ?? '—'],
    ['เป้าหมายลีด', item.goal === undefined ? '—' : contentGoalLabel(item.goal)],
    ['ฮุก', item.hook ?? '—'],
    ['ประเภทฮุก', item.hookType === undefined ? '—' : hookTypeLabel(item.hookType)],
    ['เทรนด์ที่ใช้', item.trendSignalIds.length === 0 ? '—' : item.trendSignalIds.join(', ')],
    [
      'ทดสอบ A/B',
      item.variantGroup === undefined
        ? '—'
        : `${item.variantGroup}${item.variantLabel === undefined ? '' : ` · เวอร์ชัน ${item.variantLabel}`}`,
    ],
    ['แคมเปญ UTM', item.campaign],
  ];
  return (
    <div className="space-y-3 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="break-words whitespace-pre-line text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {item.trackingLink === undefined ? (
        <p className="text-muted">
          {item.channel === 'website'
            ? 'คอนเทนต์บนเว็บไซต์ของแบรนด์ไม่ใส่ UTM (จะทับแหล่งที่มาจริงของผู้เข้าชม)'
            : 'ยังไม่มีลิงก์ติดตาม: ตั้งหน้า landing ของแบรนด์ในผลลัพธ์ > อะไรได้ผล'}
        </p>
      ) : (
        <div>
          <label htmlFor={`link-${item.id}`} className="mb-1 block text-muted">
            ลิงก์ติดตาม (ใช้ลิงก์นี้ในโพสต์ เพื่อให้นับลีดกลับมาที่ชิ้นงานนี้)
          </label>
          <input
            id={`link-${item.id}`}
            readOnly
            value={item.trackingLink}
            className={`${INPUT_CLASS} font-mono text-xs`}
          />
        </div>
      )}
    </div>
  );
}

/** A week or a month of planned items, day by day in Bangkok time. */
export function ContentCalendarView({
  calendar,
  itemHref,
}: {
  readonly calendar: ContentCalendar;
  readonly itemHref: (id: string) => string;
}): ReactNode {
  const days = datesBetween(calendar.from, calendar.to);
  const byDay = new Map<string, ContentItem[]>();
  for (const item of calendar.items) {
    if (item.plannedAt === undefined) continue;
    const day = bangkokDate(item.plannedAt);
    byDay.set(day, [...(byDay.get(day) ?? []), item]);
  }
  // A month starts on its own weekday: blank cells keep the columns Monday to Sunday.
  const lead =
    calendar.period === 'month' ? (new Date(`${calendar.from}T00:00:00Z`).getUTCDay() + 6) % 7 : 0;
  return (
    <ol className="grid gap-2 md:grid-cols-7" aria-label="ปฏิทินคอนเทนต์">
      {Array.from({ length: lead }, (_, index) => (
        <li key={`lead-${String(index)}`} aria-hidden="true" className="hidden md:block" />
      ))}
      {days.map((day) => {
        const date = new Date(`${day}T00:00:00Z`);
        const items = byDay.get(day) ?? [];
        return (
          <li key={day} className="min-h-24 rounded-md border border-line bg-panel p-2">
            <p className="mb-2 text-xs font-medium text-muted">
              {WEEKDAY.format(date)} {DAY_MONTH.format(date)}
            </p>
            <div className="space-y-2">
              {items.map((item) => (
                <ItemCard key={item.id} item={item} href={itemHref(item.id)} showTime />
              ))}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Engagements per reach as a percentage with one decimal, or "-" without reach. */
export function engagementRate(row: Pick<ContentSummaryRow, 'reach' | 'engagements'>): string {
  if (row.reach === 0) return '-';
  return `${(Math.round((row.engagements / row.reach) * 1000) / 10).toFixed(1)}%`;
}

/** Results per format and channel for the items published in a period. */
export function ContentSummaryTable({
  rows,
}: {
  readonly rows: readonly ContentSummaryRow[];
}): ReactNode {
  if (rows.length === 0) {
    return <EmptyState>ยังไม่มีคอนเทนต์ที่เผยแพร่ในช่วงนี้</EmptyState>;
  }
  return (
    <Card>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">ผลลัพธ์ตามรูปแบบและช่องทาง</caption>
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-2 pr-4">รูปแบบ</th>
              <th className="py-2 pr-4">ช่องทาง</th>
              <th className="py-2 pr-4 text-right">เผยแพร่</th>
              <th className="py-2 pr-4 text-right">มีผลลัพธ์</th>
              <th className="py-2 pr-4 text-right">การเข้าถึง</th>
              <th className="py-2 pr-4 text-right">การมีส่วนร่วม</th>
              <th className="py-2 pr-4 text-right">อัตรามีส่วนร่วม</th>
              <th className="py-2 pr-4 text-right">เซฟ</th>
              <th className="py-2 pr-4 text-right">แชร์</th>
              <th className="py-2 pr-4 text-right">คลิกลิงก์</th>
              <th className="py-2 text-right">การจอง</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.format}-${row.channel}`} className="border-t border-line">
                <td className="py-2 pr-4">{contentFormatLabel(row.format)}</td>
                <td className="py-2 pr-4">{contentChannelLabel(row.channel)}</td>
                <td className="py-2 pr-4 text-right">{formatNumber(row.published)}</td>
                <td className="py-2 pr-4 text-right">{formatNumber(row.measured)}</td>
                <td className="py-2 pr-4 text-right">{formatNumber(row.reach)}</td>
                <td className="py-2 pr-4 text-right">{formatNumber(row.engagements)}</td>
                <td className="py-2 pr-4 text-right">{engagementRate(row)}</td>
                <td className="py-2 pr-4 text-right">{formatNumber(row.saves)}</td>
                <td className="py-2 pr-4 text-right">{formatNumber(row.shares)}</td>
                <td className="py-2 pr-4 text-right">{formatNumber(row.linkClicks)}</td>
                <td className="py-2 text-right">{formatNumber(row.bookings)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
