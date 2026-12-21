-- migrate:no-transaction
-- Local Search: one listing per store code and brand, so a row of the Insights file can never
-- match two listings (ADR 0074). Built concurrently so writes are never blocked; the column is
-- new and null everywhere, so the build cannot fail on existing data. A no-transaction migration
-- is one statement, so the runner applies the session lock/statement timeouts before executing it.
-- squawk-ignore require-lock-timeout, require-statement-timeout
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS locations_brand_store_code_key
  ON local_search.locations (tenant_id, brand_id, store_code)
  WHERE store_code IS NOT NULL;
