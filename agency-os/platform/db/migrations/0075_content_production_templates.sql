-- An order to keep an approved piece as a template (ADR 0068), owned by modules/content. The team
-- names it and says when to use it; a worker turns the piece's cut sheet into templates/<name>.json
-- and says the name it saved. The order is for the piece, so it has an item, a style (the piece's)
-- and no basis or plan. The CHECKs are added NOT VALID, so no row is scanned under the lock; 0076
-- validates them.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE content.production_jobs ADD COLUMN template jsonb;

COMMENT ON COLUMN content.production_jobs.template IS
  'On an order of kind template: {"title", "use", "group"} the team gave, and "name", the file the worker saved (templates/<name>.json), once done. Null on every other order.';

-- The list of kinds only grows: the new CHECK is added in the same transaction, so no row is
-- ever without one.
-- squawk-ignore ban-drop-constraint
ALTER TABLE content.production_jobs DROP CONSTRAINT production_jobs_kind_valid;

ALTER TABLE content.production_jobs
  ADD CONSTRAINT production_jobs_kind_valid
  CHECK (kind IN ('ideas', 'make', 'fix', 'template')) NOT VALID;

ALTER TABLE content.production_jobs
  ADD CONSTRAINT production_jobs_template_valid CHECK (
    (kind = 'template') = (template IS NOT NULL)
    AND (
      template IS NULL
      OR (
        jsonb_typeof(template) = 'object'
        AND char_length(template ->> 'title') BETWEEN 1 AND 60
        AND char_length(template ->> 'use') BETWEEN 1 AND 300
        AND (template ->> 'group') ~ '^[a-z]{1,20}$'
        AND (
          NOT template ? 'name'
          OR (template ->> 'name') ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
          AND char_length(template ->> 'name') <= 40
        )
        AND plan IS NULL
        AND basis IS NULL
      )
    )
  ) NOT VALID;
