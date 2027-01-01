/** The pipeline's use cases against PostgreSQL 17: RLS, constraints, audit and outbox. */
import { verifyAuditChain } from '@agency-os/audit';
import { withAccessScope, type Database } from '@agency-os/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AccountId, ContactId, DealId } from '../src/domain/ids.js';
import type { ProposalInput } from '../src/domain/proposal.js';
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
  db = appDatabase('pipeline-tests');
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

async function account(world: World, name = 'Siam Tech Co., Ltd.'): Promise<AccountId> {
  return value(
    await h.service.createAccount({
      ...cmd(world),
      account: { name, source: 'public_website', website: 'https://siamtech.example' },
    }),
  ).id;
}

async function contact(world: World, accountId: AccountId, email?: string): Promise<ContactId> {
  return value(
    await h.service.addContact({
      ...cmd(world),
      accountId,
      contact: {
        fullName: 'คุณสมหญิง ใจดี',
        role: 'HR Director',
        email: email ?? `hr-${ids.next().slice(-6)}@siamtech.example`,
        phone: '+66 2 123 4567',
        source: 'event',
        sourceNote: 'HR Summit 2026',
      },
    }),
  ).id;
}

async function deal(world: World, accountId: AccountId, overrides = {}): Promise<DealId> {
  return value(
    await h.service.createDeal({
      ...cmd(world),
      deal: { accountId, title: 'Wellbeing workshop', valueMinor: 12_000_000, ...overrides },
    }),
  ).id;
}

const proposalInput = (overrides: Partial<ProposalInput> = {}): ProposalInput => ({
  title: 'Sound bath workshop',
  lines: [
    { description: 'Workshop 90 นาที', quantity: 2, unitPriceMinor: 2_500_000 },
    { description: 'เสื่อและอุปกรณ์', quantity: 40, unitPriceMinor: 15_000 },
  ],
  discountMinor: 100_000,
  validUntil: '2026-12-31',
  bodyMarkdown: '# ข้อเสนอ',
  ...overrides,
});

describe('ICP and pipeline settings', () => {
  it('reads defaults until saved, then the saved settings, and audits the change', async () => {
    const world = await newWorld();
    expect(value(await h.service.getSettings(ref(world)))).toMatchObject({
      configured: false,
      stageProbabilities: { lead: 10, contacted: 20, proposal_sent: 50, negotiating: 70 },
    });
    const saved = await h.service.saveSettings({
      ...cmd(world),
      settings: {
        industries: ['Technology', 'Banking'],
        sizeBands: ['201_500', '1001_5000'],
        regions: ['Bangkok'],
        roles: ['HR Director'],
        notes: 'มีโปรแกรม wellbeing',
        stageProbabilities: { lead: 5, contacted: 15, proposal_sent: 40, negotiating: 65 },
      },
    });
    expect(saved.ok).toBe(true);
    expect(value(await h.service.getSettings(ref(world)))).toEqual({
      configured: true,
      icp: {
        industries: ['Technology', 'Banking'],
        sizeBands: ['201_500', '1001_5000'],
        regions: ['Bangkok'],
        roles: ['HR Director'],
        notes: 'มีโปรแกรม wellbeing',
      },
      stageProbabilities: { lead: 5, contacted: 15, proposal_sent: 40, negotiating: 65 },
    });
    // Saving again replaces the row.
    await h.service.saveSettings({
      ...cmd(world),
      settings: { industries: [], sizeBands: [], regions: [], roles: [] },
    });
    expect(value(await h.service.getSettings(ref(world)))).toMatchObject({
      configured: true,
      icp: { industries: [], notes: null },
      stageProbabilities: { lead: 10 },
    });
    expect((await auditRows(world.tenantId)).map((row) => [row.action, row.target_type])).toEqual([
      ['pipeline.settings_updated', 'brand'],
      ['pipeline.settings_updated', 'brand'],
    ]);
  });

  it('refuses invalid settings and an unknown brand', async () => {
    const world = await newWorld();
    expect(
      await h.service.saveSettings({
        ...cmd(world),
        settings: { industries: [], sizeBands: ['huge'], regions: [], roles: [] },
      }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
    expect(
      await h.service.saveSettings({
        ...cmd(world),
        brandId: ids.next<'BrandId'>(),
        settings: { industries: [], sizeBands: [], regions: [], roles: [] },
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    h.stubs.brandExists = false;
    try {
      for (const read of [
        h.service.getSettings(ref(world)),
        h.service.listAccounts(ref(world), {}, { limit: 10 }),
        h.service.listDeals(ref(world), {}, { limit: 10 }),
        h.service.listOutreach(ref(world), {}, { limit: 10 }),
        h.service.listProposals(ref(world), {}, { limit: 10 }),
        h.service.forecast(ref(world)),
      ]) {
        expect(await read).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
      }
    } finally {
      h.stubs.brandExists = true;
    }
  });
});

describe('accounts and contacts', () => {
  it('creates, reads, updates and pages accounts, auditing field names only', async () => {
    const world = await newWorld();
    const first = await account(world, 'Alpha Bank');
    const second = await account(world, 'Beta Insurance');
    const third = await account(world, 'Gamma Retail');
    expect(value(await h.service.getAccount(ref(world), first))).toMatchObject({
      name: 'Alpha Bank',
      website: 'https://siamtech.example/',
      status: 'prospect',
      source: 'public_website',
    });
    const updated = value(
      await h.service.updateAccount({
        ...cmd(world),
        accountId: second,
        changes: { status: 'engaged', fit: { score: 80, reason: 'มีพนักงาน 800 คน' } },
      }),
    );
    expect(updated).toMatchObject({ status: 'engaged', fitScore: 80, fitReason: 'มีพนักงาน 800 คน' });
    expect(value(await h.service.getAccount(ref(world), second))).toMatchObject({ fitScore: 80 });

    const pageOne = value(await h.service.listAccounts(ref(world), {}, { limit: 2 }));
    expect(pageOne.items.map((a) => a.id)).toEqual([first, second]);
    expect(pageOne.nextAfter).toBe(second);
    const pageTwo = value(
      await h.service.listAccounts(ref(world), {}, { limit: 2, after: pageOne.nextAfter }),
    );
    expect(pageTwo).toEqual({ items: [expect.objectContaining({ id: third })] });
    const engaged = value(
      await h.service.listAccounts(ref(world), { status: 'engaged' }, { limit: 10 }),
    );
    expect(engaged.items.map((a) => a.id)).toEqual([second]);

    const audit = await auditRows(world.tenantId);
    expect(audit.at(-1)).toEqual({
      action: 'pipeline.account_updated',
      target_type: 'pipeline_account',
      target_id: second,
      metadata: { fields: ['fitReason', 'fitScore', 'status'] },
    });
    // Words, not digits: a random UUID in the audit rows can contain any number.
    expect(JSON.stringify(audit)).not.toContain('พนักงาน');
  });

  it('refuses a duplicate account name, unknown ids and invalid changes', async () => {
    const world = await newWorld();
    const id = await account(world, 'Alpha Bank');
    expect(
      await h.service.createAccount({
        ...cmd(world),
        account: { name: 'alpha bank', source: 'referral' },
      }),
    ).toMatchObject({ ok: false, error: { code: 'CONFLICT', details: { reason: 'duplicate' } } });
    expect(
      await h.service.createAccount({ ...cmd(world), account: { name: '', source: 'referral' } }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
    expect(await h.service.getAccount(ref(world), ids.next<'AccountId'>())).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(
      await h.service.updateAccount({
        ...cmd(world),
        accountId: ids.next<'AccountId'>(),
        changes: { status: 'customer' },
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(
      await h.service.updateAccount({ ...cmd(world), accountId: id, changes: {} }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
    expect(
      await h.service.createAccount({
        ...cmd(world),
        brandId: ids.next<'BrandId'>(),
        account: { name: 'X', source: 'referral' },
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('adds contacts with their source and keeps personal data out of the audit log', async () => {
    const world = await newWorld();
    const accountId = await account(world);
    const contactId = await contact(world, accountId, 'Somying@SiamTech.example');
    expect(value(await h.service.listContacts(ref(world), accountId))).toEqual([
      expect.objectContaining({
        id: contactId,
        fullName: 'คุณสมหญิง ใจดี',
        email: 'somying@siamtech.example',
        phone: '+66 2 123 4567',
        source: 'event',
        sourceNote: 'HR Summit 2026',
        optedOut: false,
        optedOutAt: null,
      }),
    ]);
    const audit = await auditRows(world.tenantId);
    expect(audit.at(-1)).toEqual({
      action: 'pipeline.contact_added',
      target_type: 'pipeline_contact',
      target_id: contactId,
      metadata: { accountId, source: 'event' },
    });
    const text = JSON.stringify(audit);
    for (const personal of ['somying', 'สมหญิง', '123 4567', 'HR Director']) {
      expect(text).not.toContain(personal);
    }
    expect(
      await h.service.addContact({
        ...cmd(world),
        accountId,
        contact: { fullName: 'Again', email: 'somying@siamtech.example', source: 'referral' },
      }),
    ).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    expect(
      await h.service.addContact({
        ...cmd(world),
        accountId: ids.next<'AccountId'>(),
        contact: { fullName: 'Nobody', source: 'referral' },
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(
      await h.service.addContact({
        ...cmd(world),
        accountId,
        contact: { fullName: 'Bad', email: 'nope', source: 'referral' },
      }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
    expect(await h.service.listContacts(ref(world), ids.next<'AccountId'>())).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });

  it('opts a contact out once, for good', async () => {
    const world = await newWorld();
    const contactId = await contact(world, await account(world));
    const first = value(await h.service.optOutContact({ ...cmd(world), contactId }));
    expect(first).toMatchObject({ optedOut: true, optedOutAt: h.clock.now() });
    h.clock.advance(60_000);
    const again = value(await h.service.optOutContact({ ...cmd(world), contactId }));
    expect(again.optedOutAt).toEqual(first.optedOutAt);
    h.clock.set('2026-12-02T03:00:00.000Z');
    const optOuts = (await auditRows(world.tenantId)).filter(
      (row) => row.action === 'pipeline.contact_opted_out',
    );
    expect(optOuts).toHaveLength(1);
    expect(
      await h.service.optOutContact({ ...cmd(world), contactId: ids.next<'ContactId'>() }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });
});

describe('deals and forecast', () => {
  it('creates a deal as a lead, with an offer name from the approved profile only', async () => {
    const world = await newWorld();
    const accountId = await account(world);
    const created = value(
      await h.service.createDeal({
        ...cmd(world),
        deal: {
          accountId,
          title: 'Workshop Q1',
          offerName: 'Corporate workshop',
          valueMinor: 9_000_000,
          expectedCloseDate: '2027-02-15',
        },
      }),
    );
    expect(created).toMatchObject({
      stage: 'lead',
      currency: 'THB',
      offerName: 'Corporate workshop',
    });
    expect(value(await h.service.getDeal(ref(world), created.id))).toEqual(created);

    expect(
      await h.service.createDeal({
        ...cmd(world),
        deal: { accountId, title: 'x', offerName: 'Unknown offer', valueMinor: 1 },
      }),
    ).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED', details: { field: 'offerName' } },
    });
    h.stubs.offers = null;
    try {
      expect(
        await h.service.createDeal({
          ...cmd(world),
          deal: { accountId, title: 'x', offerName: 'Corporate workshop', valueMinor: 1 },
        }),
      ).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
    } finally {
      h.stubs.offers = ['Corporate workshop', 'Home session'];
    }
    expect(
      await h.service.createDeal({
        ...cmd(world),
        deal: { accountId: ids.next<'AccountId'>(), title: 'x', valueMinor: 1 },
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(
      await h.service.createDeal({ ...cmd(world), deal: { accountId, title: '', valueMinor: 1 } }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
  });

  it('moves stages with an audit record and an id-only outbox event, and refuses skips', async () => {
    const world = await newWorld();
    const accountId = await account(world);
    const dealId = await deal(world, accountId);
    for (const stage of ['contacted', 'proposal_sent', 'negotiating']) {
      expect(
        await h.service.moveDealStage({ ...cmd(world), dealId, move: { stage } }),
      ).toMatchObject({ ok: true, value: { stage } });
    }
    const lost = value(
      await h.service.moveDealStage({
        ...cmd(world),
        dealId,
        move: { stage: 'lost', lostReason: 'no_budget', lostNote: 'งบปีหน้า' },
      }),
    );
    expect(lost).toMatchObject({ stage: 'lost', lostReason: 'no_budget', lostNote: 'งบปีหน้า' });
    expect(
      await h.service.moveDealStage({ ...cmd(world), dealId, move: { stage: 'negotiating' } }),
    ).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    expect(
      await h.service.updateDeal({ ...cmd(world), dealId, changes: { valueMinor: 1 } }),
    ).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });

    const skipper = await deal(world, accountId);
    expect(
      await h.service.moveDealStage({ ...cmd(world), dealId: skipper, move: { stage: 'won' } }),
    ).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    expect(
      await h.service.moveDealStage({
        ...cmd(world),
        dealId: ids.next<'DealId'>(),
        move: { stage: 'contacted' },
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });

    const events = await outboxRows(world.tenantId);
    expect(events).toHaveLength(4);
    expect(events.at(-1)).toEqual({
      event_type: 'pipeline.deal_stage_changed',
      payload: { dealId, brandId: world.brandId, accountId, from: 'negotiating', to: 'lost' },
    });
    const stageAudit = (await auditRows(world.tenantId)).filter(
      (row) => row.action === 'pipeline.deal_stage_changed',
    );
    expect(stageAudit.at(-1)?.metadata).toEqual({
      from: 'negotiating',
      to: 'lost',
      lostReason: 'no_budget',
    });
    const chain = await withAccessScope(db, { tenantId: world.tenantId }, (trx) =>
      verifyAuditChain(trx, world.tenantId),
    );
    expect(chain).toMatchObject({ ok: true });
  });

  it('updates an open deal and lists deals by stage and account', async () => {
    const world = await newWorld();
    const accountA = await account(world, 'A Corp');
    const accountB = await account(world, 'B Corp');
    const a = await deal(world, accountA);
    const b = await deal(world, accountB);
    await h.service.moveDealStage({ ...cmd(world), dealId: b, move: { stage: 'contacted' } });
    expect(
      value(
        await h.service.updateDeal({
          ...cmd(world),
          dealId: a,
          changes: {
            valueMinor: 15_000_000,
            expectedCloseDate: '2027-01-31',
            offerName: 'Home session',
          },
        }),
      ),
    ).toMatchObject({ valueMinor: 15_000_000, expectedCloseDate: '2027-01-31' });
    expect(
      await h.service.updateDeal({ ...cmd(world), dealId: a, changes: { offerName: 'Nope' } }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
    expect(await h.service.updateDeal({ ...cmd(world), dealId: a, changes: {} })).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED' },
    });
    expect(
      await h.service.updateDeal({
        ...cmd(world),
        dealId: ids.next<'DealId'>(),
        changes: { title: 'x' },
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await h.service.getDeal(ref(world), ids.next<'DealId'>())).toMatchObject({ ok: false });

    const byStage = value(
      await h.service.listDeals(ref(world), { stage: 'contacted' }, { limit: 10 }),
    );
    expect(byStage.items.map((d) => d.id)).toEqual([b]);
    const byAccount = value(
      await h.service.listDeals(ref(world), { accountId: accountA }, { limit: 10 }),
    );
    expect(byAccount.items.map((d) => d.id)).toEqual([a]);
    const paged = value(await h.service.listDeals(ref(world), {}, { limit: 1 }));
    expect(paged).toMatchObject({ items: [{ id: a }], nextAfter: a });
    const rest = value(await h.service.listDeals(ref(world), {}, { limit: 1, after: a }));
    expect(rest).toEqual({ items: [expect.objectContaining({ id: b })] });
  });

  it('forecasts with the brand probabilities and counts won deals this year', async () => {
    const world = await newWorld();
    const accountId = await account(world);
    const jan = await deal(world, accountId, {
      valueMinor: 1_000_000,
      expectedCloseDate: '2027-01-10',
    });
    await deal(world, accountId, { valueMinor: 2_000_000, currency: 'USD' });
    const won = await deal(world, accountId, { valueMinor: 5_000_000 });
    for (const stage of ['contacted', 'proposal_sent', 'won']) {
      await h.service.moveDealStage({ ...cmd(world), dealId: won, move: { stage } });
    }
    await h.service.moveDealStage({ ...cmd(world), dealId: jan, move: { stage: 'contacted' } });
    await h.service.saveSettings({
      ...cmd(world),
      settings: {
        industries: [],
        sizeBands: [],
        regions: [],
        roles: [],
        stageProbabilities: { lead: 10, contacted: 25, proposal_sent: 50, negotiating: 70 },
      },
    });
    expect(value(await h.service.forecast(ref(world)))).toEqual({
      asOf: '2026-12-02',
      currencies: [
        {
          currency: 'THB',
          months: [
            { month: '2027-01', weightedMinor: 250_000, openMinor: 1_000_000, dealCount: 1 },
          ],
          unscheduled: { weightedMinor: 0, openMinor: 0, dealCount: 0 },
          weightedTotalMinor: 250_000,
          openTotalMinor: 1_000_000,
          wonToDateMinor: 5_000_000,
          wonCount: 1,
        },
        {
          currency: 'USD',
          months: [],
          unscheduled: { weightedMinor: 200_000, openMinor: 2_000_000, dealCount: 1 },
          weightedTotalMinor: 200_000,
          openTotalMinor: 2_000_000,
          wonToDateMinor: 0,
          wonCount: 0,
        },
      ],
    });
  });
});

describe('outreach drafts', () => {
  it('goes draft → pending approval → approved → sent, audited at every step', async () => {
    const world = await newWorld();
    const accountId = await account(world);
    const contactId = await contact(world, accountId);
    const dealId = await deal(world, accountId);
    const draft = value(
      await h.service.draftOutreach({
        ...cmd(world),
        contactId,
        dealId,
        content: { channel: 'email', subject: 'Sound bath สำหรับทีม', body: 'เรียน คุณสมหญิง' },
      }),
    );
    expect(draft).toMatchObject({ status: 'draft', accountId, dealId, approvalId: null });
    const submitted = value(await h.service.submitOutreach({ ...cmd(world), draftId: draft.id }));
    expect(submitted.status).toBe('pending_approval');
    const approval = await admin(async (client) => {
      const result = await client.query<{ kind: string; status: string; payload: unknown }>(
        'SELECT kind, status, payload FROM core.approval_requests WHERE id = $1',
        [submitted.approvalId],
      );
      return result.rows[0];
    });
    expect(approval).toEqual({
      kind: 'pipeline.outreach',
      status: 'pending',
      payload: { brandId: world.brandId, outreachDraftId: draft.id, accountId, channel: 'email' },
    });
    const approved = value(
      await h.service.decideOutreach({
        ...cmd(world),
        draftId: draft.id,
        decision: 'approve',
        note: 'ส่งได้',
      }),
    );
    expect(approved).toMatchObject({
      status: 'approved',
      decidedBy: world.userId,
      decisionNote: 'ส่งได้',
    });
    const sent = value(await h.service.markOutreachSent({ ...cmd(world), draftId: draft.id }));
    expect(sent).toMatchObject({ status: 'sent', sentBy: world.userId });
    expect(value(await h.service.getOutreach(ref(world), draft.id))).toEqual(sent);
    expect(
      (await auditRows(world.tenantId))
        .map((row) => row.action)
        .filter((action) => action.startsWith('pipeline.outreach')),
    ).toEqual([
      'pipeline.outreach_drafted',
      'pipeline.outreach_submitted',
      'pipeline.outreach_approved',
      'pipeline.outreach_sent',
    ]);
    expect(JSON.stringify(await auditRows(world.tenantId))).not.toContain('เรียน');
    const listed = value(
      await h.service.listOutreach(ref(world), { status: 'sent' }, { limit: 10 }),
    );
    expect(listed.items.map((d) => d.id)).toEqual([draft.id]);
    const byAccount = value(await h.service.listOutreach(ref(world), { accountId }, { limit: 10 }));
    expect(byAccount.items).toHaveLength(1);
  });

  it('refuses steps out of order and a second decision', async () => {
    const world = await newWorld();
    const contactId = await contact(world, await account(world));
    const draft = value(
      await h.service.draftOutreach({
        ...cmd(world),
        contactId,
        content: { channel: 'linkedin', body: 'สวัสดีครับ' },
      }),
    );
    expect(await h.service.markOutreachSent({ ...cmd(world), draftId: draft.id })).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT' },
    });
    expect(
      await h.service.decideOutreach({ ...cmd(world), draftId: draft.id, decision: 'approve' }),
    ).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    await h.service.submitOutreach({ ...cmd(world), draftId: draft.id });
    expect(await h.service.submitOutreach({ ...cmd(world), draftId: draft.id })).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT' },
    });
    const rejected = value(
      await h.service.decideOutreach({ ...cmd(world), draftId: draft.id, decision: 'reject' }),
    );
    expect(rejected).toMatchObject({ status: 'rejected', decisionNote: null });
    expect(
      await h.service.decideOutreach({ ...cmd(world), draftId: draft.id, decision: 'approve' }),
    ).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    for (const call of [
      h.service.submitOutreach({ ...cmd(world), draftId: ids.next<'OutreachDraftId'>() }),
      h.service.decideOutreach({
        ...cmd(world),
        draftId: ids.next<'OutreachDraftId'>(),
        decision: 'reject',
      }),
      h.service.markOutreachSent({ ...cmd(world), draftId: ids.next<'OutreachDraftId'>() }),
      h.service.getOutreach(ref(world), ids.next<'OutreachDraftId'>()),
    ]) {
      expect(await call).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    }
  });

  it('passes on the approvals module refusing a decision, changing nothing', async () => {
    const world = await newWorld();
    const contactId = await contact(world, await account(world));
    const draft = value(
      await h.service.draftOutreach({
        ...cmd(world),
        contactId,
        content: { channel: 'linkedin', body: 'สวัสดีครับ' },
      }),
    );
    const submitted = value(await h.service.submitOutreach({ ...cmd(world), draftId: draft.id }));
    await admin((client) =>
      client.query("UPDATE core.approval_requests SET status = 'cancelled' WHERE id = $1", [
        submitted.approvalId,
      ]),
    );
    expect(
      await h.service.decideOutreach({ ...cmd(world), draftId: draft.id, decision: 'approve' }),
    ).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    expect(value(await h.service.getOutreach(ref(world), draft.id)).status).toBe(
      'pending_approval',
    );
  });

  it('never drafts, approves or sends towards an opted-out contact, but still lets a person reject', async () => {
    const world = await newWorld();
    const accountId = await account(world);
    const contactId = await contact(world, accountId);
    const content = { channel: 'linkedin', body: 'สวัสดีครับ' };
    const pending = value(await h.service.draftOutreach({ ...cmd(world), contactId, content }));
    await h.service.submitOutreach({ ...cmd(world), draftId: pending.id });
    const approvedFirst = value(
      await h.service.draftOutreach({ ...cmd(world), contactId, content }),
    );
    await h.service.submitOutreach({ ...cmd(world), draftId: approvedFirst.id });
    await h.service.decideOutreach({
      ...cmd(world),
      draftId: approvedFirst.id,
      decision: 'approve',
    });
    const unsent = value(await h.service.draftOutreach({ ...cmd(world), contactId, content }));

    await h.service.optOutContact({ ...cmd(world), contactId });
    const optedOut = {
      ok: false,
      error: { code: 'CONFLICT', details: { reason: 'contact_opted_out' } },
    };
    expect(await h.service.draftOutreach({ ...cmd(world), contactId, content })).toMatchObject(
      optedOut,
    );
    expect(await h.service.submitOutreach({ ...cmd(world), draftId: unsent.id })).toMatchObject(
      optedOut,
    );
    expect(
      await h.service.decideOutreach({ ...cmd(world), draftId: pending.id, decision: 'approve' }),
    ).toMatchObject(optedOut);
    expect(
      await h.service.markOutreachSent({ ...cmd(world), draftId: approvedFirst.id }),
    ).toMatchObject(optedOut);
    expect(
      await h.service.decideOutreach({ ...cmd(world), draftId: pending.id, decision: 'reject' }),
    ).toMatchObject({ ok: true, value: { status: 'rejected' } });
  });

  it('refuses a deal of another account and unknown references', async () => {
    const world = await newWorld();
    const contactId = await contact(world, await account(world, 'A Corp'));
    const otherDeal = await deal(world, await account(world, 'B Corp'));
    const content = { channel: 'phone_script', body: 'สคริปต์โทร' };
    expect(
      await h.service.draftOutreach({ ...cmd(world), contactId, dealId: otherDeal, content }),
    ).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED', details: { field: 'dealId' } },
    });
    expect(
      await h.service.draftOutreach({
        ...cmd(world),
        contactId,
        dealId: ids.next<'DealId'>(),
        content,
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(
      await h.service.draftOutreach({ ...cmd(world), contactId: ids.next<'ContactId'>(), content }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(
      await h.service.draftOutreach({
        ...cmd(world),
        contactId,
        content: { channel: 'fax', body: 'x' },
      }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
  });
});

describe('proposals', () => {
  it('computes totals, stores lines in order and runs the whole lifecycle', async () => {
    const world = await newWorld();
    const dealId = await deal(world, await account(world));
    const draft = value(
      await h.service.draftProposal({ ...cmd(world), dealId, proposal: proposalInput() }),
    );
    expect(draft).toMatchObject({
      status: 'draft',
      currency: 'THB',
      subtotalMinor: 5_600_000,
      discountMinor: 100_000,
      vatRateBp: 700,
      vatMinor: 385_000,
      totalMinor: 5_885_000,
    });
    expect(value(await h.service.getProposal(ref(world), draft.id))).toEqual(draft);
    const submitted = value(
      await h.service.submitProposal({ ...cmd(world), proposalId: draft.id }),
    );
    expect(submitted.status).toBe('pending_approval');
    expect(
      value(
        await h.service.decideProposal({
          ...cmd(world),
          proposalId: draft.id,
          decision: 'approve',
        }),
      ).status,
    ).toBe('approved');
    expect(
      value(await h.service.markProposalSent({ ...cmd(world), proposalId: draft.id })).status,
    ).toBe('sent');
    const accepted = value(
      await h.service.recordProposalOutcome({
        ...cmd(world),
        proposalId: draft.id,
        outcome: 'accepted',
      }),
    );
    expect(accepted).toMatchObject({ status: 'accepted', outcomeAt: h.clock.now() });
    expect(
      (await auditRows(world.tenantId))
        .filter((row) => row.action.startsWith('pipeline.proposal'))
        .map((row) => [row.action, row.metadata]),
    ).toEqual([
      ['pipeline.proposal_drafted', { dealId, currency: 'THB', totalMinor: 5_885_000 }],
      ['pipeline.proposal_submitted', { approvalId: submitted.approvalId }],
      ['pipeline.proposal_approved', { approvalId: submitted.approvalId }],
      ['pipeline.proposal_sent', { dealId }],
      ['pipeline.proposal_outcome_recorded', { outcome: 'accepted', dealId }],
    ]);
    const listed = value(await h.service.listProposals(ref(world), { dealId }, { limit: 10 }));
    expect(listed.items).toEqual([accepted]);
    expect(
      value(await h.service.listProposals(ref(world), { status: 'draft' }, { limit: 10 })).items,
    ).toEqual([]);
  });

  it('refuses proposals for closed deals, out-of-order steps and expired quotes', async () => {
    const world = await newWorld();
    const accountId = await account(world);
    const closed = await deal(world, accountId);
    await h.service.moveDealStage({
      ...cmd(world),
      dealId: closed,
      move: { stage: 'lost', lostReason: 'timing' },
    });
    expect(
      await h.service.draftProposal({ ...cmd(world), dealId: closed, proposal: proposalInput() }),
    ).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    expect(
      await h.service.draftProposal({
        ...cmd(world),
        dealId: ids.next<'DealId'>(),
        proposal: proposalInput(),
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(
      await h.service.draftProposal({
        ...cmd(world),
        dealId: closed,
        proposal: proposalInput({ lines: [] }),
      }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });

    const open = await deal(world, accountId);
    const draft = value(
      await h.service.draftProposal({ ...cmd(world), dealId: open, proposal: proposalInput() }),
    );
    expect(
      await h.service.recordProposalOutcome({
        ...cmd(world),
        proposalId: draft.id,
        outcome: 'declined',
      }),
    ).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    expect(await h.service.markProposalSent({ ...cmd(world), proposalId: draft.id })).toMatchObject(
      {
        ok: false,
        error: { code: 'CONFLICT' },
      },
    );
    await h.service.submitProposal({ ...cmd(world), proposalId: draft.id });
    expect(await h.service.submitProposal({ ...cmd(world), proposalId: draft.id })).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT' },
    });

    h.clock.set('2027-01-02T03:00:00.000Z');
    try {
      expect(
        await h.service.decideProposal({
          ...cmd(world),
          proposalId: draft.id,
          decision: 'approve',
        }),
      ).toMatchObject({
        ok: false,
        error: { code: 'CONFLICT', details: { reason: 'proposal_expired' } },
      });
      expect(
        value(
          await h.service.decideProposal({
            ...cmd(world),
            proposalId: draft.id,
            decision: 'reject',
          }),
        ).status,
      ).toBe('rejected');
    } finally {
      h.clock.set('2026-12-02T03:00:00.000Z');
    }

    const late = value(
      await h.service.draftProposal({ ...cmd(world), dealId: open, proposal: proposalInput() }),
    );
    await h.service.submitProposal({ ...cmd(world), proposalId: late.id });
    await h.service.decideProposal({ ...cmd(world), proposalId: late.id, decision: 'approve' });
    const unsubmitted = value(
      await h.service.draftProposal({ ...cmd(world), dealId: open, proposal: proposalInput() }),
    );
    h.clock.set('2027-01-02T03:00:00.000Z');
    try {
      expect(
        await h.service.markProposalSent({ ...cmd(world), proposalId: late.id }),
      ).toMatchObject({
        ok: false,
        error: { details: { reason: 'proposal_expired' } },
      });
      expect(
        await h.service.submitProposal({ ...cmd(world), proposalId: unsubmitted.id }),
      ).toMatchObject({ ok: false, error: { details: { reason: 'proposal_expired' } } });
    } finally {
      h.clock.set('2026-12-02T03:00:00.000Z');
    }
    for (const call of [
      h.service.getProposal(ref(world), ids.next<'ProposalId'>()),
      h.service.submitProposal({ ...cmd(world), proposalId: ids.next<'ProposalId'>() }),
    ]) {
      expect(await call).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    }
  });
});

describe('tenant isolation', () => {
  it('shows another tenant nothing and refuses its records as not found', async () => {
    const mine = await newWorld();
    const theirs = await newWorld();
    const theirAccount = await account(theirs);
    const theirContact = await contact(theirs, theirAccount);
    const asMe = { ...cmd(mine), brandId: theirs.brandId };
    expect(
      value(
        await h.service.listAccounts({ ...ref(mine), brandId: theirs.brandId }, {}, { limit: 10 }),
      ),
    ).toEqual({ items: [] });
    expect(
      await h.service.getAccount({ ...ref(mine), brandId: theirs.brandId }, theirAccount),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(
      await h.service.addContact({
        ...asMe,
        accountId: theirAccount,
        contact: { fullName: 'Spy', source: 'referral' },
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await h.service.optOutContact({ ...asMe, contactId: theirContact })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(
      await h.service.draftOutreach({
        ...asMe,
        contactId: theirContact,
        content: { channel: 'linkedin', body: 'x' },
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });
});
