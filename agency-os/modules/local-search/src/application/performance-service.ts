import { err, ok, type AppError, type Result } from '@agency-os/kernel';
import { createHash } from 'node:crypto';
import type { LocationId, PerformancePeriodId } from '../domain/ids.js';
import type { Location } from '../domain/location.js';
import { readInsightsReport, type IgnoredFigure } from '../domain/insights-report.js';
import {
  comparePerformance,
  isStale,
  profileViews,
  validatePerformance,
  validatePeriod,
  DEFAULT_STALE_AFTER_DAYS,
  staleAfterDays,
  type PerformanceComparison,
  type PerformanceCounts,
  type PerformanceInput,
  type PerformancePeriod,
  type PerformanceSource,
} from '../domain/performance.js';
import {
  MAX_TERMS_PER_PERIOD,
  validateSearchTerms,
  type SearchTerm,
  type SearchTermInput,
} from '../domain/search-term.js';
import { conflict, invalid } from '../domain/validation.js';
import {
  actorOf,
  audit,
  notFound,
  publish,
  scopeOf,
  withBrand,
  type Command,
  type LocalSearchDependencies,
} from './context.js';
import type { BrandRef, LocalSearchTransaction } from './ports.js';

/** Periods the performance view reads: three years of months across a few listings. */
export const MAX_PERFORMANCE_HISTORY = 104;
export const DEFAULT_PERFORMANCE_HISTORY = 24;
/** Top terms the view returns for each listing's newest period. */
export const TOP_TERMS_PER_LISTING = 20;

export type PeriodOutcome = 'created' | 'corrected' | 'unchanged';

export interface InsightsRowResult {
  /** The row's line in the file (1 = header). */
  readonly row: number;
  readonly storeCode: string;
  /** As the file names it; shown back, never stored. */
  readonly businessName: string;
  /** `no_listing`: no listing of this brand has the store code (reported, not an error). */
  readonly status: PeriodOutcome | 'no_listing';
  readonly locationId?: LocationId;
  readonly periodId?: PerformancePeriodId;
  /** Non-zero figures of columns this engine does not keep (food orders, hotel bookings). */
  readonly ignored: readonly IgnoredFigure[];
}

export interface InsightsImport {
  readonly periodStart: string;
  readonly periodEnd: string;
  /** SHA-256 of the file, kept on every period it created or corrected. */
  readonly fileSha256: string;
  readonly received: number;
  readonly created: number;
  readonly corrected: number;
  readonly unchanged: number;
  readonly unmatched: number;
  readonly rows: readonly InsightsRowResult[];
}

export interface PerformanceRecorded {
  readonly outcome: PeriodOutcome;
  readonly period: PerformancePeriod;
}

export interface TermsRecorded {
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly recorded: number;
  /** Terms that held something personal and were replaced by placeholders. */
  readonly redacted: number;
  readonly terms: readonly SearchTerm[];
}

export interface PerformanceView {
  /** Newest period end first, every listing. */
  readonly periods: readonly PerformancePeriod[];
  /** Per listing: its latest period against the one before. */
  readonly comparisons: readonly PerformanceComparison[];
  /** The top terms of each listing's latest period; untrusted text typed by the public. */
  readonly topTerms: readonly SearchTerm[];
  readonly newestPeriodEnd: string | null;
  readonly lastUpdatedAt: Date | null;
  /** The newest period ended more than `staleAfterDays` days ago: last month's file is missing. */
  readonly stale: boolean;
  readonly staleAfterDays: number;
}

export interface PerformanceService {
  /**
   * Imports the monthly Business Profile Manager Insights file for the period the caller names:
   * one row per listing, matched by store code. A store code with no listing is reported, not an
   * error; the same period again corrects it; a period overlapping a different one of the same
   * listing refuses the whole file (`period_overlap`). Nothing is written when anything is refused.
   */
  importInsights(
    command: Command<{ periodStart: string; periodEnd: string; csv: string }>,
  ): Promise<Result<InsightsImport, AppError>>;
  /** Records a listing's figures for a period by hand (the same rules as the import). */
  recordPerformance(
    command: Command<{ locationId: LocationId; performance: PerformanceInput }>,
  ): Promise<Result<PerformanceRecorded, AppError>>;
  /** Records the search terms of a listing's period; at most 100 distinct terms a period. */
  recordSearchTerms(
    command: Command<{
      locationId: LocationId;
      periodStart: string;
      periodEnd: string;
      terms: readonly SearchTermInput[];
    }>,
  ): Promise<Result<TermsRecorded, AppError>>;
  listPerformance(ref: BrandRef, limit: number): Promise<Result<PerformanceView, AppError>>;
}

const target = (id: string) => ({ type: 'local_search_location', id });

const sameCounts = (a: PerformanceCounts, b: PerformanceCounts): boolean =>
  (Object.keys(a) as (keyof PerformanceCounts)[]).every((key) => a[key] === b[key]);

export function createPerformanceService(deps: LocalSearchDependencies): PerformanceService {
  /**
   * Writes one listing's period inside the transaction: a new row, a correction of the same
   * dates, or nothing when the figures are already there. `existing` are the listing's periods
   * sharing days with this one (already checked: only the same dates may be among them).
   */
  async function writePeriod(
    tx: LocalSearchTransaction,
    command: Command,
    location: Location,
    existing: PerformancePeriod | undefined,
    fields: {
      readonly periodStart: string;
      readonly periodEnd: string;
      readonly counts: PerformanceCounts;
      readonly source: PerformanceSource;
    },
    fileSha256: string | null,
  ): Promise<Result<PerformanceRecorded, AppError>> {
    const now = deps.clock.now();
    const recordedBy = actorOf(command);
    let outcome: PeriodOutcome;
    let period: PerformancePeriod;
    if (existing === undefined) {
      const inserted = await tx.store.insertPeriod({
        id: deps.ids.next<'PerformancePeriodId'>(),
        brandId: command.brandId,
        locationId: location.id,
        periodStart: fields.periodStart,
        periodEnd: fields.periodEnd,
        counts: fields.counts,
        source: fields.source,
        fileSha256,
        recordedBy,
      });
      if (!inserted.ok) return inserted;
      outcome = 'created';
      period = inserted.value;
    } else if (
      sameCounts(existing.counts, fields.counts) &&
      existing.source === fields.source &&
      existing.fileSha256 === fileSha256
    ) {
      return ok({ outcome: 'unchanged', period: existing });
    } else {
      outcome = 'corrected';
      period = await tx.store.updatePeriod(existing.id, {
        counts: fields.counts,
        source: fields.source,
        fileSha256,
        recordedBy,
      });
    }
    // Numbers and dates only: nothing free-typed goes to the audit log or the outbox.
    await audit(
      tx.effects,
      recordedBy,
      now,
      outcome === 'created'
        ? 'local_search.performance_recorded'
        : 'local_search.performance_corrected',
      target(location.id),
      {
        periodId: period.id,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        source: period.source,
        profileViews: profileViews(period.counts),
        calls: period.counts.calls,
        directions: period.counts.directions,
        websiteClicks: period.counts.websiteClicks,
        ...(existing !== undefined && { previousProfileViews: profileViews(existing.counts) }),
      },
    );
    await publish(tx.effects, now, {
      aggregateType: 'local_search_location',
      aggregateId: location.id,
      eventType: 'local_search.performance_recorded',
      payload: {
        periodId: period.id,
        brandId: command.brandId,
        locationId: location.id,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        corrected: outcome === 'corrected',
      },
    });
    return ok({ outcome, period });
  }

  /** The period with exactly these dates, or a refusal when a different one shares a day. */
  function sameDatesOrConflict(
    overlapping: readonly PerformancePeriod[],
    locationId: LocationId,
    periodStart: string,
    periodEnd: string,
  ): Result<PerformancePeriod | undefined, AppError> {
    const ofLocation = overlapping.filter((period) => period.locationId === locationId);
    const other = ofLocation.find(
      (period) => period.periodStart !== periodStart || period.periodEnd !== periodEnd,
    );
    if (other !== undefined) {
      return err(
        conflict(
          'A different period of this listing already covers some of these days: import the same dates again to correct it',
          {
            reason: 'period_overlap',
            existingPeriodStart: other.periodStart,
            existingPeriodEnd: other.periodEnd,
          },
        ),
      );
    }
    return ok(ofLocation[0]);
  }

  return {
    async importInsights(command) {
      const now = deps.clock.now();
      const period = validatePeriod(command.periodStart, command.periodEnd, now);
      if (!period.ok) return period;
      const report = readInsightsReport(command.csv);
      if (!report.ok) return report;
      const fileSha256 = createHash('sha256').update(command.csv, 'utf8').digest('hex');
      return withBrand(deps, command, () =>
        deps.uow.run(scopeOf(command), async (tx) => {
          const locations = await tx.store.lockLocationsByStoreCode(
            command.brandId,
            report.value.map((row) => row.storeCode),
          );
          const byCode = new Map(
            locations.flatMap((location) =>
              location.storeCode === null ? [] : [[location.storeCode, location] as const],
            ),
          );
          const overlapping =
            locations.length === 0
              ? []
              : await tx.store.periodsOverlapping(
                  command.brandId,
                  locations.map((location) => location.id),
                  period.value.periodStart,
                  period.value.periodEnd,
                );
          // Decide everything before writing anything: a refusal must leave no partial import.
          const plan: {
            readonly row: (typeof report.value)[number];
            readonly location: Location;
            readonly existing: PerformancePeriod | undefined;
          }[] = [];
          for (const row of report.value) {
            const location = byCode.get(row.storeCode);
            if (location === undefined) continue;
            const existing = sameDatesOrConflict(
              overlapping,
              location.id,
              period.value.periodStart,
              period.value.periodEnd,
            );
            if (!existing.ok) return existing;
            plan.push({ row, location, existing: existing.value });
          }

          const results = new Map<number, InsightsRowResult>();
          for (const { row, location, existing } of plan) {
            const written = await writePeriod(
              tx,
              command,
              location,
              existing,
              { ...period.value, counts: row.counts, source: 'csv' },
              fileSha256,
            );
            /* v8 ignore next -- overlaps were refused above; the exclusion is the backstop. */
            if (!written.ok) throw written.error;
            results.set(row.row, {
              row: row.row,
              storeCode: row.storeCode,
              businessName: row.businessName,
              status: written.value.outcome,
              locationId: location.id,
              periodId: written.value.period.id,
              ignored: row.ignored,
            });
          }
          const rows = report.value.map(
            (row): InsightsRowResult =>
              results.get(row.row) ?? {
                row: row.row,
                storeCode: row.storeCode,
                businessName: row.businessName,
                status: 'no_listing',
                ignored: row.ignored,
              },
          );
          const count = (status: InsightsRowResult['status']) =>
            rows.filter((row) => row.status === status).length;
          const summary: InsightsImport = {
            ...period.value,
            fileSha256,
            received: rows.length,
            created: count('created'),
            corrected: count('corrected'),
            unchanged: count('unchanged'),
            unmatched: count('no_listing'),
            rows,
          };
          await audit(
            tx.effects,
            actorOf(command),
            now,
            'local_search.insights_imported',
            { type: 'brand', id: command.brandId },
            {
              periodStart: summary.periodStart,
              periodEnd: summary.periodEnd,
              fileSha256,
              received: summary.received,
              created: summary.created,
              corrected: summary.corrected,
              unchanged: summary.unchanged,
              unmatched: summary.unmatched,
            },
          );
          return ok(summary);
        }),
      );
    },

    async recordPerformance(command) {
      const fields = validatePerformance(command.performance, deps.clock.now());
      if (!fields.ok) return fields;
      return deps.uow.run(scopeOf(command), async (tx) => {
        const location = await tx.store.findLocation(command.brandId, command.locationId, 'update');
        if (location === undefined) return err(notFound('Location'));
        const overlapping = await tx.store.periodsOverlapping(
          command.brandId,
          [location.id],
          fields.value.periodStart,
          fields.value.periodEnd,
        );
        const existing = sameDatesOrConflict(
          overlapping,
          location.id,
          fields.value.periodStart,
          fields.value.periodEnd,
        );
        if (!existing.ok) return existing;
        return writePeriod(tx, command, location, existing.value, fields.value, null);
      });
    },

    async recordSearchTerms(command) {
      const now = deps.clock.now();
      const fields = validateSearchTerms(command, now);
      if (!fields.ok) return fields;
      return deps.uow.run(scopeOf(command), async (tx) => {
        const location = await tx.store.findLocation(command.brandId, command.locationId, 'update');
        if (location === undefined) return err(notFound('Location'));
        const stored = await tx.store.listTerms(
          command.brandId,
          location.id,
          fields.value.periodStart,
          fields.value.periodEnd,
        );
        const known = new Set(stored.map((term) => term.term));
        const added = fields.value.terms.filter((term) => !known.has(term.term)).length;
        if (stored.length + added > MAX_TERMS_PER_PERIOD) {
          return err(
            invalid(
              'search terms',
              'terms',
              `a period holds at most ${String(MAX_TERMS_PER_PERIOD)} terms; ${String(stored.length)} are recorded`,
            ),
          );
        }
        const recordedBy = actorOf(command);
        const written = await tx.store.upsertTerms(
          fields.value.terms.map((term) => ({
            id: deps.ids.next<'SearchTermId'>(),
            brandId: command.brandId,
            locationId: location.id,
            periodStart: fields.value.periodStart,
            periodEnd: fields.value.periodEnd,
            term: term.term,
            impressions: term.impressions,
            isUpperBound: term.isUpperBound,
            recordedBy,
          })),
        );
        if (!written.ok) return written;
        // Counts only: the terms are text typed by the public and stay out of the audit log.
        await audit(
          tx.effects,
          recordedBy,
          now,
          'local_search.search_terms_recorded',
          target(location.id),
          {
            periodStart: fields.value.periodStart,
            periodEnd: fields.value.periodEnd,
            recorded: written.value.length,
            added,
            redacted: fields.value.redacted,
          },
        );
        return ok({
          periodStart: fields.value.periodStart,
          periodEnd: fields.value.periodEnd,
          recorded: written.value.length,
          redacted: fields.value.redacted,
          terms: written.value,
        });
      });
    },

    listPerformance: (ref, limit) =>
      withBrand(deps, ref, () =>
        deps.uow.run({ tenantId: ref.tenantId }, async (tx) => {
          const periods = await tx.store.listPeriods(
            ref.brandId,
            Math.min(Math.max(limit, 1), MAX_PERFORMANCE_HISTORY),
          );
          const topTerms =
            periods.length === 0
              ? []
              : await tx.store.topTermsOfLatestPeriods(ref.brandId, TOP_TERMS_PER_LISTING);
          const newest = periods[0];
          const lastUpdatedAt = periods.reduce<Date | null>(
            (latest, period) =>
              latest === null || period.updatedAt > latest ? period.updatedAt : latest,
            null,
          );
          return ok({
            periods,
            comparisons: comparePerformance(periods),
            topTerms,
            newestPeriodEnd: newest?.periodEnd ?? null,
            lastUpdatedAt,
            stale: newest !== undefined && isStale(newest, deps.clock.now()),
            staleAfterDays:
              newest === undefined ? DEFAULT_STALE_AFTER_DAYS : staleAfterDays(newest),
          });
        }),
      ),
  };
}
