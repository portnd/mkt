-- Questions the team leaves for a client's own bot (ADR 0083), owned by modules/growth. A bot that
-- holds an inspiration key made for it (0088) reads the open questions of the key's brand, asks the
-- client, and writes one answer to each. Reading and answering is a right of its own on the key:
-- keys made before this migration only add links, as the person who made them was told.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE growth.inspiration_keys
  ADD COLUMN answers_questions boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN growth.inspiration_keys.answers_questions IS
  'True when the key may also read the brand''s open questions and answer them (ADR 0083).';
-- Set when the key is made and never changed: there is no UPDATE grant on it.
GRANT INSERT (answers_questions) ON growth.inspiration_keys TO agency_app;

CREATE TABLE growth.inbox_questions (
  id               uuid        PRIMARY KEY,
  tenant_id        uuid        NOT NULL REFERENCES core.tenants (id) ON DELETE RESTRICT,
  brand_id         uuid        NOT NULL,
  question         text        NOT NULL,
  status           text        NOT NULL DEFAULT 'open',
  asked_by_type    text        NOT NULL,
  asked_by_id      text        NOT NULL,
  asked_at         timestamptz NOT NULL,
  -- When a bot first read it; null while no bot has come for it.
  fetched_at       timestamptz,
  answer           text,
  answered_at      timestamptz,
  answered_key_id  uuid,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inbox_questions_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT inbox_questions_brand_fk FOREIGN KEY (tenant_id, brand_id)
    REFERENCES brand_brain.brands (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inbox_questions_answered_key_fk FOREIGN KEY (tenant_id, answered_key_id)
    REFERENCES growth.inspiration_keys (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inbox_questions_question_length CHECK (char_length(question) BETWEEN 1 AND 500),
  CONSTRAINT inbox_questions_answer_length CHECK (char_length(answer) BETWEEN 1 AND 2000),
  CONSTRAINT inbox_questions_status_valid CHECK (status IN ('open', 'answered', 'withdrawn')),
  CONSTRAINT inbox_questions_asked_by_type_valid
    CHECK (asked_by_type IN ('user', 'agent', 'system')),
  CONSTRAINT inbox_questions_asked_by_id_length CHECK (char_length(asked_by_id) BETWEEN 1 AND 200),
  -- Answered means all of it: the words, when, and through which key; otherwise none of it.
  CONSTRAINT inbox_questions_answer_complete CHECK (
    num_nonnulls(answer, answered_at, answered_key_id)
      = CASE WHEN status = 'answered' THEN 3 ELSE 0 END
  )
);

COMMENT ON TABLE growth.inbox_questions IS
  'Short questions the team leaves for the client''s own bot, and the one answer it sends back.';

CREATE INDEX inbox_questions_brand_idx
  ON growth.inbox_questions (tenant_id, brand_id, asked_at DESC, id DESC);
CREATE INDEX inbox_questions_answered_key_idx
  ON growth.inbox_questions (tenant_id, answered_key_id) WHERE answered_key_id IS NOT NULL;

CREATE TRIGGER inbox_questions_set_updated_at BEFORE UPDATE ON growth.inbox_questions
  FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();

ALTER TABLE growth.inbox_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.inbox_questions FORCE ROW LEVEL SECURITY;

CREATE POLICY inbox_questions_tenant_isolation ON growth.inbox_questions
  FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id())
  WITH CHECK (tenant_id = core.current_tenant_id());

-- A question is withdrawn, never deleted, and its words never change once a bot may have read them.
GRANT SELECT, INSERT ON growth.inbox_questions TO agency_app;
GRANT UPDATE (status, fetched_at, answer, answered_at, answered_key_id, updated_at)
  ON growth.inbox_questions TO agency_app;
