import Link from 'next/link';
import type { ReactNode } from 'react';
import type { ContentItem } from '../server/api/client';
import type { HelperPresence, ProductionJob } from '../server/api/content-production-client';
import { stageOf } from '../server/content/stages';
import { sourcePiece, type TemplateCard } from '../server/content/workshop';
import { CHIP_CLASS, GO_CLASS, Icon, ICON } from './components';
import type { KeepablePiece } from './forms/template-forms';
import { formatOnDay } from './format';
import { isOpen, WorkStatus, workTitle } from './production';

/**
 * Keeping approved pieces as templates (ADR 0068): which pieces can be kept, the two ways to a new
 * template, the orders being prepared, and the block on an approved piece's page.
 */

type Keepable = Pick<ContentItem, 'id' | 'title' | 'status' | 'media'> & {
  readonly decision?: { readonly at: string } | undefined;
};

/**
 * The approved pieces that can become a template: Claude made them (their sheet is in the
 * workshop), no template was kept from them, and none is being prepared. Newest decision first.
 */
export function keepablePieces(
  items: readonly Keepable[],
  sources: {
    readonly cards: readonly Pick<TemplateCard, 'piece' | 'pieceHint'>[];
    readonly sheets: ReadonlySet<string>;
  },
  jobs: readonly Pick<ProductionJob, 'kind' | 'status' | 'itemId'>[],
  folder: string,
): KeepablePiece[] {
  const kept = new Set(
    sources.cards
      .map((card) => sourcePiece(card, items)?.id)
      .filter((id): id is string => id !== undefined),
  );
  const preparing = new Set(
    jobs.filter((job) => job.kind === 'template' && isOpen(job)).map((job) => job.itemId),
  );
  return items
    .filter(
      (item) =>
        stageOf(item.status) === 'ready' &&
        sources.sheets.has(item.id) &&
        !kept.has(item.id) &&
        !preparing.has(item.id),
    )
    .sort((a, b) => (b.decision?.at ?? '').localeCompare(a.decision?.at ?? ''))
    .map((item) => ({
      id: item.id,
      title: item.title,
      cover:
        item.media?.coverId !== undefined
          ? { src: `${folder}/${item.media.coverId}`, clip: false }
          : item.media?.clipId !== undefined
            ? { src: `${folder}/${item.media.clipId}`, clip: true }
            : undefined,
      when: item.decision === undefined ? undefined : `อนุมัติ ${formatOnDay(item.decision.at)}`,
    }));
}

const WAYS = [
  {
    from: 'piece',
    icon: ICON.check,
    title: 'จากชิ้นที่อนุมัติแล้ว',
    text: 'เลือกชิ้นที่ชอบ ตั้งชื่อ บอกว่าใช้เมื่อไหร่ เสร็จในไม่กี่นาที',
    go: 'เลือกชิ้นงาน',
  },
  {
    from: 'story',
    icon: ICON.edit,
    title: 'ยังไม่มีชิ้นที่ใช่',
    text: 'เล่าเรื่องที่อยากได้ Claude ทำชิ้นทดลอง ผ่านตรวจแล้วค่อยเก็บเป็นแม่แบบ',
    go: 'เล่าเรื่องใหม่',
  },
] as const;
export type TemplateWay = (typeof WAYS)[number]['from'];
export const parseTemplateWay = (value: unknown): TemplateWay | undefined =>
  WAYS.find((way) => way.from === value)?.from;

/** The two ways to a new template, as two cards that open the form. */
export function TemplateWays({ base }: { readonly base: string }): ReactNode {
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {WAYS.map((way, index) => (
        <li key={way.from}>
          <Link
            href={`${base}?from=${way.from}`}
            className="group flex h-full min-h-44 flex-col gap-2 rounded-2xl border border-line bg-panel p-5 transition-colors hover:bg-ink/10"
          >
            <Icon path={way.icon} className="size-7 text-ink" />
            <span className="text-xl font-semibold text-ink">{way.title}</span>
            <span className="text-muted">{way.text}</span>
            <span className={`mt-auto self-start ${index === 0 ? GO_CLASS : CHIP_CLASS}`}>
              {way.go}
              <Icon path={ICON.forward} className="size-4" />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The template orders still in hand, on the templates page: what each will be, and how it goes. */
export function PreparingTemplates({
  jobs,
  titleOf,
  pieceHref,
  presence,
}: {
  readonly jobs: readonly ProductionJob[];
  readonly titleOf: (itemId: string) => string | undefined;
  readonly pieceHref: (itemId: string) => string;
  readonly presence: HelperPresence;
}): ReactNode {
  const shown = jobs.filter((job) => job.kind === 'template' && job.itemId !== undefined);
  if (shown.length === 0) return null;
  return (
    <section aria-labelledby="templates-preparing" className="space-y-3">
      <h3 id="templates-preparing" className="text-xl font-semibold text-ink">
        กำลังเตรียม ({shown.length})
      </h3>
      <ul className="grid gap-4 md:grid-cols-2">
        {shown.map((job) => {
          const itemId = job.itemId ?? '';
          return (
            <li
              key={job.id}
              className="space-y-3 rounded-2xl border border-line bg-panel p-4 text-ink"
            >
              <div>
                <p className="text-lg font-semibold">{job.template?.title ?? 'แม่แบบใหม่'}</p>
                <p className="text-sm text-muted">{workTitle(job)}</p>
              </div>
              <WorkStatus job={job} presence={presence} />
              <Link href={pieceHref(itemId)} className={CHIP_CLASS}>
                ชิ้นต้นแบบ: {titleOf(itemId) ?? 'เปิดดู'}
                <Icon path={ICON.forward} className="size-4" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * On an approved piece's page: keep it as a template, or how that goes. Only a piece Claude made
 * (it had an order) has the sheet a template is made from.
 */
export function KeepAsTemplate({
  job,
  newHref,
  templatesHref,
  presence,
}: {
  readonly job: ProductionJob | null;
  /** The new-template page, with this piece chosen. */
  readonly newHref: string;
  readonly templatesHref: string;
  readonly presence: HelperPresence;
}): ReactNode {
  if (job === null) return null;
  if (job.kind === 'template' && job.status === 'done' && job.template?.name !== undefined) {
    return (
      <div className="space-y-3">
        <p className="text-ink">ชิ้นนี้เป็นแม่แบบ “{job.template.title}” แล้ว</p>
        <Link href={`${templatesHref}/${job.template.name}`} className={CHIP_CLASS}>
          <Icon path={ICON.template} className="size-4" />
          เปิดแม่แบบ
        </Link>
      </div>
    );
  }
  if (job.kind === 'template' && (isOpen(job) || job.status === 'blocked')) {
    return (
      <div className="space-y-3">
        <p className="font-semibold text-ink">{workTitle(job)}</p>
        <WorkStatus job={job} presence={presence} />
        {job.status === 'blocked' ? (
          <Link href={newHref} className={GO_CLASS}>
            <Icon path={ICON.template} className="size-4" />
            ลองเก็บอีกครั้ง
          </Link>
        ) : null}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-muted">ให้ Claude ใช้ชิ้นนี้เป็นต้นแบบ เปลี่ยนแค่คำในชิ้นต่อไป</p>
      <Link href={newHref} className={GO_CLASS}>
        <Icon path={ICON.template} className="size-4" />
        เก็บเป็นแม่แบบ
      </Link>
    </div>
  );
}
