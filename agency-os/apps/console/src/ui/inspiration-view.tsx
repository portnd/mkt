import type { ReactNode } from 'react';
import type {
  InspirationKey,
  InspirationLink,
  InspirationPlatform,
  InspirationStatus,
} from '../server/api/growth-client';
import { Badge, EmptyState } from './components';
import { formatDate } from './format';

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
  new: 'รอ Claude อ่าน',
  learned: 'Claude อ่านแล้ว',
  unreadable: 'อ่านไม่ได้',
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
            <span className="text-xs text-muted">{formatDate(link.createdAt)}</span>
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

/** The brand's send-only keys: name, when made, when last used and whether still working. */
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
            <p className="text-xs text-muted">
              สร้างเมื่อ {formatDate(key.createdAt)} ·{' '}
              {key.lastUsedAt === undefined ? 'ยังไม่เคยใช้' : `ใช้ล่าสุด ${formatDate(key.lastUsedAt)}`}
            </p>
          </div>
          {key.revokedAt === undefined ? (
            <>
              <Badge tone="success">ใช้งานได้</Badge>
              {revoke(key)}
            </>
          ) : (
            <Badge>เพิกถอนแล้ว {formatDate(key.revokedAt)}</Badge>
          )}
        </li>
      ))}
    </ul>
  );
}
