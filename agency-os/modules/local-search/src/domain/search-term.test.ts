import type { AppError, Result } from '@agency-os/kernel';
import { describe, expect, it } from 'vitest';
import { MAX_TERM_CHARS, MAX_TERMS_PER_PERIOD, validateSearchTerms } from './search-term.js';

const NOW = new Date('2026-12-04T03:00:00.000Z');
const PERIOD = { periodStart: '2026-11-01', periodEnd: '2026-11-30' };
const messageOf = (result: Result<unknown, AppError>) =>
  result.ok ? undefined : result.error.message;

describe('validateSearchTerms', () => {
  it('lower-cases, cleans and de-duplicates terms; the later figure wins', () => {
    const checked = validateSearchTerms(
      {
        ...PERIOD,
        terms: [
          { term: '  Nail   Salon  ', impressions: 40 },
          { term: 'nail salon', impressions: 50, isUpperBound: false },
          { term: 'ทำเล็บ ลำปาง', impressions: 15, isUpperBound: true },
        ],
      },
      NOW,
    );
    expect(checked).toEqual({
      ok: true,
      value: {
        ...PERIOD,
        terms: [
          { term: 'nail salon', impressions: 50, isUpperBound: false },
          { term: 'ทำเล็บ ลำปาง', impressions: 15, isUpperBound: true },
        ],
        redacted: 0,
      },
    });
  });

  it('replaces personal data in a term and counts it', () => {
    const checked = validateSearchTerms(
      {
        ...PERIOD,
        terms: [
          { term: 'โทร 081-234-5678 ร้านเล็บ', impressions: 3 },
          { term: 'somchai@example.com', impressions: 1 },
          { term: 'ร้านเล็บ', impressions: 9 },
        ],
      },
      NOW,
    );
    expect(checked.ok && checked.value.redacted).toBe(2);
    const text = JSON.stringify(checked.ok ? checked.value.terms : []);
    expect(text).not.toContain('081');
    expect(text).not.toContain('example.com');
  });

  it('refuses bad periods, empty and oversize batches, bad terms and bad figures', () => {
    const term = { term: 'a', impressions: 1 };
    expect(
      messageOf(validateSearchTerms({ ...PERIOD, periodEnd: '2026-12-31', terms: [term] }, NOW)),
    ).toContain('future');
    expect(messageOf(validateSearchTerms({ ...PERIOD, terms: [] }, NOW))).toContain('1–100');
    const tooMany = Array.from({ length: MAX_TERMS_PER_PERIOD + 1 }, (_, i) => ({
      term: `t${String(i)}`,
      impressions: 1,
    }));
    expect(messageOf(validateSearchTerms({ ...PERIOD, terms: tooMany }, NOW))).toContain('1–100');
    expect(
      validateSearchTerms({ ...PERIOD, terms: tooMany.slice(0, MAX_TERMS_PER_PERIOD) }, NOW).ok,
    ).toBe(true);
    expect(
      messageOf(validateSearchTerms({ ...PERIOD, terms: [{ term: '  ', impressions: 1 }] }, NOW)),
    ).toContain('term');
    expect(
      messageOf(
        validateSearchTerms(
          { ...PERIOD, terms: [{ term: 'x'.repeat(MAX_TERM_CHARS + 1), impressions: 1 }] },
          NOW,
        ),
      ),
    ).toContain('1–200');
    expect(
      validateSearchTerms(
        { ...PERIOD, terms: [{ term: 'x'.repeat(MAX_TERM_CHARS), impressions: 1 }] },
        NOW,
      ).ok,
    ).toBe(true);
    expect(
      messageOf(validateSearchTerms({ ...PERIOD, terms: [{ term: 'a', impressions: -1 }] }, NOW)),
    ).toContain('impressions');
    expect(
      messageOf(validateSearchTerms({ ...PERIOD, terms: [{ term: 'a', impressions: 1.5 }] }, NOW)),
    ).toContain('impressions');
  });
});
