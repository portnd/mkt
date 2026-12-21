/** GBP performance without the API (ADR 0074) against PostgreSQL 17: import, correction, overlap, terms. */
import { withAccessScope, type Database } from '@agency-os/db';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LocationId } from '../src/domain/ids.js';
import {
  admin,
  appDatabase,
  auditRows,
  harness,
  ids,
  newWorld,
  outboxRows,
  type Harness,
  type World,
} from './support.js';

let db: Database;
let h: Harness;

beforeAll(() => {
  db = appDatabase('local-search-performance-tests');
  h = harness(db);
});

afterAll(async () => {
  await db.destroy();
});

const ref = (world: World) => ({ tenantId: world.tenantId, brandId: world.brandId });
const cmd = (world: World) => ({ ...ref(world), userId: world.userId });

function value<T>(result: { ok: true; value: T } | { ok: false; error: Error }): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const HEADER =
  'Store code,Business name,Address,Labels,"Google Search - Mobile","Google Search - Desktop","Google Maps - Mobile","Google Maps - Desktop",Calls,Messages,Bookings,Directions,Website clicks,Food orders,Food menu clicks,Hotel bookings';
const DESCRIPTION = ',,,,"d1","d2","d3","d4","d5","d6","d7","d8","d9","d10","d11","d12"';
const STORE = '14102936934552325159';
const row = (code: string, searchMobile = 1276, extra = '0,0,0') =>
  `${code},Example Nails,"A1, 2nd Floor, Example Mall",,${String(searchMobile)},204,786,52,179,0,0,218,60,${extra}`;
const report = (...rows: string[]) => [HEADER, DESCRIPTION, ...rows].join('\n');
const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

async function listing(world: World, storeCode: string | null = STORE) {
  return value(
    await h.service.recordLocation({
      ...cmd(world),
      location: {
        placeId: `ChIJ${ids.next().replaceAll('-', '').slice(0, 20)}`,
        name: 'Example Nails',
        storeCode,
      },
    }),
  );
}

const OCT = { periodStart: '2026-10-01', periodEnd: '2026-10-31' };
const NOV = { periodStart: '2026-11-01', periodEnd: '2026-11-30' };

describe('store codes on listings', () => {
  it('records, shows and changes a store code, and refuses one another listing holds', async () => {
    const world = await newWorld();
    const first = await listing(world);
    expect(first.storeCode).toBe(STORE);
    expect(
      await h.service.recordLocation({
        ...cmd(world),
        location: { mapsUrl: 'https://maps.google.com/?cid=2', name: 'Twin', storeCode: STORE },
      }),
    ).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT', details: { reason: 'store_code_exists' } },
    });
    const other = await listing(world, null);
    expect(other.storeCode).toBeNull();
    const updated = value(
      await h.service.updateLocation({
        ...cmd(world),
        locationId: other.id,
        location: { placeId: other.placeId, name: other.name, storeCode: '555' },
      }),
    );
    expect(updated.storeCode).toBe('555');
    expect(
      await h.service.updateLocation({
        ...cmd(world),
        locationId: other.id,
        location: { placeId: other.placeId, name: other.name, storeCode: STORE },
      }),
    ).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    // Two brands may use the same code: the key is per brand.
    const second = await newWorld();
    expect((await listing(second)).storeCode).toBe(STORE);
    const overview = value(await h.service.overview(ref(world)));
    expect(overview.locations.map((l) => l.storeCode)).toEqual([STORE, '555']);
  });
});

describe('importInsights', () => {
  it('imports a month, reports unmatched store codes, keeps the file hash and audits it', async () => {
    const world = await newWorld();
    const nails = await listing(world);
    const csv = report(row(STORE), row('999', 5, '4,0,2'));
    const imported = value(await h.service.importInsights({ ...cmd(world), ...NOV, csv }));
    expect(imported).toMatchObject({
      ...NOV,
      fileSha256: sha(csv),
      received: 2,
      created: 1,
      corrected: 0,
      unchanged: 0,
      unmatched: 1,
    });
    expect(imported.rows[0]).toMatchObject({
      row: 3,
      storeCode: STORE,
      businessName: 'Example Nails',
      status: 'created',
      locationId: nails.id,
      ignored: [],
    });
    expect(imported.rows[1]).toMatchObject({
      storeCode: '999',
      status: 'no_listing',
      ignored: [
        { column: 'food orders', value: 4 },
        { column: 'hotel bookings', value: 2 },
      ],
    });
    expect(imported.rows[1]?.locationId).toBeUndefined();

    const view = value(await h.service.listPerformance(ref(world), 12));
    expect(view.periods).toHaveLength(1);
    expect(view.periods[0]).toMatchObject({
      locationId: nails.id,
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      source: 'csv',
      fileSha256: sha(csv),
      counts: {
        searchMobile: 1276,
        searchDesktop: 204,
        mapsMobile: 786,
        mapsDesktop: 52,
        calls: 179,
        directions: 218,
        websiteClicks: 60,
      },
    });

    const audits = await auditRows(world.tenantId);
    expect(audits.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        'local_search.performance_recorded',
        'local_search.insights_imported',
      ]),
    );
    const summary = audits.find((a) => a.action === 'local_search.insights_imported');
    expect(summary?.metadata).toMatchObject({ created: 1, unmatched: 1, fileSha256: sha(csv) });
    // Names and addresses of the file never reach the audit log.
    expect(JSON.stringify(audits)).not.toContain('Example Mall');
    const events = (await outboxRows(world.tenantId)).filter(
      (e) => e.event_type === 'local_search.performance_recorded',
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({ locationId: nails.id, corrected: false });
  });

  it('corrects the same period when imported again and leaves an identical file alone', async () => {
    const world = await newWorld();
    await listing(world);
    const first = report(row(STORE, 100));
    const created = value(await h.service.importInsights({ ...cmd(world), ...NOV, csv: first }));
    const periodId = created.rows[0]?.periodId;
    const again = value(await h.service.importInsights({ ...cmd(world), ...NOV, csv: first }));
    expect(again).toMatchObject({ created: 0, corrected: 0, unchanged: 1 });
    expect(again.rows[0]?.periodId).toBe(periodId);

    const fixed = report(row(STORE, 150));
    const corrected = value(await h.service.importInsights({ ...cmd(world), ...NOV, csv: fixed }));
    expect(corrected).toMatchObject({ created: 0, corrected: 1, unchanged: 0 });
    expect(corrected.rows[0]?.periodId).toBe(periodId);
    const view = value(await h.service.listPerformance(ref(world), 12));
    expect(view.periods).toHaveLength(1);
    expect(view.periods[0]).toMatchObject({
      fileSha256: sha(fixed),
      counts: { searchMobile: 150 },
    });
    const audits = await auditRows(world.tenantId);
    expect(audits.filter((a) => a.action === 'local_search.performance_corrected')).toHaveLength(1);
    expect(
      audits.find((a) => a.action === 'local_search.performance_corrected')?.metadata,
    ).toMatchObject({ previousProfileViews: 100 + 204 + 786 + 52 });
  });

  it('refuses the whole file when a different period of a listing overlaps, writing nothing', async () => {
    const world = await newWorld();
    const first = await listing(world);
    const second = await listing(world, '2222');
    value(await h.service.importInsights({ ...cmd(world), ...OCT, csv: report(row(STORE)) }));
    // 15 Oct – 15 Nov shares days with October for the first listing only.
    const overlapping = await h.service.importInsights({
      ...cmd(world),
      periodStart: '2026-10-15',
      periodEnd: '2026-11-15',
      csv: report(row('2222'), row(STORE)),
    });
    expect(overlapping).toMatchObject({
      ok: false,
      error: {
        code: 'CONFLICT',
        details: {
          reason: 'period_overlap',
          existingPeriodStart: '2026-10-01',
          existingPeriodEnd: '2026-10-31',
        },
      },
    });
    const view = value(await h.service.listPerformance(ref(world), 12));
    expect(view.periods.map((p) => p.locationId)).toEqual([first.id]);
    expect(view.periods.some((p) => p.locationId === second.id)).toBe(false);
    // The next period starts the day after: fine.
    expect(
      value(
        await h.service.importInsights({
          ...cmd(world),
          ...NOV,
          csv: report(row(STORE), row('2222')),
        }),
      ),
    ).toMatchObject({ created: 2 });
  });

  it('refuses bad files and periods whole, and an unknown brand', async () => {
    const world = await newWorld();
    await listing(world);
    const bad = await h.service.importInsights({
      ...cmd(world),
      ...NOV,
      csv: report(row(STORE), row('3').replace(',1276,', ',-5,')),
    });
    expect(bad).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED', details: { row: 4 } },
    });
    expect(
      await h.service.importInsights({
        ...cmd(world),
        periodStart: '2026-11-30',
        periodEnd: '2026-11-01',
        csv: report(row(STORE)),
      }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
    expect(value(await h.service.listPerformance(ref(world), 12)).periods).toEqual([]);
    const missing = { tenantId: world.tenantId, brandId: ids.next<'BrandId'>() };
    h.stub(missing.brandId).model = null;
    expect(
      await h.service.importInsights({
        ...missing,
        userId: world.userId,
        ...NOV,
        csv: report(row(STORE)),
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('reports every row as unmatched when no listing has a store code, writing nothing', async () => {
    const world = await newWorld();
    await listing(world, null);
    const imported = value(
      await h.service.importInsights({ ...cmd(world), ...NOV, csv: report(row(STORE)) }),
    );
    expect(imported).toMatchObject({ created: 0, unmatched: 1 });
    expect(value(await h.service.listPerformance(ref(world), 12)).periods).toEqual([]);
  });
});

describe('recordPerformance', () => {
  const counts = {
    searchMobile: 10,
    searchDesktop: 5,
    mapsMobile: 8,
    mapsDesktop: 2,
    calls: 4,
    messages: 1,
    bookings: 0,
    directions: 6,
    websiteClicks: 3,
  };

  it('records by hand, corrects the same dates, refuses an overlap and an unknown listing', async () => {
    const world = await newWorld();
    const nails = await listing(world);
    const record = (
      locationId: LocationId,
      period: { periodStart: string; periodEnd: string },
      c = counts,
    ) =>
      h.service.recordPerformance({
        ...cmd(world),
        locationId,
        performance: { ...period, counts: c },
      });
    expect(value(await record(nails.id, OCT))).toMatchObject({
      outcome: 'created',
      period: { source: 'manual', fileSha256: null, counts },
    });
    expect(value(await record(nails.id, OCT))).toMatchObject({ outcome: 'unchanged' });
    expect(value(await record(nails.id, OCT, { ...counts, calls: 9 }))).toMatchObject({
      outcome: 'corrected',
      period: { counts: { calls: 9 } },
    });
    expect(
      await record(nails.id, { periodStart: '2026-10-31', periodEnd: '2026-11-20' }),
    ).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT', details: { reason: 'period_overlap' } },
    });
    expect(
      await record(nails.id, { periodStart: '2026-12-01', periodEnd: '2026-12-31' }),
    ).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED' },
    });
    expect(await record(ids.next<'LocationId'>(), OCT)).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });
});

describe('recordSearchTerms', () => {
  const terms = (n: number, from = 0) =>
    Array.from({ length: n }, (_, i) => ({
      term: `term ${String(from + i)}`,
      impressions: 100 - i,
    }));

  it('records de-identified terms, corrects a repeated term and caps a period at 100', async () => {
    const world = await newWorld();
    const nails = await listing(world);
    const record = (
      period: typeof NOV,
      list: readonly { term: string; impressions: number; isUpperBound?: boolean }[],
    ) =>
      h.service.recordSearchTerms({ ...cmd(world), locationId: nails.id, ...period, terms: list });
    const first = value(
      await record(NOV, [
        { term: 'ร้านเล็บ ลำปาง', impressions: 40 },
        { term: 'nail near me', impressions: 15, isUpperBound: true },
        { term: 'โทร 081-234-5678', impressions: 2 },
      ]),
    );
    expect(first).toMatchObject({ recorded: 3, redacted: 1 });
    expect(JSON.stringify(first.terms)).not.toContain('081-234');
    const corrected = value(await record(NOV, [{ term: 'ร้านเล็บ ลำปาง', impressions: 55 }]));
    expect(corrected.terms[0]).toMatchObject({ impressions: 55, isUpperBound: false });
    // 3 stored; 97 more fit, one more does not.
    expect(value(await record(NOV, terms(97)))).toMatchObject({ recorded: 97 });
    expect(await record(NOV, terms(1, 500))).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED' },
    });
    // Correcting a stored term needs no room.
    expect(value(await record(NOV, [{ term: 'term 0', impressions: 7 }]))).toMatchObject({
      recorded: 1,
    });
    // Another period starts afresh.
    expect(value(await record(OCT, terms(100)))).toMatchObject({ recorded: 100 });
    expect(await record(NOV, [])).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED' },
    });
    expect(
      await h.service.recordSearchTerms({
        ...cmd(world),
        locationId: ids.next<'LocationId'>(),
        ...NOV,
        terms: terms(1),
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    // The audit log holds counts, never the typed terms.
    const audits = await auditRows(world.tenantId);
    expect(audits.some((a) => a.action === 'local_search.search_terms_recorded')).toBe(true);
    expect(JSON.stringify(audits)).not.toContain('nail near me');
  });
});

describe('listPerformance', () => {
  it('shows periods newest first, each listing’s comparison and the latest period’s top terms', async () => {
    const world = await newWorld();
    const nails = await listing(world);
    const other = await listing(world, '2222');
    expect(value(await h.service.listPerformance(ref(world), 12))).toMatchObject({
      periods: [],
      comparisons: [],
      topTerms: [],
      newestPeriodEnd: null,
      lastUpdatedAt: null,
      stale: false,
      staleAfterDays: 40,
    });
    value(
      await h.service.importInsights({
        ...cmd(world),
        ...OCT,
        csv: report(row(STORE, 100), row('2222', 1)),
      }),
    );
    value(await h.service.importInsights({ ...cmd(world), ...NOV, csv: report(row(STORE, 200)) }));
    const terms = (period: typeof NOV, list: [string, number][]) =>
      h.service.recordSearchTerms({
        ...cmd(world),
        locationId: nails.id,
        ...period,
        terms: list.map(([term, impressions]) => ({ term, impressions })),
      });
    value(await terms(OCT, [['old term', 999]]));
    value(
      await terms(NOV, [
        ['b', 5],
        ['a', 5],
        ['c', 50],
      ]),
    );
    const view = value(await h.service.listPerformance(ref(world), 12));
    expect(view.periods.map((p) => p.periodEnd)).toEqual([
      '2026-11-30',
      '2026-10-31',
      '2026-10-31',
    ]);
    expect(view.periods[0]?.periodEnd).toBe('2026-11-30');
    const nailsComparison = view.comparisons.find((c) => c.locationId === nails.id);
    expect(nailsComparison?.previous?.periodEnd).toBe('2026-10-31');
    expect(nailsComparison?.figures?.profileViews).toMatchObject({
      current: 200 + 204 + 786 + 52,
      previous: 100 + 204 + 786 + 52,
      change: 100,
    });
    expect(view.comparisons.find((c) => c.locationId === other.id)).toMatchObject({
      previous: null,
      figures: null,
    });
    // Only the listing's latest period, most seen first, ties by term.
    expect(view.topTerms.map((t) => t.term)).toEqual(['c', 'a', 'b']);
    expect(view.newestPeriodEnd).toBe('2026-11-30');
    expect(view.lastUpdatedAt).toBeInstanceOf(Date);
    expect(view.stale).toBe(false);
    expect(value(await h.service.listPerformance(ref(world), 1)).periods).toHaveLength(1);

    h.clock.advance(41 * 86_400_000);
    expect(value(await h.service.listPerformance(ref(world), 12)).stale).toBe(true);
    h.clock.set('2026-12-04T03:00:00.000Z');
  });

  it('never shows or changes another tenant’s numbers', async () => {
    const mine = await newWorld();
    const theirs = await newWorld();
    await listing(mine);
    const theirListing = await listing(theirs);
    value(await h.service.importInsights({ ...cmd(theirs), ...NOV, csv: report(row(STORE)) }));
    expect(value(await h.service.listPerformance(ref(mine), 12)).periods).toEqual([]);
    expect(
      await h.service.recordPerformance({
        ...cmd(mine),
        locationId: theirListing.id,
        performance: {
          ...OCT,
          counts: {
            searchMobile: 1,
            searchDesktop: 1,
            mapsMobile: 1,
            mapsDesktop: 1,
            calls: 1,
            messages: 1,
            bookings: 1,
            directions: 1,
            websiteClicks: 1,
          },
        },
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    const seen = await withAccessScope(db, { tenantId: mine.tenantId }, (trx) =>
      trx.selectFrom('local_search.performance_periods').select('id').execute(),
    );
    expect(seen).toEqual([]);
    expect(
      await admin((c) =>
        c.query(
          'SELECT count(*)::int AS n FROM local_search.performance_periods WHERE tenant_id = $1',
          [theirs.tenantId],
        ),
      ),
    ).toMatchObject({ rows: [{ n: 1 }] });
  });
});
