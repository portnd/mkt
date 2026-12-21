import { AppError, err, ok, type Id, type Result, type TenantId } from '@agency-os/kernel';
import { citedUrl, cleanLine, type Actor, type BrandId } from './trend-signal.js';

export type InspirationLinkId = Id<'InspirationLinkId'>;

/** Where a link points, by its host; every other site is `web`. */
export const INSPIRATION_PLATFORMS = [
  'instagram',
  'tiktok',
  'facebook',
  'youtube',
  'pinterest',
  'lemon8',
  'web',
] as const;
export type InspirationPlatform = (typeof INSPIRATION_PLATFORMS)[number];

/**
 * `new` waits for Claude to read it, `learned` has what Claude took from it, `unreadable` could not
 * be opened without signing in (or is gone), `dismissed` was put aside by a person.
 */
export const INSPIRATION_STATUSES = ['new', 'learned', 'unreadable', 'dismissed'] as const;
export type InspirationStatus = (typeof INSPIRATION_STATUSES)[number];

/** Where a link came from: the console page, a chat through MCP, or a send-only key (ADR 0076). */
export const INSPIRATION_SOURCES = ['page', 'chat', 'inbox'] as const;
export type InspirationSource = (typeof INSPIRATION_SOURCES)[number];

export const MAX_NOTE_CHARS = 500;
export const MAX_LEARNED_SUMMARY_CHARS = 1_000;
export const MAX_LEARNED_TAKEAWAY_CHARS = 500;
/** Links taken from one paste; the rest are left out and said so. */
export const MAX_LINKS_PER_ADD = 30;
/** Links one brand may have waiting: a board nobody reads is not a board. */
export const MAX_WAITING_LINKS = 200;

export interface InspirationLink {
  readonly id: InspirationLinkId;
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly url: string;
  readonly urlKey: string;
  readonly host: string;
  readonly platform: InspirationPlatform;
  readonly note: string | null;
  readonly status: InspirationStatus;
  readonly learnedSummary: string | null;
  readonly learnedTakeaway: string | null;
  readonly learnedAt: Date | null;
  readonly learnedBy: Actor | null;
  readonly addedVia: InspirationSource;
  readonly addedBy: Actor;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** A link as it is stored: the address, its key and where it points. */
export interface NormalizedLink {
  readonly url: string;
  readonly urlKey: string;
  readonly host: string;
  readonly platform: InspirationPlatform;
}

function invalid(field: string, message: string): AppError {
  return new AppError('VALIDATION_FAILED', `Invalid inspiration link: ${message}`, {
    details: { field },
  });
}

const charLength = (value: string): number => Array.from(value).length;

/** Parameters that only say where a click came from; they never change what the page is. */
const TRACKING = /^(utm_.*|igsh|igshid|fbclid|gclid|si|feature|ref|ref_src|share_id|_r|_t)$/i;

const PLATFORM_HOSTS: readonly (readonly [InspirationPlatform, RegExp])[] = [
  ['instagram', /(^|\.)instagram\.com$/],
  ['tiktok', /(^|\.)tiktok\.com$/],
  ['facebook', /(^|\.)(facebook\.com|fb\.watch|fb\.com)$/],
  ['youtube', /(^|\.)(youtube\.com|youtu\.be)$/],
  ['pinterest', /(^|\.)(pinterest\.[a-z.]+|pin\.it)$/],
  ['lemon8', /(^|\.)lemon8-app\.com$/],
];

export const platformOf = (host: string): InspirationPlatform =>
  PLATFORM_HOSTS.find(([, pattern]) => pattern.test(host))?.[0] ?? 'web';

/**
 * A pasted address as the board stores it: an https page without credentials or fragment. The key
 * ignores the host's case, `www.`/`m.`, a trailing slash and tracking parameters, so the same post
 * shared twice is one link. Instagram posts are identified by their path alone.
 */
export function normalizeLink(raw: string): Result<NormalizedLink, AppError> {
  const url = citedUrl(raw);
  if (url === undefined) return err(invalid('url', 'paste a public https address'));
  const parsed = new URL(url);
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || /^[0-9.]+$/.test(host) || host.includes(':')) {
    return err(invalid('url', 'paste a public https address'));
  }
  const platform = platformOf(host);
  const bare = host.replace(/^(www|m|mobile)\./, '');
  const trimmed = parsed.pathname.replace(/\/+$/, '');
  const path = trimmed === '' ? '/' : trimmed;
  const kept = [...parsed.searchParams.entries()]
    .filter(([name]) => !TRACKING.test(name))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}=${value}`);
  const query = platform === 'instagram' || kept.length === 0 ? '' : `?${kept.join('&')}`;
  return ok({ url, urlKey: `${bare}${path}${query}`.toLowerCase(), host, platform });
}

const URL_IN_TEXT = /https:\/\/[^\s<>"'`]+/giu;
/** Punctuation a sentence puts after an address. */
const TRAILING = /[)\].,;:!?…”’»]+$/u;

/**
 * The https addresses in a pasted text, in order, each once. A paste can be a list, or a summary a
 * chat bot wrote around its links. Text that is not an address is ignored here and never stored.
 */
export function extractLinks(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const url = match[0].replace(TRAILING, '');
    if (url.length > 8) found.add(url);
  }
  return [...found];
}

/** The note as one line of at most {@link MAX_NOTE_CHARS} characters; null when there is none. */
export function validateNote(value: string | undefined): Result<string | null, AppError> {
  const note = cleanLine(value ?? '');
  if (note === '') return ok(null);
  if (charLength(note) > MAX_NOTE_CHARS) {
    return err(invalid('note', `the note is at most ${String(MAX_NOTE_CHARS)} characters`));
  }
  return ok(note);
}

export interface Learning {
  readonly summary: string;
  readonly takeaway: string;
}

/** What Claude took from a link: what it is, and how the brand can use it; both required. */
export function validateLearning(input: {
  readonly summary: string;
  readonly takeaway: string;
}): Result<Learning, AppError> {
  const summary = cleanLine(input.summary);
  if (summary === '' || charLength(summary) > MAX_LEARNED_SUMMARY_CHARS) {
    return err(
      invalid('summary', `the summary is 1–${String(MAX_LEARNED_SUMMARY_CHARS)} characters`),
    );
  }
  const takeaway = cleanLine(input.takeaway);
  if (takeaway === '' || charLength(takeaway) > MAX_LEARNED_TAKEAWAY_CHARS) {
    return err(
      invalid('takeaway', `the takeaway is 1–${String(MAX_LEARNED_TAKEAWAY_CHARS)} characters`),
    );
  }
  return ok({ summary, takeaway });
}

/** What a person or Claude may do to a link in each status. */
const NEXT: Readonly<Record<InspirationStatus, readonly InspirationStatus[]>> = {
  new: ['learned', 'unreadable', 'dismissed'],
  learned: ['dismissed'],
  unreadable: ['new', 'learned', 'dismissed'],
  dismissed: ['new'],
};

export const canMoveLink = (from: InspirationStatus, to: InspirationStatus): boolean =>
  NEXT[from].includes(to);
