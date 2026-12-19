import { z } from 'zod';
import type { ApiClient } from '../api/client';
import { ApiProblem, problemMessage } from '../api/problem';
import {
  addSource,
  isUser,
  LIBRARY_PATH,
  notesPath,
  templatePath,
  usesOf,
  withNotes,
  withoutEntry,
  type AddedNote,
  type AddFolder,
  type Uses,
} from '../content/workshop';
import { contentPath } from './content-handlers';
import { UNREACHABLE, type FormState } from './form-state';
import type { Outcome } from './handlers';
import { id } from './inputs';

/**
 * The team curates a brand's workshop (ADR 0067): sees where a file is used, takes files out,
 * notes where new ones came from, and switches templates off and on. Every change goes through the
 * API, which checks the person's right and that the file is still the one they saw.
 */

const STALE: Outcome = { state: { status: 'error', message: 'กรุณารีเฟรชหน้าแล้วลองใหม่' } };
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const STEM = '[A-Za-z0-9][A-Za-z0-9._-]{0,90}';
/** The files the team may see and take out: pictures, raw material and songs. */
const mediaPath = z
  .string()
  .regex(new RegExp(`^(?:pictures|raw|music)/${STEM}\\.(?:jpe?g|png|mp4|mov|mp3|m4a)$`));
const file = z.object({ path: mediaPath, sha256 });
/** Reads of text files at once while looking for uses; the API counts each one. */
const READS_AT_ONCE = 6;

export const libraryPath = (tenantId: string, brandId: string): string =>
  `${contentPath(tenantId, brandId)}/library`;
export const templatesPath = (tenantId: string, brandId: string): string =>
  `${contentPath(tenantId, brandId)}/templates`;

const folderOf = (path: string) => path.slice(0, path.indexOf('/'));
const nameOf = (path: string) => path.slice(path.indexOf('/') + 1);
const stemOf = (path: string) => nameOf(path).replace(/\.[A-Za-z0-9]+$/, '');

const changed = (error: unknown) =>
  error instanceof ApiProblem && error.status === 409 && error.reason === 'workshop_file_changed';

function failure(error: unknown, gone: string): FormState {
  if (changed(error)) {
    return { status: 'error', message: 'ไฟล์นี้เปลี่ยนไปแล้ว กรุณารีเฟรชหน้าแล้วลองใหม่' };
  }
  if (error instanceof ApiProblem && error.status === 404)
    return { status: 'error', message: gone };
  if (error instanceof ApiProblem) return { status: 'error', message: problemMessage(error) };
  return { status: 'error', message: UNREACHABLE };
}

/**
 * Changes a text file others change too: read, change, save over what was read, and once more
 * when somebody saved it in between. `change` answers undefined when nothing needs saving.
 */
async function updateText(
  api: ApiClient,
  tenantId: string,
  brandId: string,
  path: string,
  change: (text: string | undefined) => string | undefined,
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    const now = await api.contentWorkshop.readText(tenantId, brandId, path);
    const next = change(now?.text);
    if (next === undefined) return;
    try {
      await api.contentWorkshop.saveText(tenantId, brandId, path, next, now?.sha256 ?? null);
      return;
    } catch (error) {
      if (attempt >= 2 || !changed(error)) throw error;
    }
  }
}

export type UsesAnswer =
  ({ readonly status: 'found' } & Uses) | { readonly status: 'error'; readonly message: string };

/** Which made pieces and templates name the file, before the team takes it out. */
export async function findUses(api: ApiClient, ...raw: readonly unknown[]): Promise<UsesAnswer> {
  const input = z.tuple([id, id, mediaPath]).safeParse(raw);
  if (!input.success) return { status: 'error', message: 'กรุณารีเฟรชหน้าแล้วลองใหม่' };
  const [tenantId, brandId, path] = input.data;
  try {
    const { files } = await api.contentWorkshop.describe(tenantId, brandId);
    const users = files.filter((one) => isUser(one.path));
    const documents: { path: string; text: string }[] = [];
    for (let start = 0; start < users.length; start += READS_AT_ONCE) {
      const read = await Promise.all(
        users
          .slice(start, start + READS_AT_ONCE)
          .map((one) => api.contentWorkshop.readText(tenantId, brandId, one.path)),
      );
      for (const one of read) if (one !== null) documents.push(one);
    }
    return { status: 'found', ...usesOf(stemOf(path), documents) };
  } catch (error) {
    const state = failure(error, 'ไม่พบไฟล์นี้แล้ว');
    return { status: 'error', message: state.status === 'error' ? state.message : UNREACHABLE };
  }
}

/** A picture and, when it has one, its cut-out: the cut-out goes with it, never on its own. */
const removal = z
  .tuple([file])
  .or(z.tuple([file, file]))
  .refine(
    ([first, cut]) =>
      cut === undefined ||
      (first.path.startsWith('pictures/') && cut.path === `pictures/${stemOf(first.path)}-cut.png`),
  );

/**
 * Takes files out for good: a picture with its cut-out and its line in library.json, or a raw
 * file or song with its note.
 */
export async function removeFiles(api: ApiClient, ...raw: readonly unknown[]): Promise<Outcome> {
  const input = z.tuple([id, id, removal]).safeParse(raw);
  if (!input.success) return STALE;
  const [tenantId, brandId, files] = input.data;
  const [main] = files;
  const revalidate = libraryPath(tenantId, brandId);
  try {
    for (const one of files) await api.contentWorkshop.remove(tenantId, brandId, one);
  } catch (error) {
    return { state: failure(error, 'ไฟล์นี้ถูกลบไปแล้ว'), revalidate };
  }
  const folder = folderOf(main.path);
  try {
    if (folder === 'pictures') {
      await updateText(api, tenantId, brandId, LIBRARY_PATH, (json) =>
        json === undefined ? undefined : withoutEntry(json, stemOf(main.path)),
      );
    } else {
      await updateText(api, tenantId, brandId, notesPath(folder as AddFolder), (json) =>
        json === undefined ? undefined : withoutEntry(json, nameOf(main.path)),
      );
    }
  } catch {
    const state: FormState = {
      status: 'error',
      message: 'ลบไฟล์แล้ว แต่ลบข้อมูลของไฟล์ในรายการไม่สำเร็จ ให้ Claude ช่วยเก็บให้',
    };
    return { state, revalidate };
  }
  return { state: { status: 'success', message: `ลบ ${nameOf(main.path)} แล้ว` }, revalidate };
}

const added = z.object({
  folder: z.enum(['raw', 'music']),
  names: z
    .array(z.string().regex(new RegExp(`^${STEM}\\.(?:jpe?g|png|mp4|mov|mp3|m4a)$`)))
    .min(1)
    .max(50),
  source: addSource,
});

/** Notes where the files just added came from, next to them in `<folder>/notes.json`. */
export async function recordAdded(api: ApiClient, ...raw: readonly unknown[]): Promise<Outcome> {
  const input = z.tuple([id, id, added]).safeParse(raw);
  if (!input.success) return STALE;
  const [tenantId, brandId, { folder, names, source }] = input.data;
  const { shows, ...from } = source;
  const note: AddedNote = {
    ...from,
    ...(shows !== undefined && shows !== '' && { shows }),
    addedAt: new Date().toISOString(),
  };
  const entries = Object.fromEntries(names.map((name) => [name, note]));
  try {
    await updateText(api, tenantId, brandId, notesPath(folder), (json) => withNotes(json, entries));
  } catch (error) {
    const state = failure(error, 'ไม่พบแบรนด์นี้');
    return {
      state: {
        status: 'error',
        message: `เพิ่มไฟล์แล้ว แต่บันทึกที่มาไม่สำเร็จ: ${state.status === 'error' ? state.message : ''}`,
      },
      revalidate: libraryPath(tenantId, brandId),
    };
  }
  const state: FormState = {
    status: 'success',
    message: `เพิ่ม ${String(names.length)} ไฟล์แล้ว`,
  };
  return { state, revalidate: libraryPath(tenantId, brandId) };
}

const templateName = z.string().regex(new RegExp(`^${STEM}$`));

/** Switches a template off (into `templates-off/`, where no worker looks) or back on. */
export async function switchTemplate(api: ApiClient, ...raw: readonly unknown[]): Promise<Outcome> {
  const input = z.tuple([id, id, templateName, sha256, z.boolean()]).safeParse(raw);
  if (!input.success) return STALE;
  const [tenantId, brandId, name, sha, on] = input.data;
  const revalidate = templatesPath(tenantId, brandId);
  try {
    await api.contentWorkshop.move(tenantId, brandId, {
      from: templatePath(name, !on),
      to: templatePath(name, on),
      sha256: sha,
    });
  } catch (error) {
    if (error instanceof ApiProblem && error.reason === 'workshop_file_exists') {
      const state: FormState = {
        status: 'error',
        message: 'มีแม่แบบชื่อนี้อยู่ทั้งสองฝั่ง ให้ Claude ช่วยดูว่าจะเก็บอันไหน',
      };
      return { state, revalidate };
    }
    return { state: failure(error, 'ไม่พบแม่แบบนี้แล้ว'), revalidate };
  }
  const state: FormState = {
    status: 'success',
    message: on ? 'เอากลับมาใช้แล้ว' : 'ปิดแม่แบบนี้แล้ว Claude จะไม่ใช้อีก',
  };
  return { state, revalidate };
}
