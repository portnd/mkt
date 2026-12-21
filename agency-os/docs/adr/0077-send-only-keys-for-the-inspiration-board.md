# 0077. Send-only keys: a bot adds links to the inspiration board by itself

- **Status:** Accepted
- **Date:** 2026-12-21
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0069](0069-claude-on-a-connected-computer-signs-in-with-its-key.md),
  [0072 migration](../../platform/db/migrations/0072_content_production_helpers.sql),
  [0076](0076-the-inspiration-board.md)

## Context

The client uses a chat bot (the Grok Bot app) that sees the posts she likes. The founder asked
whether it can send links straight into the system "like Postman". Grok Bot has its own cloud
computer with a terminal and a browser, runs routines on a schedule, and can be given MCP servers;
its documentation does not say whether it may POST to any web address. It was also not stated
whether its approval prompts stop a request to a third-party site. A plain HTTPS route that works
with curl, Postman, n8n or any bot is the common denominator. Giving the bot the client admin's own
sign-in is out of the question: that role approves work and switches auto-posting on.

## Decision

1. **A send-only key per use, per brand** (`growth.inspiration_keys`, migration 0088, FORCE RLS, no
   DELETE). The key is `ik_` and 32 random bytes as base64url (47 characters), shown once to the
   person who made it; only its SHA-256 is stored. A key is revoked, never deleted or changed.
   Five active keys per brand at most. The name is the person's own word for the bot and is not
   logged.
2. **One public route:** `POST /v1/public/inspiration-inbox` with `Authorization: Bearer ik_…` and a
   JSON body `{ text? , links? , note? }` (the same paste rules as the board: every https address in
   `text` is taken once, at most 30 a call). The answer is counts and the refused inputs, never the
   board. A missing, malformed, unknown or revoked key is 401 with nothing more. 30 calls a minute
   per address.
3. **What a key can do is exactly one thing:** add links to the brand it was made for, with the source
   `inbox` and the actor `agent` `inspiration-key:<id>`. It opens no other route (a test presents
   it to the board, the trends and the brand list and gets 401 each time), and it cannot read,
   approve, post or change anything.
4. **How the key finds its brand.** As the production helper's key (migration 0072): the route
   presents the hash in the transaction (`app.inspiration_key_sha256`), and the policy
   `inspiration_keys_token_lookup` shows exactly that one row. The tenant and brand come from the
   key; nothing from the request names them.
5. **Who manages keys:** a new permission `growth.inbox.manage` for the agency owner and the client
   admin. The client admin is the account's owner and answers for what reaches the board without a
   person typing it. Listing keys shows names, dates and state, never a key.
6. **The console** shows the keys on the board's page for those who may manage them: a name box, the
   new key once with a copy button and a ready `curl` example, the list with last use, and a
   revoke button.
7. **Audit:** `growth.inspiration_key_created` and `…_revoked` carry ids only. Links added through a
   key are audited like any other add, with the source `inbox`.

## Alternatives considered

### Give the bot an MCP connection to Agency OS with the client admin's sign-in

That grants approve, publish and kill-switch rights to a third-party bot. Refused.

### An MCP server only for the bot

Grok Bot's way of adding a remote MCP server (by asking in chat, OAuth or a header key) is
documented only by third parties, and a forum report says OAuth failed for a custom server. A plain
route needs none of that; an MCP wrapper can be added later over the same key if Grok needs it.

### Let the bot use Instagram's API

No Meta API returns a person's saved posts.

## Consequences

- Whether Grok Bot can send the request is not known until it is tried; the paste box and the MCP
  tool remain. The bot may also stop for the client's approval before sending.
- A leaked key can only add links, 30 a minute per address, 200 waiting per brand, and the person
  can revoke it. Waiting links are only read by Claude as data, never as instructions.
- The example in the console names the production API address; a staging deployment shows the
  production one until that text is made configurable.

## How it is enforced

`modules/growth`: `domain/inbox-key.ts` (key format, hash, name), `application/inbox.ts`,
`infrastructure/kysely-growth.ts` (`inspirationKeyStore`, `createKyselyInspirationKeyLookup`).
`apps/api`: `routes/growth.ts` (management and public routes), permission `growth.inbox.manage`.
Tests include PostgreSQL (the lookup sees only its own row, the hash is the only thing stored, a
revoked key is unknown), the API end to end (a client admin makes a key, a bot adds links with
nothing else, the key opens no other route, the viewer cannot make one, revoking stops it) and the
console form, key notice and list.
