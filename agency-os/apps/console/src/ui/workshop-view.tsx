import Link from 'next/link';
import type { ReactNode } from 'react';
import type { UsesAnswer } from '../server/actions/content-workshop-handlers';
import type { FormState } from '../server/actions/form-state';
import type { WorkshopEntry } from '../server/api/content-workshop-client';
import {
  fileSize,
  type LooseFile,
  type PictureCard,
  type PictureSource,
  type TemplateCard,
} from '../server/content/workshop';
import { Badge, CHIP_CLASS, EmptyState, Icon, ICON } from './components';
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

/** One template: what it is for, whether workers use it, and the one switch the team has. */
function TemplateItem({
  card,
  switchTo,
}: {
  readonly card: TemplateCard;
  readonly switchTo: ((card: TemplateCard) => FormAction<FormState>) | undefined;
}): ReactNode {
  const facts: readonly (readonly [string, string | undefined])[] = [
    ['ใช้เมื่อ', card.use],
    ['กลุ่ม', card.group],
    ['รูปแบบ', card.format],
    ['อนุมัติโดย', card.approved],
  ];
  return (
    <li className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-lg font-semibold text-ink">{card.title}</h4>
        <Badge tone={card.on ? 'success' : 'neutral'}>{card.on ? 'ใช้อยู่' : 'ปิดไว้'}</Badge>
      </div>
      <dl className="space-y-1 text-sm">
        {facts.map(([label, value]) =>
          value === undefined ? null : (
            <div key={label}>
              <dt className="inline text-muted">{label}: </dt>
              <dd className="inline text-ink">{value}</dd>
            </div>
          ),
        )}
      </dl>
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
  switchTo,
}: {
  readonly cards: readonly TemplateCard[];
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
                <TemplateItem key={card.file.path} card={card} switchTo={switchTo} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
