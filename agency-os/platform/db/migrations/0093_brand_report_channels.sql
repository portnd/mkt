-- The channels a brand's report is about (ADR 0081): its website, Instagram, Facebook, or all of
-- them. A shop that lives on Instagram should not open its report on an empty website table.
-- Nothing is deleted or stops being collected when a channel is left out; it only leaves the report.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- A constant default is stored in the catalog (PostgreSQL 11+): no rewrite. Existing brands start
-- with none chosen, which means all of them.
ALTER TABLE brand_brain.brands
  ADD COLUMN report_channels text[] NOT NULL DEFAULT '{}'
    CONSTRAINT brands_report_channels_valid
    CHECK (
      report_channels <@ ARRAY['web', 'instagram', 'facebook']::text[]
      AND array_position(report_channels, NULL) IS NULL
      AND cardinality(report_channels) <= 3
    );

COMMENT ON COLUMN brand_brain.brands.report_channels IS
  'Channels the brand''s report is about (ADR 0081); empty = all of them.';
