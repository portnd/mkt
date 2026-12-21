import { err, ok, type AppError, type Result } from '@agency-os/kernel';
import { deidentifyReviewText } from './deidentify.js';
import type { ActorRef, BrandId, LocationId, SearchTermId } from './ids.js';
import { isCount, validatePeriod } from './performance.js';
import { charLength, cleanLine, invalid } from './validation.js';

/**
 * The search terms that showed a listing on Google in a period (ADR 0074), as Business Profile
 * Manager lists them. Google hides small numbers as "<15": such a term is stored with the ceiling
 * (15) and `isUpperBound`, so nobody reads it as a count. A term is text typed by the public:
 * de-identified before it is stored and untrusted wherever it is shown.
 */

export const MAX_TERM_CHARS = 200;
/** Google lists the top terms; a hundred a period is far more than it shows. */
export const MAX_TERMS_PER_PERIOD = 100;

export interface SearchTerm {
  readonly id: SearchTermId;
  readonly brandId: BrandId;
  readonly locationId: LocationId;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly term: string;
  readonly impressions: number;
  /** True for "<N": the true figure is below `impressions`. */
  readonly isUpperBound: boolean;
  readonly recordedBy: ActorRef;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface SearchTermInput {
  readonly term: string;
  readonly impressions: number;
  readonly isUpperBound?: boolean | undefined;
}

export interface TermFields {
  readonly term: string;
  readonly impressions: number;
  readonly isUpperBound: boolean;
}

export interface TermsFields {
  readonly periodStart: string;
  readonly periodEnd: string;
  /** Distinct terms, lower-cased, in the order given. */
  readonly terms: readonly TermFields[];
  /** Terms that held something personal and were replaced by placeholders. */
  readonly redacted: number;
}

const ENTITY = 'search terms';

/**
 * Checks a batch of terms for one period: the period's dates, 1..100 terms of 1..200 characters
 * with whole-number impressions. Terms are lower-cased and de-identified; the same term twice in
 * a batch is one (the later figure wins, like a correction).
 */
export function validateSearchTerms(
  input: {
    readonly periodStart: string;
    readonly periodEnd: string;
    readonly terms: readonly SearchTermInput[];
  },
  now: Date,
): Result<TermsFields, AppError> {
  const period = validatePeriod(input.periodStart, input.periodEnd, now);
  if (!period.ok) return period;
  if (input.terms.length === 0 || input.terms.length > MAX_TERMS_PER_PERIOD) {
    return err(
      invalid(ENTITY, 'terms', `send 1–${String(MAX_TERMS_PER_PERIOD)} terms for one period`),
    );
  }
  const byTerm = new Map<string, TermFields>();
  let redacted = 0;
  for (const entry of input.terms) {
    const cleaned = cleanLine(entry.term).toLocaleLowerCase('th');
    if (cleaned === '' || charLength(cleaned) > MAX_TERM_CHARS) {
      return err(
        invalid(ENTITY, 'term', `each term must be 1–${String(MAX_TERM_CHARS)} characters`),
      );
    }
    if (!isCount(entry.impressions)) {
      return err(invalid(ENTITY, 'impressions', 'impressions must be a whole number, 0 or more'));
    }
    const safe = deidentifyReviewText(cleaned);
    if (safe.redactedItems > 0) redacted += 1;
    const term = cleanLine(safe.text);
    if (charLength(term) > MAX_TERM_CHARS) {
      return err(
        invalid(ENTITY, 'term', `each term must be 1–${String(MAX_TERM_CHARS)} characters`),
      );
    }
    byTerm.set(term, {
      term,
      impressions: entry.impressions,
      isUpperBound: entry.isUpperBound ?? false,
    });
  }
  return ok({ ...period.value, terms: [...byTerm.values()], redacted });
}
