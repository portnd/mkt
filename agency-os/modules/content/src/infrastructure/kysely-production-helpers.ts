import {
  withAccessScope,
  type ContentProductionHelpers,
  type Database,
  type ScopedTransaction,
} from '@agency-os/db';
import type { TenantId, UserId } from '@agency-os/kernel';
import { sql, type Selectable } from 'kysely';
import type { HelperKeys, ProductionHelperStore } from '../application/production-ports.js';
import type { ProductionHelper, ProductionHelperId } from '../domain/production-helper.js';

type Row = Omit<Selectable<ContentProductionHelpers>, 'token_sha256' | 'updated_at'>;

const COLUMNS = [
  'id',
  'tenant_id',
  'name',
  'created_by',
  'created_at',
  'last_seen_at',
  'disk_free_gb',
  'running',
  'revoked_at',
] as const;

/** pg returns numeric and bigint as text; both are small and exact here (CHECKs in 0072). */
const toNumber = (value: string | null): number | null => (value === null ? null : Number(value));

function toHelper(row: Row, tenantId: TenantId): ProductionHelper {
  return {
    id: row.id as ProductionHelperId,
    tenantId,
    name: row.name,
    createdBy: row.created_by as UserId,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    diskFreeGb: toNumber(row.disk_free_gb),
    running: toNumber(row.running),
    revokedAt: row.revoked_at,
  };
}

export function productionHelperStore(
  trx: ScopedTransaction,
  tenantId: TenantId,
): ProductionHelperStore {
  const helpers = () =>
    trx.selectFrom('content.production_helpers').select(COLUMNS).where('tenant_id', '=', tenantId);

  return {
    async insert(helper, tokenSha256, at) {
      await trx
        .insertInto('content.production_helpers')
        .values({
          id: helper.id,
          tenant_id: tenantId,
          name: helper.name,
          token_sha256: Buffer.from(tokenSha256, 'hex'),
          created_by: helper.createdBy,
          created_at: helper.createdAt,
          updated_at: at,
        })
        .execute();
    },

    async connected(limit) {
      const rows = await helpers()
        .where('revoked_at', 'is', null)
        .orderBy('created_at')
        .orderBy('id')
        .limit(limit)
        .execute();
      return rows.map((row) => toHelper(row, tenantId));
    },

    async findForUpdate(id) {
      const row = await helpers().where('id', '=', id).forUpdate().executeTakeFirst();
      return row === undefined ? undefined : toHelper(row, tenantId);
    },

    async revoke(id, at) {
      await trx
        .updateTable('content.production_helpers')
        .set({ revoked_at: at, updated_at: at })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', id)
        .execute();
    },

    async recordSeen(id, heartbeat, at) {
      const result = await trx
        .updateTable('content.production_helpers')
        .set({
          last_seen_at: at,
          disk_free_gb: heartbeat.diskFreeGb,
          running: heartbeat.running,
          updated_at: at,
        })
        .where('tenant_id', '=', tenantId)
        .where('id', '=', id)
        .where('revoked_at', 'is', null)
        .executeTakeFirst();
      return result.numUpdatedRows > 0n;
    },
  };
}

/**
 * Finds a helper by its key outside any tenant: the transaction presents the key's hash and RLS
 * (production_helpers_token_lookup, 0072) shows exactly that row, nothing else.
 */
export function createKyselyHelperKeys(db: Database): HelperKeys {
  return {
    find: (tokenSha256) =>
      withAccessScope(db, {}, async (trx) => {
        await sql`SELECT set_config('app.production_helper_token_sha256', ${tokenSha256}, true)`.execute(
          trx,
        );
        const row = await trx
          .selectFrom('content.production_helpers')
          .select(['id', 'tenant_id', 'created_by', 'revoked_at'])
          .where('token_sha256', '=', Buffer.from(tokenSha256, 'hex'))
          .executeTakeFirst();
        return row === undefined
          ? undefined
          : {
              id: row.id as ProductionHelperId,
              tenantId: row.tenant_id as TenantId,
              connectedBy: row.created_by as UserId,
              revoked: row.revoked_at !== null,
            };
      }),
  };
}
