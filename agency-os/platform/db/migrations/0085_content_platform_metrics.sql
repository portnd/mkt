-- Post results read from the platform (ADR 0075): Facebook and Instagram's own numbers for a post
-- the worker published, collected once a day for two weeks. item_metrics gains the two numbers that
-- say best whether nail content landed (saves, shares), where the numbers came from, and when the
-- worker last read them. link_clicks and bookings stay as people recorded them: Meta reports
-- neither for a post. The CHECKs are added NOT VALID, so no row is scanned under the lock; 0086
-- validates them.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE content.item_metrics ADD COLUMN saves bigint NOT NULL DEFAULT 0;
ALTER TABLE content.item_metrics ADD COLUMN shares bigint NOT NULL DEFAULT 0;
ALTER TABLE content.item_metrics ADD COLUMN source text NOT NULL DEFAULT 'manual';
ALTER TABLE content.item_metrics ADD COLUMN collected_at timestamptz;

COMMENT ON COLUMN content.item_metrics.saves IS
  'Times the post was saved, read from the platform; 0 until the worker has read it.';
COMMENT ON COLUMN content.item_metrics.shares IS
  'Times the post was shared, read from the platform; 0 until the worker has read it.';
COMMENT ON COLUMN content.item_metrics.source IS
  'Who last wrote reach and engagements: manual (a person or the chat) or platform (the worker).';
COMMENT ON COLUMN content.item_metrics.collected_at IS
  'When the worker last read the platform''s numbers for the post; null when it never has.';

ALTER TABLE content.item_metrics
  ADD CONSTRAINT item_metrics_platform_values_valid CHECK (
    saves BETWEEN 0 AND 1000000000 AND shares BETWEEN 0 AND 1000000000
  ) NOT VALID;
ALTER TABLE content.item_metrics
  ADD CONSTRAINT item_metrics_source_valid CHECK (source IN ('manual', 'platform')) NOT VALID;

-- The worker's schedule finds the tenants with posts out: the tenant id, the status and the time.
GRANT SELECT (tenant_id, status, sent_at) ON content.publications TO agency_outbox_relay;
CREATE POLICY publications_scheduler_read ON content.publications
  FOR SELECT TO agency_outbox_relay
  USING (status = 'published');
