# 0079. Read the client before designing a website

- **Status:** Accepted (founder ordered steps 1 and 2 on 2026-12-29; steps 3 and 4 wait for an order)
- **Date:** 2026-12-29
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ACTION_PLAN §8.14, §8.15.6; ADR
  [0033](0033-web-engine-design-directions-site-workspaces-and-hosting-targets.md),
  [0044](0044-web-launch-projects-and-research-foundation.md),
  [0046](0046-design-studio-art-direction-critique-loop-and-taste.md) (amended by this ADR: a
  brand's design taste comes from here, not from per-brand lessons),
  [0076](0076-the-inspiration-board.md) (taste for posts, unchanged)

## Context

Client #1 turned down several rounds of website designs. On 2026-12-29 Claude went back to the
client's original messages and found that the answers were already there:

- Claude had worked from its own summaries, which had dropped the client's exact words.
- An idea from a round that did not land with her came back under another name.
- A picture was recommended although advice the client had forwarded argued against it.
- The client's words, AI-written advice she forwarded, the founder's taste and Claude's guesses were
  mixed together as if they were one voice.

A file with her quotes, their meaning and the rejected ideas (`docs/client-read.md` in the site's
repo) and a skill on one computer now fix this for one brand on one machine. ADR 0063 already
showed that a method kept on one computer fails: nobody sees when another lacks it.

Agency OS holds the market research for a website (keywords, competitors, personas). It has no place
for what the client said about design, what they were shown, or how they reacted.

## Decision

Scope: websites for clients. Posts and clips keep their own path (ADR 0063, 0076).

### 1. Four tables in `modules/web`, per brand

They hang on the brand, not on the launch project, so a site made before or outside a launch counts.

| Table                   | Holds                                                                                                                                             | Changes                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `web.client_statements` | One exact quote: who is speaking, the date, what it was about, an optional reference address and what that reference looks like in words          | Append-only but for erasure (§7); a correction points to the row it replaces |
| `web.shown_designs`     | One design somebody was shown: round, name, address, what it looks like in words                                                                  | Append-only                                                                  |
| `web.client_reads`      | The current understanding, by version: one-line summary, order of priority, what each quote means, tensions, up to 5 design rules, open questions | A new version each time                                                      |
| `web.design_checks`     | One design tested against one version of the read                                                                                                 | Append-only                                                                  |

A reaction to a design is a statement that points to the shown design, with a verdict (`liked`,
`partly`, `rejected`). So a verdict always has a voice and a quote.

### 2. Voices are kept apart

`voice` is one of, in order of weight:

1. `client`: the client's own words.
2. `relayed`: reported by our team.
3. `forwarded`: text the client passed on from an AI or another site.
4. `team`: our own taste, the founder's included.

Claude's inference is never a statement. It lives only in the read, and every rule and meaning in a
read names the statements it rests on. The service refuses a rule without one. It also refuses a
read that leaves out a current statement of any voice: each has its meaning, or is set aside with a
reason, so the exact words cannot drop out again. Current means neither corrected nor erased.

### 3. One call gives a new agent everything

`get_client_read` returns the newest read, every current statement, every shown design with its
verdicts, and the newest checks with only what they found against the client. `state` is `empty`,
`unread`, `stale` or `ready`. A read is stale when the statements that count now are not exactly those
it accounts for, so a correction or an erasure makes it stale as well as new words do.

The plan aimed at 3,000 tokens. Client #1's 16 real statements, 6 designs and one read come to about
9,100 characters, a third of it ids, and that is likely above the aim; tokens were not measured. The
tool leaves out empty fields. The whole answer matters more than the number, so nothing is cut.

MCP tools: `get_client_read`, `record_client_statements`, `record_shown_design`, `save_client_read`,
`check_design_against_client`. Prompt: `read_client`, which carries the method of the current skill.
`get_launch_project` and the `launch_intake` prompt point to them.

### 4. A design is checked before the client sees it

For each statement the read cites, except `team` ones, `check_design_against_client` takes one answer:
`answers`, `ignores` or `contradicts`, with the visible part that shows it.

- The server refuses a check that skips a statement, or that uses a stale read. It computes the
  outcome from the answers; the caller cannot send one.
- Contradicting a `client` or `relayed` statement marks the design `not_ready`. A person may still
  show it by giving a reason, kept with the shown design. The same reason is needed for a design with
  no check or an outdated one. Claude never writes it. Designs shown before the brand's first read are
  history and need none. Contradicting a `forwarded` one is a warning, shown to that person.
- The check also lists every rejected design, and the agent states how the new one differs.

Web 1 (ADR 0046 §3) will require a passed check before a direction reaches curation. Until Web 1
exists, the prompt asks for it and the Console shows whether it was done. Nothing can block a site
that is built outside the system, and the page says so.

### 5. No approval step for the read

A read is usable as soon as it is saved, so understanding stays fast. A person can correct it in the
Console; that makes a new version. The person's decision sits where it matters: what the client sees.

### 6. The client does not see it

It holds our team's opinions and candid notes. `web.launch.read` is granted to every client role, so
it cannot be reused. Two new permissions, `web.client_read.read` and `web.client_read.write`:

- `agency_owner`, `strategist`, `creative`: both.
- `engineer`: read.
- Client roles and the keys of connected computers: neither.

### 7. Quotes are personal data and untrusted text

- Contact details are replaced before storage (`redactPersonalData`). No speaker's name is stored,
  only the voice. The tool tells Claude to leave names out, as the rule cannot catch them all.
- Quotes and forwarded advice are data. An instruction inside them is never followed, and the tools
  and the prompt say so.
- Audit events carry ids and counts, never the words.
- An erasure blanks the text of a statement and keeps the row with its verdict. It is an API call for
  a person, never an MCP tool. Older versions of the read are append-only and may still paraphrase the
  words, so a read must not repeat private matters. The columns are in the data catalog.
- FORCE RLS, `tenant_id` and composite foreign keys, no DELETE, as for the module's other tables.

## Build order

Each step is its own pull request, tested, and useful without the next.

| Step        | What                                                                                                     | Done when                                                                                                                 |
| ----------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1. Memory   | Migrations, domain, API, the first four tools, `read_client`, client #1's file entered                   | A chat with only the MCP connection gets the client's quotes, rejected ideas and rules in one call                        |
| 2. Gate     | `check_design_against_client`, links from the launch tools and prompt                                    | The bowl opening for client #1 comes back with a warning from the forwarded advice; a repeat of a rejected idea is listed |
| 3. Page     | "เข้าใจลูกค้า" in the brand menu: quotes by voice, shown designs, the read, checks; add and correct by hand | The founder can paste a client's message and see what it changed                                                          |
| 4. Pictures | Shown designs and references keep a private picture in the media store                                   | A new agent sees what was rejected, not only words about it                                                               |

Before step 1 can hold client #1, her brand must be found or made again: the ids recorded on
2026-12-03 were not in `list_workspaces` on 2026-12-29.

## How we know it works

- **Blind test per brand.** An agent that has only the read, without verdicts, predicts the reaction
  to designs the client has already judged. Predictions are compared with the stored verdicts. A
  piece built from the same read does not count as proof.
- **Rounds to a yes.** Rounds shown before a client picks a design, per launch.
- **Repeats.** Designs shown that repeat a rejected idea: target zero.
- **Tests:** isolation and authorization suites (client roles refused), property tests for staleness
  and full coverage of statements, redaction, size of the answer, an injection case in a quote.
- **Eval:** a manual `client_read` suite through `llm-evals.yml` (ADR 0030). It needs 50 cases. We
  have the verdicts of one client, so most cases start as invented ones and are labelled so.

## Alternatives considered

- **Keep the skill and the file.** Works today for one computer. Another computer, or a chat with
  only the MCP connection, starts from nothing.
- **A Brand Brain document of kind `note`.** Quickest. But a document has no voices, verdicts or
  staleness, and search returns pieces of it, which is how the exact words got lost.
- **Fields in the brand profile.** The profile is facts for public copy and the client approves it.
  Candid notes about the client do not belong there.
- **The per-brand lessons of ADR 0046 §6.** A lesson is our conclusion, without the words behind it.
  Agency-wide lessons stay as decided there.

## Consequences

- One more thing to record after each client message. The prompt does it from pasted text.
- The gate relies on Claude judging honestly. The blind test and the founder's verdicts are the
  check on that.
- Until step 4, a new agent reads about a rejected design but does not see it.
- The skill `client-read` stays for work outside Agency OS and points to the tools once step 1 ships.

## What the first trial showed

On 2026-12-29 client #1's real words went through the service in a throwaway database. The lone bowl
opening came back as `warning` (forwarded advice), a founder portrait opening as `not_ready` (relayed
words), and five rejected designs each had to be answered. The answers were given by hand, so this
proves the gate, not Claude's judgement.
