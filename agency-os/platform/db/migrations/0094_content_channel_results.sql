-- What Facebook and Instagram report for a brand's accounts (ADR 0081), owned by modules/content.
--   channel_weeks   one row per account and week (Monday to Sunday, Bangkok): the account's totals.
--   channel_posts   one row per post of the account, whoever posted it: by hand or by the worker.
-- Read by the worker with the token the account already has. Both name the platform's own account
-- id, so a brand that connects another account never mixes the two accounts' numbers.
-- A number is null when the platform gave none: never 0, which would read as "nobody".

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- How the last reading of the account went, apart from posting: a token that may post can still
-- lack the permission to read numbers.
ALTER TABLE content.channel_accounts ADD COLUMN insights_read_at timestamptz;
ALTER TABLE content.channel_accounts
  ADD COLUMN insights_error text
    CONSTRAINT channel_accounts_insights_error_format
    CHECK (insights_error ~ '^[a-z][a-z0-9_]{0,59}$');

COMMENT ON COLUMN content.channel_accounts.insights_read_at IS
  'When the worker last tried to read the account''s numbers; null when it never has.';
COMMENT ON COLUMN content.channel_accounts.insights_error IS
  'Why the last reading of the account''s numbers stopped, as a code; null when it went well.';

-- The worker's schedule finds the tenants with an account to read: the tenant id and the status.
GRANT SELECT (status) ON content.channel_accounts TO agency_outbox_relay;
CREATE POLICY channel_accounts_results_read ON content.channel_accounts
  FOR SELECT TO agency_outbox_relay
  USING (status = 'active');

CREATE TABLE content.channel_weeks (
  id            uuid        PRIMARY KEY,
  tenant_id     uuid        NOT NULL,
  brand_id      uuid        NOT NULL,
  account_id    uuid        NOT NULL,
  external_id   text        NOT NULL,
  week_start    date        NOT NULL,
  -- Followers the last time the worker looked during the week.
  followers     bigint,
  reach         bigint,
  views         bigint,
  engagements   bigint,
  profile_views bigint,
  link_clicks   bigint,
  collected_at  timestamptz NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT channel_weeks_account_week_key
    UNIQUE (tenant_id, brand_id, account_id, external_id, week_start),
  CONSTRAINT channel_weeks_account_fk FOREIGN KEY (tenant_id, brand_id, account_id)
    REFERENCES content.channel_accounts (tenant_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT channel_weeks_external_id_format CHECK (external_id ~ '^[0-9]{1,40}$'),
  CONSTRAINT channel_weeks_starts_monday CHECK (extract(isodow FROM week_start) = 1),
  CONSTRAINT channel_weeks_values_valid CHECK (
    followers BETWEEN 0 AND 100000000000
    AND reach BETWEEN 0 AND 100000000000
    AND views BETWEEN 0 AND 100000000000
    AND engagements BETWEEN 0 AND 100000000000
    AND profile_views BETWEEN 0 AND 100000000000
    AND link_clicks BETWEEN 0 AND 100000000000
  )
);

COMMENT ON TABLE content.channel_weeks IS
  'Weekly totals of a brand''s Facebook Page or Instagram account, as the platform reports them.';

CREATE TRIGGER channel_weeks_set_updated_at BEFORE UPDATE ON content.channel_weeks
  FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();

ALTER TABLE content.channel_weeks ENABLE ROW LEVEL SECURITY;
ALTER TABLE content.channel_weeks FORCE ROW LEVEL SECURITY;

CREATE POLICY channel_weeks_tenant_isolation ON content.channel_weeks
  FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id())
  WITH CHECK (tenant_id = core.current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON content.channel_weeks TO agency_app;

CREATE TABLE content.channel_posts (
  id               uuid        PRIMARY KEY,
  tenant_id        uuid        NOT NULL,
  brand_id         uuid        NOT NULL,
  account_id       uuid        NOT NULL,
  external_id      text        NOT NULL,
  post_external_id text        NOT NULL,
  kind             text        NOT NULL,
  -- The first words of the public post; null when it has none.
  excerpt          text,
  permalink        text,
  posted_at        timestamptz NOT NULL,
  reach            bigint,
  engagements      bigint,
  saves            bigint,
  shares           bigint,
  -- When the worker last asked for the post's numbers, answered or not; null when it never has.
  asked_at         timestamptz,
  -- When the platform last answered, also when it has no numbers for the post.
  collected_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT channel_posts_post_key
    UNIQUE (tenant_id, brand_id, account_id, external_id, post_external_id),
  CONSTRAINT channel_posts_account_fk FOREIGN KEY (tenant_id, brand_id, account_id)
    REFERENCES content.channel_accounts (tenant_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT channel_posts_external_id_format CHECK (external_id ~ '^[0-9]{1,40}$'),
  CONSTRAINT channel_posts_post_external_id_format CHECK (post_external_id ~ '^[0-9_]{1,200}$'),
  CONSTRAINT channel_posts_kind_valid CHECK (kind IN ('image', 'carousel', 'video', 'reel', 'post')),
  CONSTRAINT channel_posts_excerpt_length CHECK (char_length(excerpt) BETWEEN 1 AND 300),
  CONSTRAINT channel_posts_permalink_valid
    CHECK (permalink ~ '^https://' AND char_length(permalink) <= 2048),
  CONSTRAINT channel_posts_values_valid CHECK (
    reach BETWEEN 0 AND 1000000000
    AND engagements BETWEEN 0 AND 1000000000
    AND saves BETWEEN 0 AND 1000000000
    AND shares BETWEEN 0 AND 1000000000
  )
);

COMMENT ON TABLE content.channel_posts IS
  'Posts of a brand''s Facebook Page or Instagram account, posted by hand or by the worker, with the platform''s numbers.';

-- The report's window and the worker's list of posts still to read.
CREATE INDEX channel_posts_account_posted_idx
  ON content.channel_posts (tenant_id, brand_id, account_id, external_id, posted_at DESC);

CREATE TRIGGER channel_posts_set_updated_at BEFORE UPDATE ON content.channel_posts
  FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();

ALTER TABLE content.channel_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE content.channel_posts FORCE ROW LEVEL SECURITY;

CREATE POLICY channel_posts_tenant_isolation ON content.channel_posts
  FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id())
  WITH CHECK (tenant_id = core.current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON content.channel_posts TO agency_app;
