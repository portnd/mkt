import {
  AppError,
  err,
  expectOk,
  ok,
  type Clock,
  type IdGenerator,
  type Result,
} from '@agency-os/kernel';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import type { Actor } from '../domain/content-item.js';
import type { MediaAssetId } from '../domain/media.js';
import {
  checkWorkshopPath,
  isWorkshopText,
  MAX_WORKSHOP_BYTES,
  MAX_WORKSHOP_TEXT_BYTES,
  MAX_WORKSHOP_FILE_BYTES,
  MAX_WORKSHOP_FILES,
  workshopExtension,
  workshopMediaType,
  type WorkshopFile,
} from '../domain/workshop.js';
import type { AssetRef, MediaArchiver, MediaStore } from './media-ports.js';
import type { BrandRef, BrandSource, ContentUnitOfWork } from './ports.js';

/** A file of the house studio, the same for every brand. */
export interface HouseFile {
  readonly path: string;
  readonly byteSize: number;
  readonly sha256: string;
  open(): AsyncIterable<Uint8Array>;
}

export interface Workshop {
  /** Changes with any file, the house's included: the same version is the same folder. */
  readonly version: string;
  readonly byteSize: number;
  /** The brand's own files, by path; the house's are not listed. */
  readonly files: readonly Pick<WorkshopFile, 'path' | 'byteSize' | 'sha256'>[];
}

export interface WorkshopText {
  readonly path: string;
  readonly sha256: string;
  readonly text: string;
}

/** A picture, clip or song of a workshop, to be seen or heard by a person. */
export interface WorkshopMedia {
  readonly path: string;
  readonly sha256: string;
  /** At most MAX_WORKSHOP_FILE_BYTES, as every workshop file. */
  readonly byteSize: number;
  readonly contentType: string;
  /** The bytes in [start, end], or the whole file; undefined when the stored copy is lost. */
  open(range?: {
    readonly start: number;
    readonly end: number;
  }): Promise<AsyncIterable<Uint8Array> | undefined>;
}

export interface WorkshopArchive {
  readonly version: string;
  readonly byteSize: number;
  readonly body: AsyncIterable<Uint8Array>;
}

/** A brand's workshop: what every order for a piece brings along (ADR 0063). */
export interface WorkshopService {
  describe(ref: BrandRef): Promise<Result<Workshop, AppError>>;
  /**
   * Puts a file in its place, over the one that was there. `CONFLICT` `workshop_full` or
   * `storage_quota_reached` when there is no room.
   */
  save(
    command: BrandRef & {
      readonly actor: Actor;
      readonly path: string;
      readonly body: AsyncIterable<Uint8Array>;
      /** Lower-case hex; any other bytes are refused. */
      readonly expectedSha256: string;
      /**
       * The file this one replaces, as the sender last read it: its SHA-256, or null for a new
       * file. `CONFLICT` `workshop_file_changed` when another worker saved the path meanwhile, so
       * two workers at once never lose each other's lines. Undefined takes the place as it is.
       */
      readonly replaces?: string | null;
    },
  ): Promise<Result<WorkshopFile, AppError>>;
  /** Whether `replaces` still holds for `path`; the same check `save` makes. */
  checkReplaces(
    ref: BrandRef & { readonly path: string; readonly replaces?: string | null },
  ): Promise<Result<void, AppError>>;
  /** A text file of the brand as it is now, to add lines to: `NOT_FOUND` when there is none. */
  read(ref: BrandRef & { readonly path: string }): Promise<Result<WorkshopText, AppError>>;
  /**
   * A picture, clip or song of the brand as it is now, for the team to see or hear (ADR 0067).
   * `VALIDATION_FAILED` `not_media` for any other file, `NOT_FOUND` when there is none.
   */
  media(ref: BrandRef & { readonly path: string }): Promise<Result<WorkshopMedia, AppError>>;
  /**
   * Takes a file out of the workshop for good, its bytes included (ADR 0067). `sha256` is the file
   * as the person last saw it: `CONFLICT` `workshop_file_changed` when it changed meanwhile,
   * `NOT_FOUND` when it is gone. Only what is named goes: a picture's cut-out is a file of its own.
   */
  remove(
    command: BrandRef & {
      readonly actor: Actor;
      readonly path: string;
      readonly sha256: string;
    },
  ): Promise<Result<void, AppError>>;
  /**
   * Puts a file in another place without its bytes being sent again, e.g. a template the team
   * switched off, from `templates/` to `templates-off/` (ADR 0067). The file keeps its extension.
   * `CONFLICT` `workshop_file_changed` as for `remove`, and `workshop_file_exists` when the place
   * is taken.
   */
  move(
    command: BrandRef & {
      readonly actor: Actor;
      readonly from: string;
      readonly to: string;
      readonly sha256: string;
    },
  ): Promise<Result<WorkshopFile, AppError>>;
  /**
   * The house studio and the brand's files as one folder in a ZIP, with `.workshop.json` listing
   * every file of the folder (`path`, `sha256`, `byteSize`). Files whose SHA-256 is in `have` are
   * left out: a worker that keeps earlier workshops takes only what changed, and lays out the rest
   * from its own copies by the list.
   */
  open(
    ref: BrandRef & { readonly actor: Actor; readonly have?: ReadonlySet<string> },
  ): Promise<Result<WorkshopArchive, AppError>>;
}

/** The list of every file a workshop ZIP carries, those left out included. */
export const WORKSHOP_LIST = '.workshop.json';

const full = (reason: string, message: string) =>
  err(new AppError('CONFLICT', message, { details: { reason } }));

/** Undefined when the file as it is now is the one the sender read. */
const changed = (
  path: string,
  there: { readonly sha256: string } | undefined,
  replaces: string | null | undefined,
): AppError | undefined =>
  replaces === undefined || (there?.sha256 ?? null) === replaces
    ? undefined
    : new AppError('CONFLICT', 'Another worker saved this file meanwhile', {
        details: { reason: 'workshop_file_changed', path, current: there?.sha256 ?? 'none' },
      });

export function createWorkshopService(deps: {
  readonly uow: ContentUnitOfWork;
  readonly brands: Pick<BrandSource, 'brandExists'>;
  readonly store: MediaStore;
  readonly archiver: MediaArchiver;
  readonly house: readonly HouseFile[];
  readonly ids: IdGenerator;
  readonly clock: Clock;
  /** Bytes one workspace may keep, its media library included. */
  readonly quotaBytes: number;
}): WorkshopService {
  const versionOf = (files: readonly Pick<WorkshopFile, 'path' | 'sha256'>[]) => {
    const hash = createHash('sha256');
    for (const file of [...deps.house, ...files]) hash.update(`${file.path}\0${file.sha256}\n`);
    return hash.digest('hex').slice(0, 16);
  };
  const bytesOf = (files: readonly { readonly byteSize: number }[]) =>
    files.reduce((total, file) => total + file.byteSize, 0);
  const keyOf = (file: WorkshopFile): AssetRef => ({
    tenantId: file.tenantId,
    brandId: file.brandId,
    // The store knows files by id only, whatever table describes them.
    assetId: file.id as string as MediaAssetId,
  });
  const filesOf = async (ref: BrandRef): Promise<Result<readonly WorkshopFile[], AppError>> => {
    const [known, files] = await Promise.all([
      deps.brands.brandExists(ref),
      deps.uow.run({ tenantId: ref.tenantId }, (tx) => tx.workshop.list(ref.brandId)),
    ]);
    return known ? ok(files) : err(new AppError('NOT_FOUND', 'Brand not found'));
  };

  return {
    async describe(ref) {
      const found = await filesOf(ref);
      if (!found.ok) return found;
      const files = found.value;
      return ok({
        version: versionOf(files),
        byteSize: bytesOf(deps.house) + bytesOf(files),
        files: files.map(({ path, byteSize, sha256 }) => ({ path, byteSize, sha256 })),
      });
    },

    async checkReplaces({ path, replaces, ...ref }) {
      const found = await filesOf(ref);
      if (!found.ok) return found;
      const conflict = changed(
        path,
        found.value.find((file) => file.path === path),
        replaces,
      );
      return conflict === undefined ? ok(undefined) : err(conflict);
    },

    async read({ path, ...ref }) {
      const found = await filesOf(ref);
      if (!found.ok) return found;
      const file = found.value.find((there) => there.path === path);
      if (file === undefined) return err(new AppError('NOT_FOUND', 'No such file in the workshop'));
      if (!isWorkshopText(path) || file.byteSize > MAX_WORKSHOP_TEXT_BYTES) {
        return err(
          new AppError('VALIDATION_FAILED', 'Only text files up to 1 MB are read back', {
            details: { field: 'path', reason: 'not_text' },
          }),
        );
      }
      const body = await deps.store.open(keyOf(file));
      if (body === undefined) {
        return err(new AppError('INTERNAL', 'The stored file is missing; save it again'));
      }
      const chunks: Uint8Array[] = [];
      for await (const chunk of body) chunks.push(chunk);
      return ok({ path, sha256: file.sha256, text: Buffer.concat(chunks).toString('utf8') });
    },

    async media({ path, ...ref }) {
      const contentType = workshopMediaType(path);
      if (contentType === undefined) {
        return err(
          new AppError('VALIDATION_FAILED', 'Only pictures, clips and songs are shown', {
            details: { field: 'path', reason: 'not_media' },
          }),
        );
      }
      const found = await filesOf(ref);
      if (!found.ok) return found;
      const file = found.value.find((there) => there.path === path);
      if (file === undefined) return err(new AppError('NOT_FOUND', 'No such file in the workshop'));
      const { sha256, byteSize } = file;
      return ok({
        path,
        sha256,
        byteSize,
        contentType,
        open: (range) => deps.store.open(keyOf(file), range),
      });
    },

    async remove({ actor, path, sha256, ...ref }) {
      const allowed = checkWorkshopPath(path);
      if (!allowed.ok) return allowed;
      if (!(await deps.brands.brandExists(ref))) {
        return err(new AppError('NOT_FOUND', 'Brand not found'));
      }
      const removed = await deps.uow.run(
        { tenantId: ref.tenantId },
        async (tx): Promise<Result<WorkshopFile, AppError>> => {
          // The same lock as a save, so what was checked is what goes.
          await tx.media.lockLibrary();
          const there = (await tx.workshop.list(ref.brandId)).find((file) => file.path === path);
          if (there === undefined) {
            return err(new AppError('NOT_FOUND', 'No such file in the workshop'));
          }
          const conflict = changed(path, there, sha256);
          if (conflict !== undefined) return err(conflict);
          await tx.workshop.remove(there);
          expectOk(
            await tx.effects.audit({
              occurredAt: deps.clock.now(),
              actor,
              action: 'content.workshop_file_removed',
              target: { type: 'workshop_file', id: there.id },
              metadata: { brandId: there.brandId, path, bytes: there.byteSize },
            }),
          );
          return ok(there);
        },
      );
      if (!removed.ok) return removed;
      // After the commit, as for a replaced file.
      await deps.store.remove(keyOf(removed.value));
      return ok(undefined);
    },

    async move({ actor, from, to, sha256, ...ref }) {
      for (const path of [from, to]) {
        const allowed = checkWorkshopPath(path);
        if (!allowed.ok) return allowed;
      }
      if (from === to || workshopExtension(from) !== workshopExtension(to)) {
        return err(
          new AppError('VALIDATION_FAILED', 'A file moves to another place with its own type', {
            details: { field: 'to', reason: from === to ? 'same_place' : 'type_changed' },
          }),
        );
      }
      if (!(await deps.brands.brandExists(ref))) {
        return err(new AppError('NOT_FOUND', 'Brand not found'));
      }
      return deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        await tx.media.lockLibrary();
        const files = await tx.workshop.list(ref.brandId);
        const there = files.find((file) => file.path === from);
        if (there === undefined) {
          return err(new AppError('NOT_FOUND', 'No such file in the workshop'));
        }
        const conflict = changed(from, there, sha256);
        if (conflict !== undefined) return err(conflict);
        if (files.some((file) => file.path === to)) {
          return err(
            new AppError('CONFLICT', 'Another file is in that place', {
              details: { reason: 'workshop_file_exists', path: to },
            }),
          );
        }
        // The same id: the bytes are kept under it, so nothing is copied and nothing can be lost.
        const moved: WorkshopFile = {
          ...there,
          path: to,
          savedBy: actor,
          savedAt: deps.clock.now(),
        };
        await tx.workshop.remove(there);
        await tx.workshop.insert(moved);
        expectOk(
          await tx.effects.audit({
            occurredAt: moved.savedAt,
            actor,
            action: 'content.workshop_file_moved',
            target: { type: 'workshop_file', id: moved.id },
            metadata: { brandId: moved.brandId, from, to },
          }),
        );
        return ok(moved);
      });
    },

    async save({ actor, path, body, expectedSha256, replaces, ...ref }) {
      const allowed = checkWorkshopPath(path);
      if (!allowed.ok) return allowed;
      if (!(await deps.brands.brandExists(ref))) {
        return err(new AppError('NOT_FOUND', 'Brand not found'));
      }
      const received = await deps.store.stage(body, MAX_WORKSHOP_FILE_BYTES);
      if (!received.ok) return received;
      const staged = received.value;
      try {
        if (staged.sha256 !== expectedSha256) {
          return err(
            new AppError('VALIDATION_FAILED', 'These are not the bytes the upload was made for', {
              details: { field: 'file' },
            }),
          );
        }
        const file: WorkshopFile = {
          id: deps.ids.next<'WorkshopFileId'>(),
          tenantId: ref.tenantId,
          brandId: ref.brandId,
          path,
          byteSize: staged.size,
          sha256: staged.sha256,
          savedBy: actor,
          savedAt: deps.clock.now(),
        };
        const saved = await saveRow(file, replaces, (target) => staged.commit(keyOf(target)));
        if (!saved.ok) return saved;
        // After the commit: a reader of the old row may still be on its way, a lost byte is worse.
        if (saved.value.replaced !== undefined)
          await deps.store.remove(keyOf(saved.value.replaced));
        return ok(saved.value.file);
      } finally {
        await staged.discard();
      }
    },

    async open({ actor, have, ...ref }) {
      const found = await filesOf(ref);
      if (!found.ok) return found;
      const files = found.value;
      const version = versionOf(files);
      // Before the first byte: a download that stops half way looks like a network fault.
      const lost = [];
      for (const file of files) {
        if ((await deps.store.blob(keyOf(file))) === undefined) lost.push(file.path);
      }
      if (lost.length > 0) {
        return err(
          new AppError('INTERNAL', 'Files of this workshop are missing; save them again', {
            details: { reason: 'workshop_files_missing', paths: lost.slice(0, 20) },
          }),
        );
      }
      await deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
        expectOk(
          await tx.effects.audit({
            occurredAt: deps.clock.now(),
            actor,
            action: 'content.workshop_downloaded',
            target: { type: 'brand', id: ref.brandId },
            metadata: { version, files: files.length, kept: have?.size ?? 0 },
          }),
        );
      });
      const listed = Buffer.from(
        JSON.stringify({
          version,
          files: [...deps.house, ...files].map(({ path, sha256, byteSize }) => ({
            path,
            sha256,
            byteSize,
          })),
        }),
      );
      const wanted = (file: { readonly sha256: string }) => !(have?.has(file.sha256) ?? false);
      const archive = deps.archiver.archive([
        {
          name: WORKSHOP_LIST,
          byteSize: listed.length,
          open: () => Promise.resolve(Readable.from([listed]) as AsyncIterable<Uint8Array>),
        },
        ...deps.house.filter(wanted).map((file) => ({
          name: file.path,
          byteSize: file.byteSize,
          open: () => Promise.resolve(file.open()),
        })),
        ...files.filter(wanted).map((file) => ({
          name: file.path,
          byteSize: file.byteSize,
          open: async () => {
            const body = await deps.store.open(keyOf(file));
            if (body === undefined) throw new Error(`The stored file ${file.id} is missing`);
            return body;
          },
        })),
      ]);
      return ok({ version, ...archive });
    },
  };

  async function saveRow(
    file: WorkshopFile,
    replaces: string | null | undefined,
    keepBytes: (target: WorkshopFile) => Promise<void>,
  ): Promise<Result<{ readonly file: WorkshopFile; readonly replaced?: WorkshopFile }, AppError>> {
    try {
      return await deps.uow.run({ tenantId: file.tenantId }, async (tx) => {
        await tx.media.lockLibrary();
        const files = await tx.workshop.list(file.brandId);
        const there = files.find(({ path }) => path === file.path);
        const conflict = changed(file.path, there, replaces);
        if (conflict !== undefined && there?.sha256 !== file.sha256) return err(conflict);
        if (there?.sha256 === file.sha256) {
          // The same bytes again also mend a row whose stored copy was lost.
          if ((await deps.store.blob(keyOf(there))) === undefined) await keepBytes(there);
          return ok({ file: there });
        }
        const grows = file.byteSize - (there?.byteSize ?? 0);
        if (
          (there === undefined && files.length >= MAX_WORKSHOP_FILES) ||
          bytesOf(files) + grows > MAX_WORKSHOP_BYTES
        ) {
          return full('workshop_full', 'The workshop of this brand is full');
        }
        if ((await tx.media.usedBytes()) + grows > deps.quotaBytes) {
          return full('storage_quota_reached', 'The storage of this workspace is full');
        }
        if (there !== undefined) await tx.workshop.remove(there);
        await tx.workshop.insert(file);
        expectOk(
          await tx.effects.audit({
            occurredAt: file.savedAt,
            actor: file.savedBy,
            action: 'content.workshop_file_saved',
            target: { type: 'workshop_file', id: file.id },
            metadata: {
              brandId: file.brandId,
              path: file.path,
              bytes: file.byteSize,
              replaced: there !== undefined,
            },
          }),
        );
        // Last, so a refused row never leaves a file; the catch below covers a failed commit.
        await keepBytes(file);
        return ok({ file, ...(there !== undefined && { replaced: there }) });
      });
    } catch (error) {
      await deps.store.remove(keyOf(file));
      throw error;
    }
  }
}
