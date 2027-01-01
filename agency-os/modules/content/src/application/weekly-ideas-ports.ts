import type { TenantId } from '@agency-os/kernel';
import type { BrandId } from '../domain/content-item.js';
import type { WeeklyIdeas } from '../domain/weekly-ideas.js';

/** A brand's weekly order for ideas, of the transaction's tenant (RLS; ADR 0082). */
export interface WeeklyIdeasStore {
  /** The brand's setting; undefined for a brand that was never switched. */
  find(brandId: BrandId): Promise<WeeklyIdeas | undefined>;
  /** Switches it on or off by a person; the last order is kept. */
  set(brandId: BrandId, enabled: boolean, by: string, at: Date): Promise<WeeklyIdeas>;
  /** The brands that are switched on, by id. */
  enabledBrands(): Promise<{ readonly brandId: BrandId; readonly setting: WeeklyIdeas }[]>;
  /** Notes that the worker ordered for the brand at `at`. */
  markOrdered(brandId: BrandId, at: Date): Promise<void>;
}

/** Tenants with a brand switched on (the worker's scheduler role), by id. */
export interface WeeklyIdeasTenantDirectory {
  withWeeklyIdeas(page: {
    readonly after?: TenantId | undefined;
    readonly limit: number;
  }): Promise<TenantId[]>;
}
