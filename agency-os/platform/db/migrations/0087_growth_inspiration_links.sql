-- The inspiration board (ADR 0076): public posts and pages a person pastes for Claude to read and
-- learn the brand's taste from (an Instagram post the client saved, a competitor's reel, an
-- article). Owned by modules/growth. A link is a public address and a short note, never a login;
-- Claude opens the public page, then records what it learned on the same row. Nothing is ever
-- deleted: a link is dismissed. Created with its constraints, as the table is new.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE growth.inspiration_links (
  id                 uuid        PRIMARY KEY,
  tenant_id          uuid        NOT NULL REFERENCES core.tenants (id) ON DELETE RESTRICT,
  brand_id           uuid        NOT NULL,
  url                text        NOT NULL,
  -- The address as the de-duplication key: lower-case host, no fragment, no tracking parameters.
  url_key            text        NOT NULL,
  host               text        NOT NULL,
  platform           text        NOT NULL,
  -- Why the person likes it, in their words; never personal data (checked by the service).
  note               text,
  status             text        NOT NULL DEFAULT 'new',
  -- What Claude read and how it fits the brand; set when the status becomes learned.
  learned_summary    text,
  learned_takeaway   text,
  learned_at         timestamptz,
  learned_by_type    text,
  learned_by_id      text,
  added_via          text        NOT NULL,
  added_by_type      text        NOT NULL,
  added_by_id        text        NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inspiration_links_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT inspiration_links_url_key UNIQUE (tenant_id, brand_id, url_key),
  CONSTRAINT inspiration_links_brand_fk FOREIGN KEY (tenant_id, brand_id)
    REFERENCES brand_brain.brands (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inspiration_links_url_https CHECK (growth.https_url_valid(url)),
  CONSTRAINT inspiration_links_url_key_length CHECK (char_length(url_key) BETWEEN 1 AND 2048),
  CONSTRAINT inspiration_links_host_length CHECK (char_length(host) BETWEEN 1 AND 253),
  CONSTRAINT inspiration_links_platform_valid CHECK (
    platform IN ('instagram', 'tiktok', 'facebook', 'youtube', 'pinterest', 'lemon8', 'web')
  ),
  CONSTRAINT inspiration_links_note_length CHECK (char_length(note) BETWEEN 1 AND 500),
  CONSTRAINT inspiration_links_status_valid CHECK (
    status IN ('new', 'learned', 'unreadable', 'dismissed')
  ),
  CONSTRAINT inspiration_links_summary_length CHECK (char_length(learned_summary) BETWEEN 1 AND 1000),
  CONSTRAINT inspiration_links_takeaway_length CHECK (char_length(learned_takeaway) BETWEEN 1 AND 500),
  -- What was learned is all there or all absent, and a learned link always has it. A link put
  -- aside keeps what it had learned.
  CONSTRAINT inspiration_links_learned_complete CHECK (
    (learned_summary IS NULL) = (learned_takeaway IS NULL)
    AND (learned_summary IS NULL) = (learned_at IS NULL)
    AND (learned_summary IS NULL) = (learned_by_type IS NULL)
    AND (learned_summary IS NULL) = (learned_by_id IS NULL)
    AND (status <> 'learned' OR learned_summary IS NOT NULL)
  ),
  CONSTRAINT inspiration_links_learned_by_type_valid
    CHECK (learned_by_type IN ('user', 'agent', 'system')),
  CONSTRAINT inspiration_links_added_via_valid CHECK (added_via IN ('page', 'chat', 'inbox')),
  CONSTRAINT inspiration_links_added_by_type_valid
    CHECK (added_by_type IN ('user', 'agent', 'system')),
  CONSTRAINT inspiration_links_added_by_id_length CHECK (char_length(added_by_id) BETWEEN 1 AND 200)
);

COMMENT ON TABLE growth.inspiration_links IS
  'Public links a person pasted for Claude to learn the brand''s taste from; the notes and what Claude learned are text, never personal data.';

-- The board: a brand's links, the ones waiting first, then newest.
CREATE INDEX inspiration_links_board_idx
  ON growth.inspiration_links (tenant_id, brand_id, status, created_at DESC, id DESC);

CREATE TRIGGER inspiration_links_set_updated_at BEFORE UPDATE ON growth.inspiration_links
  FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();

ALTER TABLE growth.inspiration_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.inspiration_links FORCE ROW LEVEL SECURITY;

CREATE POLICY inspiration_links_tenant_isolation ON growth.inspiration_links
  FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id())
  WITH CHECK (tenant_id = core.current_tenant_id());

-- No DELETE: a link is dismissed, so what was learned and who added it stay with the audit log.
GRANT SELECT, INSERT, UPDATE ON growth.inspiration_links TO agency_app;
