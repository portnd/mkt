-- What the team told Claude when it ordered a piece, in their own words (ADR 0073): "try Pixabay
-- too", "a lighter hand is fine". Owned by modules/content. It is for the worker to read first; it
-- changes none of the workshop's rules. Null when the team said nothing, on every order made before
-- this column, and on an order for ideas or a template. The CHECK is added NOT VALID, so no row is
-- scanned under the lock; 0080 validates it.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE content.production_jobs ADD COLUMN instruction text;

COMMENT ON COLUMN content.production_jobs.instruction IS
  'The team''s words to the worker when they ordered the piece (modules/content MAX_INSTRUCTION_CHARS). Null when they said nothing, and on orders for ideas or templates.';

ALTER TABLE content.production_jobs
  ADD CONSTRAINT production_jobs_instruction_valid CHECK (
    instruction IS NULL
    OR (
      kind IN ('make', 'fix')
      AND char_length(instruction) BETWEEN 1 AND 600
      AND instruction = btrim(instruction)
    )
  ) NOT VALID;
