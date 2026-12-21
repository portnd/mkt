# 0075. The worker reads each post's results from Facebook and Instagram

- **Status:** Accepted
- **Date:** 2026-12-21
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0037](0037-content-engine.md), [0040](0040-growth-content-loop.md),
  [0053](0053-media-library-production-and-auto-posting.md)

## Context

The client (Faculty Nails) asked that the back office of the social channels feed back into content:
which posts did well. Results of a post were typed in by a person or by the chat
(`record_content_metrics`: reach, engagements, link clicks, bookings). Nobody did it, so the content
agent had nothing to learn from. Saves and shares, the best sign that nail content landed, were not
recorded at all. The worker already holds each connected Page's token (ADR 0053) and knows the id
Meta gave every post it published.

## Decision

1. **The worker reads the numbers itself.** A schedule runs every 6 hours. For every tenant with a
   post out in the last 15 days it reads, for each post that went out between one hour and 14 days
   ago and was last read 20 hours ago or more, what the platform reports: reach, engagements, saves
   and shares (`modules/content`, `createInsightsRunner`). The first read waits an hour; after 14
   days a post's numbers stop moving enough to steer by.
2. **What is asked of Meta.** Instagram media insights `reach, saved, shares, total_interactions`
   (`impressions` is not asked for: Meta stopped it for media made after 2024-07-02). Facebook posts:
   reactions, comments and shares from the post's fields, and reach from `post_total_media_view_unique`
   (the replacement for the retired `post_impressions_unique`). Facebook reports no saves for a post
   (0). Facebook Reels are not read yet (a Reel's id is a video's). Read against Meta's documentation
   on 2026-12-21; **not yet tried on a real account** (the connection token is still to come from the
   client), so the first real read can show a metric name Meta changed. Errors become the posting
   error codes already used, never Meta's words.
3. **Two columns, a source and a time.** `content.item_metrics` gains `saves`, `shares`, `source`
   (`manual` or `platform`: who last wrote reach and engagements) and `collected_at` (migration 0081,
   CHECKs validated in 0082). A platform read replaces reach and engagements and sets saves and
   shares, but never touches `link_clicks` and `bookings`: Meta reports neither for a post, so they
   stay as people recorded them. A hand-recorded set marks the source `manual` until the next read.
4. **The platform is never called inside a transaction.** The runner lists the due posts in one
   tenant-scoped transaction, calls Meta outside any, and saves each post in its own. A token is
   opened once per account and run (every opening is audited by the vault). An account whose token
   or permission is refused stops for the rest of the run and is reported (`refused`); it is not
   marked as needing attention, since publishing has its own check. A read that fails or shows no
   reach yet leaves the post as it was and is tried at the next run. Each save is audited
   (`content.metrics_collected`, numbers only).
5. **The scheduler role sees only what it needs.** `agency_outbox_relay` may read `tenant_id`,
   `status` and `sent_at` of published rows of `content.publications` (a policy limited to
   `status = 'published'`), to find the tenants.
6. **The numbers reach the readers.** The item's results, the summary per format and channel (API
   `GET …/metrics/summary`, MCP `get_content_results`) and the console table carry saves and shares.
   The MCP tool text tells Claude to weigh saves and shares over reach.

## Alternatives considered

### Ask the chat to type the numbers

That is what failed: it needs someone every week and gives saves and shares only when remembered.

### Read Meta from a separate service or a third-party analytics tool

A new paid or hosted dependency (against the no-added-cost rule), and a second place holding the
Pages' tokens. The worker already has the token and the post ids.

### Learn from reach and likes alone

Both reward posts that were shown a lot, not posts that landed. Saves and shares are the behaviour
that comes before a booking, which is why they are stored on their own.

## Consequences

- A post's results fill in without a person, for posts the system published. Posts made by hand
  still need the chat or a person (`record_content_metrics`).
- If a person or the chat records numbers after a read, the next read overwrites reach and
  engagements. Platform numbers are the more accurate; link clicks and bookings are never overwritten.
- The first real run needs the client's Page token with `pages_read_engagement` and
  `instagram_manage_insights`; until then a read is refused and counted in `refused`.
- The growth loop's lessons still measure `leads_per_item` and `first_pass_rate` only. A lesson metric
  built on saves is a separate change.

## How it is enforced

`modules/content`: `domain/post-insights.ts` (when a post is due, what is valid),
`application/insights-runner.ts`, `infrastructure/meta-insights.ts` (the Meta calls, with a fake
Graph API in tests), `kysely-publishing.ts` (`publishedBetween`, the tenant directory) and
`kysely-content.ts` (`recordPlatform`). Tests include PostgreSQL for the schedule rule, the
untouched link clicks and bookings, the scheduler role's view and the audit. `apps/worker`:
activities, the `contentInsightsDue` workflow and its schedule (on with the posting schedule).
