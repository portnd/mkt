import Link from 'next/link';
import type { ReactNode } from 'react';
import type { UsesAnswer } from '../server/actions/content-workshop-handlers';
import type { FormState } from '../server/actions/form-state';
import type { WorkshopEntry } from '../server/api/content-workshop-client';
import { inStage } from '../server/content/stages';
import {
  approvedOn,
  fileSize,
  groupLabel,
  sceneLabel,
  worldStyle,
  type LooseFile,
  type PictureCard,
  type PictureSource,
  type TemplateCard,
  type TemplatePage,
} from '../server/content/workshop';
import { Badge, CHIP_CLASS, EmptyState, GO_CLASS, Icon, ICON } from './components';
import { PieceCover, type Piece } from './content-cards';
import { styleName } from './content-labels';
import { formatDate } from './format';
import type { Light } from './room';
import { ActionButton } from './forms/action-button';
import type { FormAction } from './forms/use-action-form';
import { WorkshopRemoveButton } from './forms/workshop-forms';

/** A brand's workshop as the team curates it (ADR 0067): pictures, raw material, songs, templates. */

export type LibraryTab = 'pictures' | 'raw' | 'music';
export const LIBRARY_TABS: readonly LibraryTab[] = ['pictures', 'raw', 'music'];
const TAB_LABEL: Readonly<Record<LibraryTab, string>> = {
  pictures: 'รูปพร้อมใช้',
  raw: 'ข้อมูลดิบ',
  music: 'เพลง',
};

/** The tab a query names, else the finished pictures. */
export const parseLibraryTab = (value: unknown): LibraryTab =>
  LIBRARY_TABS.find((tab) => tab === value) ?? 'pictures';

/** Where a file of the workshop is shown, by its SHA-256 so the browser may keep it. */
export const workshopSrc = (folder: string, file: WorkshopEntry): string =>
  `${folder}/workshop?${new URLSearchParams({ path: file.path, v: file.sha256 }).toString()}`;

/** Only a web address is a link; whatever else a worker wrote stays words. */
const webPage = (page: string | undefined): string | undefined =>
  page !== undefined && /^https?:\/\/[^\s]+$/.test(page) ? page : undefined;

export interface CurateActions {
  readonly findUses: (path: string) => Promise<UsesAnswer>;
  readonly remove: (
    files: readonly { readonly path: string; readonly sha256: string }[],
  ) => Promise<FormState>;
}

export function LibraryTabs({
  base,
  current,
  counts,
}: {
  readonly base: string;
  readonly current: LibraryTab;
  readonly counts: Readonly<Record<LibraryTab, number>>;
}): ReactNode {
  return (
    <nav aria-label="ส่วนของคลัง" className="flex flex-wrap gap-2">
      {LIBRARY_TABS.map((tab) => (
        <Link
          key={tab}
          href={`${base}?tab=${tab}`}
          aria-current={tab === current ? 'page' : undefined}
          className={`${CHIP_CLASS} ${tab === current ? 'border-ink bg-raised font-semibold' : ''}`}
        >
          {TAB_LABEL[tab]} ({counts[tab]})
        </Link>
      ))}
    </nav>
  );
}

const FRAME = 'relative aspect-[4/5] overflow-hidden rounded-xl bg-raised';
const CARD = 'flex flex-col gap-2 rounded-2xl border border-line bg-panel p-3';
const GRID = 'grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5';

const SOURCE_TITLE: Readonly<Record<PictureSource, string>> = {
  ours: 'ของร้าน',
  stock: 'ภาพจากคลังฟรี',
  unknown: 'ยังไม่รู้ที่มา',
};

function SourcePage({ page }: { readonly page: string | undefined }): ReactNode {
  const href = webPage(page);
  return href === undefined ? null : (
    <a href={href} rel="noopener noreferrer" target="_blank" className={CHIP_CLASS}>
      <Icon path={ICON.out} className="size-4" />
      หน้าที่มา
    </a>
  );
}

function PictureItem({
  card,
  folder,
  actions,
}: {
  readonly card: PictureCard;
  readonly folder: string;
  readonly actions: CurateActions | undefined;
}): ReactNode {
  const { id, file, cut, entry } = card;
  return (
    <li className={CARD}>
      <div className={FRAME}>
        <img
          src={workshopSrc(folder, file)}
          alt={id}
          loading="lazy"
          decoding="async"
          className="size-full object-contain"
        />
        {cut === undefined ? null : (
          <img
            src={workshopSrc(folder, cut)}
            alt={`${id} ภาพตัดพื้น`}
            loading="lazy"
            decoding="async"
            className="absolute right-2 bottom-2 size-16 rounded-lg border border-line bg-paper object-contain"
          />
        )}
      </div>
      <p className="font-semibold break-all text-ink">{id}</p>
      <p className="text-xs text-muted">
        {fileSize(file.byteSize + (cut?.byteSize ?? 0))}
        {cut === undefined ? '' : ' · มีภาพตัดพื้น'}
      </p>
      {card.source === 'stock' ? (
        <p className="text-xs text-muted">
          {entry?.photographer === undefined ? '' : `ภาพโดย ${entry.photographer} · `}
          {entry?.licence ?? 'ยังไม่ได้บันทึกสัญญาอนุญาต'}
        </p>
      ) : null}
      <div className="mt-auto flex flex-col gap-2">
        {card.source === 'stock' ? <SourcePage page={entry?.page} /> : null}
        {actions === undefined ? null : (
          <WorkshopRemoveButton
            name={id}
            files={[file, ...(cut === undefined ? [] : [cut])].map(({ path, sha256 }) => ({
              path,
              sha256,
            }))}
            findUses={actions.findUses}
            remove={actions.remove}
          />
        )}
      </div>
    </li>
  );
}

/** Finished pictures, the shop's apart from the found ones; a cut-out shows with its picture. */
export function PictureLibrary({
  cards,
  folder,
  actions,
}: {
  readonly cards: readonly PictureCard[];
  readonly folder: string;
  readonly actions: CurateActions | undefined;
}): ReactNode {
  if (cards.length === 0) {
    return <EmptyState>ยังไม่มีรูปพร้อมใช้ Claude จะแต่งรูปจากข้อมูลดิบมาไว้ที่นี่</EmptyState>;
  }
  return (
    <div className="space-y-6">
      {(['ours', 'stock', 'unknown'] as const).map((source) => {
        const shown = cards.filter((card) => card.source === source);
        return shown.length === 0 ? null : (
          <section key={source} aria-labelledby={`pictures-${source}`}>
            <h3 id={`pictures-${source}`} className="mb-3 text-xl font-semibold text-ink">
              {SOURCE_TITLE[source]} ({shown.length})
            </h3>
            <ul className={GRID}>
              {shown.map((card) => (
                <PictureItem key={card.id} card={card} folder={folder} actions={actions} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

const removal = (file: WorkshopEntry) => [{ path: file.path, sha256: file.sha256 }];

function NoteLines({ item }: { readonly item: LooseFile }): ReactNode {
  const { note } = item;
  if (note === undefined) return null;
  return (
    <>
      <p className="text-xs text-muted">
        {note.from === 'ours' ? 'ร้านถ่ายเอง' : `จากคลังฟรี · ${note.licence ?? ''}`}
      </p>
      {note.shows === undefined ? null : <p className="text-xs text-muted">{note.shows}</p>}
    </>
  );
}

/** Stills and clips not finished yet; clips play here. */
export function RawLibrary({
  items,
  folder,
  actions,
}: {
  readonly items: readonly LooseFile[];
  readonly folder: string;
  readonly actions: CurateActions | undefined;
}): ReactNode {
  if (items.length === 0) {
    return <EmptyState>ยังไม่มีข้อมูลดิบ เพิ่มรูปหรือวิดีโอของร้านได้จากด้านบน</EmptyState>;
  }
  return (
    <ul className={GRID}>
      {items.map((item) => (
        <li key={item.file.path} className={CARD}>
          <div className={FRAME}>
            {item.kind === 'video' ? (
              <video
                controls
                playsInline
                preload="metadata"
                src={workshopSrc(folder, item.file)}
                aria-label={item.name}
                className="size-full object-contain"
              />
            ) : (
              <img
                src={workshopSrc(folder, item.file)}
                alt={item.name}
                loading="lazy"
                decoding="async"
                className="size-full object-contain"
              />
            )}
          </div>
          <p className="font-semibold break-all text-ink">{item.name}</p>
          <p className="text-xs text-muted">
            {item.kind === 'video' ? 'วิดีโอ' : 'รูป'} · {fileSize(item.file.byteSize)}
          </p>
          <NoteLines item={item} />
          <div className="mt-auto flex flex-col gap-2">
            {item.note?.from === 'stock' ? <SourcePage page={item.note.page} /> : null}
            {actions === undefined ? null : (
              <WorkshopRemoveButton
                name={item.name}
                files={removal(item.file)}
                findUses={actions.findUses}
                remove={actions.remove}
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The brand's licensed songs, each playable. */
export function SongLibrary({
  items,
  folder,
  actions,
}: {
  readonly items: readonly LooseFile[];
  readonly folder: string;
  readonly actions: CurateActions | undefined;
}): ReactNode {
  if (items.length === 0) {
    return <EmptyState>ยังไม่มีเพลง เพิ่มเพลงที่มีสิทธิ์ใช้ได้จากด้านบน</EmptyState>;
  }
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li
          key={item.file.path}
          className="grid gap-3 rounded-2xl border border-line bg-panel p-4 md:grid-cols-[1fr_auto] md:items-center"
        >
          <div className="min-w-0 space-y-1">
            <p className="font-semibold break-all text-ink">
              {item.title ?? item.name}
              {item.by === undefined ? '' : ` · ${item.by}`}
            </p>
            <p className="text-xs text-muted">
              {item.name} · {fileSize(item.file.byteSize)}
              {item.licence === undefined ? '' : ` · ${item.licence}`}
            </p>
            <NoteLines item={item} />
            <audio
              controls
              preload="none"
              src={workshopSrc(folder, item.file)}
              aria-label={`ฟังเพลง ${item.title ?? item.name}`}
              className="mt-2 w-full"
            />
          </div>
          {actions === undefined ? null : (
            <div className="md:w-56">
              <WorkshopRemoveButton
                name={item.title ?? item.name}
                files={removal(item.file)}
                findUses={actions.findUses}
                remove={actions.remove}
              />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** How often a template was used, and how many of those pieces passed review. */
export interface TemplateCount {
  readonly made: number;
  readonly passed: number;
}

/** `ใช้ 6 ครั้ง · ผ่านตรวจ 5`, or undefined before the template was ever used. */
export function countText(count: TemplateCount | undefined): string | undefined {
  if (count === undefined || count.made === 0) return undefined;
  return `ใช้ ${String(count.made)} ครั้ง · ผ่านตรวจ ${String(count.passed)}`;
}

/** How many made pieces each template filled, and how many of those are finished (passed review). */
export function templateCounts(
  made: ReadonlyMap<string, readonly string[]>,
  items: readonly Pick<Piece, 'id' | 'status'>[],
): ReadonlyMap<string, TemplateCount> {
  const status = new Map(items.map((item) => [item.id, item.status]));
  const counts = new Map<string, TemplateCount>();
  for (const [name, ids] of made) {
    const known = ids.flatMap((id) => {
      const found = status.get(id);
      return found === undefined || found === 'archived' ? [] : [{ status: found }];
    });
    counts.set(name, { made: known.length, passed: inStage(known, 'ready').length });
  }
  return counts;
}

const TALL = 'relative aspect-[9/16] overflow-hidden rounded-xl bg-raised';

function TemplateBadge({ on }: { readonly on: boolean }): ReactNode {
  return <Badge tone={on ? 'success' : 'neutral'}>{on ? 'ใช้อยู่' : 'ปิดไว้'}</Badge>;
}

/** One template: a way into its page, and the one switch the team has, outside that way. */
function TemplateItem({
  card,
  href,
  cover,
  count,
  folder,
  switchTo,
}: {
  readonly card: TemplateCard;
  readonly href: string;
  readonly cover: WorkshopEntry | undefined;
  readonly count: TemplateCount | undefined;
  readonly folder: string;
  readonly switchTo: ((card: TemplateCard) => FormAction<FormState>) | undefined;
}): ReactNode {
  const counted = countText(count);
  return (
    <li className={CARD}>
      <Link
        href={href}
        className="-m-1 flex min-h-11 cursor-pointer gap-3 rounded-xl p-1 transition-colors hover:bg-ink/10"
      >
        <span className={`${TALL} w-16 shrink-0`}>
          {cover === undefined ? null : (
            <img
              src={workshopSrc(folder, cover)}
              alt=""
              loading="lazy"
              decoding="async"
              className="size-full object-cover"
            />
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-lg leading-snug font-semibold text-ink">{card.title}</span>
          <span className="text-xs break-all text-muted">
            {card.name} · {card.pages.length} หน้า
          </span>
          <span className="flex flex-wrap items-center gap-2">
            <TemplateBadge on={card.on} />
            {card.group === undefined ? null : (
              <span className="text-xs text-muted">{groupLabel(card.group)}</span>
            )}
          </span>
          {counted === undefined ? null : <span className="text-xs text-muted">{counted}</span>}
        </span>
      </Link>
      {card.use === undefined ? null : (
        <p className="line-clamp-2 text-sm text-muted">ใช้เมื่อ: {card.use}</p>
      )}
      {switchTo === undefined ? null : (
        <div className="mt-auto pt-2">
          <ActionButton
            action={switchTo(card)}
            label={card.on ? 'ไม่เอาแบบนี้' : 'เอากลับมาใช้'}
            pendingLabel="กำลังบันทึก…"
            variant={card.on ? 'secondary' : 'primary'}
          />
        </div>
      )}
    </li>
  );
}

/** The brand's templates, in use and switched off; switching is the only change, never a delete. */
export function TemplateList({
  cards,
  folder,
  hrefOf,
  covers,
  counts,
  switchTo,
}: {
  readonly cards: readonly TemplateCard[];
  /** The brand's media folder: the pictures are served under it. */
  readonly folder: string;
  readonly hrefOf: (card: TemplateCard) => string;
  readonly covers: ReadonlyMap<string, WorkshopEntry>;
  readonly counts: ReadonlyMap<string, TemplateCount>;
  readonly switchTo: ((card: TemplateCard) => FormAction<FormState>) | undefined;
}): ReactNode {
  if (cards.length === 0) {
    return <EmptyState>แบรนด์นี้ยังไม่มีแม่แบบ ชิ้นที่ผ่านการอนุมัติจะถูกเก็บเป็นแม่แบบไว้ที่นี่</EmptyState>;
  }
  return (
    <div className="space-y-6">
      {([true, false] as const).map((on) => {
        const shown = cards.filter((card) => card.on === on);
        return shown.length === 0 ? null : (
          <section key={String(on)} aria-labelledby={`templates-${String(on)}`}>
            <h3 id={`templates-${String(on)}`} className="mb-3 text-xl font-semibold text-ink">
              {on ? 'ใช้อยู่' : 'ปิดไว้'} ({shown.length})
            </h3>
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {shown.map((card) => (
                <TemplateItem
                  key={card.file.path}
                  card={card}
                  href={hrefOf(card)}
                  cover={covers.get(card.name)}
                  count={counts.get(card.name)}
                  folder={folder}
                  switchTo={switchTo}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

// One template's own page.

/** The picture of a list's piece with the tall frame of a clip, else its cover. */
const posterOf = (item: Pick<Piece, 'media'>): string | undefined =>
  item.media?.storyId ?? item.media?.coverId;

/**
 * What lights a template's page: the approved piece's picture, else its clip, else the picture the
 * story opens with.
 */
export function templateLight(
  source: Pick<Piece, 'media'> | undefined,
  opening: WorkshopEntry | undefined,
  folder: string,
): Light | undefined {
  const poster = source === undefined ? undefined : posterOf(source);
  if (poster !== undefined) return { src: `${folder}/${poster}`, kind: 'image' };
  const clip = source?.media?.clipId;
  if (clip !== undefined) return { src: `${folder}/${clip}`, kind: 'video' };
  return opening === undefined ? undefined : { src: workshopSrc(folder, opening), kind: 'image' };
}

/** The line under a template's name: when it was approved, its style and its song. */
export function templateFacts(card: Pick<TemplateCard, 'approved' | 'world' | 'music'>): string {
  const day = approvedOn(card.approved);
  return [
    day === undefined ? 'ชิ้นที่คุณอนุมัติ' : `ชิ้นที่คุณอนุมัติ ${formatDate(day)}`,
    styleName(worldStyle(card.world) ?? card.world),
    card.music === undefined ? undefined : `เพลง ${card.music}`,
  ]
    .filter((part) => part !== undefined)
    .join(' · ');
}

/** The approved piece large: its clip plays, else its picture, else the story's first picture. */
function SourceFrame({
  source,
  opening,
  folder,
  title,
}: {
  readonly source: Piece | undefined;
  readonly opening: WorkshopEntry | undefined;
  readonly folder: string;
  readonly title: string;
}): ReactNode {
  const poster = source === undefined ? undefined : posterOf(source);
  const clip = source?.media?.clipId;
  const fill = 'size-full object-cover';
  return (
    <div className={`${TALL} w-full max-w-72 justify-self-center md:justify-self-start`}>
      {clip !== undefined ? (
        <video
          controls
          playsInline
          preload="metadata"
          src={`${folder}/${clip}`}
          {...(poster !== undefined && { poster: `${folder}/${poster}` })}
          aria-label={`คลิปของชิ้นต้นแบบ ${title}`}
          className={fill}
        />
      ) : poster !== undefined ? (
        <img src={`${folder}/${poster}`} alt={`ชิ้นต้นแบบ ${title}`} className={fill} />
      ) : opening !== undefined ? (
        <img src={workshopSrc(folder, opening)} alt={`ภาพแรกของแม่แบบ ${title}`} className={fill} />
      ) : null}
    </div>
  );
}

/** One place of the story: its picture in the tall frame, its headline over it, its line under it. */
function PageTile({
  page,
  position,
  picture,
  folder,
}: {
  readonly page: TemplatePage;
  readonly position: number;
  readonly picture: WorkshopEntry | undefined;
  readonly folder: string;
}): ReactNode {
  const sign = page.scene === 'sign';
  return (
    <li className="flex flex-col gap-1.5">
      <div className={`${TALL} ${sign ? 'grid place-items-center bg-ink/80' : ''}`}>
        {picture === undefined ? null : (
          <img
            src={workshopSrc(folder, picture)}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
        )}
        {sign ? (
          <span className="px-2 text-center text-sm font-semibold text-paper">ป้ายปิดท้าย</span>
        ) : null}
        {page.head === undefined ? null : (
          <span className="absolute inset-x-2 top-2 line-clamp-2 rounded-md bg-ink/90 px-1.5 text-sm leading-snug font-semibold text-paper">
            {page.head}
          </span>
        )}
        <span className="absolute bottom-2 left-2 grid size-7 place-items-center rounded-full bg-paper/80 text-xs font-semibold text-ink">
          {position}
        </span>
      </div>
      <p className="text-xs font-semibold text-ink">
        {position} · {sceneLabel(page.scene)}
      </p>
      {page.line === undefined ? null : <p className="text-xs text-muted">{page.line}</p>}
    </li>
  );
}

const LOCK = 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3';

/**
 * A template on its own page: the approved piece playing, what it is for, its story place by place
 * with what stays and what Claude may change, and the pieces made from it.
 */
export function TemplateDetail({
  card,
  folder,
  pictures,
  source,
  made,
  backHref,
  orderHref,
  pieceHref,
  switchAction,
}: {
  readonly card: TemplateCard;
  readonly folder: string;
  readonly pictures: ReadonlyMap<string, WorkshopEntry>;
  readonly source: Piece | undefined;
  readonly made: readonly Piece[];
  readonly backHref: string;
  readonly orderHref: string;
  readonly pieceHref: (id: string) => string;
  readonly switchAction: FormAction<FormState> | undefined;
}): ReactNode {
  const opening = card.pages
    .map((page) => (page.pic === undefined ? undefined : pictures.get(page.pic)))
    .find((found) => found !== undefined);
  const passed = inStage(made, 'ready').length;
  return (
    <div className="space-y-6">
      <Link href={backHref} className={CHIP_CLASS}>
        <Icon path={ICON.back} className="size-4" />
        แม่แบบทั้งหมด
      </Link>
      <div className="grid gap-6 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <SourceFrame source={source} opening={opening} folder={folder} title={card.title} />
        <div className="flex min-w-0 flex-col gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-3xl font-semibold text-ink">{card.title}</h2>
              <TemplateBadge on={card.on} />
              {card.group === undefined ? null : (
                <Badge tone="info">{groupLabel(card.group)}</Badge>
              )}
            </div>
            <p className="text-muted">{templateFacts(card)}</p>
            {source === undefined ? null : (
              <Link href={pieceHref(source.id)} className={`${CHIP_CLASS} mt-2`}>
                <Icon path={ICON.picture} className="size-4" />
                เปิดชิ้นต้นแบบ
              </Link>
            )}
          </div>
          <section className={CARD} aria-labelledby="template-use">
            <h3 id="template-use" className="text-sm text-muted">
              ใช้เมื่อ
            </h3>
            <p className="text-ink">{card.use ?? 'ยังไม่ได้บอกว่าใช้เมื่อไหร่'}</p>
          </section>
          <div className="flex flex-wrap gap-3">
            <Link href={orderHref} className={GO_CLASS}>
              <Icon path={ICON.add} className="size-4" />
              สั่งผลิตจากแม่แบบนี้
            </Link>
            {switchAction === undefined ? null : (
              <ActionButton
                action={switchAction}
                label={card.on ? 'ไม่เอาแบบนี้' : 'เอากลับมาใช้'}
                pendingLabel="กำลังบันทึก…"
                variant={card.on ? 'secondary' : 'primary'}
              />
            )}
          </div>
        </div>
      </div>
      <section aria-labelledby="template-pages" className="space-y-3">
        <h3 id="template-pages" className="text-xl font-semibold text-ink">
          เรื่องทีละหน้า
        </h3>
        {card.pages.length === 0 ? (
          <EmptyState>ไฟล์แม่แบบนี้ไม่ได้บอกลำดับหน้า</EmptyState>
        ) : (
          <ol className="grid grid-cols-2 gap-4 sm:grid-cols-4 xl:grid-cols-6">
            {card.pages.map((page, index) => (
              <PageTile
                key={index}
                page={page}
                position={index + 1}
                picture={page.pic === undefined ? undefined : pictures.get(page.pic)}
                folder={folder}
              />
            ))}
          </ol>
        )}
        <p className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-panel p-3 text-sm text-ink">
          <span className="inline-flex items-center gap-1.5">
            <Icon path={LOCK} className="size-4" />
            ล็อกไว้: ลำดับหน้า รูป จังหวะ เพลง
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Icon path={ICON.edit} className="size-4" />
            Claude เปลี่ยนได้: คำในแต่ละหน้า
          </span>
        </p>
      </section>
      <section aria-labelledby="template-made" className="space-y-3">
        <h3 id="template-made" className="text-xl font-semibold text-ink">
          ชิ้นที่ทำจากแม่แบบนี้ ({made.length})
        </h3>
        {made.length === 0 ? (
          <EmptyState>ยังไม่มีชิ้นที่ทำจากแม่แบบนี้</EmptyState>
        ) : (
          <>
            <p className="text-sm text-muted">
              ผ่านตรวจ {passed} จาก {made.length}
            </p>
            <ul className="flex flex-wrap gap-3">
              {made.map((item) => (
                <li key={item.id}>
                  <Link
                    href={pieceHref(item.id)}
                    aria-label={`เปิดชิ้นงาน ${item.title}`}
                    className={`group/card block w-24 ${TALL} cursor-pointer transition-[translate,box-shadow] duration-150 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/40 motion-reduce:transform-none`}
                  >
                    <PieceCover item={item} folder={folder} />
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
