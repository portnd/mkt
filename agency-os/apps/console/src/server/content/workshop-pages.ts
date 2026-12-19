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
  templateCard,
  templateFiles,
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

/** Every template, on or off, read from its file; null when the workspace keeps no workshops. */
export async function loadTemplates(
  api: ApiClient,
  tenantId: string,
  brandId: string,
): Promise<readonly TemplateCard[] | null> {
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
  return cards.sort((a, b) => a.name.localeCompare(b.name));
}
