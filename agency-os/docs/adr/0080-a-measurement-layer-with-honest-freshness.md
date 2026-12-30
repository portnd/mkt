# 0080. A measurement layer with honest freshness

- **Status:** Proposed (founder agreed to the direction on 2026-12-30; each phase below waits for its own order)
- **Date:** 2026-12-30
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ACTION_PLAN §8.6, §8.10, §8.15 (warehouse principle: agents read from the warehouse, workers
  write to it); ADR [0050](0050-local-search-engine-v1.md), [0052](0052-progress-reporting-baseline-weekly-monthly.md),
  [0074](0074-gbp-performance-without-the-api.md) (amended by this ADR: any period length, and the stale rule follows it),
  [0075](0075-post-results-read-from-the-platform.md)

## Context

Every platform gives numbers at its own pace and in its own way. Google Business Profile gives views,
calls and directions per day, two to three days late, and not at all in real time, even through its API
(which is still pending, C5). Search terms come per month only. Instagram, Meta and LINE each have their
own access and delay. Today each source has its own storage and its own screen, and a number's age is
visible only to whoever imported it.

A client reading a report cannot tell whether a figure is live or three weeks old, and the team cannot
tell which change of ours (a post, new opening hours, a new photo) moved it.

Forces:

- **Honesty over polish.** A late number labelled late is a good number; a late number shown as current is a defect.
- **Several ways in, one way out.** An API connector, a downloaded file, a link we serve and a number typed by a person
  must all end up in the same tables, so the screens never change when the source does.
- **Small numbers.** One salon has tens of calls a week; a week is a signal only next to the weeks before it.
- **No added cost** (founder, 2026-12-09), tenant isolation, audit, no personal data in the counts (PDPA work is
  paused, so nothing here may make it harder).

## Decision

### 1. Four layers, one direction

1. **Intake:** connector (API), file import, a link we serve, a typed value. Each intake says which of these it is.
2. **Store:** tenant tables with row-level security, one row per source, metric and period, each stamped with its source,
   its cadence and when it was received. A period that overlaps another of the same metric is refused; the same period
   again corrects the row (as in ADR 0074).
3. **Meaning:** a metric catalogue (profile views, calls, directions, website or LINE clicks, bookings), goals per brand
   (from the research programme) and anomaly rules (a drop or a spike beyond the usual range; data that did not arrive on time).
4. **Use:** the team Console, the client portal, the weekly report and the proposals for the next round (Growth Content Loop).

Agents read the store, never the platforms (§8.15).

### 2. Every figure carries its freshness

A source's cadence is part of its record: `live` (a link we serve), `daily`, `weekly`, `monthly`. The screens show the date
the data runs to and, when the next period is overdue, say so. **Overdue** means one whole period of the same length plus
ten days after the newest period ended, never under 17 days: a month is overdue after 40 days (as before), a week after 17,
a quarter after 100. A period may be 1 to 100 days; the weekly import is a 7-day period.

### 3. What each source can honestly give

| Source                                                  | Freshness            | How in                                                   |
| ------------------------------------------------------- | -------------------- | -------------------------------------------------------- |
| Clicks on the brand's LINE link we serve                | live                 | a short link on our own server that counts and redirects |
| New Google reviews                                      | near live            | GBP notifications (after API access)                     |
| Google profile views, calls, directions, website clicks | daily, 2–3 days late | GBP API; before it, a weekly Insights file               |
| Google search terms                                     | monthly              | the Performance screen, typed in                         |
| Instagram, Meta                                         | daily                | Meta insights (after page access)                        |

Nothing is called real time unless it is.

### 4. Numbers are tied to what we did

Each change we make to a brand's public presence (post, opening hours, photo, offer) is written to a change log with its date.
Reports show a figure beside the changes that came before it and say the link is a correlation, with how many periods it rests on.
No conclusion is drawn from a single week.

### 5. The link we serve counts visits, not people

The short link records the brand, the placement (profile, Instagram bio, post) and the time, aggregated per hour.
It stores no address, cookie, device or user agent. This keeps it clear of personal data.

## Phases (each needs its own order; none adds a paid service)

1. **Now:** weekly Insights import and the period-aware overdue rule (this ADR's first change).
2. **Served LINE link:** a route on the existing server, its counts in the same store (the host name is the founder's call; DNS and the proxy are changed by hand and only when ordered).
3. **Change log and before/after view.**
4. **GBP API connector:** apply for access in parallel; it writes the same tables with `source = gbp_api`.
5. **Goals per brand, anomaly rules and the weekly proposals.**

## Consequences

- Any period length from 1 to 100 days is accepted today; only the overdue rule changes in phase 1.
- A brand imported weekly cannot also be imported monthly for the same days (the overlap rule); search terms are
  stored per month on their own, so they do not clash.
- The overdue threshold now varies with the newest period, so `staleAfterDays` in the API is per call, not a constant.
- A served link adds one public route to maintain and monitor; it is the only real-time source and the only new attack surface.

## Alternatives considered

- **Wait for the API and import nothing:** no numbers for weeks, and the API is still daily, not live.
- **A paid analytics service:** refused by the no-added-cost rule, and it would still not remove Google's delay.
- **Show raw daily figures for one salon:** too small to read; trends over several weeks say more.

## Open items

- Host name for the served link (proposed `go.agency.how.co.th`, same domain, no extra cost).
- The agency's public website and mail domain for the GBP API application.
