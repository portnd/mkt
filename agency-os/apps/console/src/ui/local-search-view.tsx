import type { ReactNode } from 'react';
import type {
  AreaPage,
  AreaPageRun,
  GbpState,
  GeoFactCheck,
  LocalGeoView,
  LocationView,
  Review,
  ReviewReply,
  ReviewRequest,
} from '../server/api/local-search-client';
import { Badge, EmptyState } from './components';
import { formatDate, formatDateTime, formatNumber } from './format';
import {
  AREA_SKIP_LABELS,
  ASSISTANT_LABELS,
  CHANNEL_LABELS,
  CONTACT_KIND_LABELS,
  DAY_LABELS,
  ESCALATION_LABELS,
  FACT_STATUS_LABELS,
  FIX_TARGET_LABELS,
  formatShare,
  formatShareDelta,
  formatStars,
  MANUAL_MODE_NOTE,
  REPLY_STATUS_LABELS,
  REQUEST_STATUS_LABELS,
  SKIP_REASON_LABELS,
  STATUS_TONES,
  TOPIC_LABELS,
  TRIGGER_LABELS,
  UNTRUSTED_NOTE,
  VERDICT_LABELS,
} from './local-search-labels';

/**
 * Local Search's screens (ADR 0050): listings, the brand's own reviews, replies, review requests,
 * area pages and GEO fact checks. Review text comes from the public and AI answers from
 * assistants: everything is rendered as text, never as HTML. Actions (forms) are passed in, so
 * these stay server components and the page decides what each role may do.
 */

type Actions<T> = (item: T) => ReactNode;

/** Only https links become anchors (the API stores nothing else; this keeps it that way). */
const isHttps = (url: string | undefined): url is string => url?.startsWith('https://') === true;

/** Whether the GBP API can be used; until then everything is manual or CSV (C5). */
export function GbpBanner({ gbp }: { readonly gbp: GbpState }): ReactNode {
  if (gbp.state === 'ready') {
    return <Badge tone="success">เชื่อม Google Business Profile API แล้ว</Badge>;
  }
  return (
    <p role="note" className="rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
      {MANUAL_MODE_NOTE}
    </p>
  );
}

export function LocationList({
  locations,
  actions,
}: {
  readonly locations: readonly LocationView[];
  readonly actions?: Actions<LocationView>;
}): ReactNode {
  if (locations.length === 0) {
    return <EmptyState>ยังไม่ได้บันทึกโปรไฟล์ธุรกิจบน Google</EmptyState>;
  }
  return (
    <ul className="divide-y divide-line">
      {locations.map((location) => (
        <li key={location.id} className="space-y-2 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-ink">{location.name}</span>
            <Badge tone={location.verified ? 'success' : 'warning'}>
              {location.verified ? 'Google ยืนยันแล้ว' : 'ยังไม่ยืนยัน'}
            </Badge>
            <Badge tone={location.managerAccess ? 'success' : 'warning'}>
              {location.managerAccess ? 'เอเจนซี่เป็น manager' : 'ยังไม่ได้สิทธิ์ manager'}
            </Badge>
          </div>
          <p className="text-sm text-muted">
            {location.latestRating === undefined
              ? 'ยังไม่มีคะแนน'
              : `${formatStars(location.latestRating.rating)} จาก ${formatNumber(location.latestRating.reviewCount)} รีวิว · เมื่อ ${formatDate(location.latestRating.capturedOn)}`}
          </p>
          {location.address === undefined ? null : (
            <p className="text-xs text-muted">{location.address}</p>
          )}
          {location.storeCode === undefined ? null : (
            <p className="text-xs text-muted">{`รหัสร้าน: ${location.storeCode}`}</p>
          )}
          {location.categories.length === 0 ? null : (
            <p className="text-xs text-muted">{`หมวดหมู่: ${location.categories.join(', ')}`}</p>
          )}
          {location.hours.length === 0 ? null : (
            <p className="text-xs text-muted">
              {`เวลาทำการ: ${location.hours.map((entry) => `${DAY_LABELS[entry.day]} ${entry.opens}–${entry.closes}`).join(' · ')}`}
            </p>
          )}
          <p className="flex flex-wrap items-center gap-x-4 text-xs">
            {!isHttps(location.mapsUrl) ? null : (
              <a
                href={location.mapsUrl}
                rel="noopener noreferrer"
                target="_blank"
                className="inline-flex min-h-11 items-center underline"
              >
                เปิดใน Google Maps
              </a>
            )}
            {!isHttps(location.reviewUrl) ? null : (
              <a
                href={location.reviewUrl}
                rel="noopener noreferrer"
                target="_blank"
                className="inline-flex min-h-11 items-center underline"
              >
                ลิงก์ขอรีวิว
              </a>
            )}
          </p>
          {actions?.(location)}
        </li>
      ))}
    </ul>
  );
}

/** The brand's own reviews; 1–3 stars waiting for the team are marked first. */
export function ReviewList({
  reviews,
  actions,
}: {
  readonly reviews: readonly Review[];
  readonly actions?: Actions<Review>;
}): ReactNode {
  if (reviews.length === 0) {
    return <EmptyState>ยังไม่มีรีวิวที่นำเข้า</EmptyState>;
  }
  const ordered = [...reviews].sort(
    (a, b) => Number(b.escalation === 'open') - Number(a.escalation === 'open'),
  );
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">{UNTRUSTED_NOTE}</p>
      <ul className="divide-y divide-line">
        {ordered.map((review) => (
          <li
            key={review.id}
            id={`review-${review.id}`}
            className={`space-y-2 py-3 ${review.escalation === 'open' ? 'rounded-md bg-bad-soft px-3' : ''}`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-ink">{`${String(review.rating)}★`}</span>
              <span className="text-xs text-muted">{formatDate(review.reviewedOn)}</span>
              {review.escalation === 'none' ? null : (
                <Badge tone={review.escalation === 'open' ? 'danger' : 'success'}>
                  {ESCALATION_LABELS[review.escalation]}
                </Badge>
              )}
              {review.ownerReplied ? <Badge tone="info">เจ้าของตอบบน Google แล้ว</Badge> : null}
              {review.redactedItems > 0 ? (
                <span className="text-xs text-muted">{`ตัดข้อมูลส่วนบุคคล ${String(review.redactedItems)} จุด`}</span>
              ) : null}
            </div>
            <p className="text-sm whitespace-pre-line text-ink">
              {review.body ?? 'ให้คะแนนโดยไม่เขียนข้อความ'}
            </p>
            {review.resolutionNote === undefined ? null : (
              <p className="text-xs text-muted">{`วิธีดูแล: ${review.resolutionNote}`}</p>
            )}
            {actions?.(review)}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ReplyList({
  replies,
  actions,
}: {
  readonly replies: readonly ReviewReply[];
  readonly actions?: Actions<ReviewReply>;
}): ReactNode {
  if (replies.length === 0) return <EmptyState>ยังไม่มีร่างคำตอบรีวิว</EmptyState>;
  return (
    <ul className="divide-y divide-line">
      {replies.map((reply) => (
        <li key={reply.id} id={`reply-${reply.id}`} className="space-y-2 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONES[reply.status]}>{REPLY_STATUS_LABELS[reply.status]}</Badge>
            <a href={`#review-${reply.reviewId}`} className="text-xs underline">
              ดูรีวิว
            </a>
            <span className="text-xs text-muted">{formatDateTime(reply.updatedAt)}</span>
          </div>
          <p className="text-sm whitespace-pre-line text-ink">{reply.body}</p>
          {reply.decisionNote === undefined ? null : (
            <p className="text-xs text-muted">{`หมายเหตุผู้อนุมัติ: ${reply.decisionNote}`}</p>
          )}
          {actions?.(reply)}
        </li>
      ))}
    </ul>
  );
}

export function RequestList({
  requests,
  actions,
}: {
  readonly requests: readonly ReviewRequest[];
  readonly actions?: Actions<ReviewRequest>;
}): ReactNode {
  if (requests.length === 0) return <EmptyState>ยังไม่มีคำขอรีวิว</EmptyState>;
  return (
    <ul className="divide-y divide-line">
      {requests.map((request) => (
        <li key={request.id} id={`request-${request.id}`} className="space-y-2 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONES[request.status]}>
              {REQUEST_STATUS_LABELS[request.status]}
            </Badge>
            <span className="text-xs text-muted">
              {`${TRIGGER_LABELS[request.trigger]} · ${CONTACT_KIND_LABELS[request.contact.kind]} ${request.contact.ref} · ${CHANNEL_LABELS[request.channel]}`}
            </span>
          </div>
          {request.skipReason === undefined ? null : (
            <p className="text-xs text-muted">{SKIP_REASON_LABELS[request.skipReason]}</p>
          )}
          {request.message === undefined ? (
            request.status === 'draft' ? (
              <p className="text-xs text-warn">ยังไม่มีข้อความ เขียนก่อนส่งขออนุมัติ</p>
            ) : null
          ) : (
            <p className="text-sm whitespace-pre-line text-ink">{request.message}</p>
          )}
          {request.decisionNote === undefined ? null : (
            <p className="text-xs text-muted">{`หมายเหตุผู้อนุมัติ: ${request.decisionNote}`}</p>
          )}
          {actions?.(request)}
        </li>
      ))}
    </ul>
  );
}

export function AreaPageList({ pages }: { readonly pages: readonly AreaPage[] }): ReactNode {
  if (pages.length === 0) return <EmptyState>ยังไม่มีหน้าพื้นที่ที่ส่งเข้าคอนเทนต์</EmptyState>;
  return (
    <ul className="divide-y divide-line">
      {pages.map((page) => (
        <li key={page.id} className="py-2 text-sm">
          <span className="font-medium text-ink">{page.area}</span>
          <span className="block text-xs text-muted">{`keyword: ${page.keywords.join(', ')}`}</span>
        </li>
      ))}
    </ul>
  );
}

/** Why some service areas got no page in the last run. */
export function AreaSkipList({ skipped }: { readonly skipped: AreaPageRun['skipped'] }): ReactNode {
  if (skipped.length === 0) return null;
  return (
    <ul className="list-inside list-disc text-xs text-muted">
      {skipped.map((row) => (
        <li key={`${row.area}-${row.reason}`}>{`${row.area}: ${AREA_SKIP_LABELS[row.reason]}`}</li>
      ))}
    </ul>
  );
}

/** The research GEO baseline: mention rate and share of voice now, then, and the change. */
export function GeoSummary({
  research,
}: {
  readonly research: LocalGeoView['research'];
}): ReactNode {
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-3">
      <div>
        <dt className="text-xs text-muted">ถูกพูดถึงในคำตอบ AI ตอนนี้</dt>
        <dd className="font-medium">{`${formatShare(research.current.mentionRate)} จาก ${formatNumber(research.current.answers)} คำตอบ`}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted">Share of voice ตอนนี้</dt>
        <dd className="font-medium">{formatShare(research.current.shareOfVoice)}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted">Baseline</dt>
        <dd className="font-medium">
          {research.baseline === undefined
            ? 'ยังไม่ได้เก็บ baseline (เก็บได้ในหน้าวิจัยตลาด)'
            : `${formatShare(research.baseline.mentionRate)} · เมื่อ ${formatDate(research.baseline.capturedOn)}`}
        </dd>
      </div>
      {research.comparison === undefined ? null : (
        <div className="sm:col-span-3">
          <dt className="text-xs text-muted">{`เทียบ baseline (${String(research.comparison.daysSinceBaseline)} วัน)`}</dt>
          <dd className="font-medium">
            {`การถูกพูดถึง ${formatShareDelta(research.comparison.mentionRateDelta)} · share of voice ${formatShareDelta(research.comparison.shareOfVoiceDelta)}`}
          </dd>
        </div>
      )}
    </dl>
  );
}

export function FactCheckList({
  checks,
  actions,
}: {
  readonly checks: readonly GeoFactCheck[];
  readonly actions?: Actions<GeoFactCheck>;
}): ReactNode {
  if (checks.length === 0) return <EmptyState>ยังไม่มีการตรวจคำตอบของ AI</EmptyState>;
  return (
    <ul className="divide-y divide-line">
      {checks.map((check) => (
        <li key={check.id} className="space-y-1 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={check.verdict === 'accurate' ? 'success' : 'danger'}>
              {VERDICT_LABELS[check.verdict]}
            </Badge>
            <Badge tone={check.status === 'open' ? 'warning' : 'neutral'}>
              {FACT_STATUS_LABELS[check.status]}
            </Badge>
            <span className="text-xs text-muted">
              {`${ASSISTANT_LABELS[check.assistant]} · ${TOPIC_LABELS[check.topic]} · ${formatDate(check.observedOn)}`}
            </span>
          </div>
          <p className="font-medium text-ink">{check.question}</p>
          <p className="text-ink">{`AI ตอบ: ${check.answerExcerpt}`}</p>
          <p className="text-ink">{`Brand Profile: ${check.profileFact}`}</p>
          {check.proposedFix === undefined || check.fixTarget === undefined ? null : (
            <p className="text-ink">
              {`แก้ที่ ${FIX_TARGET_LABELS[check.fixTarget]}: ${check.proposedFix}`}
            </p>
          )}
          {check.resolutionNote === undefined ? null : (
            <p className="text-xs text-muted">{`แก้แล้ว: ${check.resolutionNote}`}</p>
          )}
          {actions?.(check)}
        </li>
      ))}
    </ul>
  );
}
