-- Google Business Profile performance without the API (ADR 0074), owned by modules/local-search.
--   performance_periods  one row per listing and period of the monthly Insights file (or typed
--                        by hand): profile views by surface, calls, messages, bookings,
--                        directions, website clicks. Periods of one listing never overlap;
--                        recording the same period again corrects it.
--   search_terms         the search terms people used to find the listing in a period, as Google
--                        shows them ("<15" is a lower bound), de-identified, at most 100 a period.
-- New tables, so their indexes are built here in the creating transaction (nothing to lock yet),
-- as in 0021, 0031 and 0048. btree_gist (0019) serves the overlap exclusion.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ---- performance periods ----------------------------------------------------------------------
CREATE TABLE local_search.performance_periods (
  id               uuid        PRIMARY KEY,
  tenant_id        uuid        NOT NULL REFERENCES core.tenants (id) ON DELETE RESTRICT,
  brand_id         uuid        NOT NULL,
  location_id      uuid        NOT NULL,
  period_start     date        NOT NULL,
  period_end       date        NOT NULL,
  -- People who viewed the profile, by where they saw it.
  search_mobile    bigint      NOT NULL,
  search_desktop   bigint      NOT NULL,
  maps_mobile      bigint      NOT NULL,
  maps_desktop     bigint      NOT NULL,
  -- What they did.
  calls            bigint      NOT NULL,
  messages         bigint      NOT NULL,
  bookings         bigint      NOT NULL,
  directions       bigint      NOT NULL,
  website_clicks   bigint      NOT NULL,
  source           text        NOT NULL,
  -- SHA-256 of the file the numbers came from, for traceability; null for typed numbers.
  file_sha256      text,
  recorded_by_type text        NOT NULL,
  recorded_by_id   text        NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT performance_periods_location_fk FOREIGN KEY (tenant_id, brand_id, location_id)
    REFERENCES local_search.locations (tenant_id, brand_id, id) ON DELETE RESTRICT,
  -- A period is at most 100 days (Google's report spans a month to a quarter).
  CONSTRAINT performance_periods_period_valid
    CHECK (period_end >= period_start AND period_end - period_start < 100),
  CONSTRAINT performance_periods_search_mobile_range CHECK (search_mobile BETWEEN 0 AND 1000000000),
  CONSTRAINT performance_periods_search_desktop_range CHECK (search_desktop BETWEEN 0 AND 1000000000),
  CONSTRAINT performance_periods_maps_mobile_range CHECK (maps_mobile BETWEEN 0 AND 1000000000),
  CONSTRAINT performance_periods_maps_desktop_range CHECK (maps_desktop BETWEEN 0 AND 1000000000),
  CONSTRAINT performance_periods_calls_range CHECK (calls BETWEEN 0 AND 1000000000),
  CONSTRAINT performance_periods_messages_range CHECK (messages BETWEEN 0 AND 1000000000),
  CONSTRAINT performance_periods_bookings_range CHECK (bookings BETWEEN 0 AND 1000000000),
  CONSTRAINT performance_periods_directions_range CHECK (directions BETWEEN 0 AND 1000000000),
  CONSTRAINT performance_periods_website_clicks_range CHECK (website_clicks BETWEEN 0 AND 1000000000),
  CONSTRAINT performance_periods_source_valid CHECK (source IN ('csv', 'manual', 'gbp_api')),
  CONSTRAINT performance_periods_file_sha256_format CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT performance_periods_recorded_by_type_valid
    CHECK (recorded_by_type IN ('user', 'agent', 'system')),
  CONSTRAINT performance_periods_recorded_by_id_length
    CHECK (char_length(recorded_by_id) BETWEEN 1 AND 200),
  -- One count per listing and day: overlapping periods would count the same days twice. The
  -- exclusion's GiST index also serves the location FK and the range reads; the same period
  -- again is a correction, handled by the module before it inserts.
  CONSTRAINT performance_periods_no_overlap EXCLUDE USING gist (
    tenant_id WITH =,
    brand_id WITH =,
    location_id WITH =,
    daterange(period_start, period_end, '[]') WITH &&
  )
);
COMMENT ON TABLE local_search.performance_periods IS
  'A listing''s Google Business Profile performance over a period (views, calls, directions, ...): aggregates only, from the monthly Insights file or typed by hand (ADR 0074).';
COMMENT ON COLUMN local_search.performance_periods.file_sha256 IS
  'SHA-256 of the Insights file the numbers came from; one-way, for traceability.';
-- The newest periods of a brand (the Console card and list_gbp_performance).
CREATE INDEX performance_periods_brand_end_idx
  ON local_search.performance_periods (tenant_id, brand_id, period_end DESC, id);

-- ---- search terms -----------------------------------------------------------------------------
CREATE TABLE local_search.search_terms (
  id               uuid        PRIMARY KEY,
  tenant_id        uuid        NOT NULL REFERENCES core.tenants (id) ON DELETE RESTRICT,
  brand_id         uuid        NOT NULL,
  location_id      uuid        NOT NULL,
  -- The same dates as a performance period, without a foreign key: terms may arrive before or
  -- without the period's numbers, and the Console joins them by these dates.
  period_start     date        NOT NULL,
  period_end       date        NOT NULL,
  term             text        NOT NULL,
  impressions      bigint      NOT NULL,
  -- Google shows "<15" for small numbers: the value is then a ceiling (the true figure is below
  -- it), not a count.
  impressions_is_upper_bound boolean NOT NULL DEFAULT false,
  recorded_by_type text        NOT NULL,
  recorded_by_id   text        NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT search_terms_location_fk FOREIGN KEY (tenant_id, brand_id, location_id)
    REFERENCES local_search.locations (tenant_id, brand_id, id) ON DELETE RESTRICT,
  -- One row per listing, period and term; also serves the location FK and the period reads.
  CONSTRAINT search_terms_one_per_term
    UNIQUE (tenant_id, brand_id, location_id, period_start, period_end, term),
  CONSTRAINT search_terms_period_valid
    CHECK (period_end >= period_start AND period_end - period_start < 100),
  CONSTRAINT search_terms_term_length CHECK (char_length(term) BETWEEN 1 AND 200),
  CONSTRAINT search_terms_impressions_range CHECK (impressions BETWEEN 0 AND 1000000000),
  CONSTRAINT search_terms_recorded_by_type_valid CHECK (recorded_by_type IN ('user', 'agent', 'system')),
  CONSTRAINT search_terms_recorded_by_id_length CHECK (char_length(recorded_by_id) BETWEEN 1 AND 200)
);
COMMENT ON TABLE local_search.search_terms IS
  'Search terms that showed a listing in a period, de-identified; "<15" style values are ceilings (impressions_is_upper_bound) (ADR 0074).';

-- ---- triggers, RLS, grants --------------------------------------------------------------------
CREATE TRIGGER performance_periods_set_updated_at BEFORE UPDATE ON local_search.performance_periods
  FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();
CREATE TRIGGER search_terms_set_updated_at BEFORE UPDATE ON local_search.search_terms
  FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();

ALTER TABLE local_search.performance_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE local_search.performance_periods FORCE ROW LEVEL SECURITY;
ALTER TABLE local_search.search_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE local_search.search_terms FORCE ROW LEVEL SECURITY;

CREATE POLICY performance_periods_tenant_isolation ON local_search.performance_periods FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id()) WITH CHECK (tenant_id = core.current_tenant_id());
CREATE POLICY search_terms_tenant_isolation ON local_search.search_terms FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id()) WITH CHECK (tenant_id = core.current_tenant_id());

-- No DELETE: a month's numbers are history; a wrong import is corrected in place by importing
-- the same period again.
GRANT SELECT, INSERT, UPDATE ON local_search.performance_periods, local_search.search_terms
  TO agency_app;
