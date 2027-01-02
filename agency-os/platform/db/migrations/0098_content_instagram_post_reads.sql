-- A public Instagram post Claude asked to see (ADR 0084), owned by modules/content. The API writes
-- the request; the worker, the only process that opens a brand's token, reads the post through
-- Meta's Business Discovery API and writes it here; Claude picks it up. What was read is a
-- stranger's post, so it is emptied about an hour later and the row keeps only that it was asked.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE content.instagram_post_reads (
  id                 uuid        PRIMARY KEY,
  tenant_id          uuid        NOT NULL REFERENCES core.tenants (id) ON DELETE RESTRICT,
  brand_id           uuid        NOT NULL,
  -- The post's own code, from its address.
  shortcode          text        NOT NULL,
  -- Whose post it is: needed to find it. Emptied with the post.
  account_name       text,
  status             text        NOT NULL DEFAULT 'waiting',
  -- Why it was not read, as a code.
  error              text,
  -- Caption, counts and the pictures' short-lived addresses, never the pictures.
  post               jsonb,
  requested_by_type  text        NOT NULL,
  requested_by_id    text        NOT NULL,
  requested_at       timestamptz NOT NULL,
  finished_at        timestamptz,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT instagram_post_reads_brand_fk FOREIGN KEY (tenant_id, brand_id)
    REFERENCES brand_brain.brands (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT instagram_post_reads_shortcode_format CHECK (shortcode ~ '^[A-Za-z0-9_-]{5,40}$'),
  CONSTRAINT instagram_post_reads_account_format CHECK (account_name ~ '^[a-z0-9._]{1,30}$'),
  CONSTRAINT instagram_post_reads_status_valid
    CHECK (status IN ('waiting', 'found', 'not_found', 'failed', 'forgotten')),
  CONSTRAINT instagram_post_reads_error_format CHECK (error ~ '^[a-z][a-z0-9_]{0,59}$'),
  CONSTRAINT instagram_post_reads_post_size
    CHECK (jsonb_typeof(post) = 'object' AND pg_column_size(post) <= 131072),
  CONSTRAINT instagram_post_reads_requested_by_type_valid
    CHECK (requested_by_type IN ('user', 'agent', 'system')),
  CONSTRAINT instagram_post_reads_requested_by_id_length
    CHECK (char_length(requested_by_id) BETWEEN 1 AND 200),
  -- A post only when it was found, the account until it is forgotten, a time once it ended.
  CONSTRAINT instagram_post_reads_state_complete CHECK (
    (post IS NOT NULL) = (status = 'found')
    AND (account_name IS NULL) = (status = 'forgotten')
    AND (finished_at IS NULL) = (status = 'waiting')
    AND (error IS NULL OR status IN ('not_found', 'failed'))
  )
);

COMMENT ON TABLE content.instagram_post_reads IS
  'Public Instagram posts read through Meta''s Business Discovery API for Claude to learn from; what was read is emptied after about an hour.';

-- Counts a brand's requests of the last hour.
CREATE INDEX instagram_post_reads_brand_idx
  ON content.instagram_post_reads (tenant_id, brand_id, requested_at DESC);

CREATE TRIGGER instagram_post_reads_set_updated_at BEFORE UPDATE ON content.instagram_post_reads
  FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();

ALTER TABLE content.instagram_post_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE content.instagram_post_reads FORCE ROW LEVEL SECURITY;

CREATE POLICY instagram_post_reads_tenant_isolation ON content.instagram_post_reads
  FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id())
  WITH CHECK (tenant_id = core.current_tenant_id());

-- What was asked for never changes; only how it ended.
GRANT SELECT, INSERT ON content.instagram_post_reads TO agency_app;
GRANT UPDATE (account_name, status, error, post, finished_at, updated_at)
  ON content.instagram_post_reads TO agency_app;
