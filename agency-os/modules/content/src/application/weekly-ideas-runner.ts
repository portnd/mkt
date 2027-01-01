import type { Clock, TenantId } from '@agency-os/kernel';
import type { Actor } from '../domain/content-item.js';
import { weeklyIdeasDue } from '../domain/weekly-ideas.js';
import type { IdeaService } from './idea-service.js';
import type { BrandRef, ContentUnitOfWork } from './ports.js';

/** What one run for one tenant came to. */
export interface WeeklyIdeasOutcome {
  /** Brands that are switched on. */
  readonly enabled: number;
  /** Brands whose order for the week was placed now, or was already open. */
  readonly ordered: number;
  /** Brands that were ordered for earlier this week. */
  readonly skipped: number;
  /** Brands whose order could not be placed; running again tries only them. */
  readonly failed: number;
}

export interface WeeklyIdeasRunner {
  /** Orders ideas for the tenant's brands that are due. Safe to run again at any point. */
  order(tenantId: TenantId): Promise<WeeklyIdeasOutcome>;
}

export const WEEKLY_IDEAS_ACTOR: Actor = { type: 'system', id: 'weekly-ideas' };

/**
 * Places the order a person places by pressing "ask for ideas" (ADR 0062), once per ISO week and
 * brand (Bangkok time), for the brands a person switched on (ADR 0082). It goes through the idea
 * service, so an open order is kept and the order is audited like any other. One brand that fails
 * never stops the others: it is reported to `onFailure` and stays due, so running again tries it.
 */
export function createWeeklyIdeasRunner(deps: {
  readonly uow: ContentUnitOfWork;
  readonly ideas: Pick<IdeaService, 'research'>;
  readonly clock: Clock;
  /** Told of every brand whose order could not be placed, to log it. */
  readonly onFailure: (brand: BrandRef, cause: unknown) => void;
}): WeeklyIdeasRunner {
  return {
    async order(tenantId) {
      const brands = await deps.uow.run({ tenantId }, (tx) => tx.weeklyIdeas.enabledBrands());
      const total = { enabled: brands.length, ordered: 0, skipped: 0, failed: 0 };
      for (const { brandId, setting } of brands) {
        if (!weeklyIdeasDue(setting, deps.clock.now())) {
          total.skipped += 1;
          continue;
        }
        try {
          const job = await deps.ideas.research({ tenantId, brandId, actor: WEEKLY_IDEAS_ACTOR });
          if (!job.ok) throw job.error;
          await deps.uow.run({ tenantId }, (tx) =>
            tx.weeklyIdeas.markOrdered(brandId, deps.clock.now()),
          );
          total.ordered += 1;
        } catch (cause) {
          total.failed += 1;
          deps.onFailure({ tenantId, brandId }, cause);
        }
      }
      return total;
    },
  };
}
