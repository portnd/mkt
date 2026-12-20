import { z } from 'zod';
import type { WorkshopEntry } from '../api/content-workshop-client';

/**
 * How the console reads a brand's workshop (ADR 0063, ADR 0067): which files are finished
 * pictures, raw material and songs, where each came from, and which pieces and templates use them.
 * The files are the workers' own; these readers tolerate anything a worker wrote.
 */

export const TEMPLATES_ON = 'templates';
/** Templates the team switched off: workers read only `templates/` (guide/START.md). */
export const TEMPLATES_OFF = 'templates-off';
export const LIBRARY_PATH = 'pictures/library.json';
export const SONGS_PATH = 'music/songs.json';
/** What the team said about the files it added, next to them. */
export const notesPath = (folder: AddFolder): string => `${folder}/notes.json`;

const STEM = '[A-Za-z0-9][A-Za-z0-9._-]*';
const PICTURE = new RegExp(`^pictures/(${STEM})\\.(?:jpe?g|png)$`);
const RAW = new RegExp(`^raw/(${STEM})\\.(jpe?g|png|mp4|mov)$`);
const SONG = new RegExp(`^music/(${STEM})\\.(?:mp3|m4a)$`);
const TEMPLATE = new RegExp(`^(${TEMPLATES_ON}|${TEMPLATES_OFF})/(${STEM})\\.json$`);
const CUT = /-cut$/;
const FOLDERS = ['pictures/', 'raw/', 'music/'] as const;
const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
/** A file extension: a dot and two to five letters or digits. */
const isExtension = (tail: string): boolean =>
  tail.startsWith('.') &&
  tail.length >= 3 &&
  tail.length <= 6 &&
  tail
    .slice(1)
    .split('')
    .every((c) => ALNUM.includes(c));

/** Shown as `850 KB` or `2.4 MB`. */
export function fileSize(bytes: number): string {
  if (bytes < 1_048_576) return `${String(Math.max(1, Math.round(bytes / 1_024)))} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

const MAX_TEXT = 500;
/** A worker's words, shown as they are; too long ones end in an ellipsis. */
const text = z
  .string()
  .trim()
  .min(1)
  .transform((value) => (value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT - 1)}…` : value))
  .optional()
  .catch(undefined);
const object = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const parse = (json: string | undefined): Record<string, unknown> => {
  if (json === undefined) return {};
  try {
    return object(JSON.parse(json));
  } catch {
    return {};
  }
};

// Finished pictures (pictures/, described in library.json).

export type PictureSource = 'ours' | 'stock' | 'unknown';

export interface LibraryEntry {
  readonly kind?: string | undefined;
  readonly photographer?: string | undefined;
  readonly licence?: string | undefined;
  readonly page?: string | undefined;
}

const libraryEntry = z.object({
  kind: text,
  photographer: text,
  licence: text,
  page: text,
});

/** library.json by picture id; a file that is not JSON reads as empty. */
export function parseLibrary(json: string | undefined): ReadonlyMap<string, LibraryEntry> {
  return new Map(
    Object.entries(parse(json)).map(([id, entry]) => [id, libraryEntry.parse(object(entry))]),
  );
}

export interface PictureCard {
  readonly id: string;
  readonly file: WorkshopEntry;
  /** Its cut-out, `<id>-cut.png`, shown with it and removed with it. */
  readonly cut?: WorkshopEntry | undefined;
  readonly source: PictureSource;
  readonly entry?: LibraryEntry | undefined;
}

/** Every finished picture, by id, with its cut-out beside it rather than as a card of its own. */
export function pictureCards(
  files: readonly WorkshopEntry[],
  library: ReadonlyMap<string, LibraryEntry>,
): PictureCard[] {
  const pictures = new Map<string, WorkshopEntry>();
  for (const file of files) {
    const id = PICTURE.exec(file.path)?.[1];
    if (id !== undefined) pictures.set(id, file);
  }
  const cards: PictureCard[] = [];
  for (const [id, file] of pictures) {
    const whole = id.replace(CUT, '');
    if (whole !== id && file.path.endsWith('.png') && pictures.has(whole)) continue;
    const entry = library.get(id);
    cards.push({
      id,
      file,
      cut: pictures.get(`${id}-cut`),
      source: entry === undefined ? 'unknown' : entry.kind === 'stock' ? 'stock' : 'ours',
      entry,
    });
  }
  return cards.sort((a, b) => a.id.localeCompare(b.id));
}

// Raw material and songs (raw/, music/), with what the team said when it added them.

export type AddFolder = 'raw' | 'music';

export interface AddedNote {
  readonly from: 'ours' | 'stock';
  readonly page?: string | undefined;
  readonly licence?: string | undefined;
  readonly shows?: string | undefined;
  readonly addedAt: string;
}

const addedNote = z.object({
  from: z.enum(['ours', 'stock']),
  page: text,
  licence: text,
  shows: text,
  addedAt: z.string().max(40),
});

/** notes.json by file name; entries that make no sense are left out. */
export function parseNotes(json: string | undefined): ReadonlyMap<string, AddedNote> {
  const notes = new Map<string, AddedNote>();
  for (const [name, note] of Object.entries(parse(json))) {
    const read = addedNote.safeParse(note);
    if (read.success) notes.set(name, read.data);
  }
  return notes;
}

/** The notes as they will be saved: the ones there, with these added or replaced. */
export function withNotes(
  json: string | undefined,
  added: Readonly<Record<string, AddedNote>>,
): string {
  return `${JSON.stringify({ ...parse(json), ...added }, null, 2)}\n`;
}

export interface LooseFile {
  readonly file: WorkshopEntry;
  /** The name in its folder, e.g. `shop-1.mp4`. */
  readonly name: string;
  readonly stem: string;
  readonly kind: 'picture' | 'video' | 'song';
  readonly note?: AddedNote | undefined;
  /** A song's title and maker, from songs.json. */
  readonly title?: string | undefined;
  readonly by?: string | undefined;
  readonly licence?: string | undefined;
}

/** Stills and clips not finished yet. */
export function rawFiles(
  files: readonly WorkshopEntry[],
  notes: ReadonlyMap<string, AddedNote>,
): LooseFile[] {
  return files.flatMap((file) => {
    const match = RAW.exec(file.path);
    if (match === null) return [];
    const [, stem = '', extension = ''] = match;
    const name = file.path.slice('raw/'.length);
    const kind = /^(?:mp4|mov)$/.test(extension) ? 'video' : 'picture';
    return [{ file, name, stem, kind, note: notes.get(name) }];
  });
}

const song = z.object({ title: text, by: text, licence: text });

/** Licensed songs, with their names from songs.json (keyed by the file's stem). */
export function songFiles(
  files: readonly WorkshopEntry[],
  songsJson: string | undefined,
  notes: ReadonlyMap<string, AddedNote>,
): LooseFile[] {
  const songs = parse(songsJson);
  return files.flatMap((file) => {
    const stem = SONG.exec(file.path)?.[1];
    if (stem === undefined) return [];
    const name = file.path.slice('music/'.length);
    const named = song.parse(object(songs[stem]));
    return [{ file, name, stem, kind: 'song' as const, note: notes.get(name), ...named }];
  });
}

// Where a file is used.

export interface Uses {
  /** Made pieces (posts/*.json) that name it. */
  readonly posts: number;
  /** Names of the templates that name it, switched off or not. */
  readonly templates: readonly string[];
}

/** Whether a value names the file: its id, its name, its path or its cut-out. */
const names = (value: string, stem: string): boolean => {
  const folder = FOLDERS.find((f) => value.startsWith(f));
  const bare = folder === undefined ? value : value.slice(folder.length);
  return [stem, `${stem}-cut`].some(
    (name) =>
      bare === name || (bare.startsWith(`${name}.`) && isExtension(bare.slice(name.length))),
  );
};

function mentions(value: unknown, stem: string): boolean {
  if (typeof value === 'string') return names(value, stem);
  if (Array.isArray(value)) return value.some((one) => mentions(one, stem));
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).some((one) => mentions(one, stem));
  }
  return false;
}

/** Whether a path holds a made piece or a template, the files that use pictures. */
export const isUser = (path: string): boolean =>
  /^posts\/[^/]+\.json$/.test(path) || TEMPLATE.test(path);

/** The pieces and templates whose values name the file `stem` exactly, never a word containing it. */
export function usesOf(
  stem: string,
  documents: readonly { readonly path: string; readonly text: string }[],
): Uses {
  let posts = 0;
  const templates: string[] = [];
  for (const { path, text: json } of documents) {
    let value: unknown;
    try {
      value = JSON.parse(json);
    } catch {
      continue;
    }
    if (!mentions(value, stem)) continue;
    const template = TEMPLATE.exec(path)?.[2];
    if (template === undefined) posts += 1;
    else templates.push(template);
  }
  return { posts, templates: templates.sort() };
}

/** library.json without the picture `id`; undefined when it has no such entry. */
export function withoutEntry(json: string, id: string): string | undefined {
  const library = parse(json);
  if (!Object.hasOwn(library, id)) return undefined;
  const rest = Object.fromEntries(Object.entries(library).filter(([key]) => key !== id));
  return `${JSON.stringify(rest, null, 2)}\n`;
}

// Adding files.

const ADDABLE: Readonly<Record<string, AddFolder>> = {
  jpg: 'raw',
  jpeg: 'raw',
  png: 'raw',
  mp4: 'raw',
  mov: 'raw',
  mp3: 'music',
  m4a: 'music',
};
/** What the file picker offers. */
export const ADD_ACCEPT = '.jpg,.jpeg,.png,.mp4,.mov,.mp3,.m4a';
/** A workshop file's limit (modules/content MAX_WORKSHOP_FILE_BYTES). */
export const MAX_ADD_BYTES = 50 * 1024 * 1024;
const MAX_STEM = 60;

/**
 * Where a file from a person's computer goes and what it is called there, in the workshop's path
 * rules: Latin letters, digits, `.`, `_` and `-`. A name with none of them is named by its bytes.
 * Undefined for a type the workshop does not take from the team.
 */
export function placeFor(
  fileName: string,
  sha256: string,
): { readonly folder: AddFolder; readonly path: string } | undefined {
  const dot = fileName.lastIndexOf('.');
  const extension = dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
  const folder = ADDABLE[extension];
  if (folder === undefined) return undefined;
  const stem = fileName
    .slice(0, Math.max(0, dot))
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[^A-Za-z0-9]+/, '')
    .replace(/[-.]{2,}/g, '-')
    .slice(0, MAX_STEM)
    .replace(/[^A-Za-z0-9]+$/, '');
  const named = stem === '' ? `file-${sha256.slice(0, 8)}` : stem;
  return { folder, path: `${folder}/${named}.${extension}` };
}

const sourceUrl = z
  .url({ protocol: /^https?$/, error: 'ใส่ลิงก์หน้าที่มาของไฟล์ (ขึ้นต้นด้วย https://)' })
  .max(500);
/** Where the files a person adds came from: the shop, or a free library with its terms. */
export const addSource = z.discriminatedUnion('from', [
  z.object({
    from: z.literal('ours'),
    shows: z.string().trim().max(200, 'สั้นๆ ไม่เกิน 200 ตัวอักษร').optional(),
  }),
  z.object({
    from: z.literal('stock'),
    page: sourceUrl,
    licence: z.string().trim().min(1, 'ใส่ชื่อสัญญาอนุญาต เช่น Unsplash License').max(200),
    shows: z.string().trim().max(200, 'สั้นๆ ไม่เกิน 200 ตัวอักษร').optional(),
  }),
]);
export type AddSource = z.infer<typeof addSource>;
// Templates.

/** One place of a template's story: a page, a cut closer, the closing sign, or a world's own scene. */
export interface TemplatePage {
  readonly scene: string;
  /** The picture's id in `pictures/`, when the place shows one. */
  readonly pic?: string | undefined;
  readonly head?: string | undefined;
  readonly line?: string | undefined;
}

export interface TemplateCard {
  readonly name: string;
  /** Its Thai name when the file gives one, else its file name in words. */
  readonly title: string;
  readonly file: WorkshopEntry;
  /** Whether workers use it (in `templates/`), or the team switched it off. */
  readonly on: boolean;
  readonly use?: string | undefined;
  readonly group?: string | undefined;
  readonly format?: string | undefined;
  readonly approved?: string | undefined;
  /** The approved piece it was kept from: its full id, when the file gives one. */
  readonly piece?: string | undefined;
  /** Older files name the piece in `approved` by the start of its id, e.g. `01a28d93-7465`. */
  readonly pieceHint?: string | undefined;
  /** The house world that draws it (`cut` unless it says). */
  readonly world: string;
  readonly music?: string | undefined;
  readonly pages: readonly TemplatePage[];
}

/** `every-nail` reads as `Every nail`. */
export function humanise(name: string): string {
  const words = name.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The templates' files, switched on or off. */
export const templateFiles = (files: readonly WorkshopEntry[]): WorkshopEntry[] =>
  files.filter((file) => TEMPLATE.test(file.path));

const MAX_NAME = 80;
/** Whether a name could be a template's, in the workshop's path rules. */
export const isTemplateName = (name: string): boolean =>
  name.length <= MAX_NAME && new RegExp(`^${STEM}$`).test(name);

const pictureId = z
  .string()
  .regex(new RegExp(`^${STEM}$`))
  .max(MAX_NAME)
  .optional()
  .catch(undefined);

const templateFields = z.object({
  title: text,
  use: text,
  group: text,
  format: text,
  approved: text,
  piece: z.uuid().optional().catch(undefined),
  world: z
    .string()
    .regex(/^[a-z]{1,20}$/)
    .catch('cut'),
  music: text,
});

const pageFields = z.object({
  scene: z
    .string()
    .regex(/^[a-z]{1,20}$/)
    .catch('page'),
  pic: pictureId,
  head: text,
  line: text,
});

const MAX_PAGES = 40;
const PIECE_HINT = /\bpiece ([0-9a-f]{8}-[0-9a-f]{4})\b/i;

/** What a template's card says, from its file; a file that is not JSON shows its name alone. */
export function templateCard(file: WorkshopEntry, json: string | undefined): TemplateCard {
  const [, folder = '', stem = ''] = TEMPLATE.exec(file.path) ?? [];
  const raw = parse(json);
  const { title, ...fields } = templateFields.parse(raw);
  const cut = Array.isArray(raw['cut']) ? (raw['cut'] as unknown[]) : [];
  const pages = cut.slice(0, MAX_PAGES).map((one) => pageFields.parse(object(one)));
  const pieceHint =
    fields.piece === undefined
      ? PIECE_HINT.exec(fields.approved ?? '')?.[1]?.toLowerCase()
      : undefined;
  return {
    name: stem,
    title: title ?? humanise(stem),
    file,
    on: folder === TEMPLATES_ON,
    ...fields,
    pieceHint,
    pages,
  };
}

/** Where a template goes when it is switched on or off. */
export const templatePath = (name: string, on: boolean): string =>
  `${on ? TEMPLATES_ON : TEMPLATES_OFF}/${name}.json`;

const GROUP: Readonly<Record<string, string>> = {
  hook: 'ดึงความสนใจ',
  work: 'โชว์งาน',
  care: 'ดูแลลูกค้า',
};
/** A template's group in Thai; one the house has not named shows as written. */
export const groupLabel = (group: string): string => GROUP[group] ?? group;

const SCENE: Readonly<Record<string, string>> = {
  page: 'หน้า',
  close: 'ภาพใกล้',
  sign: 'ป้ายปิดท้าย',
};
/** What a place of the story is, in Thai. */
export const sceneLabel = (scene: string): string => SCENE[scene] ?? 'ฉาก';

/** The style a house world draws (modules/content PRODUCTION_STYLES), or undefined for one unknown. */
const WORLD_STYLE: Readonly<Record<string, string>> = {
  cut: 'cutout-poster',
  doodle: 'doodle-room',
  cover: 'cover-story',
  swatch: 'swatch-deck',
  pinboard: 'photo-pinboard',
  grid: 'grid-reveal',
  type: 'type-beat',
  chat: 'chat-bubble',
  filmstrip: 'film-strip',
};
export const worldStyle = (world: string): string | undefined => WORLD_STYLE[world];

/** The photograph of a picture id, else its cut-out; undefined when the workshop has neither. */
export function pictureFile(
  files: readonly WorkshopEntry[],
  id: string,
): WorkshopEntry | undefined {
  const at = (path: string) => files.find((file) => file.path === path);
  return (
    at(`pictures/${id}.jpg`) ??
    at(`pictures/${id}.jpeg`) ??
    at(`pictures/${id}.png`) ??
    at(`pictures/${id}-cut.png`)
  );
}

/** The picture a template opens with: its first place that shows one. */
export function templateCover(
  files: readonly WorkshopEntry[],
  card: Pick<TemplateCard, 'pages'>,
): WorkshopEntry | undefined {
  const first = card.pages.find((page) => page.pic !== undefined)?.pic;
  return first === undefined ? undefined : pictureFile(files, first);
}

/** The piece a template was kept from, among the brand's: by its id, else by the start of it. */
export function sourcePiece<T extends { readonly id: string }>(
  card: Pick<TemplateCard, 'piece' | 'pieceHint'>,
  items: readonly T[],
): T | undefined {
  if (card.piece !== undefined) return items.find((item) => item.id === card.piece);
  const hint = card.pieceHint;
  return hint === undefined ? undefined : items.find((item) => item.id.startsWith(hint));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** The day a template's `approved` line names (`founder, 19 Dec 2026 …`), as YYYY-MM-DD. */
export function approvedOn(approved: string | undefined): string | undefined {
  const match = /\b(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})\b/.exec(approved ?? '');
  if (match === null) return undefined;
  const [, day = '', month = '', year = ''] = match;
  const index = MONTHS.indexOf(month.toLowerCase());
  if (index < 0 || Number(day) < 1 || Number(day) > 31) return undefined;
  return `${year}-${String(index + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
}

/** The made pieces (`posts/<item id>.json`) a worker filled from each template, by template name. */
export function piecesByTemplate(
  documents: readonly { readonly path: string; readonly text: string }[],
): ReadonlyMap<string, readonly string[]> {
  const made = new Map<string, string[]>();
  for (const { path, text: json } of documents) {
    const id = /^posts\/([^/]+)\.json$/.exec(path)?.[1];
    const name = parse(json)['template'];
    if (id === undefined || typeof name !== 'string') continue;
    made.set(name, [...(made.get(name) ?? []), id]);
  }
  return made;
}
