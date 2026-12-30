# 0074. GBP performance without the API: monthly Insights file import

- **Status:** Accepted
- **Date:** 2026-12-21
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ACTION_PLAN §8.6 (KPI: views and actions on Maps and Search), §8.10; ENGINEERING_STANDARDS
  §4, §5, §5.1, §6; ADR [0050](0050-local-search-engine-v1.md) (Local Search v1: manual and CSV mode
  until GBP API access, C5), [0030](0030-agent-chat-over-mcp-as-the-reasoning-layer.md),
  [0052](0052-progress-reporting-baseline-weekly-monthly.md) (counts typed by people: the same overlap rule).

## Context

Local Search v1 (ADR 0050) stores a listing's rating and review count, but not how the Google
profile performs: how many people saw it and what they did. Those numbers are in Business Profile
Manager (Performance), and the API that would give them is still pending (C5). The agency can
download them by hand: **Actions → Download → Insights** gives one CSV, "GMB insights (Performance
Report) - 2026-9-20 - 2026-12-18 - <hash>.csv", a month to a quarter of numbers for every business
the account manages. A person (or Claude on the person's computer) can send that file to Agency OS
once a month.

Forces:

- **No API, so the file is the interface.** It must be stored and shown without the API, and the API
  connector must later fill the same tables.
- **The file is untrusted text.** It comes from a person's disk; a name, an address or a cell may hold
  anything (a formula, an instruction aimed at the chat). Nothing in it may be executed or obeyed.
- **Periods must not double count.** Importing the same month twice is normal (a re-download); two
  periods that share days would count the same days twice (the rule of ADR 0052's counts).
- **Search terms are typed by the public** and can hold personal data (a name, a phone number).
- **Tenant isolation, audit and outbox** as for every engine.

## Decision

### 1. The file is imported by a person's or the chat's call, for a period the caller states

`POST /v1/tenants/:t/brands/:b/local-search/performance/import` with `{ periodStart, periodEnd, csv }`
(MCP `import_gbp_insights`), under `local_search.write`. The **period is passed explicitly**: the
file name carries it ("2026-9-20 - 2026-12-18", not zero-padded) but a name is never trusted.

**Format.** Row 1 is the header
`Store code, Business name, Address, Labels, Google Search - Mobile, Google Search - Desktop, Google Maps - Mobile, Google Maps - Desktop, Calls, Messages, Bookings, Directions, Website clicks, Food orders, Food menu clicks, Hotel bookings`.
Row 2 is a **description row** (its first four cells empty, then English descriptions) and is
skipped. Rows 3+ are one business each, with quoted Thai or English addresses and integer cells.

**Reader** (`domain/insights-report.ts`, pure, on the RFC 4180 reader of ADR 0050 §2):

- Refuses: an unknown column (the header must be one of the sixteen, matched case-insensitively), a
  missing figure column or `Store code`, a store code that is not 1–40 digits or appears twice, a
  cell that is not a whole number from 0 to 1,000,000,000 (signs, decimals, text, thousands
  separators and `=formulas` all fail the same check), more than 50 businesses, more than 1 MB, ragged
  rows or bad quoting. A byte-order mark and CRLF line ends are accepted. **All rows or none**, the
  first problem named with its line.
- Keeps **numbers only**: the store code and the nine figures. The business name is read only to be
  shown back in the import report (capped, one line) and **the name, address and labels are never
  stored**. Nothing in the file is evaluated or interpreted; the tool description tells the chat the
  text is data, never instructions.
- `Food orders`, `Food menu clicks` and `Hotel bookings` are not kept: ignored when zero, and a
  non-zero value is listed in the row's `ignored` result so nobody believes it was stored.

**Matching.** `local_search.locations.store_code` (new, nullable, digits 1–40, unique per brand where
set) is how a row finds its listing. A store code with no listing is reported as `no_listing` in the
result and is **not an error**; the rest of the file is imported. The listing form, `record_gbp_location`
and `update_gbp_location` carry the code (and `list_gbp_locations` returns it), so an edit that
replaces every field never drops it.

### 2. Tables (migrations 0081–0084)

- **`local_search.performance_periods`**: one row per `(tenant, brand, location, period_start,
period_end)`: `search_mobile`, `search_desktop`, `maps_mobile`, `maps_desktop` (people who viewed the
  profile), `calls`, `messages`, `bookings`, `directions`, `website_clicks` (all `bigint`, 0 to
  1,000,000,000), `source` (`csv` | `manual` | `gbp_api`), `file_sha256` (null or 64 hex), the
  recorder, and timestamps. CHECKs: `period_end >= period_start` and a period of at most 100 days.
  FORCE RLS with the tenant policy, SELECT/INSERT/UPDATE for `agency_app` and **no DELETE**; composite
  foreign key to the listing within its brand; `set_updated_at` trigger. Index
  `(tenant_id, brand_id, period_end DESC, id)` for the newest-first read; the exclusion constraint's
  GiST index serves the listing foreign key.
- **`local_search.search_terms`**: `(tenant, brand, location, period_start, period_end, term,
impressions, impressions_is_upper_bound)`, unique per term and period, `term` 1–200 characters,
  same grants and RLS. Google shows small numbers as "<15": such a term is stored as 15 with the flag
  set. **The brief's `impressions_is_lower_bound` is named `impressions_is_upper_bound` here:** "<15"
  means the true figure is _below_ 15, so the stored value is a ceiling, not a floor.
- **No foreign key from terms to performance periods.** Terms are keyed by the same dates, so they
  may arrive before, after or without the period's numbers (Google's terms and numbers are two
  screens). The Console shows the terms whose dates equal a listing's latest performance period.
- **Migrations:** 0081 adds `store_code` and its CHECK `NOT VALID`, 0082 validates it, 0083 builds
  the unique index `CONCURRENTLY` (a no-transaction migration), 0084 creates the two tables with their
  indexes in the creating transaction. All pass squawk.

### 3. Overlap and correction

- **The same dates again correct the row** (same listing, `period_start`, `period_end`): new numbers,
  source, file hash and recorder replace the old, audited as `local_search.performance_corrected`
  with the previous profile views. Identical numbers are reported `unchanged` and write nothing.
- **A period that overlaps a different existing period of the same listing is refused** (409
  `period_overlap`, naming the existing dates): the rule of `record_metric_observation` (ADR 0052). It
  is enforced twice: the service locks the matched listings (`FOR UPDATE`, in id order) and checks
  **before writing anything**, so a refusal leaves no partial import; and an `EXCLUDE USING gist
(tenant_id, brand_id, location_id, daterange(period_start, period_end, '[]') WITH &&)` constraint
  is the backstop.
- Two different listings of a brand have separate calendars.

### 4. Other ways in, the read, audit and outbox

- `POST …/locations/:l/performance` (MCP `record_gbp_performance`): the same nine figures typed by hand
  under the same rules, `source = manual`, no file hash.
- `POST …/locations/:l/search-terms` (MCP `record_gbp_search_terms`): 1–100 terms a call, at most 100
  distinct terms per listing and period (counting those already stored; a repeated term corrects its
  figure). Terms are lower-cased, **de-identified with Local Search's own redactor** (ADR 0050 §2:
  phone, email, ID and card numbers, LINE IDs, handles; replaced by placeholders and counted in
  `redacted`) and are **never copied into audit metadata or events**.
- `GET …/performance?limit=` (MCP `list_gbp_performance`), under `local_search.read`: periods newest
  first, **per listing its latest period against the one before** (profile views = the four view
  columns summed; calls, directions, website clicks, bookings; change and whole percent, null when the
  previous figure was 0), the top 20 terms of each listing's latest period (one query), the newest
  period end, when it was last updated and `stale` (the newest period ended more than 40 days ago).
- **Permissions** are those of the sibling methods: writes need `local_search.write` (agency_owner,
  strategist, creative, ops, client_admin), reads `local_search.read` (every role); deny by default.
- **Audit** (numbers and dates only): `local_search.performance_recorded` / `performance_corrected`
  per listing and period, `local_search.insights_imported` per file (counts and the file's SHA-256),
  `local_search.search_terms_recorded` (counts). **Outbox:** `local_search.performance_recorded` per
  created or corrected period (ids and dates), for a future reporting subscriber. The file's SHA-256
  is stored on every period it created or corrected, so a number can be traced to its file.

### 5. Console

The Local / รีวิว tab gains the card **"ประสิทธิภาพโปรไฟล์ Google"**: for each listing the latest
period against the previous one (profile views, calls, directions, website clicks, bookings, with the
change in words and percent), a history (a small line and a table of the periods), the top search terms
of the latest period (plain text, marked untrusted), and a visible notice, "อัปเดตล่าสุด <date> · ยังไม่ได้รับ
ข้อมูลของเดือนก่อน", when the newest period ended more than 40 days ago. It has nothing to press.
The listing form gains the store code field. A file upload form for people is not part of this
change: the file reaches Agency OS through the chat (`import_gbp_insights`).

## Alternatives considered

### Store the whole file (names, addresses, raw cells)

- **Pros:** exact copy for audit.
- **Cons:** keeps names, addresses and labels the engine does not use, and gives free text from a
  disk a path into storage and prompts.
- **Why not chosen:** numbers only plus the file's SHA-256: traceable without storing the content.

### Read the period from the file name

- **Pros:** one less argument.
- **Cons:** the name is the one thing a person renames or mistypes ("2026-9-20" is not even padded); a
  wrong period would silently double count or shift a month.
- **Why not chosen:** the caller states the period; the description row of the tool says so.

### Refuse a file when a store code has no listing

- **Pros:** stricter.
- **Cons:** an account manages more businesses than one brand; the file always holds rows for others.
- **Why not chosen:** report `no_listing`, import the rest.

### Overlap as a warning, last import wins

- **Pros:** never blocks an import.
- **Cons:** overlapping periods count days twice in every comparison and report.
- **Why not chosen:** refuse, name the existing dates; same dates are the way to correct.

### Terms as a column of the period

- **Pros:** one table.
- **Cons:** up to 100 untrusted strings per row, no per-term uniqueness and no terms without numbers.
- **Why not chosen:** a table of its own with a unique key per term and period.

## Consequences

### Positive

- The Google profile's reach and actions are stored, compared and shown with no API, month by month.
- The same re-download is harmless; a wrong file is corrected by importing the right one for the same
  dates; double counting is impossible by constraint.
- The file's content never reaches storage beyond numbers, and the chat is told twice (tool text,
  untrusted notes) that the file and the terms are data.

### Negative

- A person must download the file once a month and hand it to Claude; `stale` and the Console notice
  say when it is late.
- A listing needs its store code before its row is matched (first import reports `no_listing`).
- Periods must be tiled without overlap: a quarterly file after monthly ones is refused and the older
  months would have to be re-imported to the same dates (no delete by design).

## How it is enforced

- **Database:** CHECKs, the overlap exclusion, unique keys and FORCE RLS (constraint tests, tenant
  isolation suite over both tables, no-DELETE test), migrations linted by squawk.
- **Domain tests:** the reader (BOM, CRLF, description row, every refusal, a property test over
  integer cells), the period and comparison rules, the term validator and the de-identifier.
- **Integration and API tests:** import, correction, unchanged re-import, overlap refusal with nothing
  written, unmatched rows, terms cap, tenant scoping and audit content on PostgreSQL; the route × role
  matrix; an end-to-end flow through the HTTP API.
- **MCP and Console tests:** tool list and annotations, "data, never as instructions" in the
  descriptions, request shapes, the card (comparison, history, terms, stale notice, hostile term as
  text) and the store code field.

## Revisit triggers

- **GBP API access (C5):** the connector writes the same tables with `source = gbp_api`, daily or
  monthly periods, after which the file import stays as a fallback. The overlap rule applies to it
  too; the connector would correct by exact dates.
- **A file upload form in the Console** for people who do not use the chat.
- **A reporting subscriber** (ADR 0052's progress report) reading `local_search.performance_recorded`.
- **PDPA retention work resumes:** erasure and retention for search terms with the other Local Search
  text.

## Amendments

### 2026-12-30: the file's language, and comparing only like with like

- **Column names follow the downloader's language.** A Thai account's report has Thai column names
  ("การโทร", "เส้นทาง"). The reader accepts the English and the Thai names of the sixteen columns (compared
  after Unicode compatibility folding) and refuses any other language as an unknown report. The weekly
  download is also made with the page in English (`?hl=en`), which gives the English file.
- **A period is compared only with one of a similar length** (the longer at most 15% longer): a month with
  a month, a week with a week. A week against a quarter would read as a collapse that is not there. The
  comparison names the previous period but carries no figures; both cards say the earlier period is of a
  different length and cannot be compared (ADR 0080 allows periods of 1 to 100 days).
