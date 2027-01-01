import type { ReactNode } from 'react';
import type { ChannelPost, ChannelResult } from '../server/api/content-publishing-client';
import { changePct } from '../server/reports/channels';
import { ChangeLine } from './client-report';
import { CHIP_CLASS, EmptyState, ICON, Icon } from './components';
import { formatNumber, formatOnDay } from './format';
import { tileColumns } from './report-look';

/**
 * What a brand's Instagram account or Facebook Page did in a week (ADR 0081), as the team and the
 * client both read it. A number the platform did not give is left out: it is not known, not 0.
 */

type Figures = NonNullable<ChannelResult['thisWeek']>;
type Figure = keyof Figures;

const FIGURES: readonly (readonly [Figure, string, string])[] = [
  ['followers', 'ผู้ติดตาม', 'จำนวนล่าสุดที่อ่านได้ในสัปดาห์นี้'],
  ['reach', 'คนที่เห็น', 'จำนวนคนที่เห็นโพสต์หรือโปรไฟล์'],
  ['views', 'ยอดดู', 'จำนวนครั้งที่ถูกเปิดดู'],
  ['engagements', 'การมีส่วนร่วม', 'ไลก์ คอมเมนต์ เซฟ แชร์ และอื่น ๆ'],
  ['profileViews', 'คนเข้าดูโปรไฟล์', 'จำนวนครั้งที่เปิดหน้าโปรไฟล์'],
  ['linkClicks', 'กดลิงก์', 'จำนวนครั้งที่กดลิงก์บนโปรไฟล์'],
];

const KIND: Readonly<Record<ChannelPost['kind'], string>> = {
  image: 'รูปภาพ',
  carousel: 'หลายรูป',
  video: 'วิดีโอ',
  reel: 'รีล',
  post: 'โพสต์',
};

export const SOCIAL_NAME: Readonly<Record<ChannelResult['channel'], string>> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
};

export function ChannelTiles({ result }: { readonly result: ChannelResult }): ReactNode {
  const { thisWeek = {}, lastWeek = {} } = result;
  const shown = FIGURES.flatMap(([key, label, about]) => {
    const value = thisWeek[key];
    return value === undefined ? [] : [{ key, label, about, value, before: lastWeek[key] }];
  });
  if (shown.length === 0) return <EmptyState>ยังไม่มีตัวเลขของสัปดาห์นี้</EmptyState>;
  return (
    <ul
      className={`grid gap-3 sm:grid-cols-2 ${tileColumns(shown.length) === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}
    >
      {shown.map(({ key, label, about, value, before }) => (
        <li key={key} className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-5">
          <h4 className="font-medium text-ink">{label}</h4>
          <p className="text-4xl font-semibold tracking-tight tabular-nums">
            {formatNumber(value)}
          </p>
          {before === undefined ? (
            <p className="text-sm text-muted">ยังไม่มีสัปดาห์ก่อนให้เทียบ</p>
          ) : (
            <p className="flex flex-wrap items-center gap-x-2">
              <ChangeLine pct={before === value ? 0 : changePct(value, before)} good />
              <span className="text-sm text-muted">สัปดาห์ก่อน {formatNumber(before)}</span>
            </p>
          )}
          <p className="mt-auto border-t border-line pt-3 text-xs text-muted">{about}</p>
        </li>
      ))}
    </ul>
  );
}

/** The posts people saved and shared most, each a way to the post itself. */
export function TopPosts({ result }: { readonly result: ChannelResult }): ReactNode {
  if (result.topPosts.length === 0) return <EmptyState>ยังไม่มีโพสต์ในช่วงนี้</EmptyState>;
  return (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {result.topPosts.map((post) => (
        <li
          key={`${post.postedAt}\u001f${post.permalink ?? ''}`}
          className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-5"
        >
          <p className="text-sm text-muted">
            {KIND[post.kind]} · {formatOnDay(post.postedAt)}
          </p>
          <p className="line-clamp-3 break-words text-ink">{post.excerpt ?? 'ไม่มีข้อความ'}</p>
          {post.metrics === undefined ? (
            <p className="text-sm text-muted">ยังไม่มีตัวเลขของโพสต์นี้</p>
          ) : (
            <dl className="flex flex-wrap gap-x-5 gap-y-2">
              {/* Facebook does not tell how often a post was saved. */}
              {result.channel === 'facebook' ? null : (
                <Count label="เซฟ" value={post.metrics.saves} />
              )}
              <Count label="แชร์" value={post.metrics.shares} />
              <Count label="มีส่วนร่วม" value={post.metrics.engagements} />
              <Count label="คนเห็น" value={post.metrics.reach} />
            </dl>
          )}
          {post.permalink === undefined ? null : (
            <a
              href={post.permalink}
              target="_blank"
              rel="noreferrer"
              className={`${CHIP_CLASS} mt-auto self-start`}
            >
              <Icon path={ICON.out} className="size-4" />
              เปิดโพสต์
            </a>
          )}
        </li>
      ))}
    </ol>
  );
}

/** A number of a post; the platform may refuse to give one, which is not 0. */
function Count({
  label,
  value,
}: {
  readonly label: string;
  readonly value: number | undefined;
}): ReactNode {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      {value === undefined ? (
        <dd className="text-lg text-muted">ไม่ทราบ</dd>
      ) : (
        <dd className="text-lg font-semibold tabular-nums">{formatNumber(value)}</dd>
      )}
    </div>
  );
}

/** One account's week and its best posts. Headings are the caller's: h4 and below are used here. */
export function ChannelReport({
  result,
  postDays,
}: {
  readonly result: ChannelResult;
  readonly postDays: number;
}): ReactNode {
  return (
    <div className="space-y-5">
      <ChannelTiles result={result} />
      <div className="space-y-3">
        <p className="font-medium text-ink">
          โพสต์ที่คนเซฟและแชร์มากที่สุดใน {postDays} วันล่าสุด
          <span className="block text-sm font-normal text-muted">
            จากทั้งหมด {formatNumber(result.postCount)} โพสต์ รวมที่ร้านโพสต์เอง
          </span>
        </p>
        <TopPosts result={result} />
      </div>
    </div>
  );
}
