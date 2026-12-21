-- Validates the constraints 0081 added NOT VALID. VALIDATE takes only a SHARE UPDATE EXCLUSIVE
-- lock, so reads and writes continue meanwhile.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '300s';

ALTER TABLE content.item_metrics VALIDATE CONSTRAINT item_metrics_platform_values_valid;
ALTER TABLE content.item_metrics VALIDATE CONSTRAINT item_metrics_source_valid;
