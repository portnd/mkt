import {
  checkWorkshopPath,
  type BrandId,
  type WorkshopService,
  type WorkshopTickets,
} from '@agency-os/content';
import { AppError, err, map, ok } from '@agency-os/kernel';
import { WORKSHOP_PATH } from '../http/upload-path.js';
import type { ContentWorkshopPort, TenantAccessScope } from '../ports.js';

/**
 * The brands' workshops in the composition root (ADR 0063). Without a media folder, a link key and
 * a public address there are none, and every call fails closed with CONFIG_INVALID.
 */
export function createContentWorkshopAdapter(
  deps:
    | {
        readonly service: WorkshopService;
        readonly tickets: WorkshopTickets;
        /** Where the outside world reaches this API. */
        readonly publicUrl: URL;
      }
    | undefined,
): ContentWorkshopPort {
  if (deps === undefined) {
    const unavailable = () =>
      Promise.resolve(err(new AppError('CONFIG_INVALID', 'Workshops have no storage')));
    return {
      describe: unavailable,
      createDownload: unavailable,
      createUpload: unavailable,
      readText: unavailable,
      media: unavailable,
      remove: unavailable,
      move: unavailable,
      open: () => Promise.resolve(undefined),
      acceptUpload: () => Promise.resolve(undefined),
    };
  }
  const { service, tickets, publicUrl } = deps;
  const brand = (scope: TenantAccessScope, brandId: string) => ({
    tenantId: scope.tenantId,
    brandId: brandId as BrandId,
  });
  const actorOf = (scope: TenantAccessScope) => ({ type: 'user' as const, id: scope.userId });
  const address = (token: string) => new URL(`${WORKSHOP_PATH}/${token}`, publicUrl).href;

  return {
    describe: async (scope, brandId) =>
      map(await service.describe(brand(scope, brandId)), (found) => ({
        ...found,
        files: [...found.files],
      })),

    async createDownload(scope, brandId) {
      const ref = brand(scope, brandId);
      return map(await service.describe(ref), ({ version, byteSize, files }) => {
        const { token, expiresAt } = tickets.download({ ...ref, userId: scope.userId });
        return {
          downloadUrl: address(token),
          expiresAt: expiresAt.toISOString(),
          version,
          byteSize,
          files: files.length,
        };
      });
    },

    async createUpload(scope, brandId, { replaces, ...file }) {
      const allowed = checkWorkshopPath(file.path);
      if (!allowed.ok) return allowed;
      const replacing = replaces === 'new' ? null : replaces;
      // Early, so a worker learns before it sends the bytes; the upload checks again.
      const current = await service.checkReplaces({
        ...brand(scope, brandId),
        path: file.path,
        ...(replacing !== undefined && { replaces: replacing }),
      });
      if (!current.ok) return current;
      const { token, expiresAt } = tickets.upload({
        ...brand(scope, brandId),
        userId: scope.userId,
        ...file,
        ...(replacing !== undefined && { replaces: replacing }),
      });
      return ok({ uploadUrl: address(token), expiresAt: expiresAt.toISOString() });
    },

    readText: async (scope, brandId, path) => service.read({ ...brand(scope, brandId), path }),

    media: async (scope, brandId, path) => service.media({ ...brand(scope, brandId), path }),

    remove: async (scope, brandId, file) =>
      service.remove({ ...brand(scope, brandId), actor: actorOf(scope), ...file }),

    move: async (scope, brandId, move) =>
      map(
        await service.move({ ...brand(scope, brandId), actor: actorOf(scope), ...move }),
        ({ path, byteSize, sha256 }) => ({ path, byteSize, sha256 }),
      ),

    async open(token, have) {
      const holder = tickets.openDownload(token);
      if (holder === undefined) return undefined;
      const { userId, ...ref } = holder;
      return service.open({
        ...ref,
        actor: { type: 'user', id: userId },
        ...(have !== undefined && { have: new Set(have) }),
      });
    },

    async acceptUpload(token, body) {
      const ticket = tickets.openUpload(token);
      if (ticket === undefined) return undefined;
      const { userId, sha256: expectedSha256, ...file } = ticket;
      return map(
        await service.save({ ...file, actor: { type: 'user', id: userId }, body, expectedSha256 }),
        ({ path, byteSize, sha256 }) => ({ path, byteSize, sha256 }),
      );
    },
  };
}
