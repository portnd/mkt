-- Validates the constraint 0081 added NOT VALID. VALIDATE takes only a SHARE UPDATE EXCLUSIVE
-- lock, so reads and writes continue meanwhile.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '300s';

ALTER TABLE local_search.locations VALIDATE CONSTRAINT locations_store_code_format;
