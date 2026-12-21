-- GBP "Store code" on a listing (ADR 0074): the key the monthly Business Profile Manager
-- Insights file uses to name a business, so a row of the file finds its listing. Digits only
-- (Google's store codes in the file are long numbers), 1..40 of them; null for a listing recorded
-- before the code is known. The CHECK is added NOT VALID, so no row is scanned under the lock;
-- 0082 validates it and 0083 builds the unique index concurrently.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE local_search.locations ADD COLUMN store_code text;

COMMENT ON COLUMN local_search.locations.store_code IS
  'Google Business Profile store code (digits, 1..40): how a row of the monthly Insights file finds its listing. Public business data.';

ALTER TABLE local_search.locations
  ADD CONSTRAINT locations_store_code_format CHECK (store_code IS NULL OR store_code ~ '^[0-9]{1,40}$') NOT VALID;
