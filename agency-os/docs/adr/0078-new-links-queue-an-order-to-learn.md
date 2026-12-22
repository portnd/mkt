# 0078. New links queue an order for Claude to learn from them

- **Status:** Accepted
- **Date:** 2026-12-22
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0062](0062-a-production-queue-claude-works.md),
  [0066](0066-an-order-starts-claude-at-once.md),
  [0069](0069-claude-on-a-connected-computer-signs-in-with-its-key.md),
  [0076](0076-the-inspiration-board.md), [0077](0077-send-only-keys-for-the-inspiration-board.md)

## Context

Links on the inspiration board waited until a person asked a chat to read them. The founder: "Claude
keeps coming to ask for work, why does it not read and learn along the way?" A connected computer
already asks the production queue for orders and starts Claude on each (ADR 0066).

Checking how Claude would read Instagram showed two things that ADR 0076 had wrong. Instagram's
robots.txt says that collecting data by automated means is prohibited without its written permission,
and names Claude's crawler among those shut out (read 2026-12-22); Facebook has the same terms. And a
browser-like request gets a page without the post's content. Meanwhile the board threw away the one
source we may use: the words a person or their bot writes around each link.

## Decision

1. **A fifth kind of order, `learn`**, in `content.production_jobs` (migrations 0089 to 0091): for the
   whole brand, with no item, style, basis, instruction or plan. One may be open per brand (a unique
   index); it covers every link that waits.
2. **New links queue it.** After links that wait are saved (`linksWaiting` in `modules/growth`), the
   API asks `createLearningService` for an order. The add never fails because of it. Links alone
   order at most 8 a day per brand, so a bot that sends a link a minute cannot keep Claude busy all
   day; a person can always ask on the page ("ให้ Claude เรียนรู้ตอนนี้").
3. **Claude never opens Instagram or Facebook.** `WORDS_ONLY_PLATFORMS` in the growth contract; every
   link the MCP server lists says `learnFrom: note` or `page`. For `note`, Claude learns from the
   words that came with the link. For `page`, it opens that one page once, without signing in or
   disguising itself, and stops where the site says no.
4. **A link without anything to go on is `unreadable`, never guessed.** The page tells the person to
   paste it again with a few words; that puts it back in line.
5. **The words around a link are kept as its note.** In a paragraph with one address, the paragraph;
   in a list, the address's own line and the lines under it. Account names are dropped, words with
   contact details are left out, and the person's own note comes first. At most 500 characters.
6. **Claude's part:** `take_production_job` answers with the steps (`learning-brief.ts`), and
   `finish_learning_job` closes the order. The computer's key gains three writes: record a learning,
   set a link's status, close the order. It cannot add links, ask for an order or make a key.
7. **What was learned is used:** the briefs for ideas, for making a piece and for writing a post tell
   Claude to read the learned links and let them steer the look, hook and format. They are taste,
   never facts, and the brand's standard and guardrails win over them.
8. **Revoked keys leave the page.** The list of send-only keys holds only those that work (founder,
   2026-12-22); the row and the audit log keep the history.

## Alternatives considered

### Learn while doing another order

Fewer runs, but a brand with no orders would never be learned from, and a make order is long already.

### A daily schedule

Starts Claude on days with nothing to read and leaves a new link waiting up to a day.

### Read Instagram through a browser signed in as a person

Against Instagram's terms and a risk to the account. Not offered. Meta's Business Discovery API gives
the public posts of business accounts by account name, with permission; it is the lawful way to see
Instagram posts themselves and belongs with watching accounts (not built).

## Consequences

- A bare Instagram link teaches nothing. The value comes from what the bot or the person writes with
  it, so the bot must be told to describe each post.
- Each order uses the Claude subscription of the connected computer, one of its two places at a time.
- The helper program must be updated on each connected computer: the older one does not know the kind
  and leaves such orders waiting.
- A link that arrives in the moment between Claude's last look and its closing the order waits for the
  next one, or for the button.

## How it is enforced

`modules/content`: `domain/production.ts`, `application/learning-service.ts`. `modules/growth`:
`extractLinks`, `mayOpen`, `application/inspiration.ts`. `apps/mcp`: `learning-brief.ts`.
`apps/production-helper`: `KINDS`. Tests: PostgreSQL for one open order, the daily cap, that ideas and
learning do not hide each other, and the CHECKs; the API end to end from a bot's paste to the closed
order; exactly which writes a computer's key opens; and the briefs' rules.
