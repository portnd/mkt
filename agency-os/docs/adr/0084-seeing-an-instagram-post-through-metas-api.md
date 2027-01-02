# 0084. Seeing an Instagram post through Meta's own API

- **Status:** Accepted
- **Date:** 2027-01-02
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0076](0076-the-inspiration-board.md) and
  [0078](0078-new-links-queue-an-order-to-learn.md) (amended: how Claude learns from a link),
  [0081](0081-reports-about-the-channels-a-brand-uses.md), [0083](0083-a-connector-for-a-clients-own-bot.md) (amended: a
  post may name its account)

## Context

Claude learned from an Instagram link by its note alone, because Meta's terms forbid automated
reading of its pages. The founder found that too little: Claude should look at the post itself,
research and analyse. Opening the pages stays out (founder, 2027-01-02: "use Meta's channel, do not
open the web page"). oEmbed may not be used for analysis.

Meta's Business Discovery API lets a professional account read the public posts of another
professional account by its name: caption, likes, comments, time and media addresses. It was tried on
2027-01-02 with one real post and the permissions the brand's connection already has: the post came
back with all ten slides, 50 posts in under two seconds.

## Decision

1. **`read_instagram_post`** on the team's MCP server shows Claude one post: words, numbers, and its
   pictures as images. Never a personal account's post, a story, or the inside of a video (its cover
   only).
2. **The worker reads, the API asks.** Only the worker can open a token. `POST …/instagram-posts`
   writes a request (`content.instagram_post_reads`, migration 0098, FORCE RLS) and an outbox event;
   a workflow reads the post and settles the request; the tool asks for the answer for up to half a
   minute. The brand's own connected Instagram account is used, never anyone's password.
3. **The account's name is needed**, because Meta has no lookup by address. It comes from the address
   (`instagram.com/<account>/p/…`), a paste that names one account, the new optional `account` of
   `send_posts` and `add_inspiration_links`, or Claude finding it out. A post is matched by its code,
   so a wrong name shows nothing rather than the wrong post. We look through at most 500 posts, and
   stop earlier at posts older than the code.
4. **Nothing of the stranger's post is kept.** The request is emptied, account name included, an hour
   after it was read. Pictures go from Meta's servers through the MCP server to Claude and are never
   stored. What stays is what Claude learned, in its own words, without names, faces or quotes.
5. **Limits.** 60 posts an hour per brand, since the calls count against what its own reports need.
   Pictures: https, hosts under `cdninstagram.com` and `fbcdn.net` only, no redirects, 2 MB each, ten
   a post.
6. **Learning means work.** The steps now say: see it, study every slide, look around the topic on the
   web, compare with what worked for the brand (`get_channel_results`), then write it down and say
   whether the post was seen or known from its note. What looking can answer is not asked of the
   client. A learned link may be learned again, which replaces what it had.
7. **A connected computer's key** opens these two routes, because orders to learn run there.

## Consequences

- Most posts people send are from business or creator accounts and can be seen; the rest, and every
  Facebook post, are learned from their note as before, and Claude says so.
- The caption and pictures are untrusted input to Claude. The tool marks them as data, and the steps
  repeat it; the learning itself is checked for personal data by the API as before.
- If Meta changes the API or asks for an app review, reading stops with a reason and learning goes on
  from notes.
- The date hidden in a post's code is not documented by Meta. It only ends a search early, with a
  day's margin, and a code it cannot read costs calls, not posts.

## Amendment, 2027-01-03: read whole pages, look for repeats

The first live learning rested on one web search and its snippets, and proposed a piece close to one
already with the client. The founder: "read a lot, research a lot". The steps said "one or two web
searches", so Claude did what it was told.

- One wording for every brief that researches or proposes (`apps/mcp/src/research-depth.ts`): orders
  to learn and for ideas, and the prompts for trends, inspiration, the content creator and the week.
- **Research is reading.** A snippet is never a source. At least 5 pages a topic, read to the end, 2
  of them Thai, at most 12 so an order ends within its lease. Pages read in part are called that, and
  sources are kept apart from judgement.
- **No repeats.** Claude compares the point of an idea with the brand's content, archived pieces
  included, before it proposes, and names the nearest piece.
- This is an instruction, not a check by the server: Claude's own account of what it read is what
  there is. Orders to learn take longer and use more of the connected computer's subscription.

## Alternatives considered

- **Opening the page in a browser**, signed in or not: against Meta's terms and a risk to accounts.
- **Scraping services**: the same terms, a new cost, and a third party.
- **Asking for a screenshot each time**: works, but puts the work on the client.
- **Keeping the picture addresses on the link**: a stranger's content with no end date.
