-- The client read (ADR 0079): what a client said about the design of their website, what they were
-- shown and how they reacted, our current understanding of it, and each design's check against it.
-- Owned by modules/web. Per brand, not per launch: a site made outside a launch counts.
--   client_statements  one exact quote with its voice; append-only but for an erasure
--   client_reads       the understanding, by version; append-only
--   design_checks      one design tested against one version of the read; append-only
--   shown_designs      one design somebody was shown, with its check; append-only
-- Quotes come from a real person: contact details are replaced before storage, names are left out.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- ---- reads ----------------------------------------------------------------------------------
CREATE TABLE web.client_reads (
  id               uuid        PRIMARY KEY,
  tenant_id        uuid        NOT NULL REFERENCES core.tenants (id) ON DELETE RESTRICT,
  brand_id         uuid        NOT NULL,
  version          bigint      NOT NULL,
  summary          text        NOT NULL,
  priorities       text[]      NOT NULL,
  -- [{statementId, meaning}] and [{statementId, reason}]: together, every statement of the time.
  meanings         jsonb       NOT NULL,
  set_aside        jsonb       NOT NULL,
  -- [{text, statementIds}]
  tensions         jsonb       NOT NULL,
  rules            jsonb       NOT NULL,
  open_questions   text[]      NOT NULL,
  created_by_type  text        NOT NULL,
  created_by_id    text        NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  -- One row per version. Serves "the newest read of a brand" as well.
  CONSTRAINT client_reads_version_key UNIQUE (tenant_id, brand_id, version),
  CONSTRAINT client_reads_brand_fk FOREIGN KEY (tenant_id, brand_id)
    REFERENCES brand_brain.brands (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT client_reads_version_positive CHECK (version >= 1),
  CONSTRAINT client_reads_summary_length CHECK (char_length(summary) BETWEEN 1 AND 300),
  CONSTRAINT client_reads_priorities_valid CHECK (
    cardinality(priorities) >= 1 AND web.labels_valid(priorities, 7, 200)
  ),
  CONSTRAINT client_reads_open_questions_valid CHECK (web.labels_valid(open_questions, 7, 200)),
  CONSTRAINT client_reads_meanings_array CHECK (jsonb_typeof(meanings) = 'array'),
  CONSTRAINT client_reads_set_aside_array CHECK (jsonb_typeof(set_aside) = 'array'),
  CONSTRAINT client_reads_tensions_array CHECK (jsonb_typeof(tensions) = 'array'),
  CONSTRAINT client_reads_rules_array CHECK (jsonb_typeof(rules) = 'array'),
  CONSTRAINT client_reads_created_by_type_valid CHECK (created_by_type IN ('user', 'agent', 'system')),
  CONSTRAINT client_reads_created_by_id_length CHECK (char_length(created_by_id) BETWEEN 1 AND 200)
);

COMMENT ON TABLE web.client_reads IS
  'Our understanding of a client''s taste, by version (ADR 0079). Internal: never shown to client roles.';

CREATE TRIGGER client_reads_append_only BEFORE UPDATE ON web.client_reads
  FOR EACH ROW EXECUTE FUNCTION core.forbid_mutation();

-- ---- checks ---------------------------------------------------------------------------------
CREATE TABLE web.design_checks (
  id               uuid        PRIMARY KEY,
  tenant_id        uuid        NOT NULL REFERENCES core.tenants (id) ON DELETE RESTRICT,
  brand_id         uuid        NOT NULL,
  read_version     bigint      NOT NULL,
  design_name      text        NOT NULL,
  design_url       text,
  design_look      text        NOT NULL,
  outcome          text        NOT NULL,
  -- [{statementId, voice, result, seenIn}] and [{shownDesignId, difference}]
  answers          jsonb       NOT NULL,
  differences      jsonb       NOT NULL,
  created_by_type  text        NOT NULL,
  created_by_id    text        NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  -- Target of shown_designs' foreign key: a check of the same brand.
  CONSTRAINT design_checks_tenant_brand_id_key UNIQUE (tenant_id, brand_id, id),
  CONSTRAINT design_checks_read_fk FOREIGN KEY (tenant_id, brand_id, read_version)
    REFERENCES web.client_reads (tenant_id, brand_id, version) ON DELETE RESTRICT,
  CONSTRAINT design_checks_name_length CHECK (char_length(design_name) BETWEEN 1 AND 120),
  CONSTRAINT design_checks_url_https CHECK (web.https_url_valid(design_url)),
  CONSTRAINT design_checks_look_length CHECK (char_length(design_look) BETWEEN 1 AND 800),
  CONSTRAINT design_checks_outcome_valid CHECK (outcome IN ('ready', 'warning', 'not_ready')),
  CONSTRAINT design_checks_answers_array CHECK (jsonb_typeof(answers) = 'array'),
  CONSTRAINT design_checks_differences_array CHECK (jsonb_typeof(differences) = 'array'),
  CONSTRAINT design_checks_created_by_type_valid CHECK (created_by_type IN ('user', 'agent', 'system')),
  CONSTRAINT design_checks_created_by_id_length CHECK (char_length(created_by_id) BETWEEN 1 AND 200)
);

COMMENT ON TABLE web.design_checks IS
  'One website design tested against one version of the client read, before the client sees it.';

CREATE INDEX design_checks_read_idx
  ON web.design_checks (tenant_id, brand_id, read_version);
CREATE INDEX design_checks_newest_idx
  ON web.design_checks (tenant_id, brand_id, created_at DESC, id DESC);

CREATE TRIGGER design_checks_append_only BEFORE UPDATE ON web.design_checks
  FOR EACH ROW EXECUTE FUNCTION core.forbid_mutation();

-- ---- shown designs --------------------------------------------------------------------------
CREATE TABLE web.shown_designs (
  id                uuid        PRIMARY KEY,
  tenant_id         uuid        NOT NULL REFERENCES core.tenants (id) ON DELETE RESTRICT,
  brand_id          uuid        NOT NULL,
  round             text        NOT NULL,
  name              text        NOT NULL,
  url               text,
  look              text        NOT NULL,
  shown_on          date        NOT NULL,
  check_id          uuid,
  -- Why a person showed it although its check was missing, outdated or not ready.
  shown_reason      text,
  recorded_by_type  text        NOT NULL,
  recorded_by_id    text        NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  -- Target of client_statements' foreign key: a design of the same brand.
  CONSTRAINT shown_designs_tenant_brand_id_key UNIQUE (tenant_id, brand_id, id),
  CONSTRAINT shown_designs_name_key UNIQUE (tenant_id, brand_id, round, name),
  CONSTRAINT shown_designs_brand_fk FOREIGN KEY (tenant_id, brand_id)
    REFERENCES brand_brain.brands (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT shown_designs_check_fk FOREIGN KEY (tenant_id, brand_id, check_id)
    REFERENCES web.design_checks (tenant_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT shown_designs_round_length CHECK (char_length(round) BETWEEN 1 AND 60),
  CONSTRAINT shown_designs_name_length CHECK (char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT shown_designs_url_https CHECK (web.https_url_valid(url)),
  CONSTRAINT shown_designs_look_length CHECK (char_length(look) BETWEEN 1 AND 800),
  CONSTRAINT shown_designs_reason_length CHECK (char_length(shown_reason) BETWEEN 1 AND 300),
  CONSTRAINT shown_designs_recorded_by_type_valid CHECK (recorded_by_type IN ('user', 'agent', 'system')),
  CONSTRAINT shown_designs_recorded_by_id_length CHECK (char_length(recorded_by_id) BETWEEN 1 AND 200)
);

COMMENT ON TABLE web.shown_designs IS
  'Website designs somebody was shown, in words; the reactions are client_statements.';

CREATE INDEX shown_designs_check_idx ON web.shown_designs (tenant_id, brand_id, check_id)
  WHERE check_id IS NOT NULL;

CREATE TRIGGER shown_designs_append_only BEFORE UPDATE ON web.shown_designs
  FOR EACH ROW EXECUTE FUNCTION core.forbid_mutation();

-- ---- statements -----------------------------------------------------------------------------
CREATE TABLE web.client_statements (
  id                uuid        PRIMARY KEY,
  tenant_id         uuid        NOT NULL REFERENCES core.tenants (id) ON DELETE RESTRICT,
  brand_id          uuid        NOT NULL,
  voice             text        NOT NULL,
  -- The exact words; NULL only after an erasure.
  quote             text,
  said_on           date        NOT NULL,
  about             text,
  reference_url     text,
  reference_look    text,
  shown_design_id   uuid,
  verdict           text,
  replaces_id       uuid,
  redacted_items    bigint      NOT NULL DEFAULT 0,
  erased_at         timestamptz,
  recorded_by_type  text        NOT NULL,
  recorded_by_id    text        NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_statements_tenant_brand_id_key UNIQUE (tenant_id, brand_id, id),
  -- A statement is corrected once; the correction can be corrected in turn.
  CONSTRAINT client_statements_replaces_key UNIQUE (tenant_id, brand_id, replaces_id),
  CONSTRAINT client_statements_brand_fk FOREIGN KEY (tenant_id, brand_id)
    REFERENCES brand_brain.brands (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT client_statements_design_fk FOREIGN KEY (tenant_id, brand_id, shown_design_id)
    REFERENCES web.shown_designs (tenant_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT client_statements_replaces_fk FOREIGN KEY (tenant_id, brand_id, replaces_id)
    REFERENCES web.client_statements (tenant_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT client_statements_voice_valid CHECK (voice IN ('client', 'relayed', 'forwarded', 'team')),
  CONSTRAINT client_statements_quote_length CHECK (char_length(quote) BETWEEN 1 AND 1000),
  CONSTRAINT client_statements_about_length CHECK (char_length(about) BETWEEN 1 AND 200),
  CONSTRAINT client_statements_reference_https CHECK (web.https_url_valid(reference_url)),
  CONSTRAINT client_statements_reference_look_length CHECK (char_length(reference_look) BETWEEN 1 AND 500),
  CONSTRAINT client_statements_verdict_valid CHECK (verdict IN ('liked', 'partly', 'rejected')),
  -- A verdict is always about one shown design, and a design's statement always has a verdict.
  CONSTRAINT client_statements_verdict_complete CHECK ((verdict IS NULL) = (shown_design_id IS NULL)),
  CONSTRAINT client_statements_redacted_items_valid CHECK (redacted_items >= 0),
  -- An erasure takes all the words; the row, its voice and its verdict stay.
  CONSTRAINT client_statements_erased_complete CHECK (
    (quote IS NULL) = (erased_at IS NOT NULL)
    AND (erased_at IS NULL
         OR (about IS NULL AND reference_url IS NULL AND reference_look IS NULL))
  ),
  CONSTRAINT client_statements_recorded_by_type_valid CHECK (recorded_by_type IN ('user', 'agent', 'system')),
  CONSTRAINT client_statements_recorded_by_id_length CHECK (char_length(recorded_by_id) BETWEEN 1 AND 200)
);

COMMENT ON TABLE web.client_statements IS
  'Exact words about a website''s design, with whose they are (ADR 0079). Personal data: contact details are replaced on the way in.';

CREATE INDEX client_statements_design_idx
  ON web.client_statements (tenant_id, brand_id, shown_design_id) WHERE shown_design_id IS NOT NULL;

-- The only change a statement allows is its erasure, once.
CREATE FUNCTION web.client_statement_only_erased() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
  BEGIN
    IF OLD.erased_at IS NOT NULL OR NEW.erased_at IS NULL THEN
      RAISE EXCEPTION 'web.client_statements is append-only but for an erasure';
    END IF;
    RETURN NEW;
  END
  $$;
REVOKE ALL ON FUNCTION web.client_statement_only_erased() FROM PUBLIC;

CREATE TRIGGER client_statements_only_erased BEFORE UPDATE ON web.client_statements
  FOR EACH ROW EXECUTE FUNCTION web.client_statement_only_erased();
CREATE TRIGGER client_statements_set_updated_at BEFORE UPDATE ON web.client_statements
  FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();

-- ---- Row-level security and grants ----------------------------------------------------------
ALTER TABLE web.client_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE web.client_reads FORCE ROW LEVEL SECURITY;
ALTER TABLE web.design_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE web.design_checks FORCE ROW LEVEL SECURITY;
ALTER TABLE web.shown_designs ENABLE ROW LEVEL SECURITY;
ALTER TABLE web.shown_designs FORCE ROW LEVEL SECURITY;
ALTER TABLE web.client_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE web.client_statements FORCE ROW LEVEL SECURITY;

CREATE POLICY client_reads_tenant_isolation ON web.client_reads
  FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id())
  WITH CHECK (tenant_id = core.current_tenant_id());
CREATE POLICY design_checks_tenant_isolation ON web.design_checks
  FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id())
  WITH CHECK (tenant_id = core.current_tenant_id());
CREATE POLICY shown_designs_tenant_isolation ON web.shown_designs
  FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id())
  WITH CHECK (tenant_id = core.current_tenant_id());
CREATE POLICY client_statements_tenant_isolation ON web.client_statements
  FOR ALL TO agency_app
  USING (tenant_id = core.current_tenant_id())
  WITH CHECK (tenant_id = core.current_tenant_id());

-- No DELETE anywhere; the one UPDATE is an erasure of the words.
GRANT SELECT, INSERT ON web.client_reads TO agency_app;
GRANT SELECT, INSERT ON web.design_checks TO agency_app;
GRANT SELECT, INSERT ON web.shown_designs TO agency_app;
GRANT SELECT, INSERT ON web.client_statements TO agency_app;
GRANT UPDATE (quote, about, reference_url, reference_look, erased_at)
  ON web.client_statements TO agency_app;
