/**
 * How deep Claude looks before it says something about a trend, a season or a style, and how it keeps
 * an idea from repeating a piece (ADR 0084, amendment of 2027-01-03). One wording for every brief that
 * researches or proposes.
 */

/** The fewest pages to open and read for one topic, and how many of them are Thai. */
export const MIN_PAGES_READ = 5;
export const MIN_THAI_PAGES = 2;
/** Enough for one topic: more pages repeat each other and hold the order. */
export const MAX_PAGES_READ = 12;

export const READ_IN_FULL = `Research means reading, not searching: a search result or its snippet only tells you which page to open and is never a source. For each topic open and read at least ${String(MIN_PAGES_READ)} pages from different publishers, from the first line to the last, at most ${String(MAX_PAGES_READ)}, at least ${String(MIN_THAI_PAGES)} of them Thai. Only pages that may be read automatically; where a site says no or wants a sign-in, take another. Prefer whoever did the work or holds the numbers over a page that repeats them, and look for what speaks against your first impression too. Count a page you could read only in part as read in part. Keep apart what several sources say, what one source says and what is your own judgement, and say which is which. When fewer good pages exist, say how many you read; never fill up with snippets.`;

export const CHECK_REPEATS = `Before you propose anything to make, call list_content (limit 100) and once more with status archived: what is made, being made, with the client or turned down. Compare the point a piece makes, not only its title, and open the nearest ones with get_content_item. An idea that makes the same point is a repeat, also under another name: change its point, or propose it as an addition to that piece. Name the nearest piece and what is different.`;
