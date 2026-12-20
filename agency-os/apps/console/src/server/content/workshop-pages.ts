import type { ApiClient } from '../api/client';
import { ApiProblem } from '../api/problem';
import type { WorkshopEntry } from '../api/content-workshop-client';
import {
  LIBRARY_PATH,
  notesPath,
  parseLibrary,
  parseNotes,
  pictureCards,
  rawFiles,
  SONGS_PATH,
  songFiles,
  isTemplateName,
  pictureFile,
  piecesByTemplate,
  templateCard,
  templateCover,
  templateFiles,
  templatePath,
  type LooseFile,
  type PictureCard,
  type TemplateCard,
} from './workshop';

/**
 * What the workshop pages read (ADR 0067), kept out of the pages so it is tested. A workspace
 * without storage for workshops has none: the pages say so instead of failing.
 */

export interface LibraryPageData {
  readonly paths: readonly string[];
  readonly pictures: readonly PictureCard[];
  readonly raw: readonly LooseFile[];
  readonly songs: readonly LooseFile[];
}

/** The listing, or null when the workspace keeps no workshops. */
async function listing(
  api: ApiClient,
  tenantId: string,
  brandId: string,
): Promise<readonly WorkshopEntry[] | null> {
  try {
    return (await api.contentWorkshop.describe(tenantId, brandId)).files;
  } catch (error) {
    if (error instanceof ApiProblem && error.code === 'CONFIG_INVALID') return null;
    throw error;
  }
}

export async function loadLibrary(
  api: ApiClient,
  tenantId: string,
  brandId: string,
): Promise<LibraryPageData | null> {
  const files = await listing(api, tenantId, brandId);
  if (files === null) return null;
  const has = new Set(files.map((file) => file.path));
  const read = async (path: string) =>
    has.has(path)
      ? ((await api.contentWorkshop.readText(tenantId, brandId, path))?.text ?? undefined)
      : undefined;
  const [library, rawNotes, songs, musicNotes] = await Promise.all([
    read(LIBRARY_PATH),
    read(notesPath('raw')),
    read(SONGS_PATH),
    read(notesPath('music')),
  ]);
  return {
    paths: [...has],
    pictures: pictureCards(files, parseLibrary(library)),
    raw: rawFiles(files, parseNotes(rawNotes)),
    songs: songFiles(files, songs, parseNotes(musicNotes)),
  };
}

/** How many workshop files are read at once (as `findUses` does). */
const READS_AT_ONCE = 6;

/** The made pieces' sheets, six at a time: a brand holds dozens, not thousands (ADR 0067). */
async function readPosts(
  api: ApiClient,
  tenantId: string,
  brandId: string,
  files: readonly WorkshopEntry[],
): Promise<ReadonlyMap<string, readonly string[]>> {
  const posts = files.filter((file) => /^posts\/[^/]+\.json$/.test(file.path));
  const documents: { path: string; text: string }[] = [];
  for (let start = 0; start < posts.length; start += READS_AT_ONCE) {
    const read = await Promise.all(
      posts
        .slice(start, start + READS_AT_ONCE)
        .map((one) => api.contentWorkshop.readText(tenantId, brandId, one.path)),
    );
    for (const one of read) if (one !== null) documents.push(one);
  }
  return piecesByTemplate(documents);
}

export interface TemplatesPageData {
  readonly cards: readonly TemplateCard[];
  /** The picture each template opens with, by name. */
  readonly covers: ReadonlyMap<string, WorkshopEntry>;
  /** The made pieces filled from each template, by name. */
  readonly made: ReadonlyMap<string, readonly string[]>;
}

/** Every template, on or off, read from its file; null when the workspace keeps no workshops. */
export async function loadTemplates(
  api: ApiClient,
  tenantId: string,
  brandId: string,
): Promise<TemplatesPageData | null> {
  const files = await listing(api, tenantId, brandId);
  if (files === null) return null;
  const [cards, made] = await Promise.all([
    Promise.all(
      templateFiles(files).map(async (file) =>
        templateCard(
          file,
          (await api.contentWorkshop.readText(tenantId, brandId, file.path))?.text ?? undefined,
        ),
      ),
    ),
    readPosts(api, tenantId, brandId, files),
  ]);
  const covers = new Map<string, WorkshopEntry>();
  for (const card of cards) {
    const cover = templateCover(files, card);
    if (cover !== undefined) covers.set(card.name, cover);
  }
  return { cards: cards.sort((a, b) => a.name.localeCompare(b.name)), covers, made };
}

export type TemplatePageData =
  | { readonly status: 'no-workshop' }
  | { readonly status: 'missing' }
  | {
      readonly status: 'found';
      readonly card: TemplateCard;
      /** Each place's picture, by picture id. */
      readonly pictures: ReadonlyMap<string, WorkshopEntry>;
      /** The made pieces filled from it. */
      readonly made: readonly string[];
    };

/** One template, switched on or off, with its pictures and the pieces made from it. */
export async function loadTemplate(
  api: ApiClient,
  tenantId: string,
  brandId: string,
  name: string,
): Promise<TemplatePageData> {
  if (!isTemplateName(name)) return { status: 'missing' };
  const files = await listing(api, tenantId, brandId);
  if (files === null) return { status: 'no-workshop' };
  const file = [true, false]
    .map((on) => files.find((one) => one.path === templatePath(name, on)))
    .find((found) => found !== undefined);
  if (file === undefined) return { status: 'missing' };
  const [read, made] = await Promise.all([
    api.contentWorkshop.readText(tenantId, brandId, file.path),
    readPosts(api, tenantId, brandId, files),
  ]);
  const card = templateCard(file, read?.text ?? undefined);
  const pictures = new Map<string, WorkshopEntry>();
  for (const { pic } of card.pages) {
    const found = pic === undefined ? undefined : pictureFile(files, pic);
    if (pic !== undefined && found !== undefined) pictures.set(pic, found);
  }
  return { status: 'found', card, pictures, made: made.get(name) ?? [] };
}

export interface TemplateSources {
  /** Every template, on or off: the pieces they were kept from are templates already. */
  readonly cards: readonly TemplateCard[];
  /** The pieces whose cut sheet (`posts/<id>.json`) is in the workshop: only those can be kept. */
  readonly sheets: ReadonlySet<string>;
}

/**
 * What the new-template page needs to offer pieces (ADR 0068): the templates there are and which
 * pieces have a sheet. Lighter than {@link loadTemplates}: no made piece is read. Null when the
 * workspace keeps no workshops.
 */
export async function loadTemplateSources(
  api: ApiClient,
  tenantId: string,
  brandId: string,
): Promise<TemplateSources | null> {
  const files = await listing(api, tenantId, brandId);
  if (files === null) return null;
  const cards = await Promise.all(
    templateFiles(files).map(async (file) =>
      templateCard(
        file,
        (await api.contentWorkshop.readText(tenantId, brandId, file.path))?.text ?? undefined,
      ),
    ),
  );
  const sheets = new Set<string>();
  for (const { path } of files) {
    const id = /^posts\/([^/]+)\.json$/.exec(path)?.[1];
    if (id !== undefined) sheets.add(id);
  }
  return { cards, sheets };
}
