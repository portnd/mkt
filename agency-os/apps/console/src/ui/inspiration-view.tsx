import type { ReactNode } from 'react';
import type {
  InboxQuestion,
  InspirationKey,
  InspirationLink,
  InspirationPlatform,
  InspirationReading,
  InspirationStatus,
} from '../server/api/growth-client';
import { Badge, EmptyState } from './components';
import { formatDateTime } from './format';

const PLATFORM_LABEL: Readonly<Record<InspirationPlatform, string>> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  youtube: 'YouTube',
  pinterest: 'Pinterest',
  lemon8: 'Lemon8',
  web: 'เว็บ',
};

const STATUS_LABEL: Readonly<Record<InspirationStatus, string>> = {
  new: 'รอ Claude เรียนรู้',
  learned: 'Claude เรียนรู้แล้ว',
  unreadable: 'ยังไม่มีข้อมูลพอ',
  dismissed: 'ซ่อนไว้',
};

const STATUS_TONE: Readonly<Record<InspirationStatus, 'info' | 'success' | 'warning' | 'neutral'>> =
  { new: 'info', learned: 'success', unreadable: 'warning', dismissed: 'neutral' };

export const inspirationPlatformLabel = (platform: InspirationPlatform): string =>
  PLATFORM_LABEL[platform];
export const inspirationStatusLabel = (status: InspirationStatus): string => STATUS_LABEL[status];

/**
 * The board: each link with where it points, the person's note, and what Claude learned. The
 * address is shown as text and opens in a new tab with `noopener noreferrer`; nothing is fetched
 * by this page.
 */
export function InspirationBoard({
  links,
  actions,
}: {
  readonly links: readonly InspirationLink[];
  readonly actions: (link: InspirationLink) => ReactNode;
}): ReactNode {
  if (links.length === 0) {
    return <EmptyState>ยังไม่มีลิงก์ วางลิงก์โพสต์ที่ชอบด้านบนได้เลย</EmptyState>;
  }
  return (
    <ul className="space-y-4">
      {links.map((link) => (
        <li key={link.id} className="space-y-2 rounded-2xl border border-line p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[link.status]}>{STATUS_LABEL[link.status]}</Badge>
            <Badge>{PLATFORM_LABEL[link.platform]}</Badge>
            <span className="text-xs text-muted">{formatDateTime(link.createdAt)}</span>
          </div>
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="block min-h-11 break-all rounded-lg border border-line px-3 py-2 text-sm text-ink hover:border-ink"
          >
            {link.url}
          </a>
          {link.note === undefined ? null : (
            <p className="text-sm">
              <span className="text-muted">ชอบตรงไหน: </span>
              {link.note}
            </p>
          )}
          {link.status === 'unreadable' ? (
            <p className="text-sm text-muted">
              Claude ไม่มีข้อมูลพอจะเรียนรู้จากลิงก์นี้ วางลิงก์เดิมอีกครั้งพร้อมบอกว่าโพสต์เป็นแบบไหนและชอบตรงไหน
            </p>
          ) : null}
          {link.learnedSummary === undefined ? null : (
            <div className="space-y-1 rounded-xl bg-accent-soft p-3 text-sm">
              <p>
                <span className="font-semibold">Claude เห็นว่า: </span>
                {link.learnedSummary}
              </p>
              <p>
                <span className="font-semibold">เอาไปใช้กับแบรนด์: </span>
                {link.learnedTakeaway}
              </p>
            </div>
          )}
          <div className="flex gap-2 pt-1">{actions(link)}</div>
        </li>
      ))}
    </ul>
  );
}

/** How the newest order to learn goes, in one line; undefined when there is nothing to say. */
export function readingLine(
  reading: InspirationReading | null,
  waiting: number,
): string | undefined {
  if (reading?.status === 'queued') return 'เข้าคิวแล้ว Claude จะเริ่มเมื่อถึงคิว';
  if (reading?.status === 'working') return reading.note ?? 'Claude กำลังเรียนรู้จากลิงก์';
  if (waiting === 0) return undefined;
  if (reading?.status === 'blocked') return `Claude หยุดไว้: ${reading.note ?? 'ไม่ได้บอกเหตุผล'}`;
  return `มี ${String(waiting)} ลิงก์ที่ยังไม่ได้เรียนรู้`;
}

/** Whether a person may ask for the links to be learned from now: some wait and no order is open. */
export const mayAskToRead = (reading: InspirationReading | null, waiting: number): boolean =>
  waiting > 0 && reading?.status !== 'queued' && reading?.status !== 'working';

/** The brand's send-only keys that still work: name, when made and when last used. */
export function InboxKeyList({
  keys,
  revoke,
}: {
  readonly keys: readonly InspirationKey[];
  readonly revoke: (key: InspirationKey) => ReactNode;
}): ReactNode {
  if (keys.length === 0) return <EmptyState>ยังไม่มีกุญแจ</EmptyState>;
  return (
    <ul className="space-y-3">
      {keys.map((key) => (
        <li
          key={key.id}
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-line p-3"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold break-words">{key.label}</p>
            <p className="text-sm text-muted">
              {key.answersQuestions ? 'ส่งลิงก์ รับคำถาม และส่งคำตอบได้' : 'ส่งลิงก์ได้อย่างเดียว'}
            </p>
            <p className="text-xs text-muted">
              สร้างเมื่อ {formatDateTime(key.createdAt)} ·{' '}
              {key.lastUsedAt === undefined
                ? 'ยังไม่เคยใช้'
                : `ใช้ล่าสุด ${formatDateTime(key.lastUsedAt)}`}
            </p>
          </div>
          {revoke(key)}
        </li>
      ))}
    </ul>
  );
}

/** Where a question is, in a word or two. */
export function questionLabel(question: InboxQuestion): string {
  if (question.status === 'answered') return 'ตอบแล้ว';
  if (question.status === 'withdrawn') return 'ถอนแล้ว';
  return question.fetchedAt === undefined ? 'รอบอตมารับ' : 'บอตรับไปแล้ว รอคำตอบ';
}

const QUESTION_TONE = { open: 'info', answered: 'success', withdrawn: 'neutral' } as const;

/** Questions left for the client's bot and what came back (ADR 0083), as plain text. */
export function InboxQuestionList({
  questions,
  withdraw,
}: {
  readonly questions: readonly InboxQuestion[];
  readonly withdraw: (question: InboxQuestion) => ReactNode;
}): ReactNode {
  if (questions.length === 0) return <EmptyState>ยังไม่มีคำถาม</EmptyState>;
  return (
    <ul className="space-y-3">
      {questions.map((question) => (
        <li key={question.id} className="space-y-2 rounded-2xl border border-line p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={QUESTION_TONE[question.status]}>{questionLabel(question)}</Badge>
            <span className="text-xs text-muted">{formatDateTime(question.askedAt)}</span>
          </div>
          <p className="font-semibold break-words">{question.question}</p>
          {question.answer === undefined ? null : (
            <p className="rounded-xl bg-accent-soft p-3 text-sm break-words">
              <span className="font-semibold">คำตอบ: </span>
              {question.answer}
            </p>
          )}
          {question.status === 'open' ? withdraw(question) : null}
        </li>
      ))}
    </ul>
  );
}
