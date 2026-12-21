-- Send-only keys for the inspiration board (ADR 0077), owned by modules/growth. A bot or a script
-- (Grok Bot, curl, Postman, n8n) presents the key and may add links to the one brand the key was
-- made for; the key opens nothing else. Only the SHA-256 of the key is stored; the key is shown
-- once to whoever made it. The public inbox route learns the tenant and brand from the key, so a
-- transaction may read exactly the one row whose hash it presents (as content.production_helpers,
-- 0072). A key is revoked, never deleted.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- The SHA-256 of the key presented in this transaction (lower-case hex), set only by the inbox
-- route. Unset resolves to NULL, so the lookup policy below fails closed.
CREATE FUNCTION growth.current_inspiration_key_sha256() RETURNS bytea
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$
    SELECT CASE
      WHEN pg_catalog.current_setting('app.inspiration_key_sha256', true) ~ '^[0-9a-f]{64}$'
      THEN pg_catalog.decode(pg_catalog.current_setting('app.inspiration_key_sha256', true), 'hex')
    END
  $$;
REVOKE ALL ON FUNCTION growth.current_inspiration_key_sha256() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION growth.current_inspiration_key_sha256() TO agency_app;

CREATE TABLE growth.inspiration_keys (
  id            uuid        PRIMARY KEY,
  tenant_id     uuid        NOT NULL REFERENCES core.tenants (id) ON DELETE RESTRICT,
  brand_id      uuid        NOT NULL,
  -- A name a person can tell keys apart by, such as "Grok Bot ของแกม".
  label         text        NOT NULL,
  token_sha256  bytea       NOT NULL,
  created_by    uuid        NOT NULL REFERENCES core.users (id) ON DELETE RESTRICT,
  created_at    timestamptz NOT NULL,
  last_used_at  timestamptz,
  revoked_at    timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inspiration_keys_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT inspiration_keys_token_unique UNIQUE (token_sha256),
  CONSTRAINT inspiration_keys_token_length CHECK (octet_length(token_sha256) = 32),
  CONSTRAINT inspiration_keys_brand_fk FOREIGN KEY (tenant_id, brand_id)
    REFERENCES brand_brain.brands (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inspiration_keys_label_valid CHECK (
    char_length(label) BETWEEN 1 AND 60 AND label = btrim(label) AND label !~ '[[:cntrl:]]'
  ),
  CONSTRAINT inspiration_keys_revoked_after_created
    CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

COMMENT ON TABLE growth.inspiration_keys IS
  'Send-only keys that add links to one brand''s inspiration board; only the SHA-256 of a key is kept.';

CREATE INDEX inspiration_keys_brand_idx
  ON growth.inspiration_keys (tenant_id, brand_id, created_at DESC);

CREATE TRIGGER inspiration_keys_set_updated_at BEFORE UPDATE ON growth.inspiration_keys
  FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();

ALTER TABLE growth.inspiration_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.inspiration_keys FORCE ROW LEVEL SECURITY;

CREATE POLICY inspiration_keys_tenant_isolation ON growth.inspiration_keys
  FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id())
  WITH CHECK (tenant_id = core.current_tenant_id());
-- The inbox route reads the one key it was given, and then works in its tenant.
CREATE POLICY inspiration_keys_token_lookup ON growth.inspiration_keys
  FOR SELECT TO agency_app
  USING (token_sha256 = growth.current_inspiration_key_sha256());

-- A key is revoked, never deleted or changed; only when it was last used moves.
GRANT SELECT ON growth.inspiration_keys TO agency_app;
GRANT INSERT (id, tenant_id, brand_id, label, token_sha256, created_by, created_at, updated_at)
  ON growth.inspiration_keys TO agency_app;
GRANT UPDATE (last_used_at, revoked_at, updated_at) ON growth.inspiration_keys TO agency_app;
