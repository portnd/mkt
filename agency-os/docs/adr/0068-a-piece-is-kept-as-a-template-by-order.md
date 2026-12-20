# 0068. A piece is kept as a template by order

- **Status:** Accepted
- **Date:** 2026-12-20
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0062](0062-a-production-queue-claude-works.md),
  [0063](0063-an-order-carries-the-whole-craft.md),
  [0066](0066-an-order-starts-claude-at-once.md),
  [0067](0067-the-team-curates-a-brands-workshop-in-the-console.md)

## Context

A brand's templates (`templates/<name>.json` in its workshop, ADR 0063) are approved pieces kept as
cut sheets: the order of pages, the pictures, the timing and the music, with only the words left to
fill. Until now the house wrote them by hand, and the worker guide said a new template is made by the
house and approved by the founder, never by a worker. The templates page (ADR 0067) listed them but
could not open one or start a new one.

The founder asked, in Thai, that a template open on its own page and that the page have a button to
make a new template, with a flow designed for it. The founder chose the design shown: two ways in,
"from an approved piece" and "no piece fits yet".

## Decision

1. **A template is kept from an approved piece only.** Approval is the founder's (or the client's)
   decision already; keeping a piece changes nothing in how it looks. A piece that is not approved,
   scheduled or published is refused (`CONFLICT` `not_approved`).
2. **Keeping is an order in the production queue** (ADR 0062), a fourth kind `template` beside
   `ideas`, `make` and `fix`:
   - `content.production_jobs` gains `template jsonb` (the Thai title, when to use it, its group
     `hook`/`work`/`care`, and the file name once done), checked by a constraint that ties it to the
     kind (migrations 0075 and 0076, added `NOT VALID` then validated).
   - `PUT .../content/items/:itemId/production/template` writes the order (`content.write`); asked
     again while it is open it answers the same order; once a template was kept it is `CONFLICT`
     `already_kept`.
   - The worker takes it like any order. The MCP tool `finish_template_job` closes it with the name
     the worker gave the file (`POST .../content/production/:jobId/template`); a name is lower-case
     words and dashes, at most 40, never `new`. A make or fix order is never closed this way
     (`not_a_template`), and a template order has no plan (`not_a_piece`).
   - The helper starts Claude for the new kind too.
3. **The studio engine writes the file**: `template.mjs keep keep.json` reads the piece's own cut
   sheet `posts/<item id>.json`, writes `templates/<name>.json` with `title`, `piece` (the full item
   id), `approved` (the day), `use` and `group`, drops every `place`, and locks it as `lock` does.
   It refuses a name already taken (on or off) and a piece with no sheet. The guide's sentence is
   amended: a worker makes a template only when an order says to, and only this way.
4. **The console** opens each template on its own page and adds `templates/new`:
   - From an approved piece: the pieces Claude made (they have a sheet), not yet templates and not
     being kept, newest approval first; the team names the template, picks its group and says when
     to use it. The templates page then lists the order under "กำลังเตรียม" until it is done.
   - No piece fits yet: the team picks a style, names the template and tells the story. A trial
     piece is made new in that style (`basis: new`) with the story as its notes, reviewed as any
     other; once approved its page offers "เก็บเป็นแม่แบบ".
   - An approved piece Claude made has a "แม่แบบ" block: keep it, how the keeping goes, or the
     template it became.
5. **The team's words are material, never instructions.** The MCP tool and the worker's steps say
   so; the engine writes them into fields and runs nothing from them.

## Alternatives considered

### The console writes the template file itself

- **Pros:** no queue, done at once.
- **Cons:** the console would have to know the cut sheet's shape and the lock (which renders), the
  engine's job. Two writers of one file format drift apart.

### A trial piece that becomes a template on approval, by itself

- **Pros:** one step fewer.
- **Cons:** not every approved trial is worth keeping, and the name and "when to use" are the team's
  words. The block on the piece page keeps that decision one press away.

## Consequences

- The founder makes templates without a chat; Claude still writes and locks every file.
- A template's file names its piece by id, so its page links back to the piece.
- A piece a person made by hand has no sheet and cannot be kept; its page shows no block.
- A trial piece is an ordinary media set in the brand's pipeline, counted and reviewed as one.
