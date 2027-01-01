import type { ContentWeeklyIdeaSettings, Database, ScopedTransaction } from '@agency-os/db';
import type { TenantId } from '@agency-os/kernel';
import type { Selectable } from 'kysely';
import type {
  WeeklyIdeasStore,
  WeeklyIdeasTenantDirectory,
} from '../application/weekly-ideas-ports.js';
import type { BrandId } from '../domain/content-item.js';
import type { WeeklyIdeas } from '../domain/weekly-ideas.js';

const toSetting = (row: Selectable<ContentWeeklyIdeaSettings>): WeeklyIdeas => ({
  enabled: row.enabled,
  changedBy: row.changed_by_id,
  changedAt: row.changed_at,
  lastOrderedAt: row.last_ordered_at,
});

export function weeklyIdeasStore(trx: ScopedTransaction, tenantId: TenantId): WeeklyIdeasStore {
  return {
    async find(brandId) {
      const row = await trx
        .selectFrom('content.weekly_idea_settings')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .executeTakeFirst();
      return row === undefined ? undefined : toSetting(row);
    },

    async set(brandId, enabled, by, at) {
      const row = await trx
        .insertInto('content.weekly_idea_settings')
        .values({
          tenant_id: tenantId,
          brand_id: brandId,
          enabled,
          changed_by_id: by,
          changed_at: at,
        })
        .onConflict((conflict) =>
          conflict
            .columns(['tenant_id', 'brand_id'])
            .doUpdateSet({ enabled, changed_by_id: by, changed_at: at }),
        )
        .returningAll()
        .executeTakeFirstOrThrow();
      return toSetting(row);
    },

    async enabledBrands() {
      const rows = await trx
        .selectFrom('content.weekly_idea_settings')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .where('enabled', '=', true)
        .orderBy('brand_id')
        .execute();
      return rows.map((row) => ({ brandId: row.brand_id as BrandId, setting: toSetting(row) }));
    },

    async markOrdered(brandId, at) {
      await trx
        .updateTable('content.weekly_idea_settings')
        .set({ last_ordered_at: at })
        .where('tenant_id', '=', tenantId)
        .where('brand_id', '=', brandId)
        .execute();
    },
  };
}

/** Tenants with a brand switched on, read as the scheduler role, which sees nothing else. */
export function createWeeklyIdeasTenantDirectory(scheduler: Database): WeeklyIdeasTenantDirectory {
  return {
    async withWeeklyIdeas(page) {
      let query = scheduler
        .selectFrom('content.weekly_idea_settings')
        .select('tenant_id')
        .distinct()
        .where('enabled', '=', true)
        .orderBy('tenant_id')
        .limit(page.limit);
      if (page.after !== undefined) query = query.where('tenant_id', '>', page.after);
      return (await query.execute()).map((row) => row.tenant_id as TenantId);
    },
  };
}
