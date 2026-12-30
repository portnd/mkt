/**
 * Brand Brain against real PostgreSQL 17 + pgvector (RLS, composite keys, HNSW search) with a
 * deterministic fake embedder: no network, no spend.
 */
import type { EmbedCall, Embedder, EmbedResult } from '@agency-os/agent-runtime';
import { verifyAuditChain } from '@agency-os/audit';
import { createDatabase, withAccessScope, type Database } from '@agency-os/db';
import { AppError, err, ok, uuidV7Generator, type Result } from '@agency-os/kernel';
import { ManualClock } from '@agency-os/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  createBrandBrainService,
  DEFAULT_PAGE_SIZE,
  ERASURE_REASONS,
  MAX_PAGE_SIZE,
  MAX_PROFILE_VERSIONS_LISTED,
  type BrandBrainService,
} from '../src/application/brand-brain-service.js';
import type { Actor } from '../src/application/ports.js';
import type { BrandDocumentId, BrandId, DocumentInput } from '../src/domain/document.js';
import { createKyselyBrandBrainUnitOfWork } from '../src/infrastructure/kysely-brand-brain.js';
import { validProfile } from './fixtures.js';
import { admin, auditActions, doc, newTenant, outboxEvents, user, type Tenant } from './support.js';

const { appUrl } = inject('postgres');

const DIMENSIONS = 1024;
/** Keyword → axis: texts about price, companies and home visits land on different axes. */
const TOPICS: readonly [RegExp, number][] = [
  [/ราคา|price/i, 1],
  [/องค์กร|team/i, 2],
  [/บ้าน|home/i, 3],
];

function topicVector(text: string): number[] {
  const vector = Array.from<number>({ length: DIMENSIONS }).fill(0);
  const axes = TOPICS.filter(([pattern]) => pattern.test(text)).map(([, axis]) => axis);
  for (const axis of axes.length > 0 ? axes : [0]) vector[axis] = 1;
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return vector.map((value) => value / norm);
}

class FakeEmbedder implements Embedder {
  calls: EmbedCall[] = [];
  failWith: AppError | undefined;
  /** Runs while the provider call is "in flight", to simulate concurrent changes. */
  during: (() => Promise<unknown>) | undefined;
  /** Overrides the returned vectors, to simulate a provider contract violation. */
  vectorsFor: ((texts: readonly string[]) => number[][]) | undefined;
  async embed(call: EmbedCall): Promise<Result<EmbedResult, AppError>> {
    this.calls.push(call);
    await this.during?.();
    if (this.failWith) return err(this.failWith);
    return ok({
      model: 'voyage-4',
      dimensions: DIMENSIONS,
      vectors: this.vectorsFor?.(call.texts) ?? call.texts.map(topicVector),
      totalTokens: call.texts.length,
      costMicros: 1n,
    });
  }
}

const embeddedChunkCount = (documentId: string) =>
  admin(async (client) => {
    const result = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM brand_brain.document_chunks
        WHERE document_id = $1 AND embedding IS NOT NULL AND embedding_model = 'voyage-4'`,
      [documentId],
    );
    return result.rows[0]?.count;
  });

describe('brand brain (PostgreSQL + pgvector)', () => {
  let db: Database;
  let embedder: FakeEmbedder;
  let service: BrandBrainService;
  const clock = new ManualClock('2026-12-01T03:00:00.000Z');

  beforeAll(() => {
    db = createDatabase({
      connectionString: appUrl,
      applicationName: 'brand-brain-tests',
      maxConnections: 6,
      connectionTimeoutMs: 5_000,
      idleTimeoutMs: 1_000,
      statementTimeoutMs: 10_000,
      lockTimeoutMs: 5_000,
      idleInTransactionTimeoutMs: 10_000,
      tls: 'disabled',
    });
  });

  beforeEach(() => {
    embedder = new FakeEmbedder();
    service = createBrandBrainService({
      uow: createKyselyBrandBrainUnitOfWork(db, uuidV7Generator),
      embedder,
      ids: uuidV7Generator,
      clock,
    });
  });

  afterAll(async () => {
    await db.destroy();
  });

  async function brandFor(tenant: Tenant, name = 'Sound Studio'): Promise<BrandId> {
    const created = await service.createBrand({
      tenantId: tenant.tenantId,
      actor: user(tenant),
      name,
    });
    if (!created.ok) throw created.error;
    return created.value.id;
  }

  async function addDoc(tenant: Tenant, brandId: BrandId, input: DocumentInput = doc()) {
    const added = await service.addDocument({
      tenantId: tenant.tenantId,
      brandId,
      actor: user(tenant),
      document: input,
    });
    if (!added.ok) throw added.error;
    return added.value;
  }

  async function embedded(tenant: Tenant, brandId: BrandId, input: DocumentInput) {
    const { document } = await addDoc(tenant, brandId, input);
    const result = await service.embedDocument({
      tenantId: tenant.tenantId,
      documentId: document.id,
    });
    expect(result).toEqual(ok('embedded'));
    return document.id;
  }

  describe('brands', () => {
    it('creates a brand and audits it', async () => {
      const tenant = await newTenant();
      const result = await service.createBrand({
        tenantId: tenant.tenantId,
        actor: user(tenant),
        name: '  Sound Studio ',
      });
      expect(result.ok && result.value).toMatchObject({
        tenantId: tenant.tenantId,
        name: 'Sound Studio',
      });
      expect(await auditActions(tenant.tenantId)).toEqual(['brand.created']);
    });

    it('refuses a second brand with the same name in any case, without breaking the transaction', async () => {
      const tenant = await newTenant();
      await brandFor(tenant);
      const result = await service.createBrand({
        tenantId: tenant.tenantId,
        actor: user(tenant),
        name: 'SOUND studio',
      });
      expect(result.ok ? undefined : result.error.code).toBe('CONFLICT');
      expect(await auditActions(tenant.tenantId)).toEqual(['brand.created']);
    });

    it('rejects an invalid name', async () => {
      const tenant = await newTenant();
      const result = await service.createBrand({
        tenantId: tenant.tenantId,
        actor: user(tenant),
        name: ' ',
      });
      expect(result.ok ? undefined : result.error.code).toBe('VALIDATION_FAILED');
    });

    it('creates a brand without a business model on the legacy playbook', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const brand = await service.getBrand({ tenantId: tenant.tenantId, brandId });
      expect(brand.ok && brand.value).toMatchObject({ businessModel: null, claimPacks: [] });
    });

    it('creates a brand with its business model and claim packs, audited', async () => {
      const tenant = await newTenant();
      const result = await service.createBrand({
        tenantId: tenant.tenantId,
        actor: user(tenant),
        name: 'Solar Co',
        businessModel: 'quote_project',
        claimPacks: ['financial_return'],
      });
      if (!result.ok) throw result.error;
      expect(result.value).toMatchObject({
        businessModel: 'quote_project',
        claimPacks: ['financial_return'],
      });
      const listed = await service.listBrands({ tenantId: tenant.tenantId });
      expect(listed.ok && listed.value.items[0]).toMatchObject({
        businessModel: 'quote_project',
        claimPacks: ['financial_return'],
      });
      const audit = await admin((client) =>
        client.query<{ metadata: unknown }>(
          `SELECT metadata FROM core.audit_events WHERE tenant_id = $1 AND action = 'brand.created'`,
          [tenant.tenantId],
        ),
      );
      expect(audit.rows[0]?.metadata).toEqual({
        businessModel: 'quote_project',
        claimPacks: ['financial_return'],
      });
    });

    it('refuses claim packs without a business model, or an unknown model, at creation', async () => {
      const tenant = await newTenant();
      const packsOnly = await service.createBrand({
        tenantId: tenant.tenantId,
        actor: user(tenant),
        name: 'Packs Only',
        claimPacks: ['financial_return'],
      });
      expect(packsOnly.ok ? undefined : packsOnly.error.details).toEqual({
        field: 'businessModel',
      });
      const unknown = await service.createBrand({
        tenantId: tenant.tenantId,
        actor: user(tenant),
        name: 'Unknown',
        businessModel: 'franchise',
      });
      expect(unknown.ok ? undefined : unknown.error.code).toBe('VALIDATION_FAILED');
      const none = await service.createBrand({
        tenantId: tenant.tenantId,
        actor: user(tenant),
        name: 'No Packs',
        claimPacks: [],
      });
      expect(none.ok && none.value.businessModel).toBeNull();
      expect(await auditActions(tenant.tenantId)).toEqual(['brand.created']);
    });
  });

  describe('business model (ADR 0049)', () => {
    it('sets the model and claim packs, audits the change with what it replaced', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const set = await service.setBusinessModel({
        tenantId: tenant.tenantId,
        brandId,
        actor: user(tenant),
        businessModel: 'quote_project',
        claimPacks: ['regulated_finance', 'financial_return'],
      });
      if (!set.ok) throw set.error;
      expect(set.value).toMatchObject({
        id: brandId,
        businessModel: 'quote_project',
        claimPacks: ['financial_return', 'regulated_finance'],
      });
      const again = await service.setBusinessModel({
        tenantId: tenant.tenantId,
        brandId,
        actor: user(tenant),
        businessModel: 'b2b_sales',
        claimPacks: [],
      });
      expect(again.ok && again.value).toMatchObject({ businessModel: 'b2b_sales', claimPacks: [] });
      const brand = await service.getBrand({ tenantId: tenant.tenantId, brandId });
      expect(brand.ok && brand.value).toMatchObject({ businessModel: 'b2b_sales', claimPacks: [] });
      const audit = await admin((client) =>
        client.query<{ metadata: unknown; target_id: string }>(
          `SELECT metadata, target_id FROM core.audit_events
            WHERE tenant_id = $1 AND action = 'brand.business_model_set' ORDER BY occurred_at, id`,
          [tenant.tenantId],
        ),
      );
      expect(audit.rows.map((row) => row.metadata)).toEqual([
        {
          businessModel: 'quote_project',
          claimPacks: ['financial_return', 'regulated_finance'],
          previousBusinessModel: null,
          previousClaimPacks: [],
        },
        {
          businessModel: 'b2b_sales',
          claimPacks: [],
          previousBusinessModel: 'quote_project',
          previousClaimPacks: ['financial_return', 'regulated_finance'],
        },
      ]);
      expect(audit.rows.every((row) => row.target_id === brandId)).toBe(true);
      const chain = await withAccessScope(db, { tenantId: tenant.tenantId }, (trx) =>
        verifyAuditChain(trx, tenant.tenantId),
      );
      expect(chain.ok && chain.value.seq).toBe(3n);
    });

    it("refuses an unknown model or pack, and another tenant's brand", async () => {
      const tenant = await newTenant();
      const other = await newTenant();
      const brandId = await brandFor(tenant);
      const invalid = await service.setBusinessModel({
        tenantId: tenant.tenantId,
        brandId,
        actor: user(tenant),
        businessModel: 'quote_project',
        claimPacks: ['solar'],
      });
      expect(invalid.ok ? undefined : invalid.error.code).toBe('VALIDATION_FAILED');
      const foreign = await service.setBusinessModel({
        tenantId: other.tenantId,
        brandId,
        actor: user(other),
        businessModel: 'quote_project',
        claimPacks: [],
      });
      expect(foreign.ok ? undefined : foreign.error.code).toBe('NOT_FOUND');
      const brand = await service.getBrand({ tenantId: tenant.tenantId, brandId });
      expect(brand.ok && brand.value.businessModel).toBeNull();
      expect(await auditActions(tenant.tenantId)).toEqual(['brand.created']);
    });
  });

  describe('extra tools (ADR 0056)', () => {
    it('switches tools on and off, audits it and keeps it inside the workspace', async () => {
      const tenant = await newTenant();
      const other = await newTenant();
      const brandId = await brandFor(tenant);
      const set = (tools: readonly string[], as = tenant) =>
        service.setTools({ tenantId: as.tenantId, brandId, actor: user(as), tools });
      expect(await set(['ads', 'booking'])).toMatchObject({
        ok: true,
        value: { id: brandId, tools: ['booking', 'ads'] },
      });
      expect(await set(['solar'])).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
      expect(await set([], other)).toMatchObject({ error: { code: 'NOT_FOUND' } });
      const read = () => service.getBrand({ tenantId: tenant.tenantId, brandId });
      expect(await read()).toMatchObject({ value: { tools: ['booking', 'ads'] } });
      expect(await set([])).toMatchObject({ value: { tools: [] } });
      const audit = await admin((client) =>
        client.query<{ metadata: unknown }>(
          `SELECT metadata FROM core.audit_events
            WHERE tenant_id = $1 AND action = 'brand.tools_set' ORDER BY seq`,
          [tenant.tenantId],
        ),
      );
      expect(audit.rows.map((row) => row.metadata)).toEqual([
        { tools: ['booking', 'ads'], previousTools: [] },
        { tools: [], previousTools: ['booking', 'ads'] },
      ]);
    });
  });

  describe('report channels (ADR 0081)', () => {
    it('starts with all, stores the chosen ones, audits each change and stays in the tenant', async () => {
      const tenant = await newTenant();
      const other = await newTenant();
      const brandId = await brandFor(tenant);
      const set = (channels: readonly string[], as = tenant) =>
        service.setReportChannels({ tenantId: as.tenantId, brandId, actor: user(as), channels });
      const read = () => service.getBrand({ tenantId: tenant.tenantId, brandId });
      expect(await read()).toMatchObject({ value: { reportChannels: [] } });
      expect(await set(['facebook', 'instagram'])).toMatchObject({
        ok: true,
        value: { id: brandId, reportChannels: ['instagram', 'facebook'] },
      });
      expect(await read()).toMatchObject({ value: { reportChannels: ['instagram', 'facebook'] } });
      expect(await set(['tiktok'])).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
      expect(await set(['web'], other)).toMatchObject({ error: { code: 'NOT_FOUND' } });
      expect(await set([])).toMatchObject({ value: { reportChannels: [] } });
      const audit = await admin((client) =>
        client.query<{ metadata: unknown }>(
          `SELECT metadata FROM core.audit_events
            WHERE tenant_id = $1 AND action = 'brand.report_channels_set' ORDER BY seq`,
          [tenant.tenantId],
        ),
      );
      expect(audit.rows.map((row) => row.metadata)).toEqual([
        { reportChannels: ['instagram', 'facebook'], previousReportChannels: [] },
        { reportChannels: [], previousReportChannels: ['instagram', 'facebook'] },
      ]);
    });
  });

  describe('promotions (ADR 0058)', () => {
    it('adds, edits and switches promotions, audits each change and never deletes', async () => {
      clock.set('2026-12-01T03:00:00.000Z'); // 10:00 in Bangkok
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const ref = { tenantId: tenant.tenantId, brandId };
      const gift = await service.addPromotion({
        ...ref,
        actor: user(tenant),
        input: {
          name: 'บัตรของขวัญ',
          offer: 'บัตร 1,000 บาท ใช้ได้ทุกบริการ',
          startsOn: '2026-11-25',
          origin: 'found',
          sourceUrl: 'https://www.facebook.com/facultynails/posts/1',
        },
      });
      expect(gift).toMatchObject({
        ok: true,
        value: { state: 'running', active: true, origin: 'found', startsOn: '2026-11-25' },
      });
      if (!gift.ok) return;
      const later = await service.addPromotion({
        ...ref,
        actor: user(tenant),
        input: {
          name: 'เล็บปีใหม่',
          offer: 'ลายปีใหม่ 1,500 บาท',
          startsOn: '2026-12-26',
          endsOn: '2027-01-05',
          origin: 'client',
        },
      });
      expect(later).toMatchObject({ value: { state: 'upcoming', endsOn: '2027-01-05' } });
      const today = await service.addPromotion({
        ...ref,
        actor: user(tenant),
        input: { name: 'วันนี้', offer: 'ลด 10%' },
      });
      expect(today).toMatchObject({ value: { startsOn: '2026-12-01', origin: 'team' } });

      const update = (patch: object, promotionId = gift.value.id, as = tenant) =>
        service.updatePromotion({
          tenantId: as.tenantId,
          brandId,
          promotionId,
          actor: user(as),
          patch,
        });
      expect(await update({ active: false })).toMatchObject({
        value: { state: 'off', active: false },
      });
      expect(
        await update({ offer: 'บัตร 1,500 บาท', endsOn: '2026-11-30', active: true }),
      ).toMatchObject({
        value: { state: 'ended', offer: 'บัตร 1,500 บาท', active: true },
      });
      expect(await update({ sourceUrl: null })).not.toHaveProperty('value.sourceUrl');
      // Nothing changed: nothing recorded.
      expect(await update({ offer: 'บัตร 1,500 บาท' })).toMatchObject({ ok: true });
      expect(await update({ endsOn: '2026-11-01' })).toMatchObject({
        error: { code: 'VALIDATION_FAILED' },
      });

      const listed = await service.listPromotions(ref);
      expect(listed.ok && listed.value.map(({ name, state }) => [name, state])).toEqual([
        ['วันนี้', 'running'],
        ['เล็บปีใหม่', 'upcoming'],
        ['บัตรของขวัญ', 'ended'],
      ]);

      const audit = await admin((client) =>
        client.query<{ action: string; metadata: Record<string, unknown> }>(
          `SELECT action, metadata FROM core.audit_events
            WHERE tenant_id = $1 AND target_type = 'promotion' AND target_id = $2 ORDER BY seq`,
          [tenant.tenantId, gift.value.id],
        ),
      );
      expect(audit.rows).toEqual([
        {
          action: 'promotion.added',
          metadata: {
            brandId,
            active: true,
            origin: 'found',
            startsOn: '2026-11-25',
            endsOn: null,
          },
        },
        { action: 'promotion.switched_off', metadata: { brandId, active: false } },
        {
          action: 'promotion.edited',
          metadata: { brandId, active: true, fields: ['offer', 'endsOn'] },
        },
        { action: 'promotion.switched_on', metadata: { brandId, active: true } },
        { action: 'promotion.edited', metadata: { brandId, active: true, fields: ['sourceUrl'] } },
      ]);
      const events = (await outboxEvents(tenant.tenantId)).filter(
        (event) =>
          event.event_type === 'brand.promotion_changed' &&
          event.payload['promotionId'] === gift.value.id,
      );
      expect(events.map((event) => event.payload['changes'])).toEqual([
        ['added'],
        ['switched_off'],
        ['edited', 'switched_on'],
        ['edited'],
      ]);
      const chain = await withAccessScope(db, { tenantId: tenant.tenantId }, (trx) =>
        verifyAuditChain(trx, tenant.tenantId),
      );
      expect(chain.ok).toBe(true);
    });

    it('keeps promotions inside their workspace and their brand', async () => {
      const tenant = await newTenant();
      const other = await newTenant();
      const brandId = await brandFor(tenant);
      const otherBrand = await brandFor(tenant, 'Second Brand');
      const added = await service.addPromotion({
        tenantId: tenant.tenantId,
        brandId,
        actor: user(tenant),
        input: { name: 'โปร', offer: 'ลด 10%' },
      });
      if (!added.ok) throw added.error;
      const promotionId = added.value.id;
      expect(await service.listPromotions({ tenantId: other.tenantId, brandId })).toMatchObject({
        error: { code: 'NOT_FOUND' },
      });
      expect(
        await service.addPromotion({
          tenantId: other.tenantId,
          brandId,
          actor: user(other),
          input: { name: 'x', offer: 'y' },
        }),
      ).toMatchObject({ error: { code: 'NOT_FOUND' } });
      for (const [as, brand] of [
        [other, brandId],
        [tenant, otherBrand],
      ] as const) {
        expect(
          await service.updatePromotion({
            tenantId: as.tenantId,
            brandId: brand,
            promotionId,
            actor: user(as),
            patch: { active: false },
          }),
        ).toMatchObject({ error: { code: 'NOT_FOUND' } });
      }
      expect(
        await service.listPromotions({ tenantId: tenant.tenantId, brandId: otherBrand }),
      ).toEqual({ ok: true, value: [] });
      // The app role cannot delete one, even inside its own workspace.
      await expect(
        withAccessScope(db, { tenantId: tenant.tenantId }, (trx) =>
          trx.deleteFrom('brand_brain.promotions').where('id', '=', promotionId).execute(),
        ),
      ).rejects.toThrow(/permission denied/);
    });
  });

  describe('documents', () => {
    it('stores the document and its chunks, audits it and publishes brand_document.added', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const { document, created } = await addDoc(
        tenant,
        brandId,
        doc({ text: `${'เสียงบำบัดสำหรับองค์กร '.repeat(150)}\n\nราคาเริ่มต้น 15,000 บาท` }),
      );
      expect(created).toBe(true);
      expect(document).toMatchObject({ brandId, status: 'pending', kind: 'service_doc' });
      expect(document.chunkCount).toBeGreaterThan(1);
      const chunks = await admin(async (client) => {
        const result = await client.query<{ ordinal: string }>(
          'SELECT ordinal FROM brand_brain.document_chunks WHERE document_id = $1 ORDER BY ordinal',
          [document.id],
        );
        return result.rows.map((row) => Number(row.ordinal));
      });
      expect(chunks).toEqual(Array.from({ length: document.chunkCount }, (_, index) => index));
      expect(await outboxEvents(tenant.tenantId)).toEqual([
        { event_type: 'brand_document.added', payload: { documentId: document.id, brandId } },
      ]);
      expect(await auditActions(tenant.tenantId)).toEqual([
        'brand.created',
        'brand_document.added',
      ]);
    });

    it('records how many identifiers were redacted from a testimonial, never which', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      await addDoc(tenant, brandId, doc({ kind: 'testimonial', text: 'ดีมาก — คุณ ส. 0812345678' }));
      const metadata = await admin(async (client) => {
        const rows = await client.query<{ metadata: Record<string, unknown> }>(
          `SELECT metadata FROM core.audit_events WHERE tenant_id = $1 AND action = 'brand_document.added'`,
          [tenant.tenantId],
        );
        return rows.rows[0]?.metadata;
      });
      expect(metadata).toMatchObject({ kind: 'testimonial', redactedItems: 1 });
      // The whole number, not a fragment: ids in the metadata are random.
      expect(JSON.stringify(metadata)).not.toContain('0812345678');
      const stored = await admin(async (client) => {
        const rows = await client.query<{ content: string }>(
          `SELECT c.content FROM brand_brain.document_chunks c
             JOIN brand_brain.documents d ON d.id = c.document_id
            WHERE d.tenant_id = $1`,
          [tenant.tenantId],
        );
        return rows.rows.map((row) => row.content);
      });
      expect(stored).toEqual(['ดีมาก — คุณ ส. [redacted-phone]']);
    });

    it('is idempotent for the same content, ignoring whitespace differences', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const first = await addDoc(tenant, brandId, doc({ text: 'Sound bath\n\nfor teams' }));
      const second = await addDoc(
        tenant,
        brandId,
        doc({ text: '  Sound   bath\r\n\r\n\r\nfor teams ' }),
      );
      expect(second).toEqual({ document: first.document, created: false });
      expect(await outboxEvents(tenant.tenantId)).toHaveLength(1);
    });

    it('rejects an invalid document before touching the database', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const result = await service.addDocument({
        tenantId: tenant.tenantId,
        brandId,
        actor: user(tenant),
        document: doc({ sourceUri: 'http://insecure.example.com' }),
      });
      expect(result.ok ? undefined : result.error.details?.['field']).toBe('sourceUri');
    });

    it("cannot add a document to another tenant's brand", async () => {
      const [tenant, other] = await Promise.all([newTenant(), newTenant()]);
      const otherBrand = await brandFor(other);
      const result = await service.addDocument({
        tenantId: tenant.tenantId,
        brandId: otherBrand,
        actor: user(tenant),
        document: doc(),
      });
      expect(result.ok ? undefined : result.error.code).toBe('NOT_FOUND');
    });
  });

  describe('embedding', () => {
    it('embeds every chunk once, marks the document embedded and publishes the event', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const { document } = await addDoc(
        tenant,
        brandId,
        doc({ text: 'ราคา\n\n'.repeat(3) + 'x'.repeat(3_000) }),
      );
      const ref = { tenantId: tenant.tenantId, documentId: document.id };

      expect(await service.embedDocument(ref)).toEqual(ok('embedded'));
      expect(await embeddedChunkCount(document.id)).toBe(document.chunkCount);
      expect(embedder.calls).toHaveLength(1);
      expect(embedder.calls[0]).toMatchObject({
        tenantId: tenant.tenantId,
        purpose: 'brand_brain.document_embed',
        inputType: 'document',
      });
      expect(embedder.calls[0]?.texts).toHaveLength(document.chunkCount);

      // Redelivery: nothing to do, no provider call.
      expect(await service.embedDocument(ref)).toEqual(ok('embedded'));
      expect(embedder.calls).toHaveLength(1);
      expect((await outboxEvents(tenant.tenantId)).map((event) => event.event_type)).toEqual([
        'brand_document.added',
        'brand_document.embedded',
      ]);
    });

    it('leaves the document pending when the provider fails, so the worker can retry', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const { document } = await addDoc(tenant, brandId);
      embedder.failWith = new AppError('DEPENDENCY_UNAVAILABLE', 'voyage 503');
      const result = await service.embedDocument({
        tenantId: tenant.tenantId,
        documentId: document.id,
      });
      expect(result.ok ? undefined : result.error.code).toBe('DEPENDENCY_UNAVAILABLE');
      expect(await embeddedChunkCount(document.id)).toBe(0);

      embedder.failWith = undefined;
      expect(
        await service.embedDocument({ tenantId: tenant.tenantId, documentId: document.id }),
      ).toEqual(ok('embedded'));
    });

    it('records a permanent failure once and then ignores the document', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const { document } = await addDoc(tenant, brandId);
      const ref = { tenantId: tenant.tenantId, documentId: document.id };

      expect(
        await service.failDocument({ ...ref, reason: `  budget_exceeded ${'x'.repeat(600)}` }),
      ).toEqual(ok('failed'));
      const stored = await admin(async (client) => {
        const result = await client.query<{ status: string; failure_reason: string }>(
          'SELECT status, failure_reason FROM brand_brain.documents WHERE id = $1',
          [document.id],
        );
        return result.rows[0];
      });
      expect(stored?.status).toBe('failed');
      expect(stored?.failure_reason.length).toBe(500);
      expect(await service.failDocument({ ...ref, reason: 'again' })).toEqual(ok('failed'));
      expect(await service.embedDocument(ref)).toEqual(ok('failed'));
      expect(embedder.calls).toHaveLength(0);
      expect(await auditActions(tenant.tenantId)).toEqual([
        'brand.created',
        'brand_document.added',
        'brand_document.failed',
      ]);
    });

    it('keeps the outcome of a concurrent run that finished first', async () => {
      const tenant = await newTenant();
      const { document } = await addDoc(tenant, await brandFor(tenant));
      const ref = { tenantId: tenant.tenantId, documentId: document.id };
      embedder.during = () => service.failDocument({ ...ref, reason: 'cancelled' });
      expect(await service.embedDocument(ref)).toEqual(ok('failed'));
      expect(await embeddedChunkCount(document.id)).toBe(0);
    });

    it('reports NOT_FOUND when the document disappears during embedding', async () => {
      const tenant = await newTenant();
      const { document } = await addDoc(tenant, await brandFor(tenant));
      embedder.during = () =>
        admin((client) =>
          client.query('DELETE FROM brand_brain.documents WHERE id = $1', [document.id]),
        );
      const result = await service.embedDocument({
        tenantId: tenant.tenantId,
        documentId: document.id,
      });
      expect(result.ok ? undefined : result.error.code).toBe('NOT_FOUND');
    });

    it('fails loudly on a pending document without chunks (a broken invariant)', async () => {
      const tenant = await newTenant();
      const { document } = await addDoc(tenant, await brandFor(tenant));
      await admin((client) =>
        client.query('DELETE FROM brand_brain.document_chunks WHERE document_id = $1', [
          document.id,
        ]),
      );
      const result = await service.embedDocument({
        tenantId: tenant.tenantId,
        documentId: document.id,
      });
      expect(result.ok ? undefined : result.error.code).toBe('INTERNAL');
      expect(embedder.calls).toHaveLength(0);
    });

    it('refuses to store vectors when the embedder breaks its contract', async () => {
      const tenant = await newTenant();
      const { document } = await addDoc(tenant, await brandFor(tenant));
      embedder.vectorsFor = () => [];
      const result = await service.embedDocument({
        tenantId: tenant.tenantId,
        documentId: document.id,
      });
      expect(result.ok ? undefined : result.error.code).toBe('INTERNAL');
      expect(await embeddedChunkCount(document.id)).toBe(0);
    });

    it('requires a failure reason', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const { document } = await addDoc(tenant, brandId);
      const result = await service.failDocument({
        tenantId: tenant.tenantId,
        documentId: document.id,
        reason: '  ',
      });
      expect(result.ok ? undefined : result.error.details?.['field']).toBe('reason');
    });

    it.each(['embedDocument', 'failDocument'] as const)(
      '%s reports NOT_FOUND for an unknown or foreign document',
      async (method) => {
        const [tenant, other] = await Promise.all([newTenant(), newTenant()]);
        const { document } = await addDoc(other, await brandFor(other));
        const ref = { tenantId: tenant.tenantId, documentId: document.id, reason: 'x' };
        const result = await service[method](ref);
        expect(result.ok ? undefined : result.error.code).toBe('NOT_FOUND');
        const missing = await service[method]({
          ...ref,
          documentId: uuidV7Generator.next<'BrandDocumentId'>(),
        });
        expect(missing.ok ? undefined : missing.error.code).toBe('NOT_FOUND');
      },
    );
  });

  describe('search', () => {
    let tenant: Tenant;
    let brandId: BrandId;
    let priceDoc: BrandDocumentId;
    let teamDoc: BrandDocumentId;

    beforeAll(async () => {
      embedder = new FakeEmbedder();
      service = createBrandBrainService({
        uow: createKyselyBrandBrainUnitOfWork(db, uuidV7Generator),
        embedder,
        ids: uuidV7Generator,
        clock,
      });
      tenant = await newTenant();
      brandId = await brandFor(tenant);
      priceDoc = await embedded(
        tenant,
        brandId,
        doc({ kind: 'faq', title: 'Prices', text: 'ราคาเริ่มต้น 15,000 บาท' }),
      );
      teamDoc = await embedded(
        tenant,
        brandId,
        doc({ title: 'Teams', text: 'Workshop สำหรับองค์กร' }),
      );
      await embedded(tenant, brandId, doc({ title: 'Home', text: 'Session ที่บ้านของคุณ' }));
      // A pending document must never be returned.
      await addDoc(tenant, brandId, doc({ title: 'Draft', text: 'ราคาโปรโมชัน (ยังไม่ยืนยัน)' }));
      // Another brand of the same tenant must not leak into this brand's results.
      const sibling = await brandFor(tenant, 'Sibling brand');
      await embedded(tenant, sibling, doc({ title: 'Sibling prices', text: 'ราคาของอีกแบรนด์' }));
    });

    it('returns the closest chunks of this brand first, with similarity scores', async () => {
      const result = await service.search({
        tenantId: tenant.tenantId,
        brandId,
        query: 'ราคาเท่าไร',
        limit: 2,
      });
      expect(result.ok).toBe(true);
      const hits = result.ok ? result.value : [];
      expect(hits.map((hit) => hit.documentId)).toEqual([priceDoc, expect.any(String)]);
      expect(hits[0]).toMatchObject({
        documentTitle: 'Prices',
        documentKind: 'faq',
        content: 'ราคาเริ่มต้น 15,000 บาท',
      });
      expect(hits[0]?.score).toBeCloseTo(1, 5);
      expect(hits[1]?.score).toBeCloseTo(0, 5);
      expect(embedder.calls.at(-1)).toMatchObject({
        purpose: 'brand_brain.search',
        inputType: 'query',
        texts: ['ราคาเท่าไร'],
      });
    });

    it('never returns pending documents or other brands', async () => {
      const result = await service.search({
        tenantId: tenant.tenantId,
        brandId,
        query: 'price',
        limit: 20,
      });
      const titles = result.ok ? result.value.map((hit) => hit.documentTitle) : [];
      expect(titles).toHaveLength(3);
      expect(titles).not.toContain('Draft');
      expect(titles).not.toContain('Sibling prices');
    });

    it('ranks by topic', async () => {
      const result = await service.search({
        tenantId: tenant.tenantId,
        brandId,
        query: 'team building',
        limit: 1,
      });
      expect(result.ok && result.value[0]?.documentId).toBe(teamDoc);
    });

    it("cannot search another tenant's brand and spends nothing trying", async () => {
      const intruder = await newTenant();
      const before = embedder.calls.length;
      const result = await service.search({ tenantId: intruder.tenantId, brandId, query: 'ราคา' });
      expect(result.ok ? undefined : result.error.code).toBe('NOT_FOUND');
      expect(embedder.calls).toHaveLength(before);
    });

    it.each([
      ['query', { query: ' ​ ' }],
      ['query', { query: 'x'.repeat(1_001) }],
      ['limit', { query: 'ราคา', limit: 0 }],
      ['limit', { query: 'ราคา', limit: 21 }],
      ['limit', { query: 'ราคา', limit: 2.5 }],
    ])('rejects an invalid %s', async (field, overrides) => {
      const result = await service.search({
        tenantId: tenant.tenantId,
        brandId,
        ...overrides,
      });
      expect(result.ok ? undefined : result.error.details?.['field']).toBe(field);
    });

    it('fails loudly when the embedder returns no query vector', async () => {
      embedder.vectorsFor = () => [];
      const result = await service.search({ tenantId: tenant.tenantId, brandId, query: 'ราคา' });
      embedder.vectorsFor = undefined;
      expect(result.ok ? undefined : result.error.code).toBe('INTERNAL');
    });

    it('surfaces embedding failures', async () => {
      embedder.failWith = new AppError('BUDGET_EXCEEDED', 'cap');
      const result = await service.search({ tenantId: tenant.tenantId, brandId, query: 'ราคา' });
      embedder.failWith = undefined;
      expect(result.ok ? undefined : result.error.code).toBe('BUDGET_EXCEEDED');
    });
  });

  describe('profiles', () => {
    it('versions drafts, approves one at a time and supersedes the previous approval', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const agent: Actor = { type: 'agent', id: 'brand_brain.profile_extract' };
      const draft = (profile: unknown) =>
        service.saveProfileDraft({ tenantId: tenant.tenantId, brandId, actor: agent, profile });

      const v1 = await draft(validProfile);
      const v2 = await draft({ ...validProfile, serviceAreas: ['กรุงเทพมหานคร', 'นนทบุรี'] });
      expect(v1.ok && v1.value).toMatchObject({ version: 1, status: 'draft', createdBy: agent });
      expect(v2.ok && v2.value.version).toBe(2);

      const approve = (version: number) =>
        service.approveProfile({
          tenantId: tenant.tenantId,
          brandId,
          version,
          approvedBy: tenant.userId,
        });
      const approved1 = await approve(1);
      expect(approved1.ok && approved1.value).toMatchObject({
        version: 1,
        status: 'approved',
        approval: { by: tenant.userId, at: clock.now() },
      });
      expect(await approve(2)).toMatchObject({
        ok: true,
        value: { version: 2, status: 'approved' },
      });

      const current = await service.getApprovedProfile({ tenantId: tenant.tenantId, brandId });
      expect(current.ok && current.value.version).toBe(2);
      expect(current.ok && current.value.profile.serviceAreas).toEqual(['กรุงเทพมหานคร', 'นนทบุรี']);

      const statuses = await admin(async (client) => {
        const result = await client.query<{ version: string; status: string }>(
          'SELECT version, status FROM brand_brain.profiles WHERE brand_id = $1 ORDER BY version',
          [brandId],
        );
        return result.rows.map((row) => [Number(row.version), row.status]);
      });
      expect(statuses).toEqual([
        [1, 'superseded'],
        [2, 'approved'],
      ]);

      const again = await approve(1);
      expect(again.ok ? undefined : again.error.code).toBe('CONFLICT');
      const missing = await approve(9);
      expect(missing.ok ? undefined : missing.error.code).toBe('NOT_FOUND');

      expect((await outboxEvents(tenant.tenantId)).map((event) => event.payload)).toEqual([
        { brandId, version: 1 },
        { brandId, version: 2 },
      ]);
      const chain = await withAccessScope(db, { tenantId: tenant.tenantId }, (trx) =>
        verifyAuditChain(trx, tenant.tenantId),
      );
      expect(chain.ok && chain.value.seq).toBe(5n);
    });

    it('assigns distinct versions to concurrent drafts', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          service.saveProfileDraft({
            tenantId: tenant.tenantId,
            brandId,
            actor: user(tenant),
            profile: validProfile,
          }),
        ),
      );
      expect(
        results.map((result) => (result.ok ? result.value.version : 0)).sort((a, b) => a - b),
      ).toEqual([1, 2, 3, 4]);
    });

    it('rejects an invalid profile and unknown brands', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const invalid = await service.saveProfileDraft({
        tenantId: tenant.tenantId,
        brandId,
        actor: user(tenant),
        profile: { identity: {} },
      });
      expect(invalid.ok ? undefined : invalid.error.code).toBe('VALIDATION_FAILED');
      const unknown = uuidV7Generator.next<'BrandId'>();
      const noBrand = await service.saveProfileDraft({
        tenantId: tenant.tenantId,
        brandId: unknown,
        actor: user(tenant),
        profile: validProfile,
      });
      expect(noBrand.ok ? undefined : noBrand.error.code).toBe('NOT_FOUND');
      const approveUnknown = await service.approveProfile({
        tenantId: tenant.tenantId,
        brandId: unknown,
        version: 1,
        approvedBy: tenant.userId,
      });
      expect(approveUnknown.ok ? undefined : approveUnknown.error.code).toBe('NOT_FOUND');
    });

    it('reports when no profile has been approved yet', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const result = await service.getApprovedProfile({ tenantId: tenant.tenantId, brandId });
      expect(result.ok ? undefined : result.error.code).toBe('NOT_FOUND');
    });

    it('lists versions newest first and reads one version', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      for (let i = 0; i < 3; i += 1) {
        await service.saveProfileDraft({
          tenantId: tenant.tenantId,
          brandId,
          actor: user(tenant),
          profile: validProfile,
        });
      }
      await service.approveProfile({
        tenantId: tenant.tenantId,
        brandId,
        version: 2,
        approvedBy: tenant.userId,
      });
      const listed = await service.listProfiles({ tenantId: tenant.tenantId, brandId });
      expect(listed.ok && listed.value.map((p) => [p.version, p.status])).toEqual([
        [3, 'draft'],
        [2, 'approved'],
        [1, 'draft'],
      ]);
      const two = await service.getProfile({ tenantId: tenant.tenantId, brandId, version: 2 });
      expect(two.ok && two.value).toMatchObject({
        version: 2,
        status: 'approved',
        approval: { by: tenant.userId },
        profile: validProfile,
      });
    });

    it.each([0, -1, 1.5])('rejects version %s', async (version) => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const result = await service.getProfile({ tenantId: tenant.tenantId, brandId, version });
      expect(result.ok ? undefined : result.error).toMatchObject({
        code: 'VALIDATION_FAILED',
        details: { field: 'version' },
      });
    });

    it('reports unknown versions and brands', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const missing = await service.getProfile({ tenantId: tenant.tenantId, brandId, version: 9 });
      expect(missing.ok ? undefined : missing.error.code).toBe('NOT_FOUND');
      const noBrand = await service.listProfiles({
        tenantId: tenant.tenantId,
        brandId: uuidV7Generator.next<'BrandId'>(),
      });
      expect(noBrand.ok ? undefined : noBrand.error.code).toBe('NOT_FOUND');
    });

    it('caps the listed history', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      await admin(async (client) => {
        await client.query(
          `INSERT INTO brand_brain.profiles (id, tenant_id, brand_id, version, profile, created_by_type, created_by_id)
           SELECT gen_random_uuid(), $1, $2, v, $3, 'system', 'seed'
             FROM generate_series(1, $4::int) AS v`,
          [tenant.tenantId, brandId, JSON.stringify(validProfile), MAX_PROFILE_VERSIONS_LISTED + 2],
        );
      });
      const listed = await service.listProfiles({ tenantId: tenant.tenantId, brandId });
      expect(listed.ok && listed.value.length).toBe(MAX_PROFILE_VERSIONS_LISTED);
      expect(listed.ok && listed.value[0]?.version).toBe(MAX_PROFILE_VERSIONS_LISTED + 2);
    });
  });

  describe('listing', () => {
    it('pages brands in creation order without gaps or repeats', async () => {
      const tenant = await newTenant();
      const created: string[] = [];
      for (let i = 0; i < 5; i += 1) created.push(await brandFor(tenant, `Brand ${String(i)}`));
      const seen: string[] = [];
      let after: string | undefined;
      let pages = 0;
      do {
        const page = await service.listBrands({
          tenantId: tenant.tenantId,
          limit: 2,
          ...(after !== undefined && { after }),
        });
        if (!page.ok) throw page.error;
        seen.push(...page.value.items.map((brand) => brand.id));
        after = page.value.nextAfter;
        pages += 1;
      } while (after !== undefined);
      expect(seen).toEqual(created);
      expect(pages).toBe(3);
    });

    it('omits nextAfter when the page is exactly full', async () => {
      const tenant = await newTenant();
      await brandFor(tenant, 'A');
      await brandFor(tenant, 'B');
      const page = await service.listBrands({ tenantId: tenant.tenantId, limit: 2 });
      expect(page.ok && page.value.items).toHaveLength(2);
      expect(page.ok && page.value.nextAfter).toBeUndefined();
    });

    it('lists only the tenant own brands, and reads one', async () => {
      const mine = await newTenant();
      const other = await newTenant();
      const brandId = await brandFor(mine);
      await brandFor(other);
      const page = await service.listBrands({ tenantId: mine.tenantId });
      expect(page.ok && page.value.items.map((b) => b.id)).toEqual([brandId]);
      const one = await service.getBrand({ tenantId: mine.tenantId, brandId });
      expect(one.ok && one.value).toMatchObject({ id: brandId, name: 'Sound Studio' });
      const foreign = await service.getBrand({ tenantId: other.tenantId, brandId });
      expect(foreign.ok ? undefined : foreign.error.code).toBe('NOT_FOUND');
    });

    it.each([0, MAX_PAGE_SIZE + 1, 2.5])('rejects page size %s', async (limit) => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const brands = await service.listBrands({ tenantId: tenant.tenantId, limit });
      const documents = await service.listDocuments({ tenantId: tenant.tenantId, brandId, limit });
      for (const result of [brands, documents]) {
        expect(result.ok ? undefined : result.error).toMatchObject({
          code: 'VALIDATION_FAILED',
          details: { field: 'limit' },
        });
      }
    });

    it('accepts the largest page size and defaults to DEFAULT_PAGE_SIZE', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      for (let i = 0; i <= DEFAULT_PAGE_SIZE; i += 1) {
        await addDoc(tenant, brandId, doc({ text: `Document number ${String(i)}` }));
      }
      const byDefault = await service.listDocuments({ tenantId: tenant.tenantId, brandId });
      expect(byDefault.ok && byDefault.value.items).toHaveLength(DEFAULT_PAGE_SIZE);
      expect(byDefault.ok && byDefault.value.nextAfter).toBeDefined();
      const largest = await service.listDocuments({
        tenantId: tenant.tenantId,
        brandId,
        limit: MAX_PAGE_SIZE,
      });
      expect(largest.ok && largest.value.items).toHaveLength(DEFAULT_PAGE_SIZE + 1);
    });

    it('lists one brand documents with their status, never another brand', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const otherBrand = await brandFor(tenant, 'Other');
      const first = await embedded(tenant, brandId, doc({ text: 'Home session pricing' }));
      const { document: second } = await addDoc(tenant, brandId, doc({ text: 'Booking policy' }));
      await addDoc(tenant, otherBrand, doc({ text: 'Unrelated' }));
      const page = await service.listDocuments({ tenantId: tenant.tenantId, brandId });
      expect(page.ok && page.value.items.map((d) => [d.id, d.status])).toEqual([
        [first, 'embedded'],
        [second.id, 'pending'],
      ]);
      const unknown = await service.listDocuments({
        tenantId: tenant.tenantId,
        brandId: uuidV7Generator.next<'BrandId'>(),
      });
      expect(unknown.ok ? undefined : unknown.error.code).toBe('NOT_FOUND');
    });

    it('summarises documents per kind and status and the approved profile, for one brand only', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const otherBrand = await brandFor(tenant, 'Other');
      const summarize = (id: BrandId) =>
        service.summarizeBrand({ tenantId: tenant.tenantId, brandId: id });

      expect(await summarize(brandId)).toEqual(
        ok({ documents: [], approvedProfileVersion: null, businessModel: null, claimPacks: [] }),
      );
      await service.setBusinessModel({
        tenantId: tenant.tenantId,
        brandId: otherBrand,
        actor: user(tenant),
        businessModel: 'quote_project',
        claimPacks: ['financial_return'],
      });

      await embedded(tenant, brandId, doc({ text: 'Home session pricing' }));
      await addDoc(tenant, brandId, doc({ text: 'Corporate workshop pricing' }));
      await addDoc(tenant, brandId, doc({ kind: 'faq', title: 'FAQ', text: 'How long is it?' }));
      const { document: failed } = await addDoc(
        tenant,
        brandId,
        doc({ kind: 'website', title: 'Home', text: 'Welcome' }),
      );
      await service.failDocument({ tenantId: tenant.tenantId, documentId: failed.id, reason: 'x' });
      await addDoc(tenant, otherBrand, doc({ kind: 'policy', title: 'Policy', text: 'Refunds' }));
      const draft = await service.saveProfileDraft({
        tenantId: tenant.tenantId,
        brandId,
        actor: user(tenant),
        profile: validProfile,
      });
      if (!draft.ok) throw draft.error;
      await service.approveProfile({
        tenantId: tenant.tenantId,
        brandId,
        version: draft.value.version,
        approvedBy: tenant.userId,
      });

      expect(await summarize(brandId)).toEqual(
        ok({
          documents: [
            { kind: 'faq', status: 'pending', count: 1 },
            { kind: 'service_doc', status: 'embedded', count: 1 },
            { kind: 'service_doc', status: 'pending', count: 1 },
            { kind: 'website', status: 'failed', count: 1 },
          ],
          approvedProfileVersion: 1,
          businessModel: null,
          claimPacks: [],
        }),
      );
      expect(await summarize(otherBrand)).toEqual(
        ok({
          documents: [{ kind: 'policy', status: 'pending', count: 1 }],
          approvedProfileVersion: null,
          businessModel: 'quote_project',
          claimPacks: ['financial_return'],
        }),
      );
      const foreign = await newTenant();
      const hidden = await service.summarizeBrand({ tenantId: foreign.tenantId, brandId });
      expect(hidden.ok ? undefined : hidden.error.code).toBe('NOT_FOUND');
    });
  });

  describe('erasure (PDPA)', () => {
    const erase = (tenant: Tenant, brandId: BrandId, documentId: BrandDocumentId) =>
      service.eraseDocument({
        tenantId: tenant.tenantId,
        brandId,
        documentId,
        actor: user(tenant),
        reason: 'data_subject_request',
      });

    const rowCounts = (documentId: string) =>
      admin(async (client) => {
        const result = await client.query<{ documents: number; chunks: number }>(
          `SELECT (SELECT count(*)::int FROM brand_brain.documents WHERE id = $1) AS documents,
                  (SELECT count(*)::int FROM brand_brain.document_chunks WHERE document_id = $1) AS chunks`,
          [documentId],
        );
        return result.rows[0];
      });

    it('deletes the document, its chunks and embeddings; audits and publishes without content', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const documentId = await embedded(
        tenant,
        brandId,
        doc({ kind: 'testimonial', title: 'คุณ ก.', text: 'ชื่อจริงของลูกค้า 0812345678' }),
      );
      expect(await rowCounts(documentId)).toEqual({ documents: 1, chunks: 1 });

      const result = await erase(tenant, brandId, documentId);
      expect(result).toEqual(ok({ documentId }));
      expect(await rowCounts(documentId)).toEqual({ documents: 0, chunks: 0 });
      expect((await auditActions(tenant.tenantId)).at(-1)).toBe('brand_document.erased');
      expect((await outboxEvents(tenant.tenantId)).at(-1)).toEqual({
        event_type: 'brand_document.erased',
        payload: { documentId, brandId },
      });
      const audit = await admin(async (client) => {
        const row = await client.query<{ metadata: unknown; target_id: string }>(
          `SELECT metadata, target_id FROM core.audit_events
            WHERE tenant_id = $1 AND action = 'brand_document.erased'`,
          [tenant.tenantId],
        );
        return row.rows[0];
      });
      expect(audit).toEqual({
        target_id: documentId,
        metadata: { brandId, reason: 'data_subject_request', chunkCount: 1 },
      });
      expect(JSON.stringify(audit)).not.toMatch(/ลูกค้า|0812345678|คุณ ก/);
      const chain = await withAccessScope(db, { tenantId: tenant.tenantId }, (trx) =>
        verifyAuditChain(trx, tenant.tenantId),
      );
      expect(chain.ok && chain.value.seq).toBe(4n);
    });

    it('removes the text from search results', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const documentId = await embedded(tenant, brandId, doc({ text: 'Home session pricing' }));
      await erase(tenant, brandId, documentId);
      const hits = await service.search({ tenantId: tenant.tenantId, brandId, query: 'pricing' });
      expect(hits).toEqual(ok([]));
    });

    it('answers NOT_FOUND for a second erasure, another brand or another tenant', async () => {
      const tenant = await newTenant();
      const other = await newTenant();
      const brandId = await brandFor(tenant);
      const otherBrand = await brandFor(tenant, 'Other');
      const { document } = await addDoc(tenant, brandId);

      const wrongBrand = await erase(tenant, otherBrand, document.id);
      expect(wrongBrand.ok ? undefined : wrongBrand.error.code).toBe('NOT_FOUND');
      const foreign = await service.eraseDocument({
        tenantId: other.tenantId,
        brandId,
        documentId: document.id,
        actor: user(other),
        reason: 'client_request',
      });
      expect(foreign.ok ? undefined : foreign.error.code).toBe('NOT_FOUND');
      expect(await rowCounts(document.id)).toEqual({ documents: 1, chunks: 1 });

      expect((await erase(tenant, brandId, document.id)).ok).toBe(true);
      const again = await erase(tenant, brandId, document.id);
      expect(again.ok ? undefined : again.error.code).toBe('NOT_FOUND');
    });

    it('rejects a reason outside the closed list', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const { document } = await addDoc(tenant, brandId);
      const result = await service.eraseDocument({
        tenantId: tenant.tenantId,
        brandId,
        documentId: document.id,
        actor: user(tenant),
        reason: 'customer asked by phone' as never,
      });
      expect(result.ok ? undefined : result.error).toMatchObject({
        code: 'VALIDATION_FAILED',
        details: { field: 'reason' },
      });
      expect(await rowCounts(document.id)).toEqual({ documents: 1, chunks: 1 });
    });

    it('lets the worker find nothing to embed after erasure', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      const { document } = await addDoc(tenant, brandId);
      await erase(tenant, brandId, document.id);
      const embed = await service.embedDocument({
        tenantId: tenant.tenantId,
        documentId: document.id,
      });
      expect(embed.ok ? undefined : embed.error.code).toBe('NOT_FOUND');
      expect(embedder.calls).toHaveLength(0);
    });

    it('accepts every listed reason', async () => {
      const tenant = await newTenant();
      const brandId = await brandFor(tenant);
      for (const reason of ERASURE_REASONS) {
        const { document } = await addDoc(tenant, brandId, doc({ text: `Reason ${reason}` }));
        const result = await service.eraseDocument({
          tenantId: tenant.tenantId,
          brandId,
          documentId: document.id,
          actor: user(tenant),
          reason,
        });
        expect(result.ok).toBe(true);
      }
    });
  });
});
