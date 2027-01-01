# 0082. A weekly order for ideas, for the brands a person switches on

- **Status:** Accepted
- **Date:** 2027-01-01
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0062](0062-a-production-queue-claude-works.md) (amended: who may place an order
  for ideas), [0066](0066-an-order-starts-claude-at-once.md),
  [0081](0081-reports-about-the-channels-a-brand-uses.md)

## Context

The founder wants a closed loop: analyse, create, track, improve. Results are read by themselves
(ADR 0075, 0081) and an order starts Claude at once (ADR 0066), but the loop still waits for a
person to press "ask for ideas". A week nobody presses it is a week without new ideas.

## Decision

1. **Opt-in per brand, off by default.** `content.weekly_idea_settings` (migration 0095) has one row
   per brand that was ever switched; no row means off. Only a person switches it, with the permission
   that orders ideas today (`content.write`), audited as `content.weekly_ideas_set`. A helper's key
   (ADR 0069) cannot.
2. **The same order, placed by the worker.** Every Monday at 08:00 Bangkok time a Temporal schedule
   calls the code behind the button, as the actor `system:weekly-ideas`. An order that is still open
   is kept, the order is audited like any other, and the helper and the chat change nothing. People
   still pick the ideas: nothing is made, sent or posted by itself.
3. **At most once per ISO week and brand**, Bangkok time, by `last_ordered_at`. An order that was
   already open counts as the week's order. Switching off and on again does not order twice.
4. **Failures stay small.** A brand that fails is logged and does not stop the others. The activity
   then retries, and a retry touches only the brands without an order. A worker that was down
   catches up within six hours; after that the week is skipped and a person can press the button.
5. **The scheduler role reads two columns**, `tenant_id` and `enabled`, of switched-on rows only.
   The orders are written inside the tenant's own scope.
6. **Switched over the API or in chat** (`PUT .../content/ideas/weekly`, MCP `set_weekly_ideas`). The
   console control comes later.

## Consequences

- Each order uses the Claude subscription on the agency's computer; there is no new paid service. If
  the computer is off, the order waits, as in ADR 0062.
- A new round replaces the ideas shown before (ADR 0062), so ideas not picked within the week leave
  the page.
- The order and the note that it was placed are two transactions. If the second fails after the
  first, the retry finds the order still open and keeps it. Only if Claude finished the whole round
  between the two would a second one be ordered.

## Alternatives considered

- **A scheduled task in Claude on the agency's computer.** It depends on that computer being on at
  the hour, and the setting would live outside Agency OS, without tenant isolation or audit.
- **A flag in the brand settings of Brand Brain.** The order, its queue and its history belong to
  `content`; Brand Brain would carry a column it never uses.
- **A cron expression per brand.** Nobody asked for another day or hour. One fixed time is enough to
  learn whether a weekly round helps.
