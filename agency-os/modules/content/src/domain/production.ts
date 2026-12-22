import { AppError, err, ok, type Id, type Result, type TenantId } from '@agency-os/kernel';
import {
  charLength,
  checkEditable,
  isReady,
  type Actor,
  type BrandId,
  type ContentItem,
  type ContentItemId,
} from './content-item.js';
import { createPlan, type ProductionPlan } from './production-plan.js';
import type { ProductionBasis } from './production-basis.js';
import type { ProductionStyle, ProductionStyleId } from './production-style.js';
import { checkTemplateName, type TemplateOrder } from './production-template.js';

/** An order for ideas, or to make or fix one item, taken by one worker at a time (ADR 0062). */

export type ProductionJobId = Id<'ProductionJobId'>;

/**
 * Think up `ideas` for the brand, `make` a piece, `fix` one that was sent back, keep an approved
 * one as a `template` (ADR 0068), or `learn` from the links on the inspiration board (ADR 0078).
 */
export const PRODUCTION_KINDS = ['ideas', 'make', 'fix', 'template', 'learn'] as const;
export type ProductionKind = (typeof PRODUCTION_KINDS)[number];
/** Orders for the whole brand rather than one piece: they have no item, style, basis or plan. */
export const isBrandOrder = (kind: ProductionKind): kind is 'ideas' | 'learn' =>
  kind === 'ideas' || kind === 'learn';

export const PRODUCTION_STATUSES = ['queued', 'working', 'blocked', 'done', 'cancelled'] as const;
export type ProductionStatus = (typeof PRODUCTION_STATUSES)[number];

/** How long a worker may stay silent before its job goes back to the queue. */
export const PRODUCTION_LEASE_MS = 2 * 60 * 60 * 1000;
/** A job that three workers dropped needs a person, not a fourth try. */
export const MAX_PRODUCTION_ATTEMPTS = 3;
export const MAX_PRODUCTION_NOTE_CHARS = 500;
/** The most the team may tell Claude when they order a piece (ADR 0073). */
export const MAX_INSTRUCTION_CHARS = 600;
/** The console shows the newest steps; older ones are dropped. */
export const MAX_PRODUCTION_STEPS = 40;
/** In Thai, like every note on a job: the console shows it as it is. */
export const GAVE_UP_NOTE = 'เริ่มทำแล้วหยุดกลางทางสามครั้ง ลองสั่งใหม่อีกครั้ง';

/** One thing the worker said it was doing. */
export interface ProductionStep {
  readonly at: Date;
  readonly note: string;
}

export interface ProductionJob {
  readonly id: ProductionJobId;
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  /** Null exactly when the order is for the whole brand ({@link isBrandOrder}). */
  readonly itemId: ContentItemId | null;
  readonly kind: ProductionKind;
  /** How the piece is arranged and paced; null exactly when the order is for the whole brand. */
  readonly style: ProductionStyleId | null;
  /** Whether the piece starts from a template or is made new; null for every other order. */
  readonly basis: ProductionBasis | null;
  /** What the team asked the template to be, and the name it was saved under; null otherwise. */
  readonly template: TemplateOrder | null;
  /**
   * What the team told Claude when they ordered, in their words (ADR 0073); null when they said
   * nothing, and on orders for ideas and templates.
   */
  readonly instruction: string | null;
  readonly status: ProductionStatus;
  readonly attempts: number;
  readonly note: string | null;
  readonly steps: readonly ProductionStep[];
  /** What the piece is going to be; kept when another worker takes over. */
  readonly plan: ProductionPlan | null;
  readonly requestedBy: Actor;
  readonly requestedAt: Date;
  readonly claimedBy: Actor | null;
  readonly claimedAt: Date | null;
  readonly leaseExpiresAt: Date | null;
  readonly finishedAt: Date | null;
}

interface Order {
  readonly id: ProductionJobId;
  readonly by: Actor;
  readonly now: Date;
}

const waiting = (
  order: Order,
  what: Pick<
    ProductionJob,
    'tenantId' | 'brandId' | 'itemId' | 'kind' | 'style' | 'basis' | 'template' | 'instruction'
  >,
): ProductionJob => ({
  ...what,
  id: order.id,
  status: 'queued',
  attempts: 0,
  note: null,
  steps: [],
  plan: null,
  requestedBy: order.by,
  requestedAt: order.now,
  claimedBy: null,
  claimedAt: null,
  leaseExpiresAt: null,
  finishedAt: null,
});

interface BrandOf {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
}

const orderForBrand = (kind: 'ideas' | 'learn', brand: BrandOf, order: Order): ProductionJob =>
  waiting(order, {
    tenantId: brand.tenantId,
    brandId: brand.brandId,
    itemId: null,
    kind,
    style: null,
    basis: null,
    template: null,
    instruction: null,
  });

/** An order for new ideas for a brand. */
export const orderIdeas = (brand: BrandOf, order: Order): ProductionJob =>
  orderForBrand('ideas', brand, order);

/** An order to learn from the links waiting on the brand's inspiration board (ADR 0078). */
export const orderLearning = (brand: BrandOf, order: Order): ProductionJob =>
  orderForBrand('learn', brand, order);

/**
 * What the team said to Claude, trimmed: one to MAX_INSTRUCTION_CHARS characters, newlines allowed,
 * no other control character. Empty after trimming means nothing was said (undefined).
 */
export function checkInstruction(raw: string | undefined): Result<string | undefined, AppError> {
  const text = raw?.trim() ?? '';
  if (text === '') return ok(undefined);
  let hasControl = false;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if ((code < 32 && code !== 10) || code === 127) hasControl = true;
  }
  if (charLength(text) > MAX_INSTRUCTION_CHARS || hasControl) {
    return err(
      new AppError(
        'VALIDATION_FAILED',
        `Say it in 1–${String(MAX_INSTRUCTION_CHARS)} characters of plain text`,
        { details: { field: 'instruction' } },
      ),
    );
  }
  return ok(text);
}

/** How a piece is to be made: its style, and whether it starts from a template. */
export interface ProductionMaking {
  readonly style: ProductionStyle;
  readonly basis: ProductionBasis;
  /** The team's words to the worker, already checked by {@link checkInstruction}. */
  readonly instruction?: string | undefined;
}

/**
 * An order to make or fix the item in a style, from a template or new. `CONFLICT` once the item is
 * in review or later: its words and files are fixed then.
 */
export function orderProduction(
  item: ContentItem,
  order: Order,
  making: ProductionMaking,
): Result<ProductionJob, AppError> {
  const editable = checkEditable(item.status, 'edit');
  if (!editable.ok) return editable;
  return ok(
    waiting(order, {
      tenantId: item.tenantId,
      brandId: item.brandId,
      itemId: item.id,
      kind: item.status === 'changes_requested' ? 'fix' : 'make',
      style: making.style,
      basis: making.basis,
      template: null,
      instruction: making.instruction ?? null,
    }),
  );
}

/**
 * An order to keep an approved piece as a template, in the style it was made in (ADR 0068).
 * `CONFLICT` `not_approved` unless the piece is approved, scheduled or published: a template is
 * only ever a piece the founder approved.
 */
export function orderTemplate(
  item: ContentItem,
  order: Order,
  keep: TemplateOrder,
  style: ProductionStyle,
): Result<ProductionJob, AppError> {
  if (!isReady(item.status)) {
    return err(
      new AppError('CONFLICT', 'Only an approved piece can be kept as a template', {
        details: { reason: 'not_approved', status: item.status },
      }),
    );
  }
  return ok(
    waiting(order, {
      tenantId: item.tenantId,
      brandId: item.brandId,
      itemId: item.id,
      kind: 'template',
      style,
      basis: null,
      template: { title: keep.title, use: keep.use, group: keep.group },
      instruction: null,
    }),
  );
}

/**
 * The worker saved the template as `templates/<name>.json`: the order is done and remembers the
 * name. `CONFLICT` `not_a_template` for any other order, `not_yours` as for a report.
 */
export function finishTemplate(
  job: ProductionJob,
  attempt: number,
  name: string,
  now: Date,
): Result<ProductionJob, AppError> {
  const held = checkHeld(job, attempt);
  if (!held.ok) return held;
  if (job.kind !== 'template' || job.template === null) {
    return err(
      new AppError('CONFLICT', 'This order is not for a template', {
        details: { reason: 'not_a_template' },
      }),
    );
  }
  const checked = checkTemplateName(name);
  if (!checked.ok) return checked;
  const note = `เก็บเป็นแม่แบบ ${checked.value} แล้ว`;
  return ok({
    ...closed(job, 'done', note, now),
    steps: [...job.steps, { at: now, note }].slice(-MAX_PRODUCTION_STEPS),
    template: { ...job.template, name: checked.value },
  });
}

/**
 * The worker went through the links that waited: the order is done. `CONFLICT` `not_learning` for
 * any other order, `not_yours` as for a report.
 */
export function finishLearning(
  job: ProductionJob,
  attempt: number,
  now: Date,
): Result<ProductionJob, AppError> {
  const held = checkHeld(job, attempt);
  if (!held.ok) return held;
  if (job.kind !== 'learn') {
    return err(
      new AppError('CONFLICT', 'This order is not to learn from links', {
        details: { reason: 'not_learning' },
      }),
    );
  }
  return ok(settleJob(job, 'done', now));
}

const closed = (
  job: ProductionJob,
  status: 'blocked' | 'done' | 'cancelled',
  note: string | null,
  now: Date,
): ProductionJob => ({ ...job, status, note, leaseExpiresAt: null, finishedAt: now });

/**
 * Hands a free job to a worker, or closes it as blocked when every try was used. The caller
 * looks at the status: only `working` is the worker's to do.
 */
export function takeJob(job: ProductionJob, by: Actor, now: Date): ProductionJob {
  if (job.attempts >= MAX_PRODUCTION_ATTEMPTS) return closed(job, 'blocked', GAVE_UP_NOTE, now);
  return {
    ...job,
    status: 'working',
    attempts: job.attempts + 1,
    note: null,
    steps: [],
    claimedBy: by,
    claimedAt: now,
    leaseExpiresAt: new Date(now.getTime() + PRODUCTION_LEASE_MS),
  };
}

/** The job, held for another while. */
export const renewLease = (job: ProductionJob, now: Date): ProductionJob => ({
  ...job,
  leaseExpiresAt: new Date(now.getTime() + PRODUCTION_LEASE_MS),
});

/** What a worker says about the job it holds; handing in the work closes the job by itself. */
export interface ProductionReport {
  /** `working` keeps the job for another while; `blocked` gives it back to a person. */
  readonly outcome: 'working' | 'blocked';
  readonly note: string;
}

/**
 * `CONFLICT` `not_yours` when the job was cancelled, closed, or taken by a later try meanwhile:
 * the worker must stop. `attempt` is the number it was given when it took the job.
 */
export function checkHeld(job: ProductionJob, attempt: number): Result<void, AppError> {
  if (job.status === 'working' && job.attempts === attempt) return ok(undefined);
  return err(
    new AppError('CONFLICT', 'This job is no longer yours', {
      details: { reason: 'not_yours', status: job.status },
    }),
  );
}

/** Writes down what the holder of the job says it is doing, or why it cannot go on. */
export function reportJob(
  job: ProductionJob,
  attempt: number,
  report: ProductionReport,
  now: Date,
): Result<ProductionJob, AppError> {
  const held = checkHeld(job, attempt);
  if (!held.ok) return held;
  const note = report.note.trim();
  if (note === '' || charLength(note) > MAX_PRODUCTION_NOTE_CHARS) {
    return err(
      new AppError(
        'VALIDATION_FAILED',
        `Say it in 1–${String(MAX_PRODUCTION_NOTE_CHARS)} characters`,
        { details: { field: 'note' } },
      ),
    );
  }
  if (report.outcome === 'blocked') return ok(closed(job, 'blocked', note, now));
  return ok({
    ...renewLease(job, now),
    note,
    steps: [...job.steps, { at: now, note }].slice(-MAX_PRODUCTION_STEPS),
  });
}

/**
 * How long a job may go without a line before the helper that started Claude on it writes one
 * (ADR 0066, amendment of 20 Dec 2026): a silent make job read as stuck for half an hour.
 */
export const HELPER_QUIET_MS = 4 * 60 * 1000;

/** The helper's line: the minutes since the job was taken, in the words the console shows. */
export const helperNote = (minutes: number): string =>
  `Claude กำลังทำงาน ผ่านไปแล้ว ${String(minutes)} นาที`;
const HELPER_HEAD = 'Claude กำลังทำงาน ผ่านไปแล้ว ';
const HELPER_TAIL = ' นาที';
/** Whether a line is one the helper wrote: the head, whole minutes and the tail, nothing else. */
export function isHelperNote(note: string): boolean {
  if (!note.startsWith(HELPER_HEAD) || !note.endsWith(HELPER_TAIL)) return false;
  const minutes = note.slice(HELPER_HEAD.length, note.length - HELPER_TAIL.length);
  return String(Number.parseInt(minutes, 10)) === minutes;
}

/** What the helper's word did: `added` is false when a line was written recently enough. */
export interface HelperProgress {
  readonly job: ProductionJob;
  readonly added: boolean;
}

/**
 * The helper whose Claude still runs on the job says so. The job is kept for another while, like
 * a report does; once nobody wrote a line for {@link HELPER_QUIET_MS}, a line with the minutes
 * since the job was taken is written too, in place of the helper's own line before it, so a long
 * silence takes one line, not thirty. `CONFLICT` `not_taken` while Claude has not taken that try
 * yet (the helper asks again); `not_yours` as for a report: a helper whose try was replaced, or
 * whose job closed, never writes to it.
 */
export function helperProgress(
  job: ProductionJob,
  attempt: number,
  now: Date,
): Result<HelperProgress, AppError> {
  if ((job.status === 'queued' || job.status === 'working') && job.attempts < attempt) {
    return err(
      new AppError('CONFLICT', 'This try was not taken yet', {
        details: { reason: 'not_taken', status: job.status },
      }),
    );
  }
  const held = checkHeld(job, attempt);
  if (!held.ok) return held;
  const kept = renewLease(job, now);
  const last = job.steps.at(-1);
  const quietSince = last?.at ?? job.claimedAt ?? now;
  if (now.getTime() - quietSince.getTime() < HELPER_QUIET_MS)
    return ok({ job: kept, added: false });
  const since = job.claimedAt ?? now;
  const note = helperNote(Math.max(0, Math.floor((now.getTime() - since.getTime()) / 60_000)));
  const earlier =
    last !== undefined && isHelperNote(last.note) ? job.steps.slice(0, -1) : job.steps;
  return ok({
    job: { ...kept, note, steps: [...earlier, { at: now, note }].slice(-MAX_PRODUCTION_STEPS) },
    added: true,
  });
}

/** The item moved: handed in means done, put away means nobody needs it any more. */
export const settleJob = (job: ProductionJob, as: 'done' | 'cancelled', now: Date): ProductionJob =>
  closed(job, as, null, now);

/** Puts the plan on the job its worker holds, and keeps the job for another while. */
export function planJob(
  job: ProductionJob,
  attempt: number,
  input: ProductionPlan,
  now: Date,
): Result<ProductionJob, AppError> {
  const held = checkHeld(job, attempt);
  if (!held.ok) return held;
  if (isBrandOrder(job.kind) || job.kind === 'template') {
    return err(
      new AppError('CONFLICT', 'Only an order to make or fix a piece has a plan', {
        details: { reason: 'not_a_piece' },
      }),
    );
  }
  const plan = createPlan(input);
  return plan.ok ? ok({ ...renewLease(job, now), plan: plan.value }) : plan;
}

/** The worker of a new piece may hand it in only with a plan; people may always. */
export function checkPlanned(open: ProductionJob | undefined, by: Actor): Result<void, AppError> {
  if (!isWorkerOf(open, by) || open?.kind !== 'make' || open.plan !== null) return ok(undefined);
  return err(
    new AppError('CONFLICT', 'The piece was made without a plan', {
      details: { reason: 'plan_missing' },
    }),
  );
}

/** Whether `by` is the one who holds the job now. */
export const isWorkerOf = (job: ProductionJob | undefined, by: Actor): boolean =>
  job?.status === 'working' && job.claimedBy?.type === by.type && job.claimedBy.id === by.id;
