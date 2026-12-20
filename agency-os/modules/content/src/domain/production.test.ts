import type { TenantId } from '@agency-os/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  charLength,
  CONTENT_STATUSES,
  createContentItem,
  type ContentItem,
} from './content-item.js';
import type { ProductionPlan } from './production-plan.js';
import {
  checkInstruction,
  checkPlanned,
  GAVE_UP_NOTE,
  HELPER_QUIET_MS,
  helperNote,
  helperProgress,
  isHelperNote,
  MAX_INSTRUCTION_CHARS,
  MAX_PRODUCTION_ATTEMPTS,
  MAX_PRODUCTION_NOTE_CHARS,
  MAX_PRODUCTION_STEPS,
  orderIdeas,
  finishTemplate,
  orderProduction,
  orderTemplate,
  planJob,
  PRODUCTION_LEASE_MS,
  reportJob,
  settleJob,
  takeJob,
  type ProductionJob,
  type ProductionJobId,
} from './production.js';

const NOW = new Date('2026-12-18T03:00:00.000Z');
const LATER = new Date(NOW.getTime() + 60_000);
const PERSON = { type: 'user' as const, id: 'person' };
const WORKER = { type: 'user' as const, id: 'worker' };

function item(status: ContentItem['status']): ContentItem {
  const created = createContentItem(
    {
      format: 'media_set',
      channel: 'multi',
      audience: 'b2c',
      language: 'th',
      title: 'เซ็ตใหม่',
    },
    {
      id: 'item' as ContentItem['id'],
      tenantId: 'tenant' as TenantId,
      brandId: 'brand' as ContentItem['brandId'],
      createdBy: PERSON,
      now: NOW,
      status: 'idea',
    },
  );
  if (!created.ok) throw created.error;
  return { ...created.value, status };
}
const order = (status: ContentItem['status'], basis: 'template' | 'new' = 'template') =>
  orderProduction(
    item(status),
    { id: 'job' as ProductionJobId, by: PERSON, now: NOW },
    { style: 'cutout-poster', basis },
  );
function queued(): ProductionJob {
  const ordered = order('idea');
  if (!ordered.ok) throw ordered.error;
  return ordered.value;
}

describe('orderProduction', () => {
  it('queues a piece with nobody on it yet', () => {
    expect(queued()).toEqual({
      id: 'job',
      tenantId: 'tenant',
      brandId: 'brand',
      itemId: 'item',
      kind: 'make',
      style: 'cutout-poster',
      basis: 'template',
      template: null,
      instruction: null,
      status: 'queued',
      attempts: 0,
      note: null,
      steps: [],
      plan: null,
      requestedBy: PERSON,
      requestedAt: NOW,
      claimedBy: null,
      claimedAt: null,
      leaseExpiresAt: null,
      finishedAt: null,
    });
  });

  it.each([
    ['idea', 'make'],
    ['draft', 'make'],
    ['changes_requested', 'fix'],
  ] as const)('%s is an order to %s', (status, kind) => {
    expect(order(status)).toMatchObject({ ok: true, value: { kind } });
  });

  it('carries what the team told Claude into the order, and nothing when they said nothing', () => {
    const asked = orderProduction(
      item('changes_requested'),
      { id: 'job' as ProductionJobId, by: PERSON, now: NOW },
      { style: 'cutout-poster', basis: 'new', instruction: 'ลองหาจาก Pixabay ด้วย' },
    );
    expect(asked).toMatchObject({ ok: true, value: { instruction: 'ลองหาจาก Pixabay ด้วย' } });
    expect(queued().instruction).toBeNull();
  });

  it('keeps what the piece starts from, a template or nothing', () => {
    expect(order('idea', 'new')).toMatchObject({ ok: true, value: { basis: 'new' } });
    expect(order('changes_requested', 'new')).toMatchObject({
      ok: true,
      value: { kind: 'fix', basis: 'new' },
    });
  });

  it.each(
    CONTENT_STATUSES.filter((status) => !['idea', 'draft', 'changes_requested'].includes(status)),
  )('refuses an item in %s', (status) => {
    expect(order(status)).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
  });
});

describe('checkInstruction', () => {
  it('keeps what the team said, trimmed, with its line breaks', () => {
    expect(checkInstruction('  ลองหาจาก Pixabay ด้วย\nใช้มือผิวอื่นได้  ')).toEqual({
      ok: true,
      value: 'ลองหาจาก Pixabay ด้วย\nใช้มือผิวอื่นได้',
    });
  });

  it.each([undefined, '', '   ', '\n\n'])('reads %j as nothing said', (raw) => {
    expect(checkInstruction(raw)).toEqual({ ok: true, value: undefined });
  });

  it('counts characters, not bytes: Thai fills the limit like any text', () => {
    expect(checkInstruction('ก'.repeat(MAX_INSTRUCTION_CHARS)).ok).toBe(true);
    expect(checkInstruction('ก'.repeat(MAX_INSTRUCTION_CHARS + 1))).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED', details: { field: 'instruction' } },
    });
  });

  it.each(['a\u0000b', 'a\u0007b', 'a\u001bb', 'a\u007fb', 'a\tb', 'a\rb'])(
    'refuses a control character: %j',
    (raw) => {
      expect(checkInstruction(raw)).toMatchObject({ ok: false });
    },
  );

  it('only returns what it would accept again, never longer than the limit', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 700 }), (raw) => {
        const checked = checkInstruction(raw);
        expect(
          checked.ok && checked.value !== undefined ? checkInstruction(checked.value) : checked,
        ).toEqual(checked);
        expect(checked.ok && charLength(checked.value ?? '') <= MAX_INSTRUCTION_CHARS).toBe(
          checked.ok,
        );
      }),
    );
  });
});

describe('orderIdeas', () => {
  it('is for the whole brand, not for one piece', () => {
    const brand = { tenantId: 'tenant' as TenantId, brandId: 'brand' as ContentItem['brandId'] };
    expect(orderIdeas(brand, { id: 'job' as ProductionJobId, by: PERSON, now: NOW })).toMatchObject(
      {
        ...brand,
        kind: 'ideas',
        itemId: null,
        style: null,
        basis: null,
        status: 'queued',
        attempts: 0,
      },
    );
  });
});

describe('takeJob', () => {
  it('gives the job to one worker for two hours', () => {
    expect(takeJob(queued(), WORKER, LATER)).toMatchObject({
      status: 'working',
      attempts: 1,
      claimedBy: WORKER,
      claimedAt: LATER,
      leaseExpiresAt: new Date(LATER.getTime() + PRODUCTION_LEASE_MS),
      finishedAt: null,
    });
  });

  it('forgets what the worker before it said', () => {
    const left = {
      ...takeJob(queued(), WORKER, NOW),
      note: 'rendering',
      steps: [{ at: NOW, note: 'rendering' }],
    };
    expect(takeJob(left, WORKER, LATER)).toMatchObject({ attempts: 2, note: null, steps: [] });
  });

  it('asks a person after three dropped tries', () => {
    let job = queued();
    for (let i = 0; i < MAX_PRODUCTION_ATTEMPTS; i += 1) job = takeJob(job, WORKER, NOW);
    expect(takeJob(job, WORKER, LATER)).toMatchObject({
      status: 'blocked',
      attempts: MAX_PRODUCTION_ATTEMPTS,
      note: GAVE_UP_NOTE,
      leaseExpiresAt: null,
      finishedAt: LATER,
    });
  });
});

describe('reportJob', () => {
  const held = takeJob(queued(), WORKER, NOW);

  it('keeps the job for another while', () => {
    expect(reportJob(held, 1, { outcome: 'working', note: ' ตัดคลิป ' }, LATER)).toMatchObject({
      ok: true,
      value: {
        status: 'working',
        note: 'ตัดคลิป',
        leaseExpiresAt: new Date(LATER.getTime() + PRODUCTION_LEASE_MS),
        finishedAt: null,
      },
    });
  });

  it('lists what the worker did, the newest steps only', () => {
    let job = held;
    for (let i = 0; i <= MAX_PRODUCTION_STEPS; i += 1) {
      const reported = reportJob(job, 1, { outcome: 'working', note: `n${String(i)}` }, LATER);
      if (!reported.ok) throw reported.error;
      job = reported.value;
    }
    expect(job.steps).toHaveLength(MAX_PRODUCTION_STEPS);
    expect(job.steps[0]).toEqual({ at: LATER, note: 'n1' });
    // What it did stays readable after it stopped.
    const stopped = reportJob(job, 1, { outcome: 'blocked', note: 'x' }, LATER);
    expect(stopped.ok && stopped.value.steps).toEqual(job.steps);
  });

  it('gives the job back to a person with the reason', () => {
    expect(reportJob(held, 1, { outcome: 'blocked', note: 'ไม่มีรูปจริง' }, LATER)).toMatchObject({
      ok: true,
      value: {
        status: 'blocked',
        note: 'ไม่มีรูปจริง',
        leaseExpiresAt: null,
        finishedAt: LATER,
      },
    });
  });

  it('tells a worker that lost the job to stop', () => {
    const report = { outcome: 'working', note: 'x' } as const;
    const lost = { ok: false, error: { code: 'CONFLICT', details: { reason: 'not_yours' } } };
    // Another worker took it after the lease ran out.
    expect(reportJob(takeJob(held, WORKER, LATER), 1, report, LATER)).toMatchObject(lost);
    expect(reportJob(settleJob(held, 'cancelled', LATER), 1, report, LATER)).toMatchObject(lost);
    expect(reportJob(queued(), 0, report, LATER)).toMatchObject(lost);
  });

  it('takes a note of 1 to 500 characters, counted as people count them', () => {
    const say = (note: string) => reportJob(held, 1, { outcome: 'blocked', note }, LATER).ok;
    expect(say('   ')).toBe(false);
    expect(say('💅'.repeat(MAX_PRODUCTION_NOTE_CHARS))).toBe(true);
    expect(say('💅'.repeat(MAX_PRODUCTION_NOTE_CHARS + 1))).toBe(false);
    expect(reportJob(held, 1, { outcome: 'working', note: '' }, LATER)).toMatchObject({
      error: { code: 'VALIDATION_FAILED', details: { field: 'note' } },
    });
  });
});

describe('helperProgress', () => {
  const held = takeJob(queued(), WORKER, NOW);
  const at = (ms: number) => new Date(NOW.getTime() + ms);
  const progress = (job: ProductionJob, ms: number, attempt = 1) => {
    const said = helperProgress(job, attempt, at(ms));
    if (!said.ok) throw said.error;
    return said.value;
  };

  it('only keeps the job while a line was written recently', () => {
    const early = progress(held, HELPER_QUIET_MS - 1);
    expect(early.added).toBe(false);
    expect(early.job).toEqual({
      ...held,
      leaseExpiresAt: new Date(at(HELPER_QUIET_MS - 1).getTime() + PRODUCTION_LEASE_MS),
    });
    const reported = reportJob(held, 1, { outcome: 'working', note: 'กำลังทำภาพนิ่ง' }, at(60_000));
    if (!reported.ok) throw reported.error;
    expect(progress(reported.value, HELPER_QUIET_MS + 59_999).added).toBe(false);
  });

  it('writes the minutes since the job was taken once nobody wrote for a while', () => {
    const said = progress(held, HELPER_QUIET_MS + 30_000);
    expect(said.added).toBe(true);
    expect(said.job).toMatchObject({
      status: 'working',
      note: 'Claude กำลังทำงาน ผ่านไปแล้ว 4 นาที',
      steps: [{ at: at(HELPER_QUIET_MS + 30_000), note: helperNote(4) }],
      leaseExpiresAt: new Date(at(HELPER_QUIET_MS + 30_000).getTime() + PRODUCTION_LEASE_MS),
    });
  });

  it("replaces its own line, never the worker's", () => {
    const reported = reportJob(held, 1, { outcome: 'working', note: 'กำลังตัดคลิป' }, NOW);
    if (!reported.ok) throw reported.error;
    const first = progress(reported.value, HELPER_QUIET_MS).job;
    const second = progress(first, 2 * HELPER_QUIET_MS).job;
    expect(second.steps).toEqual([
      { at: NOW, note: 'กำลังตัดคลิป' },
      { at: at(2 * HELPER_QUIET_MS), note: helperNote(8) },
    ]);
    // A line the worker wrote after it stays, and the helper's next line comes after it.
    const worker = reportJob(
      second,
      1,
      { outcome: 'working', note: 'กำลังตรวจงาน' },
      at(9 * 60_000),
    );
    if (!worker.ok) throw worker.error;
    const third = progress(worker.value, 9 * 60_000 + HELPER_QUIET_MS).job;
    expect(third.steps.map(({ note }) => note)).toEqual([
      'กำลังตัดคลิป',
      helperNote(8),
      'กำลังตรวจงาน',
      helperNote(13),
    ]);
  });

  it('keeps the newest steps only', () => {
    let job = held;
    for (let i = 0; i < MAX_PRODUCTION_STEPS; i += 1) {
      const reported = reportJob(job, 1, { outcome: 'working', note: `n${String(i)}` }, NOW);
      if (!reported.ok) throw reported.error;
      job = reported.value;
    }
    const said = progress(job, HELPER_QUIET_MS);
    expect(said.job.steps).toHaveLength(MAX_PRODUCTION_STEPS);
    expect(said.job.steps.at(-1)?.note).toBe(helperNote(4));
  });

  it('never writes to a job that is no longer the helper’s try', () => {
    const lost = { ok: false, error: { code: 'CONFLICT', details: { reason: 'not_yours' } } };
    const later = at(HELPER_QUIET_MS);
    expect(helperProgress(takeJob(held, WORKER, later), 1, later)).toMatchObject(lost);
    expect(helperProgress(settleJob(held, 'done', later), 1, later)).toMatchObject(lost);
    expect(helperProgress(held, 0, later)).toMatchObject(lost);
  });

  it('tells a helper that started Claude early to ask again, not to stop', () => {
    const early = { ok: false, error: { code: 'CONFLICT', details: { reason: 'not_taken' } } };
    const later = at(HELPER_QUIET_MS);
    expect(helperProgress(queued(), 1, later)).toMatchObject(early);
    // A worker before went silent; the helper's Claude takes the next try soon.
    expect(helperProgress(held, 2, later)).toMatchObject(early);
    // Closed meanwhile: nobody will take it.
    expect(helperProgress(settleJob(queued(), 'cancelled', later), 1, later)).toMatchObject({
      error: { details: { reason: 'not_yours' } },
    });
  });
});

describe('planJob', () => {
  const plan: ProductionPlan = {
    format: 'thing from life',
    message: 'สีเจล 750',
    idea: 'ใบเสร็จที่หยุดที่ 750',
    rejected: ['ปฏิทิน: ซ้ำ', 'กล่อง: ใช้แล้ว'],
    look: { ground: '#fbe571', typeface: 'Mono', motion: 'prints', opening: 'a receipt' },
    material: ['pictures/hand.jpg'],
    facts: [],
  };
  const held = () => takeJob(queued(), WORKER, NOW);

  it('writes the plan down, keeps the job for another while, and a later try finds it', () => {
    const planned = planJob(held(), 1, plan, LATER);
    if (!planned.ok) throw planned.error;
    expect(planned.value).toMatchObject({
      plan,
      status: 'working',
      leaseExpiresAt: new Date(LATER.getTime() + PRODUCTION_LEASE_MS),
    });
    expect(takeJob(planned.value, WORKER, LATER).plan).toEqual(plan);
  });

  it('refuses a lost job and an order for ideas', () => {
    const reason = (result: ReturnType<typeof planJob>) =>
      result.ok ? 'ok' : result.error.details?.['reason'];
    expect(reason(planJob(held(), 2, plan, LATER))).toBe('not_yours');
    const ideas = { ...held(), kind: 'ideas' as const, itemId: null };
    expect(reason(planJob(ideas, 1, plan, LATER))).toBe('not_a_piece');
  });

  it('is needed from the worker of a new piece, and from nobody else', () => {
    const reason = (job: ProductionJob | undefined, by = WORKER) => {
      const checked = checkPlanned(job, by);
      return checked.ok ? 'ok' : checked.error.details?.['reason'];
    };
    expect(reason(held())).toBe('plan_missing');
    expect(reason({ ...held(), plan })).toBe('ok');
    expect(reason({ ...held(), kind: 'fix' })).toBe('ok');
    expect(reason(held(), PERSON)).toBe('ok');
    expect(reason(queued())).toBe('ok');
    expect(reason(undefined)).toBe('ok');
  });
});

describe('a job, whatever happens to it', () => {
  const step = fc.constantFrom('take', 'working', 'blocked', 'done', 'cancelled');

  it('has a lease only while worked on and an end only when closed', () => {
    fc.assert(
      fc.property(fc.array(step, { maxLength: 12 }), (steps) => {
        let job = queued();
        for (const action of steps) {
          if (job.finishedAt !== null) break;
          if (action === 'take') job = takeJob(job, WORKER, LATER);
          else if (action === 'done' || action === 'cancelled') job = settleJob(job, action, LATER);
          else {
            const reported = reportJob(job, job.attempts, { outcome: action, note: 'n' }, LATER);
            if (reported.ok) job = reported.value;
          }
          expect(job.leaseExpiresAt !== null).toBe(job.status === 'working');
          expect(job.finishedAt !== null).toBe(
            ['blocked', 'done', 'cancelled'].includes(job.status),
          );
          expect(job.attempts).toBeLessThanOrEqual(MAX_PRODUCTION_ATTEMPTS);
          expect(job.attempts === 0).toBe(job.claimedAt === null);
        }
      }),
    );
  });
});

describe('isHelperNote', () => {
  it("knows only the helper's own line, with whole minutes", () => {
    expect(isHelperNote(helperNote(0))).toBe(true);
    expect(isHelperNote(helperNote(125))).toBe(true);
    expect(isHelperNote('Claude กำลังทำงาน ผ่านไปแล้ว  นาที')).toBe(false);
    expect(isHelperNote('Claude กำลังทำงาน ผ่านไปแล้ว 5x นาที')).toBe(false);
    expect(isHelperNote('Claude กำลังทำงาน ผ่านไปแล้ว 5 นาที แล้ว')).toBe(false);
    expect(isHelperNote('กำลังทำภาพนิ่ง')).toBe(false);
  });
});

describe('orderTemplate and finishTemplate', () => {
  const keep = { title: 'ถาม-ตอบราคา', use: 'ลูกค้ากังวลเรื่องราคา', group: 'hook' } as const;
  const kept = (status: ContentItem['status']) =>
    orderTemplate(
      item(status),
      { id: 'job' as ProductionJobId, by: PERSON, now: NOW },
      keep,
      'doodle-room',
    );

  it('orders an approved, scheduled or published piece as a template, in its style', () => {
    for (const status of ['approved', 'scheduled', 'published'] as const) {
      expect(kept(status)).toMatchObject({
        ok: true,
        value: { kind: 'template', style: 'doodle-room', basis: null, template: keep },
      });
    }
  });

  it('refuses every piece the founder has not approved', () => {
    for (const status of CONTENT_STATUSES.filter(
      (s) => !['approved', 'scheduled', 'published'].includes(s),
    )) {
      const result = kept(status);
      expect(result.ok ? 'ok' : result.error.details?.['reason']).toBe('not_approved');
    }
  });

  it('closes the order with the saved name, only for its holder and only for a template', () => {
    const ordered = kept('approved');
    if (!ordered.ok) throw ordered.error;
    const job = takeJob(ordered.value, WORKER, NOW);
    const done = finishTemplate(job, 1, 'price-worry', LATER);
    expect(done).toMatchObject({
      ok: true,
      value: {
        status: 'done',
        finishedAt: LATER,
        leaseExpiresAt: null,
        note: 'เก็บเป็นแม่แบบ price-worry แล้ว',
        template: { ...keep, name: 'price-worry' },
      },
    });
    const reason = (r: ReturnType<typeof finishTemplate>) =>
      r.ok ? 'ok' : (r.error.details?.['reason'] ?? r.error.code);
    expect(reason(finishTemplate(job, 2, 'price-worry', LATER))).toBe('not_yours');
    for (const name of ['new', 'Price', 'price--worry', '-price', 'a'.repeat(41), 'ราคา']) {
      expect(reason(finishTemplate(job, 1, name, LATER))).toBe('VALIDATION_FAILED');
    }
    const make = takeJob(queued(), WORKER, NOW);
    expect(reason(finishTemplate(make, 1, 'price-worry', LATER))).toBe('not_a_template');
  });

  it('gives a template order no plan', () => {
    const ordered = kept('approved');
    if (!ordered.ok) throw ordered.error;
    const job = takeJob(ordered.value, WORKER, NOW);
    const planned = planJob(job, 1, {} as ProductionPlan, LATER);
    expect(planned.ok ? 'ok' : planned.error.details?.['reason']).toBe('not_a_piece');
  });
});
