-- Validates the constraints 0077 added NOT VALID. VALIDATE takes only a SHARE UPDATE EXCLUSIVE
-- lock, so reads and writes continue meanwhile.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '300s';

ALTER TABLE core.users VALIDATE CONSTRAINT users_status_valid;
ALTER TABLE core.users VALIDATE CONSTRAINT users_deleted_tombstone;
