import { AppError, err, ok, type Id, type Result, type TenantId } from '@agency-os/kernel';
import type { Actor, BrandId } from './content-item.js';

/**
 * A brand's workshop (ADR 0063): its standard, finished pictures, songs, the code that drew earlier
 * pieces and the approved pieces themselves. It travels with every order, so a worker who knows
 * nothing starts where the last one stopped.
 */
export type WorkshopFileId = Id<'WorkshopFileId'>;

export interface WorkshopFile {
  readonly id: WorkshopFileId;
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  /** Where it lies in the folder, e.g. `pictures/hand.jpg`. */
  readonly path: string;
  readonly byteSize: number;
  /** Lower-case hex. */
  readonly sha256: string;
  readonly savedBy: Actor;
  readonly savedAt: Date;
}

export const MAX_WORKSHOP_PATH_CHARS = 100;
export const MAX_WORKSHOP_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_WORKSHOP_FILES = 1_000;
export const MAX_WORKSHOP_BYTES = 1024 * 1024 * 1024;
/** The largest file read back as text, e.g. a STANDARD.md or a library.json. */
export const MAX_WORKSHOP_TEXT_BYTES = 1024 * 1024;
const TEXT = /\.(?:md|txt|json|js|mjs)$/;

/** Whether a file is text a worker may read back, to add its lines to the newest copy. */
export const isWorkshopText = (path: string): boolean => TEXT.test(path);

const SEGMENT = '[A-Za-z0-9][A-Za-z0-9._-]*';
const PATH = new RegExp(`^(?:${SEGMENT}/){0,5}${SEGMENT}$`);
const DATA = /\.(?:md|txt|json|jpe?g|png|mp3|m4a|mp4|mov|woff2|ttf|otf)$/;
/**
 * The only code a workshop holds: a world, a drawing that runs in a browser page, and a rule, a check
 * of the brand's pieces that the studio's engine runs. Both run on the worker's own computer.
 */
const WORLD = /^(?:worlds\/[A-Za-z0-9_-]+\.js|rules\/[A-Za-z0-9_-]+\.mjs)$/;
/** The house's own folders: their files are reviewed and shipped with the code. */
const HOUSE = /^(?:engine|guide)(?:\/|$)/i;

/** Whether a brand's workshop may hold a file here. */
export function checkWorkshopPath(path: string): Result<void, AppError> {
  const refuse = (reason: string, message: string) =>
    err(new AppError('VALIDATION_FAILED', message, { details: { field: 'path', reason } }));
  if (path.length > MAX_WORKSHOP_PATH_CHARS || !PATH.test(path)) {
    return refuse('path_invalid', 'Not a plain relative path');
  }
  if (HOUSE.test(path)) return refuse('path_reserved', 'That folder belongs to the house studio');
  if (!DATA.test(path) && !WORLD.test(path)) {
    return refuse('type_not_allowed', 'A workshop holds no files of this type');
  }
  return ok(undefined);
}

const MEDIA_TYPES: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
};

/**
 * The type a picture, clip or song of a workshop is served as, for a person to look at or listen
 * to; undefined for any other file, which is read as text or not at all.
 */
export function workshopMediaType(path: string): string | undefined {
  const extension = /\.([a-z0-9]+)$/.exec(path)?.[1];
  return extension === undefined ? undefined : MEDIA_TYPES[extension];
}

/** The extension, lower case as the path has it; a file keeps it when it moves. */
export const workshopExtension = (path: string): string => /\.[^./]+$/.exec(path)?.[0] ?? '';
