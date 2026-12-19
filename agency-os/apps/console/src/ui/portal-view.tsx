import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Booking, MetricSummary } from '../server/api/client';
import { bangkokDate } from '../server/booking/time';
import type { PendingApprovals } from '../server/portal/loaders';
import { approvalPath } from '../server/portal/handlers';
import type { PipelineHeadline } from '../server/portal/view';
import { Badge, Card, CHIP_CLASS, EmptyState, GO_CLASS, ICON, Icon } from './components';
import {
  formatAmount,
  formatDate,
  formatDateTime,
  formatDay,
  formatMoney,
  formatTime,
} from './format';
import { bookingStatusLabel, metricLabel } from './labels';
import { channelLabel as pipelineChannelLabel } from './pipeline-labels';
import { Change } from './weekly-report';

/**
 * The Client Portal's building blocks (ADR 0039): plain, large and readable on a phone. Every
 * figure is the API's own; these only format it.
 */

/** "Agency staff, seeing the portal as your own role" and the way back to the console. */
export function PreviewBanner({
  role,
  consoleHref,
}: {
  readonly role: string;
  readonly consoleHref: string;
}): ReactNode {
  return (
    <div
      role="note"
      className="border-b border-warn/40 bg-warn-soft px-4 py-2 text-center text-sm text-warn"
    >
      คุณกำลังดูมุมมองลูกค้าในฐานะ{role} สิ่งที่เห็นและกดได้เป็นไปตามสิทธิ์ของคุณเอง{' '}
      <Link href={consoleHref} className={`${CHIP_CLASS} ml-1 font-medium`}>
        <Icon path={ICON.back} className="size-4" />
        กลับไปที่คอนโซล
      </Link>
    </div>
  );
}

/** One number with a caption, optionally a link to where it comes from. */
export function StatTile({
  label,
  value,
  href,
  hint,
}: {
  readonly label: string;
  readonly value: string;
  readonly href?: string;
  readonly hint?: string;
}): ReactNode {
  const body = (
    <>
      <span className="block text-sm text-muted">{label}</span>
      <span className="mt-1 block text-2xl font-semibold text-ink tabular-nums">{value}</span>
      {hint === undefined ? null : <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </>
  );
  const box = 'block rounded-lg border border-line bg-panel p-4';
  return href === undefined ? (
    <div className={box}>{body}</div>
  ) : (
    <Link href={href} className={`${box} hover:border-ink`}>
      {body}
    </Link>
  );
}

/** The week's metrics as tiles: this week, and the change from last week. */
export function KeyNumbers({ metrics }: { readonly metrics: readonly MetricSummary[] }): ReactNode {
  if (metrics.length === 0) {
    return <EmptyState>ยังไม่มีตัวเลขของสัปดาห์นี้ ทีมงานกำลังเชื่อมแหล่งข้อมูลให้</EmptyState>;
  }
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {metrics.map((row) => (
        <li
          key={`${row.metric}\u001f${row.currency ?? ''}`}
          className="rounded-lg border border-line bg-panel p-4"
          aria-label={metricLabel(row.metric)}
        >
          <span className="block text-sm text-muted">{metricLabel(row.metric)}</span>
          <span className="mt-1 block text-xl font-semibold text-ink tabular-nums">
            {formatAmount(row.thisWeek, row.currency)}
          </span>
          <span className="mt-1 block text-xs text-muted">
            เทียบสัปดาห์ก่อน <Change pct={row.changeVsLastWeekPct} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Open deal value and won this year, one line per currency. */
export function PipelineSummary({
  rows,
}: {
  readonly rows: readonly PipelineHeadline[];
}): ReactNode {
  if (rows.length === 0) return <EmptyState>ยังไม่มีดีลในไปป์ไลน์</EmptyState>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {rows.map((row) => (
        <li key={row.currency} className="contents">
          <StatTile label="มูลค่าดีลที่กำลังคุย" value={formatMoney(row.openMinor, row.currency)} />
          <StatTile
            label="ปิดได้ปีนี้"
            value={formatMoney(row.wonToDateMinor, row.currency)}
            hint={`${String(row.wonCount)} ดีล`}
          />
        </li>
      ))}
    </ul>
  );
}

interface PendingRow {
  readonly key: string;
  readonly href: string;
  readonly kind: string;
  readonly title: string;
  readonly detail: string;
  readonly since: string;
}

type PendingPipeline = Pick<PendingApprovals, 'outreach' | 'proposals'>;

function pendingRows(tenantId: string, brandId: string, pending: PendingPipeline): PendingRow[] {
  return [
    ...pending.outreach.map((draft) => ({
      key: `outreach-${draft.id}`,
      href: approvalPath(tenantId, brandId, 'outreach', draft.id),
      kind: 'ข้อความติดต่อ',
      title: draft.subject ?? 'ข้อความถึงผู้ติดต่อ (ไม่มีหัวเรื่อง)',
      detail: pipelineChannelLabel(draft.channel),
      since: draft.createdAt,
    })),
    ...pending.proposals.map((proposal) => ({
      key: `proposal-${proposal.id}`,
      href: approvalPath(tenantId, brandId, 'proposals', proposal.id),
      kind: 'ใบเสนอราคา',
      title: proposal.title,
      detail: `${formatMoney(proposal.totalMinor, proposal.currency)} · ใช้ได้ถึง ${formatDate(proposal.validUntil)}`,
      since: proposal.createdAt,
    })),
  ];
}

/** Outreach and proposals waiting for the client; content is shown as pictures instead. */
export function PendingList({
  tenantId,
  brandId,
  pending,
}: {
  readonly tenantId: string;
  readonly brandId: string;
  readonly pending: PendingPipeline;
}): ReactNode {
  const rows = pendingRows(tenantId, brandId, pending);
  if (rows.length === 0) return null;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-panel">
      {rows.map((row) => (
        <li key={row.key}>
          <Link
            href={row.href}
            className="flex items-center gap-3 p-4 transition-colors hover:bg-ink/10 [&>span:first-child]:min-w-0 [&>span:first-child]:flex-1"
          >
            <span className="space-y-1">
              <span className="flex flex-wrap items-center gap-2">
                <Badge tone="warning">{row.kind}</Badge>
                <span className="font-medium break-words text-ink">{row.title}</span>
              </span>
              <span className="block text-sm text-muted">{row.detail}</span>
              <span className="block text-xs text-muted">รอตั้งแต่ {formatDateTime(row.since)}</span>
            </span>
            <Icon path={ICON.next} className="size-6 text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

const BOOKING_TONE = {
  requested: 'warning',
  confirmed: 'info',
  completed: 'success',
  cancelled: 'neutral',
  no_show: 'danger',
} as const;

export interface BookingNames {
  readonly service: (id: string) => string;
  readonly provider: (id: string) => string;
  readonly area: (id: string) => string;
}

/** Bookings by time, without personal data (the API shows a customer id only). */
export function BookingList({
  bookings,
  names,
  empty,
  actions,
}: {
  readonly bookings: readonly Booking[];
  readonly names: BookingNames;
  readonly empty: string;
  /** What the user may do with one booking; nothing for a read-only role. */
  readonly actions?: (booking: Booking) => ReactNode;
}): ReactNode {
  if (bookings.length === 0) return <EmptyState>{empty}</EmptyState>;
  return (
    <ul className="divide-y divide-line">
      {bookings.map((booking) => (
        <li key={booking.id} className="grid gap-3 py-3 md:grid-cols-[1fr_auto]">
          <div className="space-y-1">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-medium">
                {formatDay(bangkokDate(new Date(booking.startsAt)))} ·{' '}
                {formatTime(booking.startsAt)}–{formatTime(booking.endsAt)}
              </span>
              <Badge tone={BOOKING_TONE[booking.status]}>
                {bookingStatusLabel(booking.status)}
              </Badge>
            </p>
            <p className="text-sm text-ink">
              {names.service(booking.serviceId)} · {names.provider(booking.providerId)} ·{' '}
              {names.area(booking.areaId)}
            </p>
            <p className="text-xs text-muted">
              {formatMoney(booking.priceMinor, booking.currency)}
            </p>
          </div>
          {actions === undefined ? null : actions(booking)}
        </li>
      ))}
    </ul>
  );
}

/** A section card with a link to its full page. */
export function SectionCard({
  title,
  href,
  linkLabel,
  children,
}: {
  readonly title: string;
  readonly href?: string;
  readonly linkLabel?: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <Card title={title}>
      {children}
      {href === undefined || linkLabel === undefined ? null : (
        <p className="mt-4">
          <Link href={href} className={GO_CLASS}>
            {linkLabel}
            <Icon path={ICON.forward} />
          </Link>
        </p>
      )}
    </Card>
  );
}
