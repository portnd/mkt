-- A brand's weekly order for ideas (ADR 0082), owned by modules/content.
--   weekly_idea_settings   one row per brand that was ever switched on or off: whether the worker
--                          orders a round of ideas for it every Monday, and when it last did.
-- Off by default: a brand without a row is off. The order it places is the one a person places by
-- pressing "ask for ideas" (ADR 0062), so the team still picks the ideas and makes nothing unseen.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE content.weekly_idea_settings (
  tenant_id       uuid        NOT NULL REFERENCES core.tenants (id) ON DELETE RESTRICT,
  brand_id        uuid        NOT NULL,
  enabled         boolean     NOT NULL DEFAULT false,
  -- The person who last switched it on or off, and when; never the worker.
  changed_by_id   text        NOT NULL,
  changed_at      timestamptz NOT NULL,
  -- When the worker last placed the order for this brand; null when it never has.
  last_ordered_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT weekly_idea_settings_pkey PRIMARY KEY (tenant_id, brand_id),
  CONSTRAINT weekly_idea_settings_brand_fk FOREIGN KEY (tenant_id, brand_id)
    REFERENCES brand_brain.brands (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT weekly_idea_settings_changed_by_id_length
    CHECK (char_length(changed_by_id) BETWEEN 1 AND 100)
);

COMMENT ON TABLE content.weekly_idea_settings IS
  'Whether the worker orders a round of ideas for the brand every Monday (ADR 0082); off without a row.';
COMMENT ON COLUMN content.weekly_idea_settings.last_ordered_at IS
  'When the worker last ordered ideas for the brand by this setting; at most one order per ISO week, Bangkok time.';

CREATE TRIGGER weekly_idea_settings_set_updated_at BEFORE UPDATE ON content.weekly_idea_settings
  FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();

ALTER TABLE content.weekly_idea_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE content.weekly_idea_settings FORCE ROW LEVEL SECURITY;

CREATE POLICY weekly_idea_settings_tenant_isolation ON content.weekly_idea_settings
  FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id())
  WITH CHECK (tenant_id = core.current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON content.weekly_idea_settings TO agency_app;

-- The worker's schedule finds the tenants with a brand switched on: the tenant id and the flag.
GRANT SELECT (tenant_id, enabled) ON content.weekly_idea_settings TO agency_outbox_relay;
CREATE POLICY weekly_idea_settings_schedule_read ON content.weekly_idea_settings
  FOR SELECT TO agency_outbox_relay
  USING (enabled);
