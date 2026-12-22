-- migrate:no-transaction
-- One open order to learn per brand (ADR 0078): it covers every link that waits, so more links
-- never start a second one. Built concurrently so writes are never blocked; no row has the kind
-- yet, so the build cannot fail on existing data. A no-transaction migration is one statement, so
-- the runner applies the session lock/statement timeouts before executing it.
-- squawk-ignore require-lock-timeout, require-statement-timeout
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS production_jobs_one_open_learn_idx
  ON content.production_jobs (tenant_id, brand_id)
  WHERE kind = 'learn' AND status IN ('queued', 'working');
