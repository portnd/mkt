-- Meta gave a reach of 0 for every post of a Facebook Page, also for posts people had shared, while
-- the Page itself reached thousands (ADR 0081, amendment of 2 January 2027). The worker no longer
-- takes that 0 for a number; the ones it stored become unknown. The table is a day old and holds
-- a few dozen such rows.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

UPDATE content.channel_posts AS p SET reach = NULL
  FROM content.channel_accounts AS a
 WHERE a.tenant_id = p.tenant_id AND a.brand_id = p.brand_id AND a.id = p.account_id
   AND a.channel = 'facebook' AND p.reach = 0;
