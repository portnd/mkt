-- An order for Claude to learn from the links waiting on a brand's inspiration board (ADR 0078),
-- owned by modules/content. It is for the whole brand, like an order for ideas, so it has no item,
-- style, basis, template, instruction or plan. The CHECKs are added NOT VALID, so no row is scanned
-- under the lock; 0090 validates them, and 0091 builds the index that keeps one open per brand.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- The list of kinds only grows: each new CHECK is added in the same transaction, so no row is
-- ever without one.
-- squawk-ignore ban-drop-constraint
ALTER TABLE content.production_jobs DROP CONSTRAINT production_jobs_kind_valid;
ALTER TABLE content.production_jobs
  ADD CONSTRAINT production_jobs_kind_valid
  CHECK (kind IN ('ideas', 'make', 'fix', 'template', 'learn')) NOT VALID;

-- squawk-ignore ban-drop-constraint
ALTER TABLE content.production_jobs DROP CONSTRAINT production_jobs_item_fits_kind;
ALTER TABLE content.production_jobs
  ADD CONSTRAINT production_jobs_item_fits_kind
  CHECK ((kind IN ('ideas', 'learn')) = (item_id IS NULL)) NOT VALID;

ALTER TABLE content.production_jobs
  ADD CONSTRAINT production_jobs_learn_is_bare CHECK (
    kind <> 'learn'
    OR (style IS NULL AND basis IS NULL AND plan IS NULL AND instruction IS NULL)
  ) NOT VALID;

COMMENT ON TABLE content.production_jobs IS
  'Orders for ideas, to make or fix a content item, to keep one as a template, or to learn from the inspiration board, taken by one worker at a time (ADR 0062, 0068, 0078).';
