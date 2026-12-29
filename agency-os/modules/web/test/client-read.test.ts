/** The client read against PostgreSQL 17 (ADR 0079): words, read, check, gate, erasure, RLS. */
import { createDatabase, type Database } from '@agency-os/db';
import { uuidV7Generator, type AppError, type Result, type TenantId } from '@agency-os/kernel';
import { ManualClock, withClient } from '@agency-os/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  createClientReadService,
  type ClientReadService,
} from '../src/application/client-read-service.js';
import type {
  ClientReadInput,
  ClientStatement,
  DesignCheckId,
  StatementInput,
} from '../src/domain/client-read.js';
import type { BrandId } from '../src/domain/common.js';
import { createKyselyClientReadUnitOfWork } from '../src/infrastructure/kysely-client-read.js';

const { adminUrl, appUrl } = inject('postgres');
const ids = uuidV7Generator;
const TODAY = '2026-12-29';
const USER = { type: 'user' as const, id: 'u-1' };

interface Ref {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
}

const admin = <T>(sql: string, params: unknown[]) =>
  withClient(adminUrl, async (client) => (await client.query<T & object>(sql, params)).rows);

function value<T>(result: Result<T, AppError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}
const reasonOf = (result: Result<unknown, AppError>) =>
  result.ok
    ? 'ok'
    : (result.error.details?.['reason'] ?? result.error.details?.['field'] ?? result.error.code);

const said = (quote: string, over: Partial<StatementInput> = {}): StatementInput => ({
  voice: 'client',
  quote,
  saidOn: TODAY,
  ...over,
});

const readOf = (statements: readonly Pick<ClientStatement, 'id'>[]): ClientReadInput => ({
  summary: 'นุ่มนวลแต่มืออาชีพ',
  priorities: ['แบรนด์ก่อนคน'],
  meanings: statements.map((row) => ({ statementId: row.id, meaning: 'ความหมายต่องาน' })),
  rules: [{ text: 'ภาพแรกไม่ใช่รูปคน', statementIds: statements.slice(0, 1).map((row) => row.id) }],
  tensions: [{ text: 'นุ่มแต่มืออาชีพ', statementIds: statements.map((row) => row.id) }],
  openQuestions: ['ใช้รูปคนได้กี่รูป'],
});

describe('client read (PostgreSQL)', () => {
  let db: Database;
  let service: ClientReadService;
  let ref: Ref;
  const clock = new ManualClock(`${TODAY}T03:00:00.000Z`);
  const brands = new Set<string>();

  async function newBrand(): Promise<Ref> {
    const made = { tenantId: ids.next<'TenantId'>(), brandId: ids.next<'BrandId'>() };
    await admin(`INSERT INTO core.tenants (id, slug, name) VALUES ($1, $2, 'T')`, [
      made.tenantId,
      `read-${made.tenantId.slice(-12)}`,
    ]);
    await admin(`INSERT INTO brand_brain.brands (id, tenant_id, name) VALUES ($1, $2, 'B')`, [
      made.brandId,
      made.tenantId,
    ]);
    brands.add(`${made.tenantId}:${made.brandId}`);
    return made;
  }

  beforeAll(() => {
    db = createDatabase({
      connectionString: appUrl,
      applicationName: 'client-read-tests',
      maxConnections: 6,
      connectionTimeoutMs: 5_000,
      idleTimeoutMs: 1_000,
      statementTimeoutMs: 10_000,
      lockTimeoutMs: 2_000,
      idleInTransactionTimeoutMs: 10_000,
      tls: 'disabled',
    });
    service = createClientReadService({
      uow: createKyselyClientReadUnitOfWork({ db, ids }),
      brands: {
        brandExists: (brand) => Promise.resolve(brands.has(`${brand.tenantId}:${brand.brandId}`)),
      },
      ids,
      clock,
    });
  });
  afterAll(async () => {
    await db.destroy();
  });
  beforeEach(async () => {
    ref = await newBrand();
  });

  const say = async (...items: StatementInput[]) =>
    value(await service.recordStatements(ref, items, USER)).recorded;
  const view = async () => value(await service.view(ref));
  const show = (name: string, over: object = {}) =>
    service.recordShownDesign(
      ref,
      { round: '1', name, look: 'พื้นขาว', shownOn: TODAY, ...over },
      USER,
    );
  const answering = (
    rows: readonly Pick<ClientStatement, 'id'>[],
    result: 'answers' | 'contradicts' = 'answers',
  ) => rows.map((row) => ({ statementId: row.id, result, seenIn: 'หัวหน้าแรก' }));

  it('goes from the first words to a checked design, and back to stale with new words', async () => {
    expect(await view()).toEqual({
      state: 'empty',
      read: null,
      statements: [],
      unread: [],
      designs: [],
      checks: [],
    });
    // Before any read, what was shown is history and needs no check.
    const old = value(await show('แบบเดิม', { round: '0', url: 'https://old.example/' }));
    const words = await say(
      said('อยากให้เห็นงานจริงก่อน', {
        about: 'ภาพแรก',
        referenceUrl: 'https://calm.example/',
        referenceLook: 'พื้นขาว',
      }),
      said('ภาพดูอึดอัดไป', { shownDesignId: old.id, verdict: 'rejected' }),
      said('Use white space', { voice: 'forwarded', saidOn: '2026-12-01' }),
    );
    const unread = await view();
    expect(unread.state).toBe('unread');
    // By the day it was said.
    expect(unread.statements.map((row) => row.quote)).toEqual([
      'Use white space',
      'อยากให้เห็นงานจริงก่อน',
      'ภาพดูอึดอัดไป',
    ]);
    expect(unread.statements).toEqual(expect.arrayContaining([...words]));
    expect(unread.unread).toHaveLength(3);
    expect(unread.designs).toMatchObject([{ design: old, rejected: true, outcome: null }]);

    const read = value(await service.saveRead(ref, readOf(words), USER));
    expect((await view()).read).toEqual(read);
    expect((await view()).state).toBe('ready');

    const check = value(
      await service.checkDesign(
        ref,
        {
          readVersion: 1,
          designName: 'หน้าแรก',
          designUrl: 'https://new.example/',
          designLook: 'พื้นขาว',
          answers: answering(words),
          differences: [{ shownDesignId: old.id, difference: 'ไม่มีรูปคนบนสุด' }],
        },
        USER,
      ),
    );
    const shown = value(await show('หน้าแรก', { checkId: check.id }));
    const ready = await view();
    expect(ready.checks).toEqual([check]);
    expect(ready.designs[1]).toEqual({
      design: shown,
      verdicts: [],
      rejected: false,
      outcome: 'ready',
    });

    const [more] = await say(said('ชอบค่ะ', { shownDesignId: shown.id, verdict: 'liked' }));
    const stale = await view();
    expect(stale).toMatchObject({ state: 'stale', unread: [more?.id] });
    expect(stale.designs[1]?.verdicts).toEqual([more]);
    const next = value(await service.saveRead(ref, readOf(stale.statements), USER));
    expect(next.version).toBe(2);
    expect((await view()).state).toBe('ready');
  });

  it('stops a design that skipped the gate unless a person gives the reason', async () => {
    const words = await say(said('ไม่เอาสีเขียว'));
    value(await service.saveRead(ref, readOf(words), USER));
    expect(reasonOf(await show('A'))).toBe('design_not_checked');
    const check = async (result: 'answers' | 'contradicts') =>
      value(
        await service.checkDesign(
          ref,
          {
            readVersion: (await view()).read?.version ?? 0,
            designName: 'A',
            designLook: 'พื้นเขียว',
            answers: answering((await view()).statements, result),
          },
          USER,
        ),
      );
    const failed = await check('contradicts');
    expect(failed.outcome).toBe('not_ready');
    expect(reasonOf(await show('A', { checkId: failed.id }))).toBe('design_not_ready');
    expect(reasonOf(await show('B', { checkId: failed.id }))).toBe('check_of_other_design');
    expect(reasonOf(await show('A', { checkId: ids.next() }))).toBe('NOT_FOUND');
    const passed = await check('answers');
    await say(said('ขอพื้นขาว'));
    expect(reasonOf(await show('A', { checkId: passed.id }))).toBe('design_check_outdated');
    expect(value(await show('A', { shownReason: 'ลูกค้าขอดูก่อน' })).shownReason).toBe('ลูกค้าขอดูก่อน');
    expect(reasonOf(await show('A', { shownReason: 'อีกครั้ง' }))).toBe('design_exists');
    const [event] = await admin<{ metadata: object }>(
      `SELECT metadata FROM core.audit_events WHERE tenant_id = $1 AND action = 'web.design_shown'`,
      [ref.tenantId],
    );
    expect(event?.metadata).toMatchObject({ overridden: 'design_not_checked', checkId: null });
  });

  it('refuses a check before there is a read, and one that skips a statement', async () => {
    const words = await say(said('หนึ่ง'), said('สอง'));
    const input = { readVersion: 1, designName: 'A', designLook: 'ขาว', answers: [] };
    expect(reasonOf(await service.checkDesign(ref, input, USER))).toBe('client_read_missing');
    expect(reasonOf(await service.saveRead(ref, readOf(words.slice(0, 1)), USER))).toBe(
      'statements_unaccounted',
    );
    value(await service.saveRead(ref, readOf(words), USER));
    expect(reasonOf(await service.checkDesign(ref, input, USER))).toBe('statements_unanswered');
  });

  it('keeps the same words once and lets a statement be corrected once', async () => {
    const [first] = await say(said('สีเข้มไป'));
    const again = value(
      await service.recordStatements(ref, [said('สีเข้มไป'), said('ใหม่'), said('ใหม่')], USER),
    );
    expect(again).toMatchObject({ duplicates: 2, recorded: [{ quote: 'ใหม่' }] });
    expect(value(await service.recordStatements(ref, [said('สีเข้มไป')], USER))).toEqual({
      recorded: [],
      duplicates: 1,
    });
    const correction = said('สีเข้มไปนิด', { replacesId: first?.id });
    expect(
      reasonOf(
        await service.recordStatements(ref, [correction, { ...correction, quote: 'x' }], USER),
      ),
    ).toBe('unknown_statement');
    await say(correction);
    expect((await view()).statements.map((row) => row.quote)).toEqual(['ใหม่', 'สีเข้มไปนิด']);
    expect(reasonOf(await service.recordStatements(ref, [correction], USER))).toBe(
      'unknown_statement',
    );
  });

  it('records all of a batch or none of it', async () => {
    for (const [items, reason] of [
      [[], 'items'],
      [Array.from({ length: 31 }, (_, n) => said(String(n))), 'items'],
      [[said('ดี'), said('')], 'quote'],
      [[said('ดี'), said('ไม่', { shownDesignId: ids.next(), verdict: 'liked' })], 'unknown_design'],
    ] as const) {
      expect(reasonOf(await service.recordStatements(ref, items, USER))).toBe(reason);
    }
    expect((await view()).state).toBe('empty');
  });

  it('erases the words for good and keeps that the design was rejected', async () => {
    const design = value(await show('A'));
    const [row] = await say(
      said('ข้อความส่วนตัว', { about: 'ภาพ', shownDesignId: design.id, verdict: 'rejected' }),
    );
    const id = String(row?.id);
    value(await service.eraseStatement(ref, id, USER));
    expect(
      await admin('SELECT quote, about, verdict FROM web.client_statements WHERE id = $1', [id]),
    ).toEqual([{ quote: null, about: null, verdict: 'rejected' }]);
    const after = await view();
    expect(after).toMatchObject({ state: 'empty', statements: [], designs: [{ rejected: true }] });
    expect(reasonOf(await service.eraseStatement(ref, id, USER))).toBe('NOT_FOUND');
    // Even the owner of the tables cannot bring words back or change them.
    await expect(
      admin(`UPDATE web.client_statements SET quote = 'x', erased_at = NULL WHERE id = $1`, [id]),
    ).rejects.toThrow(/append-only/);
  });

  it('writes ids and counts to the audit trail and the outbox, never the words', async () => {
    await say(said('คำพูดลับ โทร 081-234-5678'));
    const events = await admin<{ action: string; body: string }>(
      `SELECT action, metadata::text AS body FROM core.audit_events WHERE tenant_id = $1
       UNION ALL SELECT event_type, payload::text FROM core.outbox_events WHERE tenant_id = $1`,
      [ref.tenantId],
    );
    expect(events.map((event) => event.action)).toEqual([
      'web.client_statements_recorded',
      'web.client_statements_recorded',
    ]);
    for (const event of events) {
      expect(event.body).not.toContain('คำพูดลับ');
      expect(event.body).toContain('"redactedItems"');
    }
  });

  it('lets two people write at once without losing a version or a word', async () => {
    const words = await say(said('หนึ่ง'));
    const saved = await Promise.all(
      [1, 2, 3].map(() => service.saveRead(ref, readOf(words), USER)),
    );
    expect(saved.map((row) => value(row).version)).toEqual(expect.arrayContaining([1, 2, 3]));
    const both = await Promise.all(
      [1, 2].map(() => service.recordStatements(ref, [said('พร้อมกัน')], USER)),
    );
    expect(both.map((row) => value(row).recorded.length)).toEqual(expect.arrayContaining([0, 1]));
  });

  it('caps what a brand keeps', async () => {
    await admin(
      `INSERT INTO web.client_statements (id, tenant_id, brand_id, voice, quote, said_on, recorded_by_type, recorded_by_id)
       SELECT gen_random_uuid(), $1, $2, 'client', 'q' || n, '2026-12-01', 'system', 'seed' FROM generate_series(1, 500) n`,
      [ref.tenantId, ref.brandId],
    );
    expect(reasonOf(await service.recordStatements(ref, [said('ล้น')], USER))).toBe('limit_reached');
    await admin(
      `INSERT INTO web.shown_designs (id, tenant_id, brand_id, round, name, look, shown_on, recorded_by_type, recorded_by_id)
       SELECT gen_random_uuid(), $1, $2, '1', 'n' || n, 'x', '2026-12-01', 'system', 'seed' FROM generate_series(1, 100) n`,
      [ref.tenantId, ref.brandId],
    );
    expect(reasonOf(await show('ล้น'))).toBe('limit_reached');
  });

  it('refuses malformed designs and answers nothing for a brand of another tenant', async () => {
    expect(reasonOf(await show(''))).toBe('name');
    await say(said('ของเรา'));
    const other = await newBrand();
    const foreign = { tenantId: other.tenantId, brandId: ref.brandId };
    expect(reasonOf(await service.view(foreign))).toBe('NOT_FOUND');
    // Row-level security holds even when the brand check is out of the way.
    brands.add(`${foreign.tenantId}:${foreign.brandId}`);
    expect(value(await service.view(foreign)).state).toBe('empty');
    await expect(service.recordStatements(foreign, [said('แทรก')], USER)).rejects.toThrow(
      /foreign key/,
    );
  });

  it('answers without a query when no design has a check', async () => {
    await createKyselyClientReadUnitOfWork({ db, ids }).run(ref, async (tx) => {
      expect(await tx.checks.outcomes(ref.brandId, [])).toEqual(new Map());
      expect(await tx.checks.find(ref.brandId, ids.next() as DesignCheckId)).toBeUndefined();
    });
  });
});
