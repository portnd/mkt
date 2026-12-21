import type { BrandProfile, BrandProfileVersion } from '@agency-os/brand-brain';
import type {
  BrandId,
  ContentItem,
  ContentItemId,
  ContentService,
  RecordedMetrics,
} from '@agency-os/content';
import { AppError, err, ok, type TenantId, type UserId } from '@agency-os/kernel';
import { describe, expect, it, vi } from 'vitest';
import {
  createContentAdapter,
  createContentBrandSource,
  toContentItemDto,
  toFieldsInput,
} from './content.js';

const TENANT = '01938f3e-0000-7000-8000-000000000001' as TenantId;
const BRAND = '01938f3e-0000-7000-8000-000000000003' as BrandId;
const ITEM = '01938f3e-0000-7000-8000-0000000000c1' as ContentItemId;
const MEMBER_ID = '01938f3e-0000-7000-8000-0000000000a1' as UserId;
const SCOPE = { tenantId: TENANT, userId: MEMBER_ID, side: 'team' as const };
const AT = new Date('2026-12-02T03:00:00.000Z');

const PROFILE = {
  voice: { avoidTerms: ['รักษา'] },
  guardrails: {
    prohibitedClaims: ['รักษาโรค'],
    requiredDisclaimers: ['ไม่ใช่การรักษาทางการแพทย์'],
  },
} as unknown as BrandProfile;

function item(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id: ITEM,
    tenantId: TENANT,
    brandId: BRAND,
    format: 'caption',
    channel: 'instagram',
    audience: 'b2c',
    language: 'th',
    title: 'Sound bath',
    body: 'ผ่อนคลาย',
    hashtags: ['soundbath'],
    mediaNotes: null,
    mediaLinks: [],
    status: 'draft',
    plannedAt: null,
    liveUrl: null,
    publishedAt: null,
    guardrailCheck: null,
    review: null,
    teamPass: null,
    decision: null,
    goal: null,
    hook: null,
    hookType: null,
    trendSignalIds: [],
    variantGroup: null,
    variantLabel: null,
    personaId: null,
    createdBy: { type: 'user', id: MEMBER_ID },
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

const METRICS: RecordedMetrics = {
  reach: 10,
  engagements: 2,
  linkClicks: 1,
  bookings: 0,
  saves: 4,
  shares: 1,
  source: 'platform',
  collectedAt: AT,
  recordedAt: AT,
  recordedBy: { type: 'user', id: MEMBER_ID },
};

describe('createContentBrandSource', () => {
  it("reads guardrails from the approved profile with the brand's resolved claim packs", async () => {
    const approved = { version: 3, profile: PROFILE } as BrandProfileVersion;
    const getApprovedProfile = vi
      .fn()
      .mockResolvedValueOnce(ok(approved))
      .mockResolvedValueOnce(ok(approved))
      .mockResolvedValueOnce(err(new AppError('NOT_FOUND', 'none')))
      .mockResolvedValueOnce(ok(approved));
    const getBrand = vi
      .fn()
      .mockResolvedValueOnce(ok({ id: BRAND, businessModel: null, claimPacks: [] }))
      .mockResolvedValueOnce(
        ok({ id: BRAND, businessModel: 'quote_project', claimPacks: ['financial_return'] }),
      )
      .mockResolvedValueOnce(ok({ id: BRAND, businessModel: null, claimPacks: [] }))
      .mockResolvedValueOnce(err(new AppError('NOT_FOUND', 'gone')));
    const source = createContentBrandSource({ getBrand, getApprovedProfile });
    const ref = { tenantId: TENANT, brandId: BRAND };
    expect(await source.approvedGuardrails(ref)).toEqual({
      profileVersion: 3,
      prohibitedClaims: ['รักษาโรค'],
      avoidTerms: ['รักษา'],
      requiredDisclaimers: ['ไม่ใช่การรักษาทางการแพทย์'],
      claimPacks: ['health_wellness'],
    });
    expect(await source.approvedGuardrails(ref)).toMatchObject({
      claimPacks: ['financial_return'],
    });
    expect(await source.approvedGuardrails(ref)).toBeNull();
    expect(await source.approvedGuardrails(ref)).toBeNull();
  });

  it('reads the business model of the brand, null when there is no brand', async () => {
    const getBrand = vi
      .fn()
      .mockResolvedValueOnce(
        ok({ id: BRAND, businessModel: 'quote_project', claimPacks: ['financial_return'] }),
      )
      .mockResolvedValueOnce(err(new AppError('NOT_FOUND', 'no')));
    const source = createContentBrandSource({ getBrand, getApprovedProfile: vi.fn() });
    const ref = { tenantId: TENANT, brandId: BRAND };
    expect(await source.businessModel(ref)).toEqual({
      businessModel: 'quote_project',
      claimPacks: ['financial_return'],
    });
    expect(await source.businessModel(ref)).toBeNull();
  });

  it('knows whether the brand exists, and lets any other failure through', async () => {
    const getBrand = vi
      .fn()
      .mockResolvedValueOnce(ok({ id: BRAND }))
      .mockResolvedValueOnce(err(new AppError('NOT_FOUND', 'no')))
      .mockResolvedValueOnce(err(new AppError('DEPENDENCY_UNAVAILABLE', 'db down')));
    const source = createContentBrandSource({ getBrand, getApprovedProfile: vi.fn() });
    const ref = { tenantId: TENANT, brandId: BRAND };
    expect(await source.brandExists(ref)).toBe(true);
    expect(await source.brandExists(ref)).toBe(false);
    await expect(source.brandExists(ref)).rejects.toThrow('db down');
  });
});

describe('toContentItemDto', () => {
  it('leaves out what is not there and lists the next actions', () => {
    expect(toContentItemDto(item())).toEqual({
      id: ITEM,
      brandId: BRAND,
      format: 'caption',
      channel: 'instagram',
      audience: 'b2c',
      language: 'th',
      title: 'Sound bath',
      body: 'ผ่อนคลาย',
      hashtags: ['soundbath'],
      mediaLinks: [],
      status: 'draft',
      allowedActions: ['submit', 'archive'],
      trendSignalIds: [],
      campaign: 'ct-0000000000c1',
      createdBy: { type: 'user', id: MEMBER_ID },
      createdAt: AT.toISOString(),
      updatedAt: AT.toISOString(),
    });
  });

  it('carries the review, the decision, the findings and the publication as ISO times', () => {
    const dto = toContentItemDto(
      item({
        status: 'published',
        mediaNotes: 'คลิป session',
        plannedAt: AT,
        liveUrl: 'https://instagram.com/p/1',
        publishedAt: AT,
        guardrailCheck: {
          profileVersion: 2,
          checkedAt: AT,
          findings: [
            { kind: 'avoid_term', term: 'รักษา', field: 'body', index: null, start: 0, end: 5 },
            { kind: 'avoid_term', term: 'รักษา', field: 'hashtags', index: 1, start: 0, end: 5 },
          ],
          missingDisclaimers: [],
          truncated: false,
        },
        review: {
          approvalId: 'a-1',
          submittedAt: AT,
          submittedBy: { type: 'user', id: MEMBER_ID },
        },
        teamPass: { by: MEMBER_ID, at: AT },
        decision: { outcome: 'approved', by: MEMBER_ID, side: 'client', at: AT, comment: 'ดี' },
      }),
    );
    expect(dto).toMatchObject({
      mediaNotes: 'คลิป session',
      plannedAt: AT.toISOString(),
      publishedAt: AT.toISOString(),
      guardrailCheck: {
        checkedAt: AT.toISOString(),
        findings: [
          { field: 'body', start: 0, end: 5 },
          { field: 'hashtags', index: 1 },
        ],
      },
      review: { approvalId: 'a-1', submittedAt: AT.toISOString() },
      teamPass: { by: MEMBER_ID, at: AT.toISOString() },
      decision: { outcome: 'approved', side: 'client', comment: 'ดี', at: AT.toISOString() },
      allowedActions: ['archive'],
    });
    expect(dto.guardrailCheck?.findings[0]).not.toHaveProperty('index');
    const silent = toContentItemDto(
      item({
        decision: { outcome: 'approved', by: MEMBER_ID, side: null, at: AT, comment: null },
      }),
    );
    expect(silent.decision).not.toHaveProperty('comment');
    expect(silent.decision).not.toHaveProperty('side');
  });

  it('offers the client only its own decision', () => {
    const waiting = item({ status: 'client_review' });
    expect(toContentItemDto(waiting, null, 'client').allowedActions).toEqual([
      'approve',
      'request_changes',
    ]);
    const approved = item({ status: 'approved' });
    expect(toContentItemDto(approved, null, 'client').allowedActions).toEqual([]);
    expect(toContentItemDto(approved).allowedActions).toContain('schedule');
  });
});

describe('the creator brief and the tracking link (ADR 0040)', () => {
  const pages = {
    default: 'https://brand.example/',
    line_add: null,
    booking_request: 'https://brand.example/book',
    quote_request: null,
    b2b_quote: null,
    phone_call: null,
    form_lead: null,
    purchase: null,
  };

  it('shows the brief, the campaign and the link to the goal’s landing page', () => {
    const dto = toContentItemDto(
      item({
        goal: 'booking_request',
        hook: 'นอนดึก?',
        hookType: 'question',
        trendSignalIds: ['01938f3e-0000-7000-8000-0000000000f1'],
        variantGroup: 'g1',
        variantLabel: 'a',
        personaId: '01938f3e-0000-7000-8000-0000000000e3',
      }),
      pages,
    );
    expect(dto).toMatchObject({
      goal: 'booking_request',
      hook: 'นอนดึก?',
      hookType: 'question',
      trendSignalIds: ['01938f3e-0000-7000-8000-0000000000f1'],
      variantGroup: 'g1',
      variantLabel: 'a',
      personaId: '01938f3e-0000-7000-8000-0000000000e3',
      campaign: 'ct-0000000000c1',
      trackingLink:
        'https://brand.example/book?utm_source=instagram&utm_medium=social&utm_campaign=ct-0000000000c1&utm_content=a',
    });
    expect(
      toContentItemDto(item({ channel: 'website', format: 'blog_post' }), pages),
    ).not.toHaveProperty('trackingLink');
    expect(toContentItemDto(item(), null)).not.toHaveProperty('trackingLink');
    expect(toContentItemDto(item(), null)).not.toHaveProperty('personaId');
  });

  it('passes the brief through as input', () => {
    expect(
      toFieldsInput({
        goal: 'line_add',
        hook: null,
        hookType: 'story',
        trendSignalIds: ['x'],
        variantGroup: null,
        variantLabel: 'b',
        personaId: null,
      }),
    ).toMatchObject({
      personaId: null,
      goal: 'line_add',
      hook: null,
      hookType: 'story',
      trendSignalIds: ['x'],
      variantGroup: null,
      variantLabel: 'b',
    });
  });
});

describe('toFieldsInput', () => {
  it('turns ISO times into instants and keeps null and absent apart', () => {
    expect(toFieldsInput({ plannedAt: '2026-12-04T19:00:00+07:00' }).plannedAt).toEqual(
      new Date('2026-12-04T12:00:00.000Z'),
    );
    expect(toFieldsInput({ plannedAt: null }).plannedAt).toBeNull();
    expect(toFieldsInput({}).plannedAt).toBeUndefined();
  });
});

describe('createContentAdapter', () => {
  function service() {
    const moved = vi.fn().mockResolvedValue(ok(item()));
    const mocks = {
      createItem: vi.fn().mockResolvedValue(ok(item())),
      getItem: vi.fn().mockResolvedValue(ok({ item: item(), metrics: METRICS })),
      reviewRounds: vi.fn().mockResolvedValue(
        ok([
          {
            round: 2,
            outcome: 'changes_requested',
            decidedAt: AT,
            side: 'client',
            comment: 'ขอราคาเดิม',
            shown: { body: 'เจล 790 บาท', hashtags: ['เล็บเจล'], files: [] },
          },
          { round: 1, outcome: 'approved', decidedAt: AT, side: null, comment: null, shown: null },
        ]),
      ),
      listItems: vi.fn().mockResolvedValue(
        ok({
          items: [item()],
          nextBefore: ITEM,
          media: new Map([
            [
              ITEM,
              {
                coverId: null,
                storyId: null,
                clipId: 'clip',
                clips: 1,
                feed: 0,
                stories: 0,
                bytes: 9,
              },
            ],
          ]),
        }),
      ),
      updateItem: moved,
      checkGuardrails: vi.fn().mockResolvedValue(
        ok({
          profileVersion: 1,
          checkedAt: AT,
          findings: [],
          missingDisclaimers: [],
          truncated: false,
        }),
      ),
      startDraft: moved,
      submit: moved,
      approve: moved,
      passToClient: moved,
      requestChanges: moved,
      schedule: moved,
      unschedule: moved,
      publish: moved,
      archive: moved,
      revise: moved,
      calendar: vi.fn().mockResolvedValue(
        ok({
          window: { period: 'week', from: '2026-11-30', to: '2026-12-07', start: AT, end: AT },
          items: [item()],
        }),
      ),
      recordMetrics: vi.fn().mockResolvedValue(ok(METRICS)),
      metricsSummary: vi.fn().mockResolvedValue(ok([])),
    };
    return { mocks, fake: mocks as unknown as ContentService };
  }

  const acting = {
    tenantId: TENANT,
    brandId: BRAND,
    itemId: ITEM,
    actor: { type: 'user', id: MEMBER_ID },
  };

  it('acts as the signed-in user and routes each simple action to its use case', async () => {
    const { mocks, fake } = service();
    const adapter = createContentAdapter(fake);
    for (const action of ['start_draft', 'submit', 'unschedule', 'archive', 'revise'] as const) {
      expect((await adapter.act(SCOPE, BRAND, ITEM, action)).ok).toBe(true);
    }
    for (const name of ['startDraft', 'submit', 'unschedule', 'archive', 'revise'] as const) {
      expect(mocks[name]).toHaveBeenCalledWith(acting);
    }
  });

  it('decides as the user, with an empty comment when changes come without one', async () => {
    const { mocks, fake } = service();
    const adapter = createContentAdapter(fake);
    await adapter.decide(SCOPE, BRAND, ITEM, {
      outcome: 'approve',
      comment: 'ดี',
      soundHeard: true,
    });
    await adapter.decide(SCOPE, BRAND, ITEM, { outcome: 'request_changes' });
    const passing = { tenantId: TENANT, brandId: BRAND, itemId: ITEM, userId: MEMBER_ID };
    const deciding = { ...passing, side: 'team' };
    expect(mocks.approve).toHaveBeenCalledWith({
      ...deciding,
      comment: 'ดี',
      soundHeard: true,
    });
    expect(mocks.requestChanges).toHaveBeenCalledWith({ ...deciding, comment: '' });
    await adapter.passToClient(SCOPE, BRAND, ITEM, true);
    expect(mocks.passToClient).toHaveBeenCalledWith({ ...passing, soundHeard: true });
  });

  it('maps the reads, the schedule, the publication and the results', async () => {
    const { mocks, fake } = service();
    const adapter = createContentAdapter(fake);
    expect(await adapter.listItems(SCOPE, BRAND, { limit: 5 })).toMatchObject({
      ok: true,
      value: {
        items: [{ id: ITEM, media: { clipId: 'clip', clips: 1, feed: 0, stories: 0, bytes: 9 } }],
        nextBefore: ITEM,
      },
    });
    expect(mocks.listItems).toHaveBeenCalledWith(expect.objectContaining({ side: 'team' }));
    expect(await adapter.getItem(SCOPE, BRAND, ITEM)).toMatchObject({
      ok: true,
      value: { id: ITEM, metrics: { reach: 10, recordedAt: AT.toISOString() } },
    });
    expect(
      await adapter.calendar(SCOPE, BRAND, { period: 'week', date: '2026-12-02' }),
    ).toMatchObject({
      ok: true,
      value: { period: 'week', from: '2026-11-30', to: '2026-12-07', items: [{}] },
    });
    expect(await adapter.checkGuardrails(SCOPE, BRAND, ITEM)).toMatchObject({
      ok: true,
      value: { checkedAt: AT.toISOString() },
    });
    await adapter.createItem(SCOPE, BRAND, { status: 'idea', title: 'x' });
    expect(mocks.createItem).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'idea', actor: { type: 'user', id: MEMBER_ID } }),
    );
    await adapter.updateItem(SCOPE, BRAND, ITEM, { mediaNotes: null });
    expect(mocks.updateItem).toHaveBeenCalledWith(
      expect.objectContaining({ input: expect.objectContaining({ mediaNotes: null }) as unknown }),
    );
    await adapter.schedule(SCOPE, BRAND, ITEM, '2026-12-04T19:00:00+07:00');
    expect(mocks.schedule).toHaveBeenCalledWith({
      ...acting,
      plannedAt: new Date('2026-12-04T12:00:00.000Z'),
    });
    await adapter.publish(SCOPE, BRAND, ITEM, { liveUrl: 'https://x.com/1' });
    await adapter.publish(SCOPE, BRAND, ITEM, {
      liveUrl: 'https://x.com/1',
      publishedAt: '2026-12-02T03:00:00Z',
    });
    expect(mocks.publish).toHaveBeenCalledWith({
      ...acting,
      liveUrl: 'https://x.com/1',
      publishedAt: undefined,
    });
    expect(mocks.publish).toHaveBeenCalledWith({
      ...acting,
      liveUrl: 'https://x.com/1',
      publishedAt: AT,
    });
    expect(
      await adapter.recordMetrics(SCOPE, BRAND, ITEM, {
        reach: 1,
        engagements: 1,
        linkClicks: 1,
        bookings: 1,
      }),
    ).toMatchObject({ ok: true, value: { recordedBy: { id: MEMBER_ID } } });
    expect(
      await adapter.metricsSummary(SCOPE, BRAND, { from: '2026-12-01', to: '2026-12-02' }),
    ).toEqual({ ok: true, value: [] });
  });

  it('links every item it returns to the brand’s landing pages, read once per request', async () => {
    const { fake } = service();
    const landingPages = vi.fn().mockResolvedValue({
      default: 'https://brand.example/',
      line_add: null,
      booking_request: null,
      b2b_quote: null,
    });
    const adapter = createContentAdapter(fake, { landingPages });
    const listed = await adapter.listItems(SCOPE, BRAND, { limit: 5 });
    expect(listed.ok && listed.value.items[0]?.trackingLink).toBe(
      'https://brand.example/?utm_source=instagram&utm_medium=social&utm_campaign=ct-0000000000c1',
    );
    expect(landingPages).toHaveBeenCalledTimes(1);
    expect(landingPages).toHaveBeenCalledWith({ tenantId: TENANT, brandId: BRAND });
  });

  it('maps the review rounds as the viewer sees them, leaving out what an old round never kept', async () => {
    const { mocks, fake } = service();
    const adapter = createContentAdapter(fake);
    const client = { ...SCOPE, side: 'client' as const };
    expect(await adapter.reviewRounds(client, BRAND, ITEM)).toEqual(
      ok([
        {
          round: 2,
          outcome: 'changes_requested',
          decidedAt: AT.toISOString(),
          side: 'client',
          comment: 'ขอราคาเดิม',
          shown: { body: 'เจล 790 บาท', hashtags: ['เล็บเจล'], files: [] },
        },
        { round: 1, outcome: 'approved', decidedAt: AT.toISOString() },
      ]),
    );
    expect(mocks.reviewRounds).toHaveBeenCalledWith({
      tenantId: TENANT,
      brandId: BRAND,
      itemId: ITEM,
      side: 'client',
    });
  });

  it('passes module failures through untouched', async () => {
    const { mocks, fake } = service();
    mocks.getItem.mockResolvedValueOnce(err(new AppError('NOT_FOUND', 'gone')));
    const adapter = createContentAdapter(fake);
    expect(await adapter.getItem(SCOPE, BRAND, ITEM)).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });
});
