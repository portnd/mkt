# 0081. A report about the channels a brand uses, with whole-account results from Meta

- **Status:** Accepted
- **Date:** 2026-12-30
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0034](0034-reporting-engine.md), [0053](0053-media-library-production-and-auto-posting.md),
  [0056](0056-six-menus-and-tools-per-brand.md), [0075](0075-post-results-read-from-the-platform.md)

## Context

Faculty Nails has no website; its customers are on Instagram. Its report page was empty: it was built
around Search Console, GA4 and Meta ads, and ADR 0075 reads only posts that Agency OS published. The
founder asked for the whole Instagram account and every post, and that each brand can choose whether
its report is about the web, Instagram, Facebook or all of them.

## Decision

1. **A brand chooses its report channels.** `brand_brain.brands.report_channels` holds any of `web`,
   `instagram`, `facebook`; empty means all, so existing brands change nothing. It is set in the brand
   settings by whoever signs off the profile, audited as `brand.report_channels_set`, and changes what
   the console, the client portal and the weekly report prompt show, never what is collected. Meta ads
   figures stay whatever is chosen: what the client pays for is not hidden.
2. **The worker reads whole accounts.** Every 6 hours, for each active connected account: today's
   followers, the totals of each ended week (12 weeks back the first time; again daily until three
   days after the week ends, since Meta's figures arrive up to 48 hours late), and the posts of the
   last 365 days, whoever posted them (up to 500 listed and 100 read per run, never-asked first).
3. **Weeks are Monday to Sunday, Bangkok time.** Instagram answers for the exact week. Facebook only
   answers with weeks that end at Pacific midnight, so a Page's week is shifted by up to 15 hours.
4. **A number the platform did not give is NULL, never 0**, and is left out of the API, the pages and
   the chat's tool. A later reading without a number does not erase one already kept.
5. **Rows belong to the platform's account id**, not only to our account row, so connecting another
   account never mixes two accounts' numbers.
6. **Own tables.** `content.channel_weeks` and `content.channel_posts` (migration 0094), FORCE RLS, no
   DELETE. They are not `content.items`: a post made by hand has no brief, review or guard.
7. **Meta is never called inside a transaction, and its address never carries the token.** Pages are
   followed by cursor, not by Meta's `next` link, which contains the token. If one metric name is
   refused, each is asked alone, so a renamed metric costs one number and not the week.

## Amendment, 2 January 2027: a post's numbers are read in parts

The first reading of a real Page gave its weekly totals but no post's numbers: Meta refused the call
for reactions, comments and shares (`permission_missing`), and that stopped the account. Now, when
that call is refused, each count is asked alone. A refused one is NULL ("ไม่ทราบ" on the page, absent
in the API and the chat's tool), engagements are NULL unless all three are known, and the rest is
kept. Only a refusal of every number stops the account. Which number is missing also shows which
permission the token lacks. A post the worker published (ADR 0075) still needs all its numbers.

### Later the same day: a Page's posts are read together

Post by post, a refused count made five calls for each post, and Meta stopped the next reading after
one post (`rate_limited`). The numbers of a Page's posts now come with its list of posts, 25 to a
call. When that call is refused, each number is asked alone once, and the refused ones are left out
of the pages that follow. What was read before a stop is saved, and the next run goes on with the
rest. Reach that Meta gives no row for is NULL, and the other numbers are kept. Instagram is still
read post by post. The worker now logs Meta's status, code, subcode and usage headers for a refused
call (no token, no address): the stored reason is only its kind, which was not enough to tell which
limit was reached.

**What the real Page then gave.** All 47 posts were read in six calls. Meta refused reactions and
comments (code 10), gave shares, and gave a reach of 0 for every post, also the shared ones, in a
week when the Page itself reached 5,795. Its documentation does not say why. A Facebook post's reach
of 0 is therefore NULL, and migration 0097 clears the ones already stored. What is known of each post
today is its shares; the Page's weekly totals are not affected.

## Consequences

- An Instagram-first brand gets a report as soon as its account is connected; no website is needed.
- The numbers were read against Meta's documentation (Graph v27.0) on 2026-12-30 and **not yet tried
  on a real account**. The token needs `instagram_basic`, `instagram_manage_insights`,
  `pages_read_engagement` and `read_insights`. Meta gives Page insights only from 100 likes.
- Stories, Facebook Reels and thumbnails are not covered: stories are not in the media list, a Page's
  post list leaves Reels out, and Meta's picture links expire. Posts link to the platform instead.
- Weekly reach is Meta's own total for the week; adding weeks up would count people twice, so nothing
  does.

## Alternatives considered

- **Fold social numbers into the analytics warehouse (ADR 0028).** Its sync, credentials and daily grain
  are built for Search Console, GA4 and ads; the posting token and account already live in `content`.
- **One fixed layout per business model.** The channel a shop's customers use does not follow from how
  it sells.
