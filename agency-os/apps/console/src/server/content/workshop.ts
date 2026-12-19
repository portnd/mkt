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

export interface TemplateCard {
  readonly name: string;
  readonly title: string;
  readonly file: WorkshopEntry;
  /** Whether workers use it (in `templates/`), or the team switched it off. */
  readonly on: boolean;
  readonly use?: string | undefined;
  readonly group?: string | undefined;
  readonly format?: string | undefined;
  readonly approved?: string | undefined;
}

/** `every-nail` reads as `Every nail`. */
export function humanise(name: string): string {
  const words = name.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The templates' files, switched on or off. */
export const templateFiles = (files: readonly WorkshopEntry[]): WorkshopEntry[] =>
  files.filter((file) => TEMPLATE.test(file.path));

const templateFields = z.object({
  use: text,
  group: text,
  format: text,
  approved: text,
});

/** What a template's card says, from its file; a file that is not JSON shows its name alone. */
export function templateCard(file: WorkshopEntry, json: string | undefined): TemplateCard {
  const [, folder = '', stem = ''] = TEMPLATE.exec(file.path) ?? [];
  const fields = templateFields.parse(parse(json));
  return { name: stem, title: humanise(stem), file, on: folder === TEMPLATES_ON, ...fields };
}

/** Where a template goes when it is switched on or off. */
export const templatePath = (name: string, on: boolean): string =>
  `${on ? TEMPLATES_ON : TEMPLATES_OFF}/${name}.json`;
