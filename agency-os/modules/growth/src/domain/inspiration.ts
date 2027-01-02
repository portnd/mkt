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

/** `/<account>/p/<code>`: the account in front of a post's or a reel's address. */
const ACCOUNT_IN_PATH = /^\/[A-Za-z0-9._]{1,30}\/(?=(?:p|reel|reels|tv)\/[^/]+$)/;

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
  // An Instagram post has two addresses, one of them with the account's name in front.
  const key = platform === 'instagram' ? path.replace(ACCOUNT_IN_PATH, '/') : path;
  return ok({ url, urlKey: `${bare}${key}${query}`.toLowerCase(), host, platform });
}

/**
 * Platforms whose pages Claude never opens by itself: Meta's terms and robots.txt forbid automated
 * collection without its written permission (read 2026-12-22, ADR 0078). Claude sees an Instagram
 * post through Meta's own API instead (ADR 0084), and learns from the words that came with a link
 * it cannot see; one without words cannot be learned from.
 */
export const WORDS_ONLY_PLATFORMS: readonly InspirationPlatform[] = ['instagram', 'facebook'];

/** Whether Claude may open the page, rather than learn from the words given with the link. */
export const mayOpen = (platform: string): boolean =>
  !WORDS_ONLY_PLATFORMS.some((closed) => closed === platform);

const ACCOUNT_NAME = /^[a-z0-9._]{1,30}$/;
const POST_PATH = /^\/(?:[A-Za-z0-9._]{1,30}\/)?((?:p|reel|reels|tv)\/[A-Za-z0-9_-]+)\/?$/;

/**
 * The same Instagram post's address with its account in front, as Instagram itself writes it, so
 * the post can be found through Meta's API. Any other address, and a name that is no account name,
 * leaves the address as it is.
 */
export function withInstagramAccount(url: string, account: string | undefined): string {
  const name = (account ?? '').trim().replace(/^@/, '').toLowerCase();
  if (!ACCOUNT_NAME.test(name) || !URL.canParse(url)) return url;
  const { hostname, pathname } = new URL(url);
  const post = POST_PATH.exec(pathname)?.[1];
  return platformOf(hostname) !== 'instagram' || post === undefined
    ? url
    : `https://www.instagram.com/${name}/${post}/`;
}

const URL_IN_TEXT = /https:\/\/[^\s<>"'`]+/giu;
/** Punctuation a sentence puts after an address. */
const TRAILING = /[)\].,;:!?…”’»]+$/u;

/** An address found in a paste, and what the paste says about it. */
export interface PastedLink {
  readonly url: string;
  /** The words around it, tidied, at most {@link MAX_NOTE_CHARS}; undefined when there are none. */
  readonly words: string | undefined;
}

const urlsIn = (text: string): string[] =>
  [...text.matchAll(URL_IN_TEXT)]
    .map((match) => match[0].replace(TRAILING, ''))
    .filter((url) => url.length > 'https://'.length);

/** What starts a line of a list: a dash, a bullet or a number. */
const LIST_MARK = /^\s*(?:[-–—•·]|\d{1,3}[.)])\s*/u;

/** What is left of a line without its addresses, list marks, Markdown and account names. */
function wordsOf(line: string): string {
  const bare = cleanLine(
    line
      .replace(LIST_MARK, '')
      .replace(URL_IN_TEXT, ' ')
      // An account name points at a person or a shop, never at what the post looks like.
      .replace(/@[\w.]+/gu, ' ')
      .replace(/[*_`#>|[\]()<]/gu, ' '),
  );
  return bare
    .replace(LIST_MARK, '')
    .replace(/^(?:ลิงก์|ลิงค์|links?|url)\s*:?\s*/iu, '')
    .replace(/^[\s\-–—:·,.]+|[\s\-–—:·,]+$/gu, '');
}

/** The one account named with a link, which says where an Instagram post is found. */
function accountIn(lines: readonly string[]): string | undefined {
  const text = lines.join('\n').replace(URL_IN_TEXT, ' ');
  const names = new Set([...text.matchAll(/(?<![\w.@])@([\w.]{1,30})/gu)].map(([, name]) => name));
  const [only] = names;
  return names.size === 1 ? only?.replace(/\.+$/, '') : undefined;
}

const joined = (parts: readonly string[]): string | undefined => {
  const words = parts
    .map(wordsOf)
    .filter((part) => charLength(part) > 1)
    .join(' ');
  return words === '' ? undefined : Array.from(words).slice(0, MAX_NOTE_CHARS).join('').trim();
};

/**
 * The https addresses in a pasted text, in order, each once, with what the paste says about each.
 * A paste can be a bare list, or a summary a chat bot wrote: a paragraph with one address is about
 * that address; in a paragraph with several, an address owns its own line and the lines under it.
 * The words matter most for posts Claude cannot see; an account named with an Instagram post goes
 * into its address, where it says whose post it is.
 */
export function extractLinks(text: string): PastedLink[] {
  const found = new Map<string, string | undefined>();
  const keep = (address: string, lines: readonly string[]) => {
    const url = withInstagramAccount(address, accountIn(lines));
    found.set(url, found.get(url) ?? joined(lines));
  };
  for (const paragraph of text.split(/\n[^\S\n]*\n/u)) {
    const lines = paragraph.split('\n');
    const urls = new Set(urlsIn(paragraph));
    if (urls.size === 1) {
      for (const url of urls) keep(url, lines);
      continue;
    }
    let owners: string[] = [];
    let about: string[] = [];
    const settle = () => {
      for (const url of owners) keep(url, about);
    };
    for (const line of lines) {
      const here = urlsIn(line);
      if (here.length > 0) {
        settle();
        owners = here;
        about = [];
      }
      about.push(line);
    }
    settle();
  }
  return [...found].map(([url, words]) => ({ url, words }));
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
  // Learned again when Claude knows more about it, such as having seen the post itself.
  learned: ['learned', 'dismissed'],
  unreadable: ['new', 'learned', 'dismissed'],
  dismissed: ['new'],
};

export const canMoveLink = (from: InspirationStatus, to: InspirationStatus): boolean =>
  NEXT[from].includes(to);
