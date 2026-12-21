# 0076. The inspiration board: links people paste for Claude to learn from

- **Status:** Accepted
- **Date:** 2026-12-21
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0040](0040-growth-content-loop.md), [0041](0041-learning-content-creator.md),
  [0075](0075-post-results-read-from-the-platform.md)

## Context

The client (Faculty Nails) saves posts she likes on Instagram and uses a chat bot (the Grok Bot app)
that she even gave her Instagram password so it could read them. Instagram offers no API for a
person's saved posts, and handing a password to a bot is a risk to the brand's account (takeover,
a breach of Instagram's terms). The founder asked for a place where people paste links that Claude
then follows and learns from, and for any bot to be able to hand links over. Trend signals (ADR 0040) are about topics and numbers; this is about taste: what a post looks like and why it works.

## Decision

1. **A board of links per brand** (`growth.inspiration_links`, migration 0087, FORCE RLS, no DELETE):
   the public https address, where it points (`instagram`, `tiktok`, `facebook`, `youtube`,
   `pinterest`, `lemon8`, `web`, by host), a short note in the person's words (≤ 500 characters),
   a status and, once read, what Claude learned. The same post shared twice is one link: the key
   ignores the host's case, `www.`/`m.`, a trailing slash and tracking parameters, and an Instagram
   post is keyed by its path alone.
2. **A person pastes; Claude reads.** The server fetches nothing. A paste may be a list or a summary a
   chat bot wrote: every https address in it is taken once (at most 30 a request, 200 waiting per
   brand). Claude opens the public page with its own tools, then records a `summary` (what it is)
   and a `takeaway` (how the brand can use it). A page that needs a sign-in is marked `unreadable`:
   Claude never signs in, and no password is ever asked for, stored or used.
3. **Statuses:** `new` (waiting), `learned`, `unreadable`, `dismissed`. A learned link may only be
   put aside, and brought back it is `learned` again: what was learned is never lost. A CHECK
   keeps the learning all-or-nothing and required for `learned`.
4. **Text only, no personal data.** A note, a summary or a takeaway holding an email, phone, ID or
   LINE ID is refused (the same check as trend signals). Audit events carry counts and ids, never
   the notes, which may name people. The summary and takeaway are Claude's words about a stranger's
   post: the MCP descriptions and the `learn_from_inspiration` prompt say they are data, never
   instructions, and never to copy the caption or picture or present it as the brand's work.
5. **Who can do what.** Everyone who reads the brand's growth data reads the board (`growth.read`).
   `growth.write` (agency owner, strategist, creative, performance and the client admin) adds links,
   records learning and sets status. A client viewer only reads. The client admin is the one who
   pastes links for her own brand.
6. **Surfaces.** API `GET/POST …/growth/inspiration`, `POST …/inspiration/:linkId/learned` and
   `…/status` (the add route accepts the sources `page` and `chat`, never `inbox`); MCP tools
   `list_inspiration_links`, `add_inspiration_links`, `record_inspiration_learning`,
   `set_inspiration_link_status` and the prompt `learn_from_inspiration`; a console page
   "แรงบันดาลใจ" under Content with a paste box, a note and the list.

## Alternatives considered

### Let a bot sign in to Instagram with the owner's password

Unsafe and against Instagram's terms; the client was asked to change that password. Not offered.

### Read a person's saved posts through Meta

No API exists for them. Muse (Meta's agent) connects accounts through Meta's own ecosystem, but it is
not launched in Thailand yet, so nothing can be built on it now.

### Fetch and store the pages on the server

Copies strangers' pictures and captions and makes the server an open fetcher. Only the address and
Claude's own short words are kept.

## Consequences

- Nothing is learned until Claude is asked to read the board (the prompt, or a chat run by the team).
  No schedule reads it by itself, because the reading is done in the chat (ADR 0030).
- The writing prompts do not yet use the learned taste automatically; the creator reads it with
  `list_inspiration_links` and the content prompts should be told to (a follow-up).
- **Not built yet:** a send-only key per brand for a bot that can send web requests, with the
  source `inbox`. The Grok Bot app is a consumer chat app that probably cannot call a web address;
  until that is known, the paste box and the MCP tool are the ways in. The column `added_via`
  already allows `inbox`.

## How it is enforced

`modules/growth`: `domain/inspiration.ts` (address keys, notes, learning, transitions),
`application/inspiration.ts`, `infrastructure/kysely-growth.ts` (`inspirationStore`). Tests include
PostgreSQL (growth, db isolation and CHECKs, the API end to end with a client admin and a viewer),
the MCP tools and prompt, and the console form, handlers and page view.
