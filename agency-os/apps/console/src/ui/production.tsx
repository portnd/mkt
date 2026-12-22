import Link from 'next/link';
import type { ReactNode } from 'react';
import type {
  HelperPresence,
  IdeaBatch,
  ProductionJob,
} from '../server/api/content-production-client';
import { CHIP_CLASS, Icon, ICON } from './components';
import { formatAgo, formatElapsed, formatTime } from './format';
import { basisShort, styleName } from './content-labels';
import { AutoRefresh } from './forms/auto-refresh';

/** What Claude is doing with an order (ADRs 0062, 0066), in the words of those who wait. */

/** Below this much free disk the computer does not start new work. */
export const LOW_DISK_GB = 15;

const OFFLINE = 'เครื่องที่มี Claude ยังไม่ได้เปิด เปิดเครื่องแล้วงานจะเริ่มเอง';
const LOW_DISK = 'ดิสก์ของเครื่องที่ทำงานใกล้เต็ม งานจะยังไม่เริ่มจนกว่าจะเคลียร์พื้นที่';

const WORKING: Readonly<Record<ProductionJob['kind'], string>> = {
  ideas: 'Claude กำลังคิดคอนเทนต์ใหม่',
  make: 'Claude กำลังทำชิ้นนี้',
  fix: 'Claude กำลังแก้ชิ้นนี้',
  template: 'Claude กำลังเตรียมแม่แบบจากชิ้นนี้',
  learn: 'Claude กำลังเรียนรู้จากลิงก์ที่ชอบ',
};

export const isOpen = (job: Pick<ProductionJob, 'status'> | null): boolean =>
  job?.status === 'queued' || job?.status === 'working';

/** The item statuses where a stopped order still needs a person: the piece is not handed in yet. */
const NOT_HANDED_IN = new Set(['idea', 'draft', 'changes_requested']);

/**
 * The orders worth showing. A stopped order is dropped once its piece has moved on (sent for review,
 * approved, scheduled, published or archived): a person handed the files in themselves, and the old
 * "Claude could not go on" line would only say something that is no longer true (founder, 20 Dec
 * 2026: two pieces sent for review still showed it). Orders in the queue or at work always show.
 */
export function ordersToShow(
  jobs: readonly ProductionJob[],
  statusOf: (itemId: string) => string | undefined,
): readonly ProductionJob[] {
  return jobs.filter((job) => {
    if (job.status !== 'blocked' || job.itemId === undefined) return true;
    const status = statusOf(job.itemId);
    return status !== undefined && NOT_HANDED_IN.has(status);
  });
}

/** Why waiting work does not start, when something stops it: the computer is off or full. */
export function holdUp(presence: HelperPresence): string | undefined {
  if (!presence.online) return OFFLINE;
  if (presence.diskFreeGb !== undefined && presence.diskFreeGb < LOW_DISK_GB) return LOW_DISK;
  return undefined;
}

/** How many runs the computer has going, said only while it is on. */
const busyLine = (presence: HelperPresence): string | undefined =>
  presence.online && presence.running !== undefined && presence.running > 0
    ? `Claude กำลังทำ ${String(presence.running)} งาน`
    : undefined;

/** The order's place among the workspace's waiting orders, oldest first; 0 when not waiting. */
export const placeInLine = (job: Pick<ProductionJob, 'id'>, presence: HelperPresence): number =>
  presence.waitingJobIds.indexOf(job.id) + 1;

/** What a waiting order is held up by, or where it stands in line. */
function WaitingLines({
  job,
  presence,
}: {
  readonly job: ProductionJob;
  readonly presence: HelperPresence;
}): ReactNode {
  const stopped = holdUp(presence);
  const place = placeInLine(job, presence);
  const lines = [
    stopped ?? (place > 1 ? `รอคิว ลำดับที่ ${String(place)}` : 'ส่งให้ Claude แล้ว เริ่มทำทันที'),
    stopped !== undefined && place > 1 ? `รอคิว ลำดับที่ ${String(place)}` : undefined,
    busyLine(presence),
  ].filter((line) => line !== undefined);
  return lines.map((line, index) => (
    <p key={line} className={index === 0 && stopped !== undefined ? 'text-warn' : 'text-muted'}>
      {line}
    </p>
  ));
}

export function workTitle(job: ProductionJob): string {
  if (job.status === 'queued') return 'รอ Claude มารับงาน';
  if (job.status === 'blocked') return 'Claude ทำต่อไม่ได้';
  return WORKING[job.kind];
}

/** One order: where it is, what was done so far, and what is missing when it stopped. */
/** How long ago the order's latest line was written, while Claude works on it. */
function sinceLatest(job: ProductionJob, now: Date): string | undefined {
  const latest = job.steps.at(-1);
  return job.status === 'working' && latest !== undefined ? formatAgo(latest.at, now) : undefined;
}

export function WorkStatus({
  job,
  presence,
  now = new Date(),
}: {
  readonly job: ProductionJob;
  /** Whether the computer that starts Claude is on, read with the order. */
  readonly presence: HelperPresence;
  /** The time the page is drawn at; how long ago each line was is counted from it. */
  readonly now?: Date;
}): ReactNode {
  const ago = sinceLatest(job, now);
  return (
    <div className="space-y-3">
      {isOpen(job) ? <AutoRefresh everyMs={10_000} /> : null}
      {job.status === 'queued' ? <WaitingLines job={job} presence={presence} /> : null}
      {job.status === 'blocked' ? (
        <p role="alert" className="rounded-xl bg-warn-soft px-4 py-3 whitespace-pre-line text-warn">
          {job.note}
        </p>
      ) : null}
      {job.instruction === undefined ? null : (
        <p className="break-words whitespace-pre-line">
          <span className="font-semibold">ทีมบอก Claude: </span>
          {job.instruction}
        </p>
      )}
      {/* A template keeps the piece's own look: its order's style says nothing. */}
      {job.style === undefined || job.kind === 'template' ? null : (
        <p>
          <span className="font-semibold">สไตล์: </span>
          {styleName(job.style)}
          {job.basis === undefined ? null : ` · ${basisShort(job.basis)}`}
        </p>
      )}
      {job.plan === undefined ? null : (
        <p>
          <span className="font-semibold">ไอเดีย: </span>
          <span className="break-words">{job.plan.idea}</span>
        </p>
      )}
      {job.status === 'working' && job.steps.length === 0 ? (
        <p className="text-muted">
          {job.takenAt === undefined
            ? 'Claude รับงานแล้ว'
            : `Claude รับงานแล้วเมื่อ ${formatTime(job.takenAt)} · ${formatElapsed(job.takenAt, now)}`}
        </p>
      ) : null}
      {job.steps.length === 0 ? null : (
        <ol aria-label="สิ่งที่ Claude ทำ" className="space-y-1.5" aria-live="polite">
          {job.steps.map((step, index) => (
            <li
              key={step.at}
              className={`flex gap-3 ${
                job.status === 'working' && index === job.steps.length - 1
                  ? 'font-semibold text-ink'
                  : 'text-muted'
              }`}
            >
              <time dateTime={step.at} className="shrink-0 tabular-nums">
                {formatTime(step.at)}
              </time>
              <span className="min-w-0 break-words">
                {step.note}
                {ago !== undefined && index === job.steps.length - 1 ? (
                  <span className="font-normal text-muted"> · {ago}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** The queue of a brand in a few lines: what is made now, what is stuck, how many wait. */
export function QueueSummary({
  jobs,
  titleOf,
  base,
  presence,
  now = new Date(),
}: {
  readonly jobs: readonly ProductionJob[];
  readonly titleOf: (itemId: string) => string | undefined;
  /** The content page's address. */
  readonly base: string;
  /** Whether the computer that starts Claude is on, read with the queue. */
  readonly presence: HelperPresence;
  /** The time the page is drawn at; how long ago each line was is counted from it. */
  readonly now?: Date;
}): ReactNode {
  if (jobs.length === 0) return null;
  const shown = jobs.filter((job) => job.status !== 'queued');
  const waiting = jobs.filter((job) => job.status === 'queued');
  const stopped = holdUp(presence);
  const busy = busyLine(presence);
  return (
    <section
      aria-label="งานของ Claude"
      className="rounded-2xl border border-line bg-panel px-5 py-4"
    >
      {jobs.some(isOpen) ? <AutoRefresh everyMs={15_000} /> : null}
      <ul className="space-y-1.5">
        {shown.map((job) => {
          const title = job.itemId === undefined ? undefined : titleOf(job.itemId);
          const ago = sinceLatest(job, now);
          return (
            <li key={job.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Link
                href={job.itemId === undefined ? `${base}/new` : `${base}/${job.itemId}`}
                className={`${CHIP_CLASS} py-1.5 font-semibold ${job.status === 'blocked' ? 'text-warn' : ''}`}
              >
                {workTitle(job)}
                {title === undefined ? '' : `: ${title}`}
                <Icon path={ICON.forward} className="size-4" />
              </Link>
              {job.note === undefined ? null : (
                <span className="text-muted">
                  {job.note}
                  {ago === undefined ? '' : ` · ${ago}`}
                </span>
              )}
            </li>
          );
        })}
        {waiting.length === 0 ? null : (
          <li className={stopped === undefined ? 'text-muted' : 'text-warn'}>
            {stopped === undefined
              ? `ส่งให้ Claude แล้ว ${String(waiting.length)} งาน · ${busy ?? 'เริ่มทำทันที'}`
              : `รอ ${String(waiting.length)} งาน · ${stopped}`}
          </li>
        )}
      </ul>
    </section>
  );
}

const LEARNED = [
  ['worked', 'ที่ได้ผลดี'],
  ['notWorked', 'ที่ไม่ค่อยได้ผล'],
  ['gaps', 'ข้อมูลที่ยังขาด'],
] as const;

/** What the research read from the brand's own results, so a person knows what ideas rest on. */
export function LearnedView({ learned }: { readonly learned: IdeaBatch['learned'] }): ReactNode {
  return (
    <section aria-label="ผลของโพสต์ที่ผ่านมา" className="grid gap-x-9 gap-y-5 sm:grid-cols-3">
      {LEARNED.filter(([key]) => learned[key].length > 0).map(([key, title]) => (
        <div key={key}>
          <h3 className="mb-1.5 font-semibold">{title}</h3>
          <ul className="space-y-1 text-muted">
            {learned[key].map((line) => (
              <li key={line} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
