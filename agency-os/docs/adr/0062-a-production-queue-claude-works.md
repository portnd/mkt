# 0062. A production queue that Claude works, and ideas people pick from

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0030](0030-agent-chat-over-mcp-as-the-reasoning-layer.md), [0037](0037-content-engine.md),
  [0053](0053-media-library-production-and-auto-posting.md), [0055](0055-media-sets-and-two-step-approval.md)

## Context

Making content started in a chat: a person told Claude what to make, and files came back over MCP.
The order form in the console only wrote a note that nobody picked up. The founder asked to order
from the console, to see there what Claude is doing, and to write nothing: the system should know
each brand's customers, think up the content for all of them and let a person pick.

ADR 0030 still holds: Agency OS has no model key. The thinking happens in Claude on the agency's
own computer, at no added cost.

## Decision

1. **A queue in the database** (`content.production_jobs`). The console writes an order; Claude asks
   for the oldest one over MCP (`take_production_job`). Three kinds: `ideas` for a brand, `make` and
   `fix` for a piece. One open order per piece, and one open order for ideas per brand.
2. **Claude comes to the queue; the system never calls Claude.** A scheduled check on the agency's
   computer looks every half hour. If the computer is off, orders wait, and the console says so
   after 45 minutes.
3. **A lease, not a lock.** A taken order is held for two hours and every report renews it. An order
   whose worker went silent is handed out again, three times at most. Each hand-out has a number, so
   a worker that lost its order cannot write to it. Orders are taken with `FOR UPDATE SKIP LOCKED`:
   two workers never get the same one.
4. **The console shows the reports.** Each one is a line with its time; the newest 40 are kept. When
   Claude stops, the page says what is missing, such as real photographs.
5. **Ideas come in rounds** (`content.idea_batches`, `content.ideas`). A round says what worked, what
   did not and which data was missing, then gives 1 to 6 ideas for each customer group (first 3 to 6; a quota made workers stretch spent facts into repeats, so 18 Dec 2026 it fell to 1). The server
   refuses a round that leaves out a confirmed persona or, without personas, an audience of the
   approved profile.
6. **The order page has no fields.** A person ticks ideas, across groups, and orders them in one
   press: all become media sets in the queue, or none does. Ordering an idea twice gives one piece.
   A new round can be asked for at any time; it replaces the one on offer.
7. **Claude stops at the team's review.** Submitting a piece closes its order. Passing it to the
   client, approving and posting stay with people, as before.
   An ordered piece is a draft from the moment it is ordered (an ordered idea is created as one, an
   item still an idea is moved to draft in the same transaction), because review is entered only
   from a draft and the worker has no tool to start one: the first trial was blocked there.

   _Amended 1 Jan 2027:_ the order for ideas also reads the whole Instagram and Facebook account
   (`get_channel_results`, ADR 0081) and the Google profile (`list_gbp_performance`, `list_reviews`
   themes and counts only), so a brand without a website or Meta ads, such as Faculty Nails, is
   judged on the channels its customers use. A figure the platform did not give is "not known",
   never 0, and an account that is not connected is named in the gaps.

   _Amended 20 Dec 2026 (ADR 0066):_ the helper that started Claude on an order renews its lease
   too, once a minute while Claude runs, under the same hand-out number check.

## Alternatives considered

### Call a model from the worker

- **Pros:** starts at once, without the agency's computer.
- **Cons:** needs a paid key (ADR 0030, no added cost), and the server has neither the editing tools
  nor the brand's footage.

### A Temporal workflow per order

- **Cons:** the worker here is a person's desktop app that may be closed for a day. A row with a
  lease says the same thing, can be listed by the console, and needs no second source of truth.

### Keep the order form beside the ideas

- **Cons:** the founder asked for no writing and no choosing of audiences. A post written by hand
  has its own page, linked from the content list.

## Consequences

- An order waits up to half an hour before anybody takes it.
- The quality of the ideas depends on connected data. A brand without Meta or Google data gets ideas
  from market research, and the round says which data was missing.
- The half-hourly check works on production only after this change is deployed there.
- Orders and ideas are tenant data under `FORCE ROW LEVEL SECURITY`, read with `content.draft.read`
  and written with `content.write`; clients never see them.
