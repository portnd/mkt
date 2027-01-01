import { AppError, err, expectOk, ok, type Clock, type Result } from '@agency-os/kernel';
import type { Actor } from '../domain/content-item.js';
import { WEEKLY_IDEAS_OFF, type WeeklyIdeas } from '../domain/weekly-ideas.js';
import type { BrandRef, BrandSource, ContentUnitOfWork } from './ports.js';

/**
 * Whether a brand's ideas are ordered every week by the worker (ADR 0082). Switching is a person's
 * decision: the worker never switches itself, and a brand that was never switched is off.
 */
export interface WeeklyIdeasService {
  get(ref: BrandRef): Promise<Result<WeeklyIdeas, AppError>>;
  set(
    command: BrandRef & { readonly actor: Actor; readonly enabled: boolean },
  ): Promise<Result<WeeklyIdeas, AppError>>;
}

export function createWeeklyIdeasService(deps: {
  readonly uow: ContentUnitOfWork;
  readonly brands: Pick<BrandSource, 'brandExists'>;
  readonly clock: Clock;
}): WeeklyIdeasService {
  const missing = () => err(new AppError('NOT_FOUND', 'Brand not found'));
  return {
    async get(ref) {
      if (!(await deps.brands.brandExists(ref))) return missing();
      const setting = await deps.uow.run({ tenantId: ref.tenantId }, (tx) =>
        tx.weeklyIdeas.find(ref.brandId),
      );
      return ok(setting ?? WEEKLY_IDEAS_OFF);
    },

    async set(command) {
      if (command.actor.type !== 'user') {
        return err(new AppError('FORBIDDEN', 'Only a person switches the weekly order for ideas'));
      }
      if (!(await deps.brands.brandExists(command))) return missing();
      const by = command.actor;
      return deps.uow.run({ tenantId: command.tenantId }, async (tx) => {
        const before = (await tx.weeklyIdeas.find(command.brandId))?.enabled ?? false;
        const now = deps.clock.now();
        const setting = await tx.weeklyIdeas.set(command.brandId, command.enabled, by.id, now);
        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor: by,
            action: 'content.weekly_ideas_set',
            target: { type: 'brand', id: command.brandId },
            metadata: { brandId: command.brandId, enabled: command.enabled, before },
          }),
        );
        return ok(setting);
      });
    },
  };
}
