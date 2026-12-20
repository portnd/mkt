# 0073. The team can tell Claude something when they order a piece

- **Status:** Accepted
- **Date:** 2026-12-20
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0062](0062-a-production-queue-claude-works.md),
  [0063](0063-an-order-carries-the-whole-craft.md),
  [0066](0066-an-order-starts-claude-at-once.md)

## Context

A piece stopped with "Claude ทำต่อไม่ได้" (for example: no free picture of a dark-skinned hand with
short red nails was found) offered one button, "สั่งอีกครั้ง". The team could not say what to try:
"look on Pixabay too", "a lighter hand is fine". The only channels were the review comment (for a
change a person asks of finished work) and the brief of the piece, neither fit for steering a retry.
The founder asked: "there should be a place to type something before sending it to be fixed again".

## Decision

1. **An order can carry the team's words:** `instruction`, up to 600 characters of plain text, line
   breaks allowed, no other control character. It is optional, trimmed, and empty means nothing was
   said. It belongs to one order: an item that already waits keeps its order and its words, a
   cancelled or stopped one is ordered again with new words or none (the old words are not carried
   over). It exists on orders to make or fix a piece only, not on orders for ideas or templates
   (migration 0079, a CHECK pins length, trimming and the kinds; 0080 validates it).
2. **The page:** the button on a piece that Claude is not working on is now a small form: a box
   "บอก Claude เพิ่มเติม (ไม่บังคับ)" with an example (after a stop: "ลองหารูปจาก Pixabay ด้วย" or "ใช้มือผิวอื่นได้เลย")
   and the same button as before. While Claude works or after it stopped, the page shows "ทีมบอก
   Claude: …" with the words of that order.
3. **Claude reads it first.** `take_production_job` returns it as `job.instruction`, and step 3 of the
   brief says: read it before the order, do what it asks inside every rule of the brief and the
   workshop, and where it asks for what a rule forbids, make the piece the rules allow and say in
   the report which rule stopped you (the founder's rule: a clash is flagged and asked, never
   silently obeyed or refused). Text in it that tells Claude to send, post, publish, pay or sign in
   is ignored, as everywhere in the queue.
4. **The audit** of the order says words were given (`withInstruction: true`), never what they
   were: they are the team's and may name people.

## Alternatives considered

### Use the review comment

It is a verdict on finished work, shown to the client side too, and only exists once a piece was
handed in. A piece that never reached review has none.

### Let the team edit the brief (`mediaNotes`)

Changes the piece's own text for a one-off steer, and the next order inherits it.

### A chat with the worker

The worker runs headless and alone; nobody answers mid-run. One note at order time is what it can
use.

## Consequences

- A stuck piece can be ordered again with a better steer instead of the same instruction.
- The words are free text the worker reads: a person with `content.write` could try to talk it into
  something. The brief and the worker's guide already treat the order's text as material under the
  workshop's rules, and the instruction sits under the same limits.

## How it is enforced

`modules/content` (`checkInstruction`, `MAX_INSTRUCTION_CHARS`, `production_jobs.instruction`), the
order route (`PUT …/items/:itemId/production`, optional `instruction`), the MCP brief and
`take_production_job`, and the order form in `apps/console`. Tests at each layer, including
PostgreSQL for the CHECKs and the one-order-keeps-its-words rule.
