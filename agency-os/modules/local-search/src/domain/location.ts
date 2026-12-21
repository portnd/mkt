import { err, ok, type AppError, type Result } from '@agency-os/kernel';
import type { ActorRef, BrandId, LocationId } from './ids.js';
import {
  invalid,
  labelList,
  oneOf,
  optionalHttpsUrl,
  optionalLine,
  requiredText,
} from './validation.js';

/**
 * A brand's Google Business Profile listing (ADR 0050): public business information recorded by
 * hand from the profile until GBP API access (C5). `verified` and `managerAccess` are what Google
 * shows in the profile manager; onboarding readiness reads them.
 */

export const MAX_LOCATION_NAME_CHARS = 200;
export const MAX_ADDRESS_CHARS = 500;
export const MAX_CATEGORIES = 10;
export const MAX_CATEGORY_CHARS = 100;
export const MAX_HOURS_ENTRIES = 14;
export const MAX_STORE_CODE_CHARS = 40;
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Day = (typeof DAYS)[number];

export interface OpeningHours {
  readonly day: Day;
  /** `HH:MM`, 24-hour, Bangkok time. */
  readonly opens: string;
  /** `HH:MM`, after `opens`; `24:00` closes at midnight. */
  readonly closes: string;
}

export interface Location {
  readonly id: LocationId;
  readonly brandId: BrandId;
  readonly placeId: string | null;
  /**
   * Google's store code (digits): how a row of the monthly Insights file finds this listing.
   */
  readonly storeCode: string | null;
  readonly mapsUrl: string | null;
  /** The listing's "ask for reviews" link (g.page/r/…/review). */
  readonly reviewUrl: string | null;
  readonly name: string;
  readonly address: string | null;
  readonly categories: readonly string[];
  readonly hours: readonly OpeningHours[];
  readonly verified: boolean;
  readonly managerAccess: boolean;
  readonly createdBy: ActorRef;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface LocationInput {
  readonly placeId?: string | null | undefined;
  readonly storeCode?: string | null | undefined;
  readonly mapsUrl?: string | null | undefined;
  readonly reviewUrl?: string | null | undefined;
  readonly name: string;
  readonly address?: string | null | undefined;
  readonly categories?: readonly string[] | undefined;
  readonly hours?:
    | readonly { readonly day: string; readonly opens: string; readonly closes: string }[]
    | undefined;
  readonly verified?: boolean | undefined;
  readonly managerAccess?: boolean | undefined;
}

export type LocationFields = Pick<
  Location,
  | 'placeId'
  | 'storeCode'
  | 'mapsUrl'
  | 'reviewUrl'
  | 'name'
  | 'address'
  | 'categories'
  | 'hours'
  | 'verified'
  | 'managerAccess'
>;

const ENTITY = 'location';
const PLACE_ID_CHAR = (char: string): boolean =>
  (char >= 'a' && char <= 'z') ||
  (char >= 'A' && char <= 'Z') ||
  (char >= '0' && char <= '9') ||
  char === '_' ||
  char === '-';

/** Google place ids ("ChIJ…"): 10–200 letters, digits, `_` or `-`. */
export function isPlaceId(value: string): boolean {
  return value.length >= 10 && value.length <= 200 && Array.from(value).every(PLACE_ID_CHAR);
}

/** A Google store code: digits only, 1..40 of them (kept and matched as text). */
export function isStoreCode(value: string): boolean {
  return (
    value.length >= 1 &&
    value.length <= MAX_STORE_CODE_CHARS &&
    Array.from(value).every((char) => char >= '0' && char <= '9')
  );
}

/** Minutes after midnight of `HH:MM` (00:00–24:00), or undefined. */
export function minutesOf(value: string): number | undefined {
  if (value.length !== 5 || value[2] !== ':') return undefined;
  const hours = Number(value.slice(0, 2));
  const minutes = Number(value.slice(3));
  const digits = Array.from(value.slice(0, 2) + value.slice(3)).every((c) => c >= '0' && c <= '9');
  if (!digits || hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return undefined;
  return hours * 60 + minutes;
}

function validateHours(
  hours: NonNullable<LocationInput['hours']>,
): Result<readonly OpeningHours[], AppError> {
  if (hours.length > MAX_HOURS_ENTRIES) {
    return err(invalid(ENTITY, 'hours', `at most ${String(MAX_HOURS_ENTRIES)} opening periods`));
  }
  const out: OpeningHours[] = [];
  for (const entry of hours) {
    if (!oneOf(DAYS, entry.day)) {
      return err(invalid(ENTITY, 'hours.day', `day must be one of ${DAYS.join(', ')}`));
    }
    const opens = minutesOf(entry.opens);
    const closes = minutesOf(entry.closes);
    if (opens === undefined || closes === undefined || closes <= opens) {
      return err(invalid(ENTITY, 'hours', 'each period is HH:MM to a later HH:MM'));
    }
    const overlaps = out.some((other) => {
      if (other.day !== entry.day) return false;
      // Both parse: they were checked when added.
      const start = minutesOf(other.opens) ?? 0;
      const end = minutesOf(other.closes) ?? 0;
      return opens < end && start < closes;
    });
    if (overlaps) return err(invalid(ENTITY, 'hours', 'periods on the same day overlap'));
    out.push({ day: entry.day, opens: entry.opens, closes: entry.closes });
  }
  return ok(out);
}

/**
 * Checks a listing: a name, a place id or a Maps link (or both) to find it on Google, https links
 * only, at most 10 categories (the first is the primary one) and non-overlapping opening hours.
 */
export function validateLocation(input: LocationInput): Result<LocationFields, AppError> {
  const name = requiredText(ENTITY, 'name', input.name, MAX_LOCATION_NAME_CHARS);
  if (!name.ok) return name;
  const placeId = input.placeId?.trim() ?? '';
  if (placeId !== '' && !isPlaceId(placeId)) {
    return err(invalid(ENTITY, 'placeId', 'placeId must be a Google place id'));
  }
  const storeCode = input.storeCode?.trim() ?? '';
  if (storeCode !== '' && !isStoreCode(storeCode)) {
    return err(
      invalid(
        ENTITY,
        'storeCode',
        `storeCode must be digits only, at most ${String(MAX_STORE_CODE_CHARS)}`,
      ),
    );
  }
  const mapsUrl = optionalHttpsUrl(ENTITY, 'mapsUrl', input.mapsUrl);
  if (!mapsUrl.ok) return mapsUrl;
  if (placeId === '' && mapsUrl.value === null) {
    return err(invalid(ENTITY, 'placeId', 'a listing needs a place id or a Google Maps link'));
  }
  const reviewUrl = optionalHttpsUrl(ENTITY, 'reviewUrl', input.reviewUrl);
  if (!reviewUrl.ok) return reviewUrl;
  const address = optionalLine(ENTITY, 'address', input.address, MAX_ADDRESS_CHARS);
  if (!address.ok) return address;
  const categories = labelList(ENTITY, 'categories', input.categories ?? [], {
    maxItems: MAX_CATEGORIES,
    maxChars: MAX_CATEGORY_CHARS,
  });
  if (!categories.ok) return categories;
  const hours = validateHours(input.hours ?? []);
  if (!hours.ok) return hours;
  return ok({
    placeId: placeId === '' ? null : placeId,
    storeCode: storeCode === '' ? null : storeCode,
    mapsUrl: mapsUrl.value,
    reviewUrl: reviewUrl.value,
    name: name.value,
    address: address.value,
    categories: categories.value,
    hours: hours.value,
    verified: input.verified ?? false,
    managerAccess: input.managerAccess ?? false,
  });
}
