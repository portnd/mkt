# 0066. An order starts Claude at once, on the computer that has it

- **Status:** Accepted
- **Date:** 2026-12-19
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** amends ADR [0062](0062-a-production-queue-claude-works.md) §2; ADR
  [0030](0030-agent-chat-over-mcp-as-the-reasoning-layer.md), [0063](0063-an-order-carries-the-whole-craft.md)

## Context

ADR 0062 had a scheduled check on the agency's computer look at the queue every half hour. The
founder wants the order button to start the work at once: "check whether Claude is open on this
machine; if not, tell me to open it; if it is, send the work to it". They agreed to the design below
on 19 Dec 2026 and ordered it in this session. ADR 0030 still holds: no model key on the server,
no added cost; Claude Code runs on the founder's own subscription on that computer.

## Decision

1. **A helper on that computer** (`apps/production-helper`), started at login by launchd and
   restarted when it stops. It only makes outbound calls. It long-polls
   `POST /v1/public/production-helper/wait`: the server answers at once when an order waits and
   otherwise holds the call about 25 s, so an order starts within a second or two and waiting costs
   two small requests a minute and no tokens.
2. **Its own narrow credential.** A workspace owner issues a helper token in the console; it is
   shown once, kept on the computer in the login Keychain, and the server keeps only its SHA-256.
   The token can do one thing: wait for orders of its workspace (and so say the helper is there).
   It cannot read or change content; it can be revoked at any time.
3. **Presence.** Every call records when the helper last asked, the free disk and how many orders it
   runs. Not heard from in 45 s means offline. The console then says either that the work was sent
   to Claude, its place in the queue and how many orders Claude is on, or that the computer with
   Claude is not on and the order starts by itself when it is. The order waits in the queue either
   way, as before.
4. **Claude does the order, not the helper.** For each waiting order the helper starts Claude Code
   headless (`claude -p`) in a fresh folder. Claude takes the order with `take_production_job` over
   the agency-os MCP server under the founder's own login (since ADR 0069: signed in with the
   computer's own key, for the person who connected it), exactly as a person-started worker does
   (lease, reports, hand-in: ADR 0062 §3, 0063). The helper goes straight back to waiting.
5. **Limits.** At most two orders at once (the subscription's usage limits); more wait their turn.
   No order starts below 15 GB of free disk; the console says so. An order is stopped after two
   hours (its lease). The folder is deleted when Claude ends, whatever the outcome; logs are kept
   14 days. Render Chromes never outlive their run (`engine/chromes.mjs`).
6. **Prompt injection.** Claude's instructions name only the order's kind; the order's text reaches
   it through the queue's tools, as material. Only the agency-os MCP server is loaded
   (`--strict-mcp-config`): no browser, mail or other connector. Tools outside an allowlist (the
   agency-os tools, the shell, files, web search and fetch) are refused without asking
   (`--permission-mode dontAsk`). The helper token is never handed to Claude.

## Alternatives considered

### Keep the half-hourly check

- **Cons:** up to half an hour before anything starts, which the founder rejected.

### Poll faster (every few seconds)

- **Cons:** thirty times the requests for the same start time; long-polling starts as fast.

### The server calls Claude

- **Cons:** needs a model key and a paid API (ADR 0030), and the server has neither the tools nor
  the footage.

### A Claude session left open waiting

- **Cons:** spends tokens while idle and dies with the app; a plain HTTP wait spends none.

## Consequences

- Orders start within seconds while the computer is on; when it is off they wait, as before.
- One more credential type, hashed and tenant-scoped under FORCE RLS like invitation tokens.
- Claude Code on that computer must stay signed in; if it is not, orders are taken by nobody and the
  helper's log says why.
- Works on production only after this change is deployed there, and the helper is pointed at it.

## How it is enforced

- Helper unit and end-to-end tests (`apps/production-helper/test`): the cap, the disk guard, the
  prompt carrying no order text, the allowlist, the folder removed after Claude ends, the token
  kept out of Claude's environment.
- API and module tests on PostgreSQL 17: token hashing, revocation, the hold answered when an order
  arrives mid-wait, 401 on an unknown token, tenant isolation.

## Amendment, 20 Dec 2026: an order says how it goes while Claude works

A make order for Faculty Nails showed "รับงานแล้วเมื่อ 03:10 กำลังอ่านข้อมูลแบรนด์" for its whole
run: no step was written and the row did not change from the claim to the hand-in, although Claude
was making the stills and the clip the whole time. The make steps asked for a report "before each
long step" only inside step 6, and the template path, which most orders take, replaces steps 2 to 6,
so a worker on it was never told to report. The console's first line was a guess that stayed. The
founder agreed to three changes:

1. **The make steps report each stage**, on every path, with fixed plain Thai lines
   (`MAKE_STAGES` in `apps/mcp/src/production-brief.ts`): กำลังโหลดไฟล์งานของแบรนด์,
   กำลังอ่านบรีฟและข้อมูลแบรนด์, กำลังวางแผนชิ้นงาน, กำลังทำภาพนิ่ง, กำลังตัดคลิป, กำลังตรวจงาน,
   กำลังส่งไฟล์ขึ้นระบบ (กำลังทำภาพนิ่งและคลิป before `make.mjs`, which does both).
   `guide/START.md`'s short path says the same. The ideas steps are unchanged.
2. **The helper says that Claude still runs.** While a run is alive, the helper calls
   `POST /v1/public/production-helper/jobs/:jobId/progress` once a minute with `{ brandId, attempt }`,
   the hand-out number the wait now answers with each order (`attempt`, the next try's). The key's
   second and last power: it renews the order's lease as a report does and, when nobody wrote a line
   for four minutes (`HELPER_QUIET_MS`), writes "Claude กำลังทำงาน ผ่านไปแล้ว N นาที" (minutes since
   the order was taken), in place of its own line before, so a long silence takes one line. The
   words are the server's: the helper sends no text. The hand-out number is checked as for a
   report: `not_yours` (409) for an order closed or held by a later try, and the helper stops;
   `not_taken` (409) while Claude has not taken that try yet, and the helper asks again. Each line
   written is audited (`content.production_helper_progress`, actor the helper); a renewal alone is
   not, like a working report. It has its own rate limit (20 a minute per helper).
3. **The console shows how long ago** the latest line of a running order was ("· 6 นาทีที่แล้ว"),
   and before the first one how long since it was taken ("ผ่านไป 6 นาที"), not a guess at what
   Claude is doing.

**The lease.** A lease is two hours from the claim and from every report (ADR 0062 §3). The helper
stops Claude two hours after starting it, which is before the claim, so a silent run under the helper
could not lose its order to a second worker; only the matching two numbers kept it so. The helper's
calls now renew the lease while Claude runs, so a longer limit would stay safe. After Claude is
stopped or dies without handing in, the order is handed out again two hours after the last call, as
after a last report.

Still open: Claude takes the oldest order of the kind, not the one the helper started it for, so
with two orders running at once the helper's calls may speak for its twin; both run, so nothing is
lost.
