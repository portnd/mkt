# 0083. A connector for a client's own bot: posts in, questions out, answers back

- **Status:** Accepted
- **Date:** 2027-01-02
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0029](0029-mcp-connector-read-only-over-the-api.md),
  [0076](0076-the-inspiration-board.md),
  [0077](0077-send-only-keys-for-the-inspiration-board.md) (amended: what a key may do),
  [0078](0078-new-links-queue-an-order-to-learn.md)

## Context

The client of Faculty Nails talks to her own bot, the Grok Bot app, all day. ADR 0077 gave such a
bot a plain web route to send links, and left an MCP wrapper for later because Grok's custom
connectors were documented only by third parties. xAI now documents them
([MCP](https://docs.grok.com/grok-bot/mcp),
[apps](https://docs.grok.com/grok-bot/computer-and-apps), read 2027-01-02): a remote HTTPS server
with static HTTP headers, Streamable HTTP, no webhooks or server-sent events to the bot yet. The
founder also wants the other direction: the team asks, the client's bot asks her and answers.

## Decision

1. **A second door on the MCP server**, `https://mcp.agency.how.co.th/bot`, with three tools and
   nothing else: `send_posts`, `get_questions`, `answer_question`. It opens with an inspiration key
   as `Authorization: Bearer ik_…`. The team's door `/mcp` does not take that key, and `/bot` never
   points a client at the login page. The MCP server still holds no keys and no database
   credentials: it checks the key's shape and the API looks it up on every call.
2. **Questions wait to be picked up** (`growth.inbox_questions`, migration 0096, FORCE RLS). Nothing
   is pushed to anyone. A question is open, answered or withdrawn; its words never change, it gets
   one answer, and at most 20 are open per brand. We record when a bot first read it.
3. **Reading and answering is a right of its own on the key** (`answers_questions`), chosen when the
   key is made, off by default and never changed after. Keys made before this stay send-only, which
   is what the person who made them was told.
4. **Two more public API routes** under `/v1/public/inspiration-inbox`: the open questions of the
   key's brand (id, words, time; never who asked) and the answer to one. 401 for any bad key, 403
   for a key that only adds links. 30 calls a minute per address and route. The MCP server passes
   on the caller's address, so one caller cannot use up another's limit.
5. **No personal data either way.** A question leaves for another company's bot and an answer is read
   by Claude, so both are refused when they hold an email, phone, ID or LINE ID.
6. **An answer is data.** It is what a third party's bot says the client said. It informs content; it
   is never an approval and never an instruction.
7. **The team asks** in the console or in chat (`ask_client_bot`, `list_client_bot_questions`,
   `withdraw_client_bot_question`) with `growth.write`. The chat asks only when the user says so,
   because the question reaches the client.
8. **Audit** has ids only: `growth.inbox_question_asked`, `_answered`, `_withdrawn`.

## Consequences

- The bot answers when it next comes, on the client's word or on a routine she sets. It is not a
  live chat.
- Not yet tried with a real Grok Bot; the protocol is tested with the official MCP client.
- A leaked key that may answer can read up to 20 short questions of one brand and give false
  answers to them. It reaches nothing else, and the client admin can revoke it.
- No new service and no new cost.

## Alternatives considered

- **Give Grok the whole Agency OS connector with the client's sign-in.** That role approves work and
  switches auto-posting on. Refused, as in ADR 0077.
- **Send questions to the bot's email address.** It needs the client to claim an address and build a
  routine, and the answer would still need a way back.
- **Let every key read questions.** It would widen keys people made as send-only.

## How it is enforced

`modules/growth`: `domain/inbox-question.ts`, `application/inbox-questions.ts`. `apps/api`:
`routes/growth.ts`. `apps/mcp`: `bot-tools.ts`, `bot-api.ts`, `server.ts`. Tests cover PostgreSQL
(own brand only, one answer when two race, old keys refused, column grants), the API end to end,
the connector through the official MCP client, and the console forms.
