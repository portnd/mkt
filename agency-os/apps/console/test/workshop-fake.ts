import { vi } from 'vitest';
import type { ApiClient } from '../src/server/api/client';
import type { ContentWorkshopClient } from '../src/server/api/content-workshop-client';
import { ApiProblem } from '../src/server/api/problem';

export const T = '01938f3e-0000-7000-8000-000000000001';
export const B = '01938f3e-0000-7000-8000-000000000002';
export const SHA = 'a'.repeat(64);

/** A text's SHA-256 in the fake: unique per text, enough for compare-and-save. */
const shaOf = (text: string) => Buffer.from(text).toString('hex').padEnd(64, '0').slice(0, 64);

/**
 * A workshop held in memory, as the API answers it: texts by path, other files by path and SHA-256.
 * `meddle` changes a text once before the next save of it, as another worker would.
 */
export function fakeWorkshop(
  texts: Readonly<Record<string, string>> = {},
  files: readonly string[] = [],
) {
  const held = new Map<string, { sha256: string; text?: string }>();
  for (const path of files) held.set(path, { sha256: SHA });
  for (const [path, text] of Object.entries(texts)) held.set(path, { sha256: shaOf(text), text });
  const meddle = new Map<string, string>();
  const conflict = (reason: string) => new ApiProblem(409, 'CONFLICT', undefined, reason);
  const client = {
    describe: vi.fn<ContentWorkshopClient['describe']>(() =>
      Promise.resolve({
        version: 'v1',
        byteSize: 0,
        files: [...held].map(([path, { sha256 }]) => ({ path, sha256, byteSize: 2_048 })),
      }),
    ),
    readText: vi.fn<ContentWorkshopClient['readText']>((_t, _b, path) => {
      const file = held.get(path);
      return Promise.resolve(
        file?.text === undefined ? null : { path, sha256: file.sha256, text: file.text },
      );
    }),
    saveText: vi.fn<ContentWorkshopClient['saveText']>((_t, _b, path, text, replaces) => {
      const other = meddle.get(path);
      if (other !== undefined) {
        meddle.delete(path);
        held.set(path, { sha256: shaOf(other), text: other });
      }
      if ((held.get(path)?.sha256 ?? null) !== replaces) {
        return Promise.reject(conflict('workshop_file_changed'));
      }
      held.set(path, { sha256: shaOf(text), text });
      return Promise.resolve();
    }),
    remove: vi.fn<ContentWorkshopClient['remove']>((_t, _b, { path, sha256 }) => {
      const file = held.get(path);
      if (file === undefined) return Promise.reject(new ApiProblem(404, 'NOT_FOUND', undefined));
      if (file.sha256 !== sha256) return Promise.reject(conflict('workshop_file_changed'));
      held.delete(path);
      return Promise.resolve();
    }),
    move: vi.fn<ContentWorkshopClient['move']>((_t, _b, { from, to, sha256 }) => {
      const file = held.get(from);
      if (file === undefined) return Promise.reject(new ApiProblem(404, 'NOT_FOUND', undefined));
      if (file.sha256 !== sha256) return Promise.reject(conflict('workshop_file_changed'));
      if (held.has(to)) return Promise.reject(conflict('workshop_file_exists'));
      held.delete(from);
      held.set(to, file);
      return Promise.resolve({ path: to, sha256, byteSize: 2_048 });
    }),
  };
  const api = { contentWorkshop: client } as unknown as ApiClient;
  return { api, client, held, meddle, text: (path: string) => held.get(path)?.text };
}
