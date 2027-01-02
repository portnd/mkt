/** The Growth Content Loop against PostgreSQL 17: trends, lifecycle, scorecard, playbook, RLS. */
import { createDatabase, type Database } from '@agency-os/db';
import { uuidV7Generator, type TenantId, type UserId } from '@agency-os/kernel';
import { ManualClock, withClient } from '@agency-os/testing';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  createGrowthService,
  mergeTenantPages,
  type GrowthService,
} from '../src/application/growth-service.js';
import type { BrandFacts, ContentFacts, OwnedData } from '../src/application/ports.js';
import type { CampaignDay, ItemFacts } from '../src/domain/attribution.js';
import type { LessonInput } from '../src/domain/lesson.js';
import type { RoundFacts } from '../src/domain/scorecard.js';
import { bangkokMidnight } from '../src/domain/time.js';
import { hashInspirationKey } from '../src/domain/inbox-key.js';
import { campaignCode } from '../src/domain/tracking-link.js';
import type { BrandId, SignalInput } from '../src/domain/trend-signal.js';
import {
  createKyselyGrowthUnitOfWork,
  createKyselyInspirationKeyLookup,
  toEvaluation,
  toEvidence,
  toTrendSignal,
} from '../src/infrastructure/kysely-growth.js';
import {
  createBrandFacts,
  createContentFacts,
  createGrowthTenantDirectory,
  createOwnedData,
} from '../src/infrastructure/sources.js';

const { adminUrl, appUrl, relayUrl } = inject('postgres');
const ids = uuidV7Generator;
const NOW = '2026-12-02T03:00:00.000Z';
const TODAY = '2026-12-02';
const DAY = 86_400_000;
const CHAT = { type: 'agent' as const, id: 'claude-chat:user-1' };

interface Ref {
  tenantId: TenantId;
  brandId: BrandId;
  reviewer: UserId;
}

const admin = <T>(sql: string, params: unknown[]) =>
  withClient(adminUrl, async (client) => (await client.query<T & object>(sql, params)).rows);

async function newBrand(): Promise<Ref> {
  const tenantId = ids.next<'TenantId'>();
  const brandId = ids.next<'BrandId'>();
  const reviewer = ids.next<'UserId'>();
  const suffix = randomBytes(5).toString('hex');
  await withClient(adminUrl, async (client) => {
    await client.query('INSERT INTO core.tenants (id, slug, name) VALUES ($1, $2, $2)', [
      tenantId,
      `gr-${suffix}`,
    ]);
    await client.query('INSERT INTO brand_brain.brands (id, tenant_id, name) VALUES ($1, $2, $3)', [
      brandId,
      tenantId,
      `Brand ${suffix}`,
    ]);
    await client.query(
      'INSERT INTO core.users (id, idp_subject, email, display_name) VALUES ($1, $2, $3, $4)',
      [reviewer, `idp|${suffix}`, `${suffix}@example.com`, 'Reviewer'],
    );
  });
  return { tenantId, brandId, reviewer };
}

const PROFILE = {
  version: 3,
  offers: ['Sound Bath at Home'],
  audiences: ['HR teams'],
  prohibitedClaims: ['รักษาโรค'],
  avoidTerms: ['หายขาด'],
  requiredDisclaimers: [],
};

const signal = (overrides: Partial<SignalInput> = {}): SignalInput => ({
  topic: 'Sound bath ช่วงปีใหม่',
  summary: 'คลิปซาวด์บาธช่วงปีใหม่ยอดวิวสูงขึ้นในหมวด wellness',
  sourceType: 'youtube',
  sourceUrl: 'https://www.youtube.com/results?search_query=sound+bath',
  metricText: 'top 10 videos median 120k views',
  observedOn: TODAY,
  growthPct: 300,
  relatedOffer: 'sound bath at home',
  ...overrides,
});

function value<T>(result: { ok: true; value: T } | { ok: false; error: Error }): T {
  if (!result.ok) throw result.error;
  return result.value;
}

describe('growth (PostgreSQL)', () => {
  let db: Database;
  let relay: Database;
  const clock = new ManualClock(NOW);
  const profiles = new Map<string, typeof PROFILE | null>();
  const brands: BrandFacts = createBrandFacts({
    getBrand: (ref) =>
      Promise.resolve(
        profiles.has(ref.brandId)
          ? { ok: true as const, value: {} }
          : {
              ok: false as const,
              error: Object.assign(new Error('x'), { code: 'NOT_FOUND' }) as never,
            },
      ),
    getApprovedProfile: (ref) => {
      const profile = profiles.get(ref.brandId) ?? null;
      return Promise.resolve(
        profile === null
          ? {
              ok: false as const,
              error: Object.assign(new Error('x'), { code: 'NOT_FOUND' }) as never,
            }
          : {
              ok: true as const,
              value: {
                version: profile.version,
                profile: {
                  offers: profile.offers.map((name) => ({ name })),
                  audiences: profile.audiences.map((name) => ({ name })),
                  voice: { avoidTerms: profile.avoidTerms },
                  guardrails: {
                    prohibitedClaims: profile.prohibitedClaims,
                    requiredDisclaimers: [],
                  },
                },
              },
            },
      );
    },
  });
  const content = {
    items: new Map<string, ItemFacts[]>(),
    rounds: new Map<
      string,
      (RoundFacts & {
        format: string;
        channel: string;
        audience: string;
        hookType: string | null;
        goal: string | null;
      })[]
    >(),
    planned: new Map<
      string,
      {
        id: string;
        title: string;
        status: string;
        trendSignalIds: string[];
        plannedAt: Date | null;
      }[]
    >(),
  };
  const contentFacts: ContentFacts = createContentFacts({
    publishedItems: (ref, window) =>
      Promise.resolve(
        (content.items.get(ref.brandId) ?? []).filter(
          (item) => item.publishedAt >= window.start && item.publishedAt < window.end,
        ) as never,
      ),
    itemsUsingTrends: (ref) => Promise.resolve((content.planned.get(ref.brandId) ?? []) as never),
    reviewRounds: (ref) => Promise.resolve((content.rounds.get(ref.brandId) ?? []) as never),
    similarPublished: () => Promise.resolve([]),
    embeddingCoverage: () => Promise.resolve({ published: 0, embedded: 0 }),
    personaItems: () => Promise.resolve([]),
  });
  const warehouse = {
    searchBrands: new Map<string, { brandId: BrandId; syncedThrough: string }[]>(),
    windows: new Map<
      string,
      { query: string; recentImpressions: number; baselineImpressions: number }[]
    >(),
    ga4: new Map<string, CampaignDay[]>(),
  };
  const owned: OwnedData = createOwnedData({
    searchConsoleBrands: (tenantId) =>
      Promise.resolve((warehouse.searchBrands.get(tenantId) ?? []) as never),
    searchQueryWindows: (ref, query) => {
      const rows = (warehouse.windows.get(ref.brandId) ?? []).map((row) => ({
        ...row,
        recentClicks: 0,
        baselineClicks: 0,
      }));
      return Promise.resolve(
        query.queries === undefined
          ? rows.filter((row) => row.recentImpressions >= query.minRecentImpressions)
          : rows.filter((row) => query.queries?.includes(row.query) === true),
      );
    },
    contentCampaignDays: (ref) => Promise.resolve((warehouse.ga4.get(ref.brandId) ?? []) as never),
    metaCampaignDays: () => Promise.resolve([]),
  });
  const ownedTenants: TenantId[] = [];
  let service: GrowthService;
  /** Who was told that links wait, and for which brand. */
  const waited: [string, string][] = [];

  beforeAll(() => {
    const options = {
      maxConnections: 6,
      connectionTimeoutMs: 5_000,
      idleTimeoutMs: 1_000,
      statementTimeoutMs: 10_000,
      lockTimeoutMs: 2_000,
      idleInTransactionTimeoutMs: 10_000,
      tls: 'disabled' as const,
    };
    db = createDatabase({ ...options, connectionString: appUrl, applicationName: 'growth-tests' });
    relay = createDatabase({
      ...options,
      connectionString: relayUrl,
      applicationName: 'growth-relay',
    });
    service = createGrowthService({
      uow: createKyselyGrowthUnitOfWork({ db, ids, clock }),
      brands,
      content: contentFacts,
      owned,
      containsPersonalData: (text) => text.includes('@') || /\d{9,}/.test(text.replaceAll('-', '')),
      inboxRandom: { bytes: (length) => randomBytes(length) },
      linksWaiting: (ref, actor) => {
        waited.push([ref.brandId, actor.id]);
        return Promise.resolve();
      },
      inboxKeys: createKyselyInspirationKeyLookup(db),
      tenants: createGrowthTenantDirectory({
        scheduler: relay,
        ownedDataTenants: (page) =>
          Promise.resolve(
            ownedTenants
              .filter((id) => page.after === undefined || id > page.after)
              .sort()
              .slice(0, page.limit),
          ),
      }),
      ids,
      clock,
    });
  });

  afterAll(async () => {
    await Promise.all([db.destroy(), relay.destroy()]);
  });

  async function brand(profile: typeof PROFILE | null = PROFILE): Promise<Ref> {
    const ref = await newBrand();
    profiles.set(ref.brandId, profile);
    return ref;
  }

  it('records chat signals, re-observes known topics and refuses personal data or unknown links', async () => {
    clock.set(NOW);
    const ref = await brand();
    const first = value(await service.recordSignal(ref, signal(), CHAT));
    expect(first).toMatchObject({
      created: true,
      signal: {
        topic: 'Sound bath ช่วงปีใหม่',
        relatedOffer: 'Sound Bath at Home',
        status: 'new',
        state: 'rising',
        momentum: 47,
        observationCount: 1,
        firstObservedOn: TODAY,
      },
    });
    const again = value(
      await service.recordSignal(
        ref,
        signal({ topic: 'sound  BATH ช่วงปีใหม่', observedOn: '2026-11-30', growthPct: undefined }),
        CHAT,
      ),
    );
    expect(again).toMatchObject({
      created: false,
      signal: {
        id: first.signal.id,
        observationCount: 2,
        firstObservedOn: '2026-11-30',
        lastObservedOn: TODAY,
      },
    });
    const sameDay = value(await service.recordSignal(ref, signal({ summary: 'อัปเดต' }), CHAT));
    expect(sameDay.signal).toMatchObject({ observationCount: 2, summary: 'อัปเดต' });

    expect(await service.recordSignal(ref, signal({ summary: 'ติดต่อ a@b.co' }), CHAT)).toMatchObject(
      {
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          details: { field: 'summary', reason: 'personal_data' },
        },
      },
    );
    expect(await service.recordSignal(ref, signal({ relatedOffer: 'Yoga' }), CHAT)).toMatchObject({
      ok: false,
      error: { details: { field: 'relatedOffer' } },
    });
    expect(await service.recordSignal(ref, signal({ observedOn: 'soon' }), CHAT)).toMatchObject({
      ok: false,
    });
    const bare = await brand(null);
    expect(await service.recordSignal(bare, signal(), CHAT)).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT', details: { reason: 'no_approved_profile' } },
    });
    const stranger = { ...ref, brandId: ids.next<'BrandId'>() };
    expect(await service.recordSignal(stranger, signal(), CHAT)).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });

    const other = value(
      await service.recordSignal(
        ref,
        signal({
          topic: 'workshop HR',
          relatedOffer: undefined,
          relatedAudience: 'HR TEAMS',
          growthPct: 0,
          sourceType: 'news',
          sourceUrl: 'https://news.example/a',
        }),
        CHAT,
      ),
    );
    expect(other.signal).toMatchObject({
      relatedAudience: 'HR teams',
      momentum: 0,
      state: 'faded',
    });
    expect(value(await service.listTrends(ref, { limit: 10 })).map((s) => s.id)).toEqual([
      first.signal.id,
      other.signal.id,
    ]);
    expect(
      value(await service.setSignalStatus(ref, first.signal.id, 'dismissed', CHAT)).status,
    ).toBe('dismissed');
    expect(
      value(await service.setSignalStatus(ref, first.signal.id, 'dismissed', CHAT)).status,
    ).toBe('dismissed');
    expect(value(await service.listTrends(ref, { limit: 10 })).map((s) => s.id)).toEqual([
      other.signal.id,
    ]);
    expect(
      value(await service.listTrends(ref, { status: 'dismissed', limit: 10 })).map((s) => s.id),
    ).toEqual([first.signal.id]);
    expect(
      value(await service.listTrends(ref, { state: 'faded', limit: 10 })).map((s) => s.id),
    ).toEqual([other.signal.id]);
    expect(await service.listTrends(ref, { limit: 0 })).toMatchObject({
      ok: false,
      error: { details: { field: 'limit' } },
    });
    expect(await service.listTrends(stranger, { limit: 5 })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(
      await service.setSignalStatus(ref, ids.next<'TrendSignalId'>(), 'used', CHAT),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    const missing = ids.next();
    expect(await service.unknownSignals(ref, [first.signal.id, missing])).toEqual([missing]);
    expect(await service.unknownSignals(ref, [])).toEqual([]);
    expect(await service.signalsByIds(ref, [])).toEqual([]);

    const audit = await admin<{ action: string; metadata: Record<string, unknown> }>(
      'SELECT action, metadata FROM core.audit_events WHERE tenant_id = $1 ORDER BY seq',
      [ref.tenantId],
    );
    expect(audit.map((event) => event.action)).toEqual([
      'growth.trend_signal_recorded',
      'growth.trend_signal_observed',
      'growth.trend_signal_observed',
      'growth.trend_signal_recorded',
      'growth.trend_signal_status_set',
    ]);
    expect(JSON.stringify(audit)).not.toContain('ซาวด์บาธ');
  });

  it('collects rising queries daily, follows them as they decline and fades every live signal', async () => {
    clock.set(NOW);
    const ref = await brand();
    warehouse.searchBrands.set(ref.tenantId, [
      { brandId: ref.brandId, syncedThrough: '2026-11-30' },
    ]);
    warehouse.windows.set(ref.brandId, [
      { query: 'sound bath ใกล้ฉัน', recentImpressions: 80, baselineImpressions: 0 },
      { query: 'flat', recentImpressions: 100, baselineImpressions: 400 },
      { query: 'โทร 0812345678 ด่วน', recentImpressions: 90, baselineImpressions: 0 },
    ]);
    const chat = value(await service.recordSignal(ref, signal(), CHAT));
    const outcome = await service.scanTenant(ref.tenantId);
    expect(outcome).toEqual({ brands: 1, rising: 1, observed: 0, stateChanges: 0 });
    const board = value(await service.listTrends(ref, { limit: 10 }));
    const collected = board.find((s) => s.sourceType === 'search_console_rising');
    expect(collected).toMatchObject({
      topic: 'sound bath ใกล้ฉัน',
      sourceUrl: null,
      state: 'rising',
      momentum: 57,
      lastObservedOn: '2026-11-30',
    });
    expect(await service.scanTenant(ref.tenantId)).toEqual({
      brands: 1,
      rising: 1,
      observed: 0,
      stateChanges: 0,
    });
    const observations = await admin<{ n: number }>(
      'SELECT count(*)::int AS n FROM growth.trend_observations WHERE signal_id = $1',
      [collected?.id],
    );
    expect(observations[0]?.n).toBe(1);

    // A week later it grows only a little: followed (no longer rising by the rule) and declining.
    clock.set(new Date(Date.parse(NOW) + 7 * DAY));
    warehouse.searchBrands.set(ref.tenantId, [
      { brandId: ref.brandId, syncedThrough: '2026-12-07' },
    ]);
    warehouse.windows.set(ref.brandId, [
      { query: 'sound bath ใกล้ฉัน', recentImpressions: 50, baselineImpressions: 160 },
    ]);
    const week = await service.scanTenant(ref.tenantId);
    expect(week).toMatchObject({ rising: 0, observed: 1 });
    const declined = value(await service.listTrends(ref, { limit: 10 }));
    expect(declined.find((s) => s.id === collected?.id)?.state).toBe('declining');

    // Four weeks without fresh sightings: everything fades, and the history says when.
    clock.set(new Date(Date.parse(NOW) + 40 * DAY));
    warehouse.searchBrands.set(ref.tenantId, []);
    await service.scanTenant(ref.tenantId);
    const faded = value(await service.listTrends(ref, { limit: 10 }));
    expect(faded.map((s) => s.state)).toEqual(['faded', 'faded']);
    const history = await admin<{ from_state: string | null; to_state: string }>(
      'SELECT from_state, to_state FROM growth.trend_state_changes WHERE signal_id = $1 ORDER BY changed_at, created_at',
      [chat.signal.id],
    );
    expect(history).toEqual([
      { from_state: null, to_state: 'rising' },
      // Not seen again: a week of decay makes it decline, four weeks fade it.
      { from_state: 'rising', to_state: 'declining' },
      { from_state: 'declining', to_state: 'faded' },
    ]);
    await expect(
      withClient(adminUrl, (client) =>
        client.query('UPDATE growth.trend_state_changes SET momentum = 1 WHERE signal_id = $1', [
          chat.signal.id,
        ]),
      ),
    ).rejects.toThrow();
  });

  it('keeps settings per brand and lists scan and re-check tenants as the scheduler role', async () => {
    clock.set(NOW);
    const ref = await brand();
    expect(value(await service.getSettings(ref))).toMatchObject({
      halfLifeWeeks: 6,
      staleAfterWeeks: 8,
    });
    const saved = value(
      await service.updateSettings(
        ref,
        {
          landingPages: {
            default: 'https://brand.example/?utm_source=x',
            booking_request: 'https://brand.example/book',
            quote_request: 'https://brand.example/survey',
            phone_call: 'https://brand.example/call',
            form_lead: 'https://brand.example/form',
            purchase: 'https://brand.example/shop',
          },
          halfLifeWeeks: 4,
        },
        { type: 'user', id: ref.reviewer },
      ),
    );
    expect(saved).toEqual({
      landingPages: {
        default: 'https://brand.example/',
        line_add: null,
        booking_request: 'https://brand.example/book',
        quote_request: 'https://brand.example/survey',
        b2b_quote: null,
        phone_call: 'https://brand.example/call',
        form_lead: 'https://brand.example/form',
        purchase: 'https://brand.example/shop',
      },
      halfLifeWeeks: 4,
      staleAfterWeeks: 8,
    });
    expect(value(await service.updateSettings(ref, { staleAfterWeeks: 10 }, CHAT))).toMatchObject({
      halfLifeWeeks: 4,
      staleAfterWeeks: 10,
      landingPages: {
        quote_request: 'https://brand.example/survey',
        purchase: 'https://brand.example/shop',
      },
    });
    expect(await service.updateSettings(ref, { halfLifeWeeks: 99 }, CHAT)).toMatchObject({
      ok: false,
    });
    const stranger = { ...ref, brandId: ids.next<'BrandId'>() };
    expect(await service.getSettings(stranger)).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(await service.updateSettings(stranger, {}, CHAT)).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });

    value(await service.recordSignal(ref, signal(), CHAT));
    ownedTenants.push(ref.tenantId);
    const page = await service.listTrendScanTenants();
    expect(page.tenantIds).toContain(ref.tenantId);
    const after = await service.listTrendScanTenants(ref.tenantId);
    expect(after.tenantIds).not.toContain(ref.tenantId);
    expect(mergeTenantPages([['b', 'a'] as TenantId[], ['a', 'c'] as TenantId[]], 2)).toEqual({
      tenantIds: ['a', 'b'],
      next: 'b',
    });
    expect(mergeTenantPages([['a'] as TenantId[]], 5)).toEqual({ tenantIds: ['a'] });
    expect(mergeTenantPages([['a', 'b'] as TenantId[]], 2)).toEqual({
      tenantIds: ['a', 'b'],
      next: 'b',
    });
    expect((await service.listRecheckTenants()).tenantIds).not.toContain(ref.tenantId);
    const unscheduled = createGrowthService({
      uow: createKyselyGrowthUnitOfWork({ db, ids, clock }),
      brands,
      content: contentFacts,
      owned,
      containsPersonalData: () => false,
      ids,
      clock,
    });
    await expect(unscheduled.listRecheckTenants()).rejects.toThrow(/directory/);
  });

  /** Six items: three reels with many leads, three captions with few, published in November. */
  function seedPerformance(ref: Ref, trendId: string | null) {
    const items: ItemFacts[] = [];
    const ga4: CampaignDay[] = [];
    const add = (format: string, day: string, leads: number, extra: Partial<ItemFacts> = {}) => {
      const facts: ItemFacts = {
        id: ids.next(),
        title: `${format} ${day}`,
        format,
        channel: 'instagram',
        audience: 'b2c',
        goal: 'booking_request',
        hookType: format === 'reel_script' ? 'question' : 'story',
        trendSignalIds: trendId === null ? [] : [trendId],
        variantGroup: null,
        variantLabel: null,
        publishedAt: new Date(bangkokMidnight(day).getTime() + 3_600_000),
        ...extra,
      };
      items.push(facts);
      ga4.push({
        date: day,
        campaign: campaignCode(facts.id),
        sessions: 200,
        keyEvents: leads,
        revenueMinor: 1000,
        currency: 'THB',
      });
      return facts;
    };
    add('reel_script', '2026-11-10', 6, { variantGroup: 'g1', variantLabel: 'a' });
    add('reel_script', '2026-11-12', 7, { variantGroup: 'g1', variantLabel: 'b' });
    add('reel_script', '2026-11-14', 8);
    add('caption', '2026-11-11', 2);
    add('caption', '2026-11-13', 1);
    add('caption', '2026-11-15', 2);
    content.items.set(ref.brandId, items);
    warehouse.ga4.set(ref.brandId, ga4);
    content.rounds.set(ref.brandId, [
      {
        itemId: items[0]?.id ?? '',
        round: 1,
        submittedAt: new Date('2026-11-09T03:00:00Z'),
        findings: 1,
        outcome: 'approved',
        decidedAt: new Date('2026-11-09T09:00:00Z'),
        firstSubmittedAt: new Date('2026-11-09T03:00:00Z'),
        priorApprovals: 0,
        format: 'reel_script',
        channel: 'instagram',
        audience: 'b2c',
        hookType: 'question',
        goal: 'booking_request',
      },
    ]);
    return items;
  }

  it('builds the scorecard: weeks, what works now, A/B tests, fading trends and quality', async () => {
    clock.set(NOW);
    const ref = await brand();
    const trend = value(await service.recordSignal(ref, signal({ growthPct: 0 }), CHAT));
    expect(trend.signal.state).toBe('faded');
    const items = seedPerformance(ref, trend.signal.id);
    content.planned.set(ref.brandId, [
      {
        id: ids.next(),
        title: 'Draft on a faded trend',
        status: 'draft',
        trendSignalIds: [trend.signal.id],
        plannedAt: null,
      },
      {
        id: ids.next(),
        title: 'Draft on nothing',
        status: 'draft',
        trendSignalIds: [ids.next()],
        plannedAt: null,
      },
    ]);
    const card = value(await service.scorecard(ref, 6));
    expect(card).toMatchObject({ today: TODAY, halfLifeWeeks: 6, attributionDays: 30 });
    expect(card.weeks.map((week) => week.week)).toEqual([
      '2026-10-26',
      '2026-11-02',
      '2026-11-09',
      '2026-11-16',
      '2026-11-23',
      '2026-11-30',
    ]);
    expect(card.weeks[2]).toMatchObject({
      published: 6,
      leads: 26,
      firstPassRate: 1,
      medianHoursToApprove: 6,
    });
    expect(card.workingNow.find((ranked) => ranked.dimension === 'format')).toMatchObject({
      value: 'reel_script',
      items: 3,
      leads: 21,
    });
    expect(card.topItems[0]).toMatchObject({
      itemId: items[2]?.id,
      leads: 8,
      revenue: [{ currency: 'THB', minor: 1000 }],
    });
    expect(card.abTests).toEqual([
      // a's sessions fell before b was published: only the shared days count.
      expect.objectContaining({
        variantGroup: 'g1',
        status: 'insufficient',
        reason: 'too_few_sessions',
      }),
    ]);
    expect(card.stoppedWorking.fadingTrends).toEqual([
      expect.objectContaining({ signalId: trend.signal.id, state: 'faded' }),
    ]);
    // The draft, and the six items published in the last four weeks on the same faded trend.
    expect(card.itemsOnFadingTrends.map((flagged) => flagged.status)).toEqual([
      'draft',
      ...items.map(() => 'published'),
    ]);
    expect(card.itemsOnFadingTrends[0]).toMatchObject({
      title: 'Draft on a faded trend',
      trends: [{ topic: 'Sound bath ช่วงปีใหม่', state: 'faded' }],
    });
    expect(card.quality).toMatchObject({ firstDecisions: 1, firstPassRate: 1 });
    expect(await service.scorecard(ref, 3)).toMatchObject({
      ok: false,
      error: { details: { field: 'weeks' } },
    });
    expect(await service.scorecard({ ...ref, brandId: ids.next<'BrandId'>() }, 6)).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    const empty = await brand();
    expect(value(await service.scorecard(empty, 4))).toMatchObject({
      topItems: [],
      abTests: [],
      itemsOnFadingTrends: [],
    });
  });

  const lesson = (overrides: Partial<LessonInput> = {}): LessonInput => ({
    statement: 'Reels ที่เปิดด้วยคำถามได้ลีดต่อชิ้นมากกว่าแคปชัน',
    area: 'format',
    metric: 'leads_per_item',
    direction: 'higher',
    scope: { format: 'reel_script' },
    evidence: {
      itemIds: [],
      metricDeltas: [{ label: 'leads per item', from: 1.7, to: 7 }],
      reviewerComments: 0,
    },
    evidenceFrom: '2026-11-01',
    evidenceTo: '2026-11-30',
    ...overrides,
  });

  it('proposes evidence-backed lessons through approvals, re-checks them weekly and retires stale ones', async () => {
    clock.set(NOW);
    const ref = await brand();
    const items = seedPerformance(ref, null);

    expect(
      await service.proposeLesson(ref, lesson({ statement: 'เสียงชามช่วยรักษาโรคได้' }), CHAT),
    ).toMatchObject({
      ok: false,
      error: {
        code: 'CONFLICT',
        details: { reason: 'lesson_conflicts_with_guardrails', terms: ['รักษาโรค'] },
      },
    });
    expect(
      await service.proposeLesson(ref, lesson({ area: 'brand_identity' }), CHAT),
    ).toMatchObject({
      ok: false,
      error: { details: { reason: 'brand_identity_needs_profile_version' } },
    });
    expect(
      await service.proposeLesson(ref, lesson({ evidence: { itemIds: [ids.next()] } }), CHAT),
    ).toMatchObject({
      ok: false,
      error: { details: { field: 'evidence.itemIds' } },
    });
    expect(await service.proposeLesson(ref, lesson({ direction: 'lower' }), CHAT)).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT', details: { reason: 'evidence_does_not_support' } },
    });
    expect(
      await service.proposeLesson(ref, lesson({ scope: { channel: 'tiktok' } }), CHAT),
    ).toMatchObject({
      ok: false,
      error: { details: { reason: 'insufficient_evidence' } },
    });
    const bare = await brand(null);
    expect(await service.proposeLesson(bare, lesson(), CHAT)).toMatchObject({
      ok: false,
      error: { details: { reason: 'no_approved_profile' } },
    });
    expect(
      await service.proposeLesson({ ...ref, brandId: ids.next<'BrandId'>() }, lesson(), CHAT),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });

    const proposed = value(
      await service.proposeLesson(
        ref,
        lesson({ evidence: { itemIds: [items[0]?.id ?? ''] } }),
        CHAT,
      ),
    );
    expect(proposed).toMatchObject({
      status: 'proposed',
      pendingAction: 'adopt',
      evaluation: { outcome: 'holds', scopeItems: 3, otherItems: 3 },
    });
    const approval = await admin<{
      kind: string;
      status: string;
      subject_id: string;
      payload: Record<string, unknown>;
    }>('SELECT kind, status, subject_id, payload FROM core.approval_requests WHERE id = $1', [
      proposed.openApprovalId,
    ]);
    expect(approval[0]).toMatchObject({
      kind: 'growth.lesson',
      status: 'pending',
      subject_id: proposed.id,
      payload: { action: 'adopt', metric: 'leads_per_item' },
    });

    const adopted = value(await service.decideLesson(ref, proposed.id, 'approve', ref.reviewer));
    expect(adopted).toMatchObject({ status: 'approved', decidedBy: ref.reviewer });
    expect(await service.decideLesson(ref, proposed.id, 'approve', ref.reviewer)).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT' },
    });
    expect(
      await service.decideLesson(ref, ids.next<'LessonId'>(), 'approve', ref.reviewer),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await service.proposeRetirement(ref, ids.next<'LessonId'>(), CHAT)).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect((await service.listRecheckTenants()).tenantIds).toContain(ref.tenantId);

    // Re-check with the same data: it still holds and is confirmed.
    clock.set(new Date(Date.parse(NOW) + DAY));
    expect(await service.recheckTenant(ref.tenantId)).toEqual({
      checked: 1,
      confirmed: 1,
      stale: 0,
    });

    // Captions catch up: the effect is gone, the lesson turns stale and a retirement opens.
    const caught = items.map((item) => ({
      date: item.publishedAt.toISOString().slice(0, 10),
      campaign: campaignCode(item.id),
      sessions: 200,
      keyEvents: 7,
      revenueMinor: 0,
      currency: 'THB',
    }));
    warehouse.ga4.set(ref.brandId, caught);
    expect(await service.recheckTenant(ref.tenantId)).toEqual({
      checked: 1,
      confirmed: 0,
      stale: 1,
    });
    const stale = value(await service.listLessons(ref, { status: 'stale', limit: 10 }))[0];
    expect(stale).toMatchObject({
      staleReason: 'effect_gone',
      pendingAction: 'retire',
      lastCheck: { outcome: 'does_not_hold' },
    });
    const retire = await admin<{
      status: string;
      requested_by_type: string;
      payload: Record<string, unknown>;
    }>('SELECT status, requested_by_type, payload FROM core.approval_requests WHERE id = $1', [
      stale?.openApprovalId,
    ]);
    expect(retire[0]).toMatchObject({
      status: 'pending',
      requested_by_type: 'system',
      payload: { action: 'retire', staleReason: 'effect_gone' },
    });
    expect(await service.recheckTenant(ref.tenantId)).toEqual({
      checked: 0,
      confirmed: 0,
      stale: 0,
    });

    // A person keeps it (re-approves), then someone proposes retiring it and it is retired.
    const kept = value(
      await service.decideLesson(ref, proposed.id, 'reject', ref.reviewer, 'ยังใช้ได้'),
    );
    expect(kept).toMatchObject({ status: 'approved', staleReason: null });
    const pending = value(await service.proposeRetirement(ref, proposed.id, CHAT));
    expect(pending.pendingAction).toBe('retire');
    expect(await service.proposeRetirement(ref, proposed.id, CHAT)).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT' },
    });
    expect(
      value(await service.decideLesson(ref, proposed.id, 'approve', ref.reviewer)).status,
    ).toBe('retired');

    const lessons = value(await service.listLessons(ref, { limit: 10 }));
    expect(lessons.map((entry) => entry.status)).toEqual(['retired']);
    expect(await service.listLessons(ref, { limit: 0 })).toMatchObject({ ok: false });
    expect(
      await service.listLessons({ ...ref, brandId: ids.next<'BrandId'>() }, { limit: 5 }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    const audit = await admin<{ action: string }>(
      "SELECT action FROM core.audit_events WHERE tenant_id = $1 AND action LIKE 'growth.lesson%' ORDER BY seq",
      [ref.tenantId],
    );
    expect(audit.map((event) => event.action)).toEqual([
      'growth.lesson_proposed',
      'growth.lesson_approved',
      'growth.lesson_stale',
      'growth.lesson_reconfirmed',
      'growth.lesson_retirement_proposed',
      'growth.lesson_retired',
    ]);
    const events = await admin<{ event_type: string }>(
      "SELECT event_type FROM core.outbox_events WHERE tenant_id = $1 AND event_type LIKE 'growth.%' ORDER BY created_at, id",
      [ref.tenantId],
    );
    expect(events.map((event) => event.event_type)).toEqual([
      'growth.lesson_proposed',
      'growth.lesson_approved',
      'growth.lesson_stale',
      'growth.lesson_reconfirmed',
      'growth.lesson_retired',
    ]);
  });

  it('rejects a proposal, and turns a lesson stale when recent evidence runs dry', async () => {
    clock.set(NOW);
    const ref = await brand();
    seedPerformance(ref, null);
    const first = value(await service.proposeLesson(ref, lesson(), CHAT));
    expect(value(await service.decideLesson(ref, first.id, 'reject', ref.reviewer)).status).toBe(
      'rejected',
    );
    const second = value(await service.proposeLesson(ref, lesson({ statement: 'อีกบทเรียน' }), CHAT));
    value(await service.decideLesson(ref, second.id, 'approve', ref.reviewer));
    content.items.set(ref.brandId, []);
    clock.set(new Date(Date.parse(NOW) + 7 * DAY));
    expect(await service.recheckTenant(ref.tenantId)).toEqual({
      checked: 1,
      confirmed: 0,
      stale: 0,
    });
    clock.set(new Date(Date.parse(NOW) + 57 * DAY));
    expect(await service.recheckTenant(ref.tenantId)).toEqual({
      checked: 1,
      confirmed: 0,
      stale: 1,
    });
    expect(value(await service.listLessons(ref, { status: 'stale', limit: 5 }))[0]).toMatchObject({
      id: second.id,
      staleReason: 'no_recent_evidence',
    });
  });

  it('keeps tenants apart (RLS) and enforces the invariants in the schema', async () => {
    clock.set(NOW);
    const ref = await brand();
    const other = await brand();
    const recorded = value(await service.recordSignal(ref, signal(), CHAT));
    expect(
      value(
        await service.listTrends({ tenantId: other.tenantId, brandId: ref.brandId }, { limit: 5 }),
      ),
    ).toEqual([]);
    expect(
      await service.unknownSignals({ ...other, brandId: other.brandId }, [recorded.signal.id]),
    ).toEqual([recorded.signal.id]);
    const insert = (sql: string, params: unknown[]) =>
      withClient(adminUrl, (client) => client.query(sql, params));
    const base = [ids.next(), ref.tenantId, ref.brandId];
    await expect(
      insert(
        `INSERT INTO growth.trend_signals (id, tenant_id, brand_id, source_type, topic, topic_key, summary, state, momentum, peak_momentum, state_changed_at, first_observed_on, last_observed_on, created_by_type, created_by_id)
         VALUES ($1, $2, $3, 'youtube', 't', 't', 's', 'rising', 5, 5, now(), '2026-12-01', '2026-12-01', 'system', 'x')`,
        base,
      ),
    ).rejects.toThrow('trend_signals_source_cited');
    await expect(
      insert(
        `INSERT INTO growth.trend_signals (id, tenant_id, brand_id, source_type, topic, topic_key, summary, state, momentum, peak_momentum, state_changed_at, first_observed_on, last_observed_on, created_by_type, created_by_id)
         VALUES ($1, $2, $3, 'search_console_rising', 't', 't', 's', 'rising', 50, 5, now(), '2026-12-01', '2026-12-01', 'system', 'x')`,
        base,
      ),
    ).rejects.toThrow('trend_signals_momentum_range');
    await expect(
      insert(
        `INSERT INTO growth.lessons (id, tenant_id, brand_id, statement, area, metric, direction, evidence, evidence_from, evidence_to, evaluation, status, created_by_type, created_by_id)
         VALUES ($1, $2, $3, 's', 'hook', 'leads_per_item', 'higher', '{}', '2026-11-01', '2026-11-30', '{}', 'rejected', 'system', 'x')`,
        base,
      ),
    ).rejects.toThrow('lessons_scope_present');
    await expect(
      insert(
        `INSERT INTO growth.lessons (id, tenant_id, brand_id, statement, area, metric, direction, scope_format, evidence, evidence_from, evidence_to, evaluation, status, created_by_type, created_by_id)
         VALUES ($1, $2, $3, 's', 'voice', 'leads_per_item', 'higher', 'caption', '{}', '2026-11-01', '2026-11-30', '{}', 'rejected', 'system', 'x')`,
        base,
      ),
    ).rejects.toThrow('lessons_area_valid');
    await expect(
      insert(
        `INSERT INTO growth.lessons (id, tenant_id, brand_id, statement, area, metric, direction, scope_format, evidence, evidence_from, evidence_to, evaluation, status, created_by_type, created_by_id)
         VALUES ($1, $2, $3, 's', 'hook', 'leads_per_item', 'higher', 'caption', '{}', '2026-11-01', '2026-11-30', '{}', 'approved', 'system', 'x')`,
        base,
      ),
    ).rejects.toThrow('lessons_adopted_confirmed');
    await expect(
      insert(
        `INSERT INTO growth.settings (tenant_id, brand_id, default_landing_url, updated_by_type, updated_by_id) VALUES ($1, $2, 'http://x.co', 'user', 'u')`,
        [ref.tenantId, ref.brandId],
      ),
    ).rejects.toThrow('settings_landing_urls_https');
    await expect(
      withClient(appUrl, (client) => client.query('DELETE FROM growth.lessons')),
    ).rejects.toThrow(/permission denied/);
  });

  describe('the inspiration board (ADR 0076)', () => {
    const PERSON = { type: 'user' as const, id: 'gam' };
    const add = (
      ref: Ref,
      text: string,
      over: { note?: string; source?: 'page' | 'chat' | 'inbox' } = {},
    ) => service.addInspirationLinks(ref, { text, source: 'page', ...over }, PERSON);
    const only = <T>(rows: readonly T[]): T => {
      expect(rows).toHaveLength(1);
      return rows[0] as T;
    };

    it('keeps each pasted address once, with its note, and shows the ones waiting', async () => {
      const ref = await brand(null);
      const outcome = value(
        await add(
          ref,
          `สรุปจาก Grok:
1. https://www.instagram.com/p/AAA/?igsh=1 (นู้ดสวย)
2. https://vm.tiktok.com/ZS1/
3. https://www.instagram.com/p/AAA/ ซ้ำ
4. http://not-https.example/x`,
          { note: 'ชอบโทนสี' },
        ),
      );
      expect(
        outcome.added.map((link) => [link.platform, link.urlKey, link.note, link.status]),
      ).toEqual([
        ['instagram', 'instagram.com/p/aaa', 'ชอบโทนสี · นู้ดสวย', 'new'],
        ['tiktok', 'vm.tiktok.com/zs1', 'ชอบโทนสี', 'new'],
      ]);
      expect(outcome).toMatchObject({ duplicates: [], restored: [], rejected: [] });
      const again = value(await add(ref, 'https://instagram.com/p/AAA'));
      expect(again.added).toEqual([]);
      expect(only(again.duplicates).id).toBe(outcome.added[0]?.id);
      const listed = value(await service.listInspiration(ref, { limit: 10 }));
      expect(listed.map((link) => link.urlKey).sort()).toEqual([
        'instagram.com/p/aaa',
        'vm.tiktok.com/zs1',
      ]);
      const audit = await admin<{ action: string; metadata: Record<string, unknown> }>(
        `SELECT action, metadata FROM core.audit_events
          WHERE tenant_id = $1 AND action = 'growth.inspiration_added' ORDER BY seq`,
        [ref.tenantId],
      );
      expect(audit).toHaveLength(1);
      expect(audit[0]?.metadata).toMatchObject({ added: 2, via: 'page' });
      // The notes are the person's words: counts and ids only.
      expect(JSON.stringify(audit)).not.toContain('ชอบโทนสี');
    });

    it('keeps what a paste says about each link, after the person’s note, and drops contacts', async () => {
      const ref = await brand(null);
      const outcome = value(
        await add(
          ref,
          `https://www.instagram.com/p/W1/
เล็บนู้ดขอบทอง ทรงอัลมอนด์

https://www.instagram.com/p/W2/
โทร 0812345678 จองคิวได้

https://www.instagram.com/p/W3/`,
          { note: 'ชอบโทนสี' },
        ),
      );
      expect(outcome.added.map((link) => link.note)).toEqual([
        'ชอบโทนสี · เล็บนู้ดขอบทอง ทรงอัลมอนด์',
        'ชอบโทนสี',
        'ชอบโทนสี',
      ]);
      expect(outcome.rejected).toEqual([]);
      const long = value(await add(ref, `https://a.example/l ${'ก'.repeat(600)}`, { note: 'ย' }));
      expect(Array.from(only(long.added).note ?? '')).toHaveLength(500);
    });

    it('takes words that come later: they fill a missing note, and wake a link with nothing to learn from', async () => {
      const ref = await brand(null);
      const url = 'https://www.instagram.com/p/LATER/';
      const link = only(value(await add(ref, url)).added);
      expect(link.note).toBeNull();
      const filled = value(await add(ref, `${url} แดงโครม`));
      expect(only(filled.duplicates)).toMatchObject({
        id: link.id,
        note: 'แดงโครม',
        status: 'new',
      });
      // Words already there are the person's; a later paste does not replace them.
      expect(only(value(await add(ref, `${url} อื่น`)).duplicates).note).toBe('แดงโครม');
      value(await service.setInspirationStatus(ref, link.id, 'unreadable', CHAT));
      expect(only(value(await add(ref, url)).duplicates).status).toBe('unreadable');
      const woken = value(await add(ref, `${url} ทรงสั้น สีแดงโครม`));
      expect(only(woken.restored)).toMatchObject({ status: 'new', note: 'ทรงสั้น สีแดงโครม' });
    });

    it('says once per add that links wait, and stays quiet when none does', async () => {
      const ref = await brand(null);
      const told = () => waited.filter(([brandId]) => brandId === ref.brandId);
      const added = value(await add(ref, 'https://a.example/1 https://a.example/2')).added;
      expect(told()).toEqual([[ref.brandId, 'gam']]);
      value(await add(ref, 'https://a.example/1'));
      await add(ref, 'ไม่มีลิงก์');
      expect(told()).toHaveLength(1);
      const [first] = added;
      const learning = { summary: 'ก', takeaway: 'ข' };
      const id = first?.id ?? ('' as never);
      value(await service.learnInspiration(ref, id, learning, CHAT));
      value(await service.setInspirationStatus(ref, id, 'dismissed', PERSON));
      // It comes back learned, so there is nothing to wait for.
      value(await add(ref, 'https://a.example/1'));
      expect(told()).toHaveLength(1);
    });

    it('refuses a note with personal data, a bad address and an empty paste', async () => {
      const ref = await brand(null);
      const outcome = value(
        await service.addInspirationLinks(
          ref,
          {
            items: [
              { url: 'https://instagram.com/p/1', note: 'ติดต่อ me@example.com' },
              { url: 'not a link' },
              { url: 'https://instagram.com/p/2', note: 'ก'.repeat(501) },
              { url: 'https://instagram.com/p/3' },
            ],
            source: 'chat',
          },
          CHAT,
        ),
      );
      expect(outcome.rejected).toEqual([
        { input: 'https://instagram.com/p/1', reason: 'personal_data' },
        { input: 'not a link', reason: 'invalid' },
        { input: 'https://instagram.com/p/2', reason: 'invalid' },
      ]);
      expect(outcome.added.map((link) => link.urlKey)).toEqual(['instagram.com/p/3']);
      const empty = await add(ref, 'ไม่มีลิงก์เลย');
      expect(empty).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
      const stranger = { ...ref, brandId: ids.next<'BrandId'>() };
      expect(await add(stranger, 'https://instagram.com/p/9')).toMatchObject({
        ok: false,
        error: { code: 'NOT_FOUND' },
      });
      expect(await service.listInspiration(stranger, { limit: 5 })).toMatchObject({
        ok: false,
        error: { code: 'NOT_FOUND' },
      });
    });

    it('takes at most 30 addresses from one paste and 200 waiting per brand', async () => {
      const ref = await brand(null);
      const many = Array.from(
        { length: 32 },
        (_, index) => `https://example.com/a/${String(index)}`,
      );
      const outcome = value(await add(ref, many.join('\n')));
      expect(outcome.added).toHaveLength(30);
      expect(outcome.rejected).toEqual(
        many.slice(30).map((input) => ({ input, reason: 'too_many' })),
      );
      for (let batch = 0; batch < 6; batch += 1) {
        value(
          await add(
            ref,
            Array.from(
              { length: 30 },
              (_, index) => `https://example.com/b/${String(batch)}/${String(index)}`,
            ).join(' '),
          ),
        );
      }
      const full = value(
        await add(ref, 'https://example.com/one-more https://example.com/and-more'),
      );
      expect(full.rejected.map((row) => row.reason)).toEqual(['board_full', 'board_full']);
    });

    it('records what Claude learned, replaces it when it knows more, and keeps it when a person puts the link aside', async () => {
      const ref = await brand(null);
      const link = only(value(await add(ref, 'https://www.instagram.com/reel/R1/')).added);
      const bad = await service.learnInspiration(
        ref,
        link.id,
        { summary: '', takeaway: 'x' },
        CHAT,
      );
      expect(bad).toMatchObject({ ok: false, error: { details: { field: 'summary' } } });
      const leaking = await service.learnInspiration(
        ref,
        link.id,
        { summary: 'โทร 0812345678', takeaway: 'x' },
        CHAT,
      );
      expect(leaking).toMatchObject({ ok: false, error: { details: { reason: 'personal_data' } } });
      const learned = value(
        await service.learnInspiration(
          ref,
          link.id,
          { summary: 'รีลเล็บมินิมอลโทนนู้ด ถ่ายใกล้ แสงนุ่ม', takeaway: 'ใช้โทนนู้ดกับมุมถ่ายใกล้' },
          CHAT,
        ),
      );
      expect(learned).toMatchObject({
        status: 'learned',
        learnedBy: CHAT,
        learnedAt: clock.now(),
      });
      const again = { summary: 'ได้เห็นโพสต์แล้ว เป็นรีล 3 ช็อต', takeaway: 'ถ่ายมือลูกค้า 3 มุม' };
      const relearned = value(await service.learnInspiration(ref, link.id, again, CHAT));
      expect(relearned).toMatchObject({ status: 'learned', learnedSummary: again.summary });
      const dismissed = value(
        await service.setInspirationStatus(ref, link.id, 'dismissed', PERSON),
      );
      expect(dismissed).toMatchObject({
        status: 'dismissed',
        learnedSummary: relearned.learnedSummary,
      });
      // What a person put aside is not learned from again.
      expect(await service.learnInspiration(ref, link.id, again, CHAT)).toMatchObject({
        ok: false,
        error: { code: 'CONFLICT', details: { reason: 'invalid_transition' } },
      });
      expect(value(await service.listInspiration(ref, { limit: 10 }))).toEqual([]);
      expect(
        value(await service.listInspiration(ref, { status: 'dismissed', limit: 10 })),
      ).toHaveLength(1);
      const back = value(await add(ref, 'https://instagram.com/reel/R1'));
      // It comes back with what it had learned.
      expect(only(back.restored)).toMatchObject({ status: 'learned', id: link.id });
      const waiting = only(value(await add(ref, 'https://example.com/never-read')).added);
      value(await service.setInspirationStatus(ref, waiting.id, 'dismissed', PERSON));
      expect(value(await service.setInspirationStatus(ref, waiting.id, 'new', PERSON)).status).toBe(
        'new',
      );
    });

    it('marks a page it could not open, and lets it be tried again', async () => {
      const ref = await brand(null);
      const link = only(value(await add(ref, 'https://www.instagram.com/p/private/')).added);
      const unreadable = value(
        await service.setInspirationStatus(ref, link.id, 'unreadable', CHAT),
      );
      expect(unreadable.status).toBe('unreadable');
      expect(value(await service.listInspiration(ref, { status: 'new', limit: 10 }))).toEqual([]);
      expect(value(await service.setInspirationStatus(ref, link.id, 'new', PERSON)).status).toBe(
        'new',
      );
      const ghost = ids.next<'InspirationLinkId'>();
      expect(await service.setInspirationStatus(ref, ghost, 'dismissed', PERSON)).toMatchObject({
        ok: false,
        error: { code: 'NOT_FOUND' },
      });
    });

    it('keeps one tenant out of another and enforces the invariants in the schema', async () => {
      const mine = await brand(null);
      const theirs = await brand(null);
      const link = only(value(await add(mine, 'https://example.com/shared')).added);
      expect(value(await service.listInspiration(theirs, { limit: 10 }))).toEqual([]);
      const crossed = await service.setInspirationStatus(
        { ...theirs },
        link.id,
        'dismissed',
        PERSON,
      );
      expect(crossed).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
      const same = value(await add(theirs, 'https://example.com/shared'));
      expect(same.added).toHaveLength(1);
      const reject = (sql: string, constraint: string) =>
        expect(admin(sql, [mine.tenantId, link.id])).rejects.toThrow(constraint);
      await reject(
        "UPDATE growth.inspiration_links SET status = 'learned' WHERE tenant_id = $1 AND id = $2",
        'inspiration_links_learned_complete',
      );
      await reject(
        "UPDATE growth.inspiration_links SET learned_summary = 'x' WHERE tenant_id = $1 AND id = $2",
        'inspiration_links_learned_complete',
      );
      await reject(
        "UPDATE growth.inspiration_links SET platform = 'myspace' WHERE tenant_id = $1 AND id = $2",
        'inspiration_links_platform_valid',
      );
      await reject(
        "UPDATE growth.inspiration_links SET url = 'http://x.example/' WHERE tenant_id = $1 AND id = $2",
        'inspiration_links_url_https',
      );
      await reject(
        "UPDATE growth.inspiration_links SET note = '' WHERE tenant_id = $1 AND id = $2",
        'inspiration_links_note_length',
      );
    });
  });

  describe('questions for the client’s bot (ADR 0083)', () => {
    const GAM = ids.next<'UserId'>();
    const gam = { type: 'user' as const, id: GAM };
    const PERSON = gam;
    const keyFor = async (ref: Ref, answersQuestions = true) => {
      await admin(
        `INSERT INTO core.users (id, idp_subject, email, display_name) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [GAM, `idp|${GAM}`, `${GAM}@example.com`, 'Gam'],
      );
      return value(await service.createInspirationKey(ref, 'Grok', gam, { answersQuestions }));
    };
    const ask = async (ref: Ref, question = 'ชอบทรงไหน') =>
      value(await service.askInboxQuestion(ref, question, PERSON));

    it('carries a question to the bot of its own brand and one answer back', async () => {
      const mine = await brand(null);
      const other = await brand(null);
      const { key, secret } = await keyFor(mine);
      expect(key.answersQuestions).toBe(true);
      const first = await ask(mine, '  ชอบทรง\nไหน ');
      expect(first).toMatchObject({ question: 'ชอบทรง ไหน', status: 'open', fetchedAt: null });
      clock.advance(60_000);
      const second = await ask(mine, 'สีไหน');
      await ask(other, 'ของแบรนด์อื่น');

      const readAt = clock.now();
      const got = value(await service.questionsForKey(secret));
      expect(got.map((row) => [row.id, row.fetchedAt])).toEqual([
        [first.id, readAt],
        [second.id, readAt],
      ]);
      clock.advance(60_000);
      // Reading again keeps when it was first read.
      expect(value(await service.questionsForKey(secret))[0]?.fetchedAt).toEqual(readAt);

      const answered = value(await service.answerFromKey(secret, first.id, 'ทรงอัลมอนด์'));
      expect(answered).toMatchObject({
        status: 'answered',
        answer: 'ทรงอัลมอนด์',
        answeredKeyId: key.id,
        answeredAt: clock.now(),
      });
      expect(value(await service.answerFromKey(secret, first.id, 'ทรงอัลมอนด์')).id).toBe(first.id);
      expect(await service.answerFromKey(secret, first.id, 'เปลี่ยนใจ')).toMatchObject({
        ok: false,
        error: { code: 'CONFLICT', details: { reason: 'already_answered' } },
      });
      expect(await service.withdrawInboxQuestion(mine, first.id, PERSON)).toMatchObject({
        ok: false,
        error: { code: 'CONFLICT', details: { reason: 'already_answered' } },
      });
      expect(value(await service.questionsForKey(secret)).map((row) => row.id)).toEqual([
        second.id,
      ]);
      expect(
        value(await service.listInboxQuestions(mine, 10)).map((row) => [row.id, row.status]),
      ).toEqual([
        [second.id, 'open'],
        [first.id, 'answered'],
      ]);
      const audit = await admin<{ action: string; actor: unknown }>(
        `SELECT action, metadata FROM core.audit_events
          WHERE tenant_id = $1 AND action LIKE 'growth.inbox_question_%' ORDER BY seq`,
        [mine.tenantId],
      );
      expect(audit.map((event) => event.action)).toEqual([
        'growth.inbox_question_asked',
        'growth.inbox_question_asked',
        'growth.inbox_question_answered',
      ]);
      expect(JSON.stringify(audit)).not.toContain('ทรง');
    });

    it('gives a key that only adds links, or no longer works, nothing', async () => {
      const ref = await brand(null);
      const question = await ask(ref);
      const { key, secret } = await keyFor(ref);
      const plain = value(await service.createInspirationKey(ref, 'links', gam));
      expect(plain.key.answersQuestions).toBe(false);
      for (const refused of [
        await service.questionsForKey(plain.secret),
        await service.answerFromKey(plain.secret, question.id, 'x'),
      ]) {
        expect(refused).toMatchObject({
          ok: false,
          error: { code: 'FORBIDDEN', details: { reason: 'key_sends_only' } },
        });
      }
      value(await service.revokeInspirationKey(ref, key.id, gam));
      for (const refused of [
        await service.questionsForKey(secret),
        await service.answerFromKey(secret, question.id, 'x'),
        await service.questionsForKey('nope'),
      ]) {
        expect(refused).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
      }
      expect(value(await service.listInboxQuestions(ref, 10))[0]).toMatchObject({
        status: 'open',
        fetchedAt: null,
      });
    });

    it('never reaches another brand’s or tenant’s question', async () => {
      const mine = await brand(null);
      const theirs = await brand(null);
      const { secret } = await keyFor(mine);
      const question = await ask(theirs);
      const missing = { ok: false, error: { code: 'NOT_FOUND' } };
      expect(await service.answerFromKey(secret, question.id, 'x')).toMatchObject(missing);
      expect(await service.withdrawInboxQuestion(mine, question.id, PERSON)).toMatchObject(missing);
      expect(value(await service.listInboxQuestions(mine, 10))).toEqual([]);
      const stranger = { ...mine, brandId: ids.next<'BrandId'>() };
      expect(await service.askInboxQuestion(stranger, 'x', PERSON)).toMatchObject(missing);
      expect(await service.listInboxQuestions(stranger, 10)).toMatchObject(missing);
    });

    it('refuses personal data both ways, blank words, and a twenty-first open question', async () => {
      const ref = await brand(null);
      const { secret } = await keyFor(ref);
      const leak = { ok: false, error: { details: { reason: 'personal_data' } } };
      expect(await service.askInboxQuestion(ref, 'โทร 0812345678 ไหม', PERSON)).toMatchObject(leak);
      expect(await service.askInboxQuestion(ref, '  ', PERSON)).toMatchObject({
        ok: false,
        error: { code: 'VALIDATION_FAILED' },
      });
      const question = await ask(ref);
      expect(await service.answerFromKey(secret, question.id, 'a@b.com')).toMatchObject(leak);
      for (let index = 1; index < 20; index += 1) await ask(ref, `ข้อ ${String(index)}`);
      expect(await service.askInboxQuestion(ref, 'อีกข้อ', PERSON)).toMatchObject({
        ok: false,
        error: { code: 'CONFLICT', details: { reason: 'too_many_questions' } },
      });
      // Taking one back makes room, twice is once, and the bot can no longer answer it.
      expect(value(await service.withdrawInboxQuestion(ref, question.id, PERSON)).status).toBe(
        'withdrawn',
      );
      value(await service.withdrawInboxQuestion(ref, question.id, PERSON));
      expect(await service.answerFromKey(secret, question.id, 'ช้าไป')).toMatchObject({
        ok: false,
        error: { code: 'CONFLICT', details: { reason: 'question_withdrawn' } },
      });
      await ask(ref, 'อีกข้อ');
    });

    it('takes one answer when two arrive at once, and the schema keeps the invariants', async () => {
      const ref = await brand(null);
      const { secret } = await keyFor(ref);
      const question = await ask(ref);
      const both = await Promise.all(
        ['ก', 'ข'].map((answer) => service.answerFromKey(secret, question.id, answer)),
      );
      expect(both.filter((done) => done.ok)).toHaveLength(1);
      await expect(
        admin("UPDATE growth.inbox_questions SET status = 'open' WHERE id = $1", [question.id]),
      ).rejects.toThrow('inbox_questions_answer_complete');
    });
  });

  describe('the inspiration inbox keys (ADR 0077)', () => {
    const GAM = ids.next<'UserId'>();
    const gam = { type: 'user' as const, id: GAM };
    const created = async (ref: Ref, label = 'Grok Bot ของแกม') => {
      await admin(
        `INSERT INTO core.users (id, idp_subject, email, display_name) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [GAM, `idp|${GAM}`, `${GAM}@example.com`, 'Gam'],
      );
      return value(await service.createInspirationKey(ref, label, gam));
    };

    it('makes a key shown once, keeps only its hash, and lists and revokes it', async () => {
      const ref = await brand(null);
      const { key, secret } = await created(ref);
      expect(secret).toMatch(/^ik_[A-Za-z0-9_-]{43}$/);
      expect(key).toMatchObject({ label: 'Grok Bot ของแกม', lastUsedAt: null, revokedAt: null });
      const stored = await admin<{ token_sha256: Buffer }>(
        'SELECT token_sha256 FROM growth.inspiration_keys WHERE id = $1',
        [key.id],
      );
      expect(stored[0]?.token_sha256.toString('hex')).toBe(hashInspirationKey(secret));
      const dump = await admin(
        `SELECT row_to_json(k)::text AS json FROM growth.inspiration_keys k WHERE id = $1`,
        [key.id],
      );
      expect(JSON.stringify(dump)).not.toContain(secret);
      const listed = value(await service.listInspirationKeys(ref));
      expect(listed.map((row) => row.id)).toEqual([key.id]);
      expect(JSON.stringify(listed)).not.toContain(secret);
      value(await service.revokeInspirationKey(ref, key.id, gam));
      value(await service.revokeInspirationKey(ref, key.id, gam));
      // Gone from the list at once; the row and the audit log keep that it was there.
      expect(value(await service.listInspirationKeys(ref))).toEqual([]);
      const kept = await admin<{ revoked_at: Date }>(
        'SELECT revoked_at FROM growth.inspiration_keys WHERE id = $1',
        [key.id],
      );
      expect(kept).toEqual([{ revoked_at: clock.now() }]);
      const audit = await admin<{ action: string; metadata: Record<string, unknown> }>(
        `SELECT action, metadata FROM core.audit_events
          WHERE tenant_id = $1 AND action LIKE 'growth.inspiration_key_%' ORDER BY seq`,
        [ref.tenantId],
      );
      expect(audit.map((event) => event.action)).toEqual([
        'growth.inspiration_key_created',
        'growth.inspiration_key_revoked',
      ]);
      expect(JSON.stringify(audit)).not.toContain(secret);
      expect(JSON.stringify(audit)).not.toContain('Grok Bot');
    });

    it('refuses a bad name, a caller that is not a person, an unknown brand and a sixth key', async () => {
      const ref = await brand(null);
      expect(await service.createInspirationKey(ref, '  ', gam)).toMatchObject({
        ok: false,
        error: { code: 'VALIDATION_FAILED' },
      });
      expect(await service.createInspirationKey(ref, 'x', CHAT)).toMatchObject({
        ok: false,
        error: { code: 'FORBIDDEN' },
      });
      const stranger = { ...ref, brandId: ids.next<'BrandId'>() };
      expect(await service.createInspirationKey(stranger, 'x', gam)).toMatchObject({
        ok: false,
        error: { code: 'NOT_FOUND' },
      });
      expect(await service.listInspirationKeys(stranger)).toMatchObject({ ok: false });
      for (let index = 0; index < 5; index += 1) await created(ref, `key ${String(index)}`);
      expect(await service.createInspirationKey(ref, 'one too many', gam)).toMatchObject({
        ok: false,
        error: { code: 'CONFLICT', details: { reason: 'too_many_keys' } },
      });
      const [first] = value(await service.listInspirationKeys(ref));
      value(await service.revokeInspirationKey(ref, first?.id ?? ('x' as never), gam));
      value(await service.createInspirationKey(ref, 'room again', gam));
      const ghost = ids.next<'InspirationKeyId'>();
      expect(await service.revokeInspirationKey(ref, ghost, gam)).toMatchObject({
        ok: false,
        error: { code: 'NOT_FOUND' },
      });
    });

    it('adds links for the key to its own brand as the inbox, and notes when it was used', async () => {
      const mine = await brand(null);
      const other = await brand(null);
      const { key, secret } = await created(mine);
      clock.advance(5 * 60_000);
      const done = value(
        await service.acceptFromKey(secret, {
          text: 'สรุป: https://www.instagram.com/p/AAA/ และ https://vm.tiktok.com/ZS1/',
          note: 'ชอบโทนสี',
        }),
      );
      expect(done.added.map((link) => [link.urlKey, link.addedVia, link.addedBy])).toEqual([
        ['instagram.com/p/aaa', 'inbox', { type: 'agent', id: `inspiration-key:${key.id}` }],
        ['vm.tiktok.com/zs1', 'inbox', { type: 'agent', id: `inspiration-key:${key.id}` }],
      ]);
      expect(value(await service.listInspiration(mine, { limit: 10 }))).toHaveLength(2);
      expect(value(await service.listInspiration(other, { limit: 10 }))).toEqual([]);
      expect(value(await service.listInspirationKeys(mine))[0]?.lastUsedAt).toEqual(clock.now());
      // A paste with no link is refused, and the key still counts as used.
      expect(await service.acceptFromKey(secret, { text: 'ไม่มีลิงก์' })).toMatchObject({
        ok: false,
        error: { code: 'VALIDATION_FAILED' },
      });
    });

    it('treats an unknown, malformed, revoked or unconfigured key the same: unknown', async () => {
      const ref = await brand(null);
      const { key, secret } = await created(ref);
      const unknown = {
        ok: false,
        error: { code: 'UNAUTHENTICATED', message: 'Unknown inspiration key' },
      };
      const input = { text: 'https://a.com/1' };
      expect(await service.acceptFromKey('nope', input)).toMatchObject(unknown);
      expect(await service.acceptFromKey(`ik_${'A'.repeat(43)}`, input)).toMatchObject(unknown);
      value(await service.revokeInspirationKey(ref, key.id, gam));
      expect(await service.acceptFromKey(secret, input)).toMatchObject(unknown);
      expect(value(await service.listInspiration(ref, { limit: 10 }))).toEqual([]);
      const bare = createGrowthService({
        uow: createKyselyGrowthUnitOfWork({ db, ids, clock }),
        brands,
        content: contentFacts,
        owned,
        containsPersonalData: () => false,
        ids,
        clock,
      });
      expect(await bare.acceptFromKey(secret, input)).toMatchObject(unknown);
      expect(await bare.createInspirationKey(ref, 'x', gam)).toMatchObject({
        ok: false,
        error: { code: 'CONFIG_INVALID' },
      });
    });

    it('lets a key reach only its own row, and the schema keeps the invariants', async () => {
      const mine = await brand(null);
      const theirs = await brand(null);
      const { key, secret } = await created(mine);
      const lookup = createKyselyInspirationKeyLookup(db);
      expect(await lookup.find(hashInspirationKey(secret))).toEqual({
        id: key.id,
        tenantId: mine.tenantId,
        brandId: mine.brandId,
        revoked: false,
        answersQuestions: false,
      });
      expect(await lookup.find('0'.repeat(64))).toBeUndefined();
      // Another tenant's scope sees no keys of this one.
      expect(value(await service.listInspirationKeys(theirs))).toEqual([]);
      expect(await service.revokeInspirationKey({ ...theirs }, key.id, gam)).toMatchObject({
        ok: false,
        error: { code: 'NOT_FOUND' },
      });
      const reject = (sql: string, params: unknown[], constraint: string) =>
        expect(admin(sql, params)).rejects.toThrow(constraint);
      await reject(
        'UPDATE growth.inspiration_keys SET token_sha256 = $1 WHERE id = $2',
        [Buffer.alloc(5), key.id],
        'inspiration_keys_token_length',
      );
      await reject(
        "UPDATE growth.inspiration_keys SET label = '' WHERE id = $1",
        [key.id],
        'inspiration_keys_label_valid',
      );
      await reject(
        "UPDATE growth.inspiration_keys SET revoked_at = created_at - interval '1 day' WHERE id = $1",
        [key.id],
        'inspiration_keys_revoked_after_created',
      );
    });
  });

  it('refuses to map a stored row the code does not understand', () => {
    expect(() => toEvaluation({ from: 1 })).toThrow(/evaluation/);
    expect(() =>
      toEvaluation({ outcome: 'maybe', from: 'a', to: 'b', scopeItems: 1, otherItems: 1 }),
    ).toThrow(/outcome/);
    expect(
      toEvaluation({
        outcome: 'holds',
        from: 'a',
        to: 'b',
        scopeItems: 1,
        otherItems: 1,
        scopeValue: 'x',
      }),
    ).toMatchObject({ scopeValue: null, otherValue: null });
    expect(() => toEvidence([])).toThrow(/evidence/);
    expect(
      toEvidence({
        itemIds: ['a', 1],
        metricDeltas: [{ label: 'x', from: 1, to: 2 }, { label: 1 }],
        reviewerComments: 0,
      }),
    ).toEqual({
      itemIds: ['a'],
      metricDeltas: [{ label: 'x', from: 1, to: 2 }],
      reviewerComments: 0,
    });
    const row = {
      id: ids.next(),
      tenant_id: ids.next(),
      brand_id: ids.next(),
      source_type: 'myspace',
      topic: 't',
      topic_key: 't',
      summary: 's',
      source_url: null,
      related_offer: null,
      related_audience: null,
      status: 'new',
      state: 'rising',
      momentum: '1',
      peak_momentum: '1',
      state_changed_at: new Date(NOW),
      created_by_type: 'system',
      created_by_id: 'x',
      created_at: new Date(NOW),
      updated_at: new Date(NOW),
      first_observed_on: TODAY,
      last_observed_on: TODAY,
      observation_count: '1',
    };
    expect(() => toTrendSignal(row)).toThrow(/source type/);
    expect(() => toTrendSignal({ ...row, source_type: 'news', created_by_type: 'robot' })).toThrow(
      /actor type/,
    );
    expect(toTrendSignal({ ...row, source_type: 'news' }).observationCount).toBe(1);
  });
});
