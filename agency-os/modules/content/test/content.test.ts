/** The Content Engine against PostgreSQL 17: lifecycle, reviews, RLS, constraints and audit. */
import { verifyAuditChain } from '@agency-os/audit';
import { createDatabase, withAccessScope, type Database } from '@agency-os/db';
import { uuidV7Generator, type TenantId, type UserId } from '@agency-os/kernel';
import type { BrandModelFacts } from '@agency-os/onboarding/contract';
import { ManualClock, withClient } from '@agency-os/testing';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createContentService, type ContentService } from '../src/application/content-service.js';
import type { BrandSource } from '../src/application/ports.js';
import type { BrandId, ContentFieldsInput, ContentItem } from '../src/domain/content-item.js';
import type { GuardrailRules } from '../src/domain/guardrails.js';
import {
  createKyselyContentUnitOfWork,
  toContentItem,
  toGuardrailCheck,
} from '../src/infrastructure/kysely-content.js';
import type { PersonaCheck } from '../src/application/ports.js';
import { createContentInsightsReader } from '../src/infrastructure/kysely-content-insights.js';

const { adminUrl, appUrl } = inject('postgres');
const ids = uuidV7Generator;
const NOW = '2026-12-02T03:00:00.000Z';
const WRITER = { type: 'agent' as const, id: 'claude-chat:user-1' };

interface Ref {
  tenantId: TenantId;
  brandId: BrandId;
  reviewer: UserId;
}

const RULES: GuardrailRules = {
  profileVersion: 4,
  prohibitedClaims: ['รักษาโรค'],
  avoidTerms: ['หายขาด'],
  requiredDisclaimers: ['ไม่ใช่การรักษาทางการแพทย์'],
};

async function newBrand(): Promise<Ref> {
  const tenantId = ids.next<'TenantId'>();
  const brandId = ids.next<'BrandId'>();
  const reviewer = ids.next<'UserId'>();
  const suffix = randomBytes(5).toString('hex');
  await withClient(adminUrl, async (client) => {
    await client.query('INSERT INTO core.tenants (id, slug, name) VALUES ($1, $2, $2)', [
      tenantId,
      `ct-${suffix}`,
    ]);
    await client.query('INSERT INTO brand_brain.brands (id, tenant_id, name) VALUES ($1, $2, $3)', [
      brandId,
      tenantId,
      'Brand',
    ]);
    await client.query(
      'INSERT INTO core.users (id, idp_subject, email, display_name) VALUES ($1, $2, $3, $4)',
      [reviewer, `idp|${suffix}`, `${suffix}@example.com`, 'Reviewer'],
    );
  });
  return { tenantId, brandId, reviewer };
}

const draft = (overrides: ContentFieldsInput = {}): ContentFieldsInput => ({
  format: 'caption',
  channel: 'instagram',
  audience: 'b2c',
  language: 'th',
  title: 'Sound bath วันอาทิตย์',
  body: 'ผ่อนคลายกับเสียงชามร้อง ช่วยรักษาโรคนอนไม่หลับ หายขาด',
  hashtags: ['soundbath'],
  ...overrides,
});

const admin = <T>(sql: string, params: unknown[]) =>
  withClient(adminUrl, async (client) => (await client.query<T & object>(sql, params)).rows);

const auditOf = (tenantId: TenantId) =>
  admin<{ action: string; metadata: Record<string, unknown> }>(
    'SELECT action, metadata FROM core.audit_events WHERE tenant_id = $1 ORDER BY seq',
    [tenantId],
  );

const outboxOf = (tenantId: TenantId) =>
  admin<{ event_type: string; payload: Record<string, unknown> }>(
    'SELECT event_type, payload FROM core.outbox_events WHERE tenant_id = $1 ORDER BY created_at, id',
    [tenantId],
  );

const approvalOf = (id: string) =>
  admin<{
    kind: string;
    status: string;
    subject_id: string;
    decided_by: string | null;
    decision_note: string | null;
    payload: Record<string, unknown>;
  }>(
    'SELECT kind, status, subject_id, decided_by, decision_note, payload FROM core.approval_requests WHERE id = $1',
    [id],
  ).then((rows) => rows[0]);

function value<T>(result: { ok: true; value: T } | { ok: false; error: Error }): T {
  if (!result.ok) throw result.error;
  return result.value;
}

describe('content (PostgreSQL)', () => {
  let db: Database;
  let service: ContentService;
  const clock = new ManualClock(NOW);
  const brands = {
    known: new Set<string>(),
    rules: new Map<string, GuardrailRules | null>(),
    models: new Map<string, BrandModelFacts>(),
  };
  const brandSource: BrandSource = {
    brandExists: (ref) => Promise.resolve(brands.known.has(ref.brandId)),
    approvedGuardrails: (ref) => Promise.resolve(brands.rules.get(ref.brandId) ?? null),
    businessModel: (ref) =>
      Promise.resolve(
        brands.known.has(ref.brandId)
          ? (brands.models.get(ref.brandId) ?? { businessModel: null, claimPacks: [] })
          : null,
      ),
  };

  beforeAll(() => {
    db = createDatabase({
      connectionString: appUrl,
      applicationName: 'content-tests',
      maxConnections: 6,
      connectionTimeoutMs: 5_000,
      idleTimeoutMs: 1_000,
      statementTimeoutMs: 10_000,
      lockTimeoutMs: 2_000,
      idleInTransactionTimeoutMs: 10_000,
      tls: 'disabled',
    });
    service = createContentService({
      uow: createKyselyContentUnitOfWork({ db, ids, clock }),
      brands: brandSource,
      ids,
      clock,
    });
  });

  afterAll(async () => {
    await db.destroy();
  });

  async function brand(
    rules: GuardrailRules | null = RULES,
    model?: BrandModelFacts,
  ): Promise<Ref> {
    const ref = await newBrand();
    brands.known.add(ref.brandId);
    brands.rules.set(ref.brandId, rules);
    if (model !== undefined) brands.models.set(ref.brandId, model);
    return ref;
  }

  async function created(
    ref: Ref,
    overrides: ContentFieldsInput = {},
    status: 'idea' | 'draft' = 'draft',
  ) {
    return value(
      await service.createItem({
        tenantId: ref.tenantId,
        brandId: ref.brandId,
        input: draft(overrides),
        status,
        actor: WRITER,
      }),
    );
  }

  const at = (ref: Ref, item: ContentItem) => ({
    tenantId: ref.tenantId,
    brandId: ref.brandId,
    itemId: item.id,
    actor: WRITER,
    side: 'team' as const,
  });

  it("keeps an item's goal inside the brand's playbook (ADR 0049)", async () => {
    const solar = await brand(
      { ...RULES, claimPacks: ['financial_return'] },
      { businessModel: 'quote_project', claimPacks: ['financial_return'] },
    );
    const create = (goal: string) =>
      service.createItem({
        tenantId: solar.tenantId,
        brandId: solar.brandId,
        input: draft({ goal }),
        status: 'draft',
        actor: WRITER,
      });
    expect(await create('booking_request')).toMatchObject({
      ok: false,
      error: {
        code: 'CONFLICT',
        details: { reason: 'goal_not_in_playbook', goal: 'booking_request' },
      },
    });
    const item = value(await create('quote_request'));
    expect(item.goal).toBe('quote_request');
    const ats = at(solar, item);
    expect(await service.updateItem({ ...ats, input: { goal: 'purchase' } })).toMatchObject({
      ok: false,
      error: { details: { reason: 'goal_not_in_playbook' } },
    });
    expect(value(await service.updateItem({ ...ats, input: { goal: 'phone_call' } })).goal).toBe(
      'phone_call',
    );

    // The brand changes its model: the item keeps its old goal while other fields change.
    brands.models.set(solar.brandId, { businessModel: 'ecommerce', claimPacks: [] });
    expect(value(await service.updateItem({ ...ats, input: { title: 'ใหม่' } })).goal).toBe(
      'phone_call',
    );

    // Pack findings are stored with the check and read back.
    value(await service.updateItem({ ...ats, input: { body: 'ติดแล้วคืนทุนแน่นอน ประหยัดค่าไฟ' } }));
    const checked = value(await service.checkGuardrails(ats));
    expect(checked.findings.map((finding) => finding.kind)).toEqual([
      'pack_claim',
      'unframed_estimate',
    ]);
    const reread = value(await service.getItem(ats));
    expect(reread.item.guardrailCheck?.findings.map((finding) => finding.kind)).toEqual([
      'pack_claim',
      'unframed_estimate',
    ]);
  });

  it('refuses to edit an item of a brand the tenant does not have', async () => {
    const ref = await brand();
    const item = await created(ref);
    brands.known.delete(ref.brandId);
    expect(await service.updateItem({ ...at(ref, item), input: { title: 'x' } })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    brands.known.add(ref.brandId);
  });

  it('runs an item from draft through review, schedule and publication, with audit and outbox', async () => {
    const ref = await brand();
    const item = await created(ref);
    expect(item).toMatchObject({ status: 'draft', hashtags: ['soundbath'], createdBy: WRITER });

    const submitted = value(await service.submit(at(ref, item)));
    expect(submitted.status).toBe('in_review');
    expect(submitted.guardrailCheck).toMatchObject({
      profileVersion: 4,
      findings: [
        { kind: 'prohibited_claim', term: 'รักษาโรค', field: 'body' },
        { kind: 'avoid_term', term: 'หายขาด', field: 'body' },
      ],
      missingDisclaimers: ['ไม่ใช่การรักษาทางการแพทย์'],
    });
    const approvalId = submitted.review?.approvalId ?? '';
    expect(await approvalOf(approvalId)).toMatchObject({
      kind: 'content.review',
      status: 'pending',
      subject_id: item.id,
      payload: { itemId: item.id, findings: 2, missingDisclaimers: 1, format: 'caption' },
    });

    const approved = value(
      await service.approve({ ...at(ref, item), userId: ref.reviewer, comment: 'โอเค เผยแพร่ได้' }),
    );
    expect(approved.decision).toMatchObject({ outcome: 'approved', by: ref.reviewer });
    expect(await approvalOf(approvalId)).toMatchObject({
      status: 'approved',
      decided_by: ref.reviewer,
      decision_note: 'โอเค เผยแพร่ได้',
    });

    const plannedAt = new Date('2026-12-04T12:00:00.000Z');
    expect(value(await service.schedule({ ...at(ref, item), plannedAt }))).toMatchObject({
      status: 'scheduled',
      plannedAt,
    });
    const published = value(
      await service.publish({ ...at(ref, item), liveUrl: 'https://www.instagram.com/p/abc/' }),
    );
    expect(published).toMatchObject({
      status: 'published',
      liveUrl: 'https://www.instagram.com/p/abc/',
      publishedAt: new Date(NOW),
    });
    expect(value(await service.getItem({ ...ref, side: 'team', itemId: item.id }))).toEqual({
      item: published,
      metrics: null,
    });

    const audit = await auditOf(ref.tenantId);
    expect(audit.map((event) => event.action)).toEqual([
      'content.item_created',
      'approval.requested',
      'content.submitted',
      'approval.approved',
      'content.approved',
      'content.scheduled',
      'content.published',
    ]);
    // The words never reach the audit log; ids, statuses and counts do.
    expect(JSON.stringify(audit)).not.toContain('ชามร้อง');
    expect(JSON.stringify(audit)).not.toContain('โอเค');
    expect(audit[2]?.metadata).toEqual({
      itemId: item.id,
      brandId: ref.brandId,
      from: 'draft',
      to: 'in_review',
      approvalId,
      profileVersion: 4,
      findings: 2,
      missingDisclaimers: 1,
      truncated: false,
    });
    expect(await outboxOf(ref.tenantId)).toEqual([
      {
        event_type: 'approval.requested',
        payload: { approvalId, kind: 'content.review', expiresAt: null },
      },
      {
        event_type: 'content.submitted',
        payload: { itemId: item.id, brandId: ref.brandId, approvalId },
      },
      {
        event_type: 'approval.decided',
        payload: {
          approvalId,
          kind: 'content.review',
          subject: { type: 'content_item', id: item.id },
          decision: 'approve',
          decidedBy: ref.reviewer,
        },
      },
      {
        event_type: 'content.approved',
        payload: { itemId: item.id, brandId: ref.brandId, approvalId },
      },
      { event_type: 'content.published', payload: { itemId: item.id, brandId: ref.brandId } },
    ]);
    const chain = await withAccessScope(db, { tenantId: ref.tenantId }, (trx) =>
      verifyAuditChain(trx, ref.tenantId),
    );
    expect(chain).toMatchObject({ ok: true });
  });

  it('sends an item back with a comment, takes the edit and opens a new review', async () => {
    const ref = await brand();
    const item = await created(ref);
    const first = value(await service.submit(at(ref, item))).review?.approvalId ?? '';
    const back = value(
      await service.requestChanges({
        ...at(ref, item),
        userId: ref.reviewer,
        comment: 'ตัดคำว่ารักษาโรค',
      }),
    );
    expect(back).toMatchObject({
      status: 'changes_requested',
      decision: { outcome: 'changes_requested', comment: 'ตัดคำว่ารักษาโรค' },
    });
    expect(await approvalOf(first)).toMatchObject({
      status: 'rejected',
      decision_note: 'ตัดคำว่ารักษาโรค',
    });

    const edited = value(
      await service.updateItem({
        ...at(ref, item),
        input: { body: 'ผ่อนคลายกับเสียงชามร้อง ไม่ใช่การรักษาทางการแพทย์' },
      }),
    );
    expect(edited).toMatchObject({ status: 'changes_requested', guardrailCheck: null });
    const again = value(await service.submit(at(ref, item)));
    expect(again.guardrailCheck).toMatchObject({ findings: [], missingDisclaimers: [] });
    expect(again.review?.approvalId).not.toBe(first);
    expect(again.decision).toBeNull();
    const audit = await auditOf(ref.tenantId);
    expect(audit.find((event) => event.action === 'content.item_updated')?.metadata).toEqual({
      itemId: item.id,
      brandId: ref.brandId,
      fields: ['body'],
    });
  });

  it('shows the client an item only after the team, and records whose decision it was', async () => {
    const ref = await brand();
    const item = await created(ref, { plannedAt: new Date('2026-12-04T05:00:00Z') });
    const team = { ...at(ref, item), userId: ref.reviewer };
    const client = { ...team, side: 'client' as const };
    const seen = async () => ({
      item: (await service.getItem(client)).ok,
      listed: value(await service.listItems({ ...ref, side: 'client', limit: 10 })).items.length,
      planned: value(
        await service.calendar({ ...ref, side: 'client', period: 'week', date: '2026-12-04' }),
      ).items.length,
    });
    const hidden = { item: false, listed: 0, planned: 0 };
    const notFound = { ok: false, error: { code: 'NOT_FOUND' } };
    expect(await seen()).toEqual(hidden);
    const approvalId = value(await service.submit(team)).review?.approvalId ?? '';
    expect(await seen()).toEqual(hidden);
    expect(await service.approve(client)).toMatchObject(notFound);
    expect(await service.requestChanges({ ...client, comment: 'x' })).toMatchObject(notFound);
    // Asking for a status of the team's gives nothing, not an error that confirms it exists.
    const asked = { ...ref, side: 'client' as const, limit: 10, status: 'in_review' as const };
    expect(value(await service.listItems(asked)).items).toEqual([]);

    const passed = value(await service.passToClient(team));
    expect(passed).toMatchObject({
      status: 'client_review',
      teamPass: { by: ref.reviewer, at: new Date(NOW) },
    });
    expect(await seen()).toEqual({ item: true, listed: 1, planned: 1 });
    // One approval request stays open through both looks.
    expect(await approvalOf(approvalId)).toMatchObject({ status: 'pending' });
    expect(await service.passToClient(team)).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT' },
    });

    const approved = value(await service.approve({ ...client, comment: 'สวยแล้ว' }));
    expect(approved).toMatchObject({
      status: 'approved',
      decision: { side: 'client', by: ref.reviewer, comment: 'สวยแล้ว' },
      teamPass: { by: ref.reviewer },
    });
    expect(value(await service.getItem(client)).item).toEqual(approved);
    expect(await approvalOf(approvalId)).toMatchObject({ status: 'approved' });
    const audit = await auditOf(ref.tenantId);
    expect(audit.map((event) => event.action)).toContain('content.passed_to_client');
    expect(audit.at(-1)).toMatchObject({
      action: 'content.approved',
      metadata: { from: 'client_review', to: 'approved', approvalId, side: 'client' },
    });
  });

  it('hides an item again when the client or the team sends it back', async () => {
    const ref = await brand();
    const item = await created(ref);
    const team = { ...at(ref, item), userId: ref.reviewer };
    const client = { ...team, side: 'client' as const };
    for (const side of [client, team]) {
      value(await service.submit(team));
      value(await service.passToClient(team));
      const back = value(await service.requestChanges({ ...side, comment: 'เปลี่ยนรูปแรก' }));
      expect(back.decision?.side).toBe(side.side);
      expect(await service.getItem(client)).toMatchObject({ ok: false });
    }
  });

  it('keeps what each round showed and who decided it; the client reads only their own', async () => {
    const ref = await brand();
    const item = await created(ref, { body: 'เจล 750 บาท', hashtags: ['เล็บเจล'] });
    const team = { ...at(ref, item), userId: ref.reviewer };
    const client = { ...team, side: 'client' as const };
    const notFound = { ok: false, error: { code: 'NOT_FOUND' } };

    // Round 1: the team sends it back with a note of its own.
    value(await service.submit(team));
    value(await service.requestChanges({ ...team, comment: 'สีพื้นหลังจืดไป' }));
    expect(await service.reviewRounds(client)).toMatchObject(notFound);
    value(await service.updateItem({ ...at(ref, item), input: { body: 'เจล 790 บาท' } }));

    // Round 2: the client sends it back.
    value(await service.submit(team));
    value(await service.passToClient(team));
    value(await service.requestChanges({ ...client, comment: 'ขอราคา 750 เหมือนเดิม' }));
    value(await service.updateItem({ ...at(ref, item), input: { body: 'เจล 750 บาท ทุกสี' } }));

    // Round 3: open, in front of the client.
    value(await service.submit(team));
    value(await service.passToClient(team));
    const forClient = value(await service.reviewRounds(client));
    expect(forClient).toEqual([
      {
        round: 2,
        outcome: 'changes_requested',
        decidedAt: new Date(NOW),
        side: 'client',
        comment: 'ขอราคา 750 เหมือนเดิม',
        shown: { body: 'เจล 790 บาท', hashtags: ['เล็บเจล'], files: [] },
      },
    ]);
    const forTeam = value(await service.reviewRounds({ ...team, side: 'team' }));
    expect(forTeam.map(({ round, side, comment }) => ({ round, side, comment }))).toEqual([
      { round: 2, side: 'client', comment: 'ขอราคา 750 เหมือนเดิม' },
      { round: 1, side: 'team', comment: 'สีพื้นหลังจืดไป' },
    ]);
    expect(forTeam[1]?.shown?.body).toBe('เจล 750 บาท');

    // An approval is a round too, with or without words.
    value(await service.approve(client));
    expect(
      value(await service.reviewRounds(client)).map(({ round, outcome, comment }) => ({
        round,
        outcome,
        comment,
      })),
    ).toEqual([
      { round: 3, outcome: 'approved', comment: null },
      { round: 2, outcome: 'changes_requested', comment: 'ขอราคา 750 เหมือนเดิม' },
    ]);
    expect(await service.reviewRounds({ ...client, itemId: ids.next() })).toMatchObject(notFound);
  });

  it('refuses transitions the lifecycle does not allow, and decisions on another kind', async () => {
    const ref = await brand();
    const idea = await created(ref, { body: '' }, 'idea');
    expect(await service.submit(at(ref, idea))).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT', details: { status: 'idea', action: 'submit' } },
    });
    value(await service.startDraft(at(ref, idea)));
    expect(await service.submit(at(ref, idea))).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED', details: { field: 'body' } },
    });
    expect(await service.approve({ ...at(ref, idea), userId: ref.reviewer })).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT' },
    });

    const inReview = await created(ref);
    value(await service.submit(at(ref, inReview)));
    expect(await service.updateItem({ ...at(ref, inReview), input: { title: 'x' } })).toMatchObject(
      { ok: false, error: { code: 'CONFLICT', details: { action: 'edit' } } },
    );
    expect(await service.archive(at(ref, inReview))).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT' },
    });
    expect(await service.checkGuardrails(at(ref, inReview))).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT', details: { action: 'check' } },
    });
    // Nothing above wrote anything beyond the two creates, the draft start and the one review.
    expect((await auditOf(ref.tenantId)).map((event) => event.action)).toEqual([
      'content.item_created',
      'content.draft_started',
      'content.item_created',
      'approval.requested',
      'content.submitted',
    ]);
  });

  it('refuses review without an approved profile, but still stores nothing', async () => {
    const ref = await brand(null);
    const item = await created(ref);
    for (const result of [
      await service.submit(at(ref, item)),
      await service.checkGuardrails(at(ref, item)),
    ]) {
      expect(result).toMatchObject({
        ok: false,
        error: { code: 'CONFLICT', details: { reason: 'no_approved_profile' } },
      });
    }
    expect(
      value(await service.getItem({ ...ref, side: 'team', itemId: item.id })).item.status,
    ).toBe('draft');
  });

  it('stores a guardrail check on a draft and reads it back exactly', async () => {
    const ref = await brand();
    const item = await created(ref, { hashtags: ['รักษาโรค'], mediaNotes: 'ใช้คลิปหายขาด' });
    const check = value(await service.checkGuardrails(at(ref, item)));
    expect(check.findings.map((finding) => [finding.field, finding.index])).toEqual([
      ['body', null],
      ['body', null],
      ['hashtags', 0],
      ['media_notes', null],
    ]);
    const stored = value(await service.getItem({ ...ref, side: 'team', itemId: item.id })).item
      .guardrailCheck;
    expect(stored).toEqual(check);
    expect((await auditOf(ref.tenantId)).at(-1)).toMatchObject({
      action: 'content.guardrails_checked',
      metadata: { findings: 4, missingDisclaimers: 1 },
    });
  });

  it('leaves the item unchanged and unaudited when an edit changes nothing', async () => {
    const ref = await brand();
    const item = await created(ref);
    const same = value(
      await service.updateItem({ ...at(ref, item), input: { title: item.title } }),
    );
    expect(same).toEqual(item);
    expect((await auditOf(ref.tenantId)).map((event) => event.action)).toEqual([
      'content.item_created',
    ]);
    expect(
      await service.updateItem({ ...at(ref, item), input: { channel: 'website' } }),
    ).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED', details: { field: 'channel' } },
    });
  });

  it('lists a brand newest first, by status, page by page, without archived items', async () => {
    const ref = await brand();
    const a = await created(ref, { title: 'A' }, 'idea');
    const b = await created(ref, { title: 'B' });
    const c = await created(ref, { title: 'C' });
    value(await service.archive(at(ref, a)));
    const page = value(await service.listItems({ ...ref, side: 'team', limit: 1 }));
    expect(page.items.map((item) => item.title)).toEqual(['C']);
    expect(page.nextBefore).toBe(c.id);
    const rest = value(
      await service.listItems({ ...ref, side: 'team', limit: 10, before: page.nextBefore }),
    );
    expect(rest).toEqual({ items: [expect.objectContaining({ id: b.id })], media: new Map() });
    const archived = value(
      await service.listItems({ ...ref, side: 'team', limit: 10, status: 'archived' }),
    );
    expect(archived.items.map((item) => item.id)).toEqual([a.id]);
    expect(await service.listItems({ ...ref, side: 'team', limit: 0 })).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED' },
    });
  });

  it('shows the week and the month planned in Bangkok time, without archived items', async () => {
    const ref = await brand();
    // Monday 2026-11-30 00:30 in Bangkok is still Sunday in UTC.
    const monday = await created(ref, {
      title: 'Mon',
      plannedAt: new Date('2026-11-29T17:30:00Z'),
    });
    const sunday = await created(ref, {
      title: 'Sun',
      plannedAt: new Date('2026-12-06T16:59:00Z'),
    });
    await created(ref, { title: 'Next Mon', plannedAt: new Date('2026-12-06T17:00:00Z') });
    await created(ref, { title: 'Unplanned' });
    const gone = await created(ref, { title: 'Gone', plannedAt: new Date('2026-12-02T05:00:00Z') });
    value(await service.archive(at(ref, gone)));
    const week = value(
      await service.calendar({ ...ref, side: 'team', period: 'week', date: '2026-12-02' }),
    );
    expect(week.window).toMatchObject({ from: '2026-11-30', to: '2026-12-07' });
    expect(week.items.map((item) => item.id)).toEqual([monday.id, sunday.id]);
    const month = value(
      await service.calendar({ ...ref, side: 'team', period: 'month', date: '2026-12-15' }),
    );
    expect(month.items.map((item) => item.title)).toEqual(['Sun', 'Next Mon']);
    expect(
      await service.calendar({ ...ref, side: 'team', period: 'week', date: '2026-02-30' }),
    ).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED' },
    });
  });

  it('records results for published items only and sums them per format and channel', async () => {
    const ref = await brand();
    async function publishedItem(overrides: ContentFieldsInput) {
      const item = await created(ref, overrides);
      value(await service.submit(at(ref, item)));
      value(await service.approve({ ...at(ref, item), userId: ref.reviewer }));
      value(await service.publish({ ...at(ref, item), liveUrl: 'https://example.com/p' }));
      return item;
    }
    const reel = await publishedItem({ format: 'reel_script', channel: 'tiktok' });
    const caption = await publishedItem({});
    const unmeasured = await publishedItem({});
    const notYet = await created(ref);

    expect(
      await service.recordMetrics({
        ...at(ref, notYet),
        metrics: { reach: 1, engagements: 0, linkClicks: 0, bookings: 0 },
      }),
    ).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    expect(
      await service.recordMetrics({
        ...at(ref, reel),
        metrics: { reach: -1, engagements: 0, linkClicks: 0, bookings: 0 },
      }),
    ).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED', details: { field: 'reach' } },
    });

    value(
      await service.recordMetrics({
        ...at(ref, reel),
        metrics: { reach: 100, engagements: 10, linkClicks: 1, bookings: 0 },
      }),
    );
    const replaced = value(
      await service.recordMetrics({
        ...at(ref, reel),
        metrics: { reach: 5_000, engagements: 400, linkClicks: 30, bookings: 3 },
      }),
    );
    expect(replaced).toMatchObject({ reach: 5_000, bookings: 3, recordedBy: WRITER });
    value(
      await service.recordMetrics({
        ...at(ref, caption),
        metrics: { reach: 800, engagements: 20, linkClicks: 4, bookings: 1 },
      }),
    );
    expect(
      value(await service.getItem({ ...ref, side: 'team', itemId: reel.id })).metrics,
    ).toMatchObject({
      reach: 5_000,
      engagements: 400,
      linkClicks: 30,
    });
    expect(unmeasured.id).toBeDefined();

    const summary = value(
      await service.metricsSummary({ ...ref, from: '2026-12-01', to: '2026-12-31' }),
    );
    expect(summary).toEqual([
      {
        format: 'caption',
        channel: 'instagram',
        published: 2,
        measured: 1,
        reach: 800,
        engagements: 20,
        linkClicks: 4,
        bookings: 1,
        saves: 0,
        shares: 0,
      },
      {
        format: 'reel_script',
        channel: 'tiktok',
        published: 1,
        measured: 1,
        reach: 5_000,
        engagements: 400,
        linkClicks: 30,
        bookings: 3,
        saves: 0,
        shares: 0,
      },
    ]);
    expect(
      value(await service.metricsSummary({ ...ref, from: '2026-11-01', to: '2026-11-30' })),
    ).toEqual([]);
    expect(
      await service.metricsSummary({ ...ref, from: '2026-12-31', to: '2026-12-01' }),
    ).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED' },
    });
    const audit = await auditOf(ref.tenantId);
    expect(audit.filter((event) => event.action === 'content.metrics_recorded')).toHaveLength(3);
  });

  it('revises approved words back to a draft and unschedules without a new review', async () => {
    const ref = await brand();
    const item = await created(ref);
    value(await service.submit(at(ref, item)));
    value(await service.approve({ ...at(ref, item), userId: ref.reviewer }));
    value(
      await service.schedule({ ...at(ref, item), plannedAt: new Date('2026-12-10T03:00:00Z') }),
    );
    expect(value(await service.unschedule(at(ref, item))).status).toBe('approved');
    expect(value(await service.revise(at(ref, item)))).toMatchObject({
      status: 'draft',
      review: null,
      decision: null,
    });
  });

  it('answers NOT_FOUND for unknown brands and items, and for another tenant (RLS)', async () => {
    const mine = await brand();
    const theirs = await brand();
    const item = await created(theirs);
    const unknownBrand = { ...mine, brandId: ids.next<'BrandId'>() };
    expect(
      await service.createItem({ ...unknownBrand, input: draft(), status: 'idea', actor: WRITER }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    for (const result of [
      await service.listItems({ ...unknownBrand, side: 'team', limit: 10 }),
      await service.calendar({ ...unknownBrand, side: 'team', period: 'week', date: '2026-12-02' }),
      await service.metricsSummary({ ...unknownBrand, from: '2026-12-01', to: '2026-12-02' }),
    ]) {
      expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    }
    // Their item id, my tenant: invisible, even with the right brand id.
    const crossed = {
      tenantId: mine.tenantId,
      brandId: theirs.brandId,
      itemId: item.id,
      side: 'team' as const,
    };
    expect(await service.getItem(crossed)).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    for (const result of [
      await service.updateItem({ ...crossed, actor: WRITER, input: { title: 'x' } }),
      await service.submit({ ...crossed, actor: WRITER }),
      await service.checkGuardrails({ ...crossed, actor: WRITER }),
      await service.archive({ ...crossed, actor: WRITER }),
      await service.passToClient({ ...crossed, userId: mine.reviewer }),
      await service.approve({ ...crossed, userId: mine.reviewer }),
      await service.recordMetrics({
        ...crossed,
        actor: WRITER,
        metrics: { reach: 1, engagements: 1, linkClicks: 1, bookings: 1 },
      }),
    ]) {
      expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    }
    // Nor under one of my own brands.
    expect(await service.getItem({ ...mine, side: 'team', itemId: item.id })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    const visible = await withAccessScope(db, { tenantId: mine.tenantId }, async (trx) => ({
      items: await trx
        .selectFrom('content.items')
        .select('tenant_id')
        .where('tenant_id', '=', theirs.tenantId)
        .execute(),
      metrics: await trx
        .selectFrom('content.item_metrics')
        .select('tenant_id')
        .where('tenant_id', '=', theirs.tenantId)
        .execute(),
    }));
    expect(visible).toEqual({ items: [], metrics: [] });
  });

  it('cannot write or delete rows, even through the application role directly', async () => {
    const mine = await brand();
    const theirs = await brand();
    const item = await created(mine);
    await expect(
      withAccessScope(db, { tenantId: mine.tenantId }, (trx) =>
        trx
          .insertInto('content.items')
          .values({
            id: ids.next(),
            tenant_id: theirs.tenantId,
            brand_id: theirs.brandId,
            format: 'caption',
            channel: 'instagram',
            audience: 'b2c',
            language: 'th',
            title: 'x',
            status: 'idea',
            created_by_type: 'user',
            created_by_id: 'u',
          })
          .execute(),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      withAccessScope(db, { tenantId: mine.tenantId }, (trx) =>
        trx.deleteFrom('content.items').where('id', '=', item.id).execute(),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      withAccessScope(db, { tenantId: mine.tenantId }, (trx) =>
        trx.deleteFrom('content.item_metrics').execute(),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('keeps the creator brief, checks trend signals and records review rounds the growth loop reads', async () => {
    const ref = await brand();
    const known = ids.next();
    const growthClock = new ManualClock(NOW);
    const checked: string[][] = [];
    const briefed = createContentService({
      uow: createKyselyContentUnitOfWork({ db, ids, clock: growthClock }),
      brands: brandSource,
      trendSignals: {
        unknownSignals: (_ref, signalIds) => {
          checked.push([...signalIds]);
          return Promise.resolve(signalIds.filter((id) => id !== known));
        },
      },
      ids,
      clock: growthClock,
    });
    const brief = {
      goal: 'booking_request',
      hook: 'นอนดึกทุกคืน?',
      hookType: 'question',
      trendSignalIds: [known.toUpperCase()],
      variantGroup: 'dec-sleep',
      variantLabel: 'a',
    };
    const input = (overrides: ContentFieldsInput = {}) => ({
      tenantId: ref.tenantId,
      brandId: ref.brandId,
      input: draft({ ...brief, ...overrides }),
      status: 'draft' as const,
      actor: WRITER,
    });
    expect(await briefed.createItem(input({ trendSignalIds: [ids.next()] }))).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED', details: { field: 'trendSignalIds' } },
    });
    const item = value(await briefed.createItem(input()));
    expect(item).toMatchObject({
      goal: 'booking_request',
      hook: 'นอนดึกทุกคืน?',
      hookType: 'question',
      trendSignalIds: [known],
      variantGroup: 'dec-sleep',
      variantLabel: 'a',
    });
    expect(checked.at(-1)).toEqual([known]);
    const ats = at(ref, item);
    expect(
      await briefed.updateItem({ ...ats, input: { trendSignalIds: [ids.next()] } }),
    ).toMatchObject({ ok: false, error: { details: { field: 'trendSignalIds' } } });

    // Round 1: sent back; round 2: approved a day later; then published.
    value(await briefed.submit(ats));
    growthClock.advance(3_600_000);
    value(await briefed.requestChanges({ ...ats, userId: ref.reviewer, comment: 'ตัดคำว่ารักษาโรค' }));
    value(
      await briefed.updateItem({
        ...ats,
        input: { body: 'ผ่อนคลายกับเสียงชามร้อง ไม่ใช่การรักษาทางการแพทย์' },
      }),
    );
    value(await briefed.submit(ats));
    growthClock.advance(86_400_000);
    value(await briefed.approve({ ...ats, userId: ref.reviewer }));
    value(await briefed.publish({ ...ats, liveUrl: 'https://instagram.com/p/1' }));
    const audit = await auditOf(ref.tenantId);
    expect(audit.find((event) => event.action === 'content.item_updated')?.metadata).toEqual({
      itemId: item.id,
      brandId: ref.brandId,
      fields: ['body'],
    });

    const left = value(
      await briefed.createItem(input({ variantGroup: null, trendSignalIds: [known] })),
    );
    expect(left).toMatchObject({ variantGroup: null, variantLabel: null });

    const reader = createContentInsightsReader({ db });
    const window = {
      start: new Date('2026-11-01T00:00:00Z'),
      end: new Date('2027-01-01T00:00:00Z'),
    };
    const rounds = await reader.reviewRounds(ref, window, 10);
    expect(rounds).toMatchObject([
      {
        itemId: item.id,
        round: 1,
        findings: 2,
        missingDisclaimers: 1,
        outcome: 'changes_requested',
        priorApprovals: 0,
        format: 'caption',
        hookType: 'question',
        goal: 'booking_request',
        firstSubmittedAt: new Date(NOW),
      },
      { round: 2, findings: 0, missingDisclaimers: 0, outcome: 'approved', priorApprovals: 0 },
    ]);
    expect(rounds[1]?.decidedAt?.getTime()).toBe(Date.parse(NOW) + 3_600_000 + 86_400_000);
    expect(
      await reader.reviewRounds(ref, { start: window.end, end: new Date('2027-02-01') }, 10),
    ).toEqual([]);
    expect(await reader.publishedItems(ref, window, 10)).toEqual([
      {
        id: item.id,
        title: item.title,
        format: 'caption',
        channel: 'instagram',
        audience: 'b2c',
        goal: 'booking_request',
        hookType: 'question',
        trendSignalIds: [known],
        variantGroup: 'dec-sleep',
        variantLabel: 'a',
        publishedAt: growthClock.now(),
      },
    ]);
    expect(await reader.itemsUsingTrends(ref, 10)).toEqual([
      { id: left.id, title: left.title, status: 'draft', trendSignalIds: [known], plannedAt: null },
    ]);
    const other = await brand();
    expect(await reader.publishedItems(other, window, 10)).toEqual([]);
  });

  it('names only a confirmed persona of the item’s audience, keeps it later, and lists persona items', async () => {
    const ref = await brand();
    const persona = async (audience: 'b2c' | 'b2b') => {
      const id = ids.next();
      await admin(
        `INSERT INTO insight.personas (id, tenant_id, brand_id, name, audience, description, lead_goal, cta, status, last_confirmed_at, decided_by, decided_at, created_by_type, created_by_id)
         VALUES ($1, $2, $3, 'Busy', $4, 'd', $5, 'Book', 'confirmed', now(), $6, now(), 'system', 'seed')`,
        [
          id,
          ref.tenantId,
          ref.brandId,
          audience,
          audience === 'b2c' ? 'line_add' : 'b2b_quote',
          ref.reviewer,
        ],
      );
      return id;
    };
    const b2c = await persona('b2c');
    const b2b = await persona('b2b');
    const pending = ids.next();
    const uses = new Map<string, Awaited<ReturnType<PersonaCheck['personaUse']>>>([
      [b2c, { usable: true, audience: 'b2c' }],
      [b2b, { usable: true, audience: 'b2b' }],
      [pending, { usable: false, reason: 'not_confirmed' }],
    ]);
    const withPersonas = createContentService({
      uow: createKyselyContentUnitOfWork({ db, ids, clock }),
      brands: brandSource,
      personas: {
        personaUse: (_ref, id) =>
          Promise.resolve(uses.get(id) ?? { usable: false, reason: 'not_found' }),
      },
      ids,
      clock,
    });
    const create = (personaId: string, svc: ContentService = withPersonas) =>
      svc.createItem({
        tenantId: ref.tenantId,
        brandId: ref.brandId,
        input: draft({ personaId }),
        status: 'draft',
        actor: WRITER,
      });
    expect(await create(ids.next())).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED', details: { field: 'personaId' } },
    });
    expect(await create(pending)).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT', details: { reason: 'persona_not_confirmed' } },
    });
    expect(await create(b2b)).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT', details: { reason: 'persona_audience_mismatch' } },
    });
    // Without the insight check wired in, no persona can be named.
    expect(await create(b2c, service)).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED' },
    });
    const item = value(await create(b2c.toUpperCase()));
    expect(item.personaId).toBe(b2c);

    // The persona turns stale: the item keeps it through edits, but cannot switch audience with it.
    uses.set(b2c, { usable: false, reason: 'not_confirmed' });
    const ats = at(ref, item);
    expect(
      value(await withPersonas.updateItem({ ...ats, input: { personaId: b2c, title: 'ใหม่' } })),
    ).toMatchObject({ personaId: b2c, title: 'ใหม่' });
    expect(
      await withPersonas.updateItem({
        ...ats,
        input: { personaId: b2c, audience: 'b2b', format: 'linkedin_post', channel: 'linkedin' },
      }),
    ).toMatchObject({ ok: false, error: { details: { reason: 'persona_not_confirmed' } } });
    expect(await withPersonas.updateItem({ ...ats, input: { personaId: pending } })).toMatchObject({
      ok: false,
      error: { details: { reason: 'persona_not_confirmed' } },
    });
    const cleared = value(await withPersonas.updateItem({ ...ats, input: { personaId: null } }));
    expect(cleared.personaId).toBeNull();
    const audit = await auditOf(ref.tenantId);
    expect(audit.at(-1)?.metadata).toMatchObject({ fields: ['personaId'] });

    value(
      await withPersonas.updateItem({
        ...ats,
        input: { personaId: b2b, audience: 'b2b', format: 'linkedin_post', channel: 'linkedin' },
      }),
    );
    await admin(
      // The reader keys on the publication time only (the full publish flow is tested above).
      "UPDATE content.items SET published_at = $2, live_url = 'https://linkedin.com/p/1' WHERE id = $1",
      [item.id, NOW],
    );
    const reader = createContentInsightsReader({ db });
    const window = {
      start: new Date('2026-11-01T00:00:00Z'),
      end: new Date('2027-01-01T00:00:00Z'),
    };
    expect(await reader.personaItems(ref, window, 10)).toEqual([
      { itemId: item.id, personaId: b2b, publishedAt: new Date(NOW) },
    ]);
    expect(await reader.personaItems(await brand(), window, 10)).toEqual([]);
  });

  it('refuses to map a stored row the code does not understand', () => {
    expect(() => toGuardrailCheck({ findings: 'nope' })).toThrow(/guardrail check shape/);
    expect(() =>
      toGuardrailCheck({
        profileVersion: 1,
        checkedAt: NOW,
        findings: [{ kind: 'x', term: 't', field: 'body', index: null, start: 0, end: 1 }],
        missingDisclaimers: [],
        truncated: false,
      }),
    ).toThrow(/finding kind/);
    expect(() =>
      toGuardrailCheck({
        profileVersion: 1,
        checkedAt: NOW,
        findings: [{}],
        missingDisclaimers: [],
        truncated: false,
      }),
    ).toThrow(/finding/);
    expect(() =>
      toGuardrailCheck({
        profileVersion: 1.5,
        checkedAt: NOW,
        findings: [],
        missingDisclaimers: [],
        truncated: false,
      }),
    ).toThrow(/profile version/);
    expect(() =>
      toGuardrailCheck({
        profileVersion: 1,
        checkedAt: NOW,
        findings: [],
        missingDisclaimers: [3],
        truncated: false,
      }),
    ).toThrow(/disclaimer/);
    const row = {
      id: ids.next(),
      tenant_id: ids.next(),
      brand_id: ids.next(),
      format: 'caption',
      channel: 'instagram',
      audience: 'b2c',
      language: 'th',
      title: 't',
      body: '',
      hashtags: [],
      media_notes: null,
      media_links: [],
      status: 'teleported',
      planned_at: null,
      live_url: null,
      published_at: null,
      guardrail_check: null,
      review_approval_id: null,
      submitted_at: null,
      submitted_by_type: null,
      submitted_by_id: null,
      team_passed_by: null,
      team_passed_at: null,
      decision: null,
      decision_side: null,
      decided_by: null,
      decided_at: null,
      decision_comment: null,
      goal: null,
      hook: null,
      hook_type: null,
      trend_signal_ids: [],
      variant_group: null,
      variant_label: null,
      persona_id: null,
      created_by_type: 'user',
      created_by_id: 'u',
      created_at: new Date(NOW),
      updated_at: new Date(NOW),
    };
    expect(() => toContentItem(row)).toThrow(/status/);
    expect(() => toContentItem({ ...row, status: 'idea', created_by_type: 'robot' })).toThrow(
      /actor type/,
    );
    expect(() => toContentItem({ ...row, status: 'idea', goal: 'fame' })).toThrow(/goal/);
    expect(() => toContentItem({ ...row, status: 'idea', hook_type: 'pun' })).toThrow(/hook type/);
  });

  describe('constraints', () => {
    const base = (ref: Ref): Record<string, unknown> => ({
      id: ids.next<'ContentItemId'>(),
      tenant_id: ref.tenantId,
      brand_id: ref.brandId,
      format: 'caption',
      channel: 'instagram',
      audience: 'b2c',
      language: 'th',
      title: 'Title',
      body: '',
      hashtags: [],
      media_notes: null,
      media_links: [],
      status: 'draft',
      planned_at: null,
      live_url: null,
      published_at: null,
      guardrail_check: null,
      review_approval_id: null,
      submitted_at: null,
      submitted_by_type: null,
      submitted_by_id: null,
      decision: null,
      decided_by: null,
      decided_at: null,
      decision_comment: null,
      created_by_type: 'user',
      created_by_id: 'u-1',
    });

    const insert = async (columns: Record<string, unknown>) => {
      const names = Object.keys(columns);
      await withClient(adminUrl, (client) =>
        client.query(
          `INSERT INTO content.items (${names.join(', ')}) VALUES (${names.map((_, i) => `$${String(i + 1)}`).join(', ')})`,
          Object.values(columns),
        ),
      );
    };

    it.each([
      [{ format: 'tweet' }, 'items_format_'],
      [{ channel: 'myspace' }, 'items_channel_valid'],
      [{ format: 'gbp_post', channel: 'instagram' }, 'items_format_fits_channel'],
      [{ audience: 'all' }, 'items_audience_valid'],
      [{ language: 'fr' }, 'items_language_valid'],
      [{ title: '' }, 'items_title_length'],
      [{ body: 'ก'.repeat(2_201) }, 'items_body_length'],
      [
        { format: 'gbp_post', channel: 'google_business', body: 'a'.repeat(1_501) },
        'items_body_length',
      ],
      [{ hashtags: ['two words'] }, 'items_hashtags_valid'],
      [{ hashtags: ['#tag'] }, 'items_hashtags_valid'],
      [{ hashtags: Array.from({ length: 31 }, (_, i) => `t${String(i)}`) }, 'items_hashtags_valid'],
      [{ media_notes: '' }, 'items_media_notes_length'],
      [{ media_links: ['http://example.com'] }, 'items_media_links_valid'],
      [
        { media_links: Array.from({ length: 11 }, (_, i) => `https://e.com/${String(i)}`) },
        'items_media_links_valid',
      ],
      [{ status: 'done' }, 'items_status_valid'],
      [{ live_url: 'http://example.com', published_at: NOW }, 'items_live_url_https'],
      [{ live_url: 'https://example.com' }, 'items_publication_pair'],
      [{ guardrail_check: '[]' }, 'items_guardrail_check_object'],
      [{ submitted_at: NOW }, 'items_submission_complete'],
      [{ status: 'in_review' }, 'items_review_complete'],
      [{ status: 'client_review' }, 'items_review_complete'],
      [{ team_passed_at: NOW }, 'items_team_pass_complete'],
      [{ decision_side: 'team' }, 'items_decision_side_valid'],
      [{ decision: 'approved' }, 'items_decision_complete'],
      [{ format: 'media_set' }, 'items_format_fits_channel'],
      [{ format: 'media_set', channel: 'multi', body: 'a'.repeat(2_201) }, 'items_body_length'],
      [{ decision_comment: 'x' }, 'items_comment_needs_decision'],
      [{ status: 'approved' }, 'items_approved_by_a_person'],
      [{ status: 'changes_requested' }, 'items_changes_explained'],
      [{ created_by_type: 'robot' }, 'items_created_by_type_valid'],
      [{ created_by_id: '' }, 'items_created_by_id_length'],
      [{ goal: 'fame' }, 'items_goal_in_conversions'],
      [{ hook: '' }, 'items_hook_length'],
      [{ hook: 'h'.repeat(301) }, 'items_hook_length'],
      [{ hook_type: 'pun' }, 'items_hook_type_valid'],
      [
        { trend_signal_ids: Array.from({ length: 6 }, () => ids.next()) },
        'items_trend_signal_ids_valid',
      ],
      [{ variant_group: 'Has Spaces' }, 'items_variant_group_format'],
      [{ variant_label: 'a' }, 'items_variant_label_valid'],
      [{ variant_group: 'g1', variant_label: 'A-1' }, 'items_variant_label_valid'],
    ])('rejects %o (%s)', async (columns, constraint) => {
      const ref = await brand();
      await expect(insert({ ...base(ref), ...columns })).rejects.toThrow(constraint);
    });

    it('refuses updates that break the review invariants of a real item', async () => {
      const ref = await brand();
      const item = await created(ref);
      value(await service.submit(at(ref, item)));
      value(await service.approve({ ...at(ref, item), userId: ref.reviewer }));
      value(
        await service.schedule({ ...at(ref, item), plannedAt: new Date('2026-12-10T03:00:00Z') }),
      );
      const update = (set: string) =>
        withClient(adminUrl, (client) =>
          client.query(`UPDATE content.items SET ${set} WHERE id = $1`, [item.id]),
        );
      await expect(update('planned_at = NULL')).rejects.toThrow('items_scheduled_has_time');
      // The client cannot have decided on what the team never passed.
      await expect(update("decision_side = 'client'")).rejects.toThrow(
        'items_client_decides_after_team',
      );
      const plain = await created(ref);
      await expect(
        withClient(adminUrl, (client) =>
          client.query(
            "UPDATE content.items SET decision = 'maybe', decided_by = $2, decided_at = now() WHERE id = $1",
            [plain.id, ref.reviewer],
          ),
        ),
      ).rejects.toThrow('items_decision_valid');
      await expect(update('submitted_at = NULL')).rejects.toThrow('items_submission_complete');
      await expect(update(`review_approval_id = '${ids.next()}'`)).rejects.toThrow(
        'items_review_approval_id_fkey',
      );
    });

    it('refuses an item for a brand the tenant does not have', async () => {
      const ref = await brand();
      const other = await brand();
      await expect(insert({ ...base(ref), brand_id: other.brandId })).rejects.toThrow(
        'items_brand_fk',
      );
    });

    it.each([
      [{ reach: -1 }, 'item_metrics_values_valid'],
      [{ bookings: 1_000_000_001 }, 'item_metrics_values_valid'],
      [{ recorded_by_type: 'robot' }, 'item_metrics_recorded_by_type_valid'],
      [{ recorded_by_id: '' }, 'item_metrics_recorded_by_id_length'],
    ])('rejects metrics %o (%s)', async (columns, constraint) => {
      const ref = await brand();
      const item = await created(ref);
      const values = {
        tenant_id: ref.tenantId,
        item_id: item.id,
        reach: 0,
        engagements: 0,
        link_clicks: 0,
        bookings: 0,
        recorded_by_type: 'user',
        recorded_by_id: 'u-1',
        ...columns,
      };
      const names = Object.keys(values);
      await expect(
        withClient(adminUrl, (client) =>
          client.query(
            `INSERT INTO content.item_metrics (${names.join(', ')}) VALUES (${names.map((_, i) => `$${String(i + 1)}`).join(', ')})`,
            Object.values(values),
          ),
        ),
      ).rejects.toThrow(constraint);
    });

    it('refuses to delete a brand that has content', async () => {
      const ref = await brand();
      await created(ref);
      await expect(
        withClient(adminUrl, (client) =>
          client.query('DELETE FROM brand_brain.brands WHERE id = $1', [ref.brandId]),
        ),
      ).rejects.toThrow('items_brand_fk');
    });
  });
});
