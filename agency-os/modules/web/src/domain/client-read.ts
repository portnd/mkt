import { redactPersonalData } from '@agency-os/brand-brain/contract';
import { err, ok, type AppError, type Id, type Result, type TenantId } from '@agency-os/kernel';
import {
  bangkokDate,
  charLength,
  cleanLine,
  conflict,
  httpsUrl,
  invalid,
  isUuid,
  parseDate,
  phraseKey,
  pickOne,
  type Actor,
  type BrandId,
} from './common.js';

/**
 * The client read (ADR 0079): the exact words about a website's design and whose they are, the
 * designs shown and the reactions, our understanding by version, and the check of a design against
 * it. Rules only; no clock, no storage.
 */

export type StatementId = Id<'ClientStatementId'>;
export type ShownDesignId = Id<'ShownDesignId'>;
export type DesignCheckId = Id<'DesignCheckId'>;

/**
 * Whose words, in order of weight: the client's own; what our team reports the client said; text
 * the client passed on from an AI or another site; our own taste. Claude's inference has no voice:
 * it lives in the read, citing statements.
 */
export const VOICES = ['client', 'relayed', 'forwarded', 'team'] as const;
export type Voice = (typeof VOICES)[number];

export const VERDICTS = ['liked', 'partly', 'rejected'] as const;
export type Verdict = (typeof VERDICTS)[number];

export const CHECK_RESULTS = ['answers', 'ignores', 'contradicts'] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];

/** `not_ready`: it contradicts the client. `warning`: only advice the client passed on. */
export const CHECK_OUTCOMES = ['ready', 'warning', 'not_ready'] as const;
export type CheckOutcome = (typeof CHECK_OUTCOMES)[number];

/** Why a design needs a person's reason before it counts as shown. */
export const GATE_PROBLEMS = [
  'design_not_checked',
  'design_check_outdated',
  'design_not_ready',
] as const;
export type GateProblem = (typeof GATE_PROBLEMS)[number];

export const MAX_STATEMENTS = 500;
export const MAX_STATEMENTS_PER_CALL = 30;
export const MAX_SHOWN_DESIGNS = 100;
export const MAX_QUOTE_CHARS = 1_000;
export const MAX_ABOUT_CHARS = 200;
export const MAX_REFERENCE_LOOK_CHARS = 500;
export const MAX_ROUND_CHARS = 60;
export const MAX_DESIGN_NAME_CHARS = 120;
export const MAX_DESIGN_LOOK_CHARS = 800;
export const MAX_SHOWN_REASON_CHARS = 300;
export const MAX_READ_SUMMARY_CHARS = 300;
export const MAX_PRIORITIES = 7;
export const MAX_OPEN_QUESTIONS = 7;
export const MAX_RULES = 5;
export const MAX_TENSIONS = 5;
export const MAX_READ_LINE_CHARS = 300;
export const MAX_READ_LABEL_CHARS = 200;

interface Recorded {
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly createdAt: Date;
}

export interface ClientStatement extends Recorded {
  readonly id: StatementId;
  readonly voice: Voice;
  /** The exact words; null once erased. */
  readonly quote: string | null;
  readonly saidOn: string;
  readonly about: string | null;
  readonly referenceUrl: string | null;
  readonly referenceLook: string | null;
  readonly shownDesignId: ShownDesignId | null;
  readonly verdict: Verdict | null;
  readonly replacesId: StatementId | null;
  readonly redactedItems: number;
  readonly erasedAt: Date | null;
  readonly recordedBy: Actor;
}

export interface ShownDesign extends Recorded {
  readonly id: ShownDesignId;
  readonly round: string;
  readonly name: string;
  readonly url: string | null;
  readonly look: string;
  readonly shownOn: string;
  readonly checkId: DesignCheckId | null;
  readonly shownReason: string | null;
  readonly recordedBy: Actor;
}

export interface Meaning {
  readonly statementId: string;
  readonly meaning: string;
}
export interface SetAside {
  readonly statementId: string;
  readonly reason: string;
}
export interface GroundedLine {
  readonly text: string;
  readonly statementIds: readonly string[];
}

export interface ClientRead extends Recorded {
  readonly id: string;
  readonly version: number;
  readonly summary: string;
  readonly priorities: readonly string[];
  readonly meanings: readonly Meaning[];
  readonly setAside: readonly SetAside[];
  readonly tensions: readonly GroundedLine[];
  readonly rules: readonly GroundedLine[];
  readonly openQuestions: readonly string[];
  readonly createdBy: Actor;
}

export interface CheckAnswer {
  readonly statementId: string;
  readonly voice: Voice;
  readonly result: CheckResult;
  /** The visible part of the design that shows it. */
  readonly seenIn: string;
}
export interface Difference {
  readonly shownDesignId: string;
  readonly difference: string;
}

export interface DesignCheck extends Recorded {
  readonly id: DesignCheckId;
  readonly readVersion: number;
  readonly designName: string;
  readonly designUrl: string | null;
  readonly designLook: string;
  readonly outcome: CheckOutcome;
  readonly answers: readonly CheckAnswer[];
  readonly differences: readonly Difference[];
  readonly createdBy: Actor;
}

export interface StatementInput {
  readonly voice: string;
  readonly quote: string;
  readonly saidOn: string;
  readonly about?: string | null | undefined;
  readonly referenceUrl?: string | null | undefined;
  readonly referenceLook?: string | null | undefined;
  readonly shownDesignId?: string | null | undefined;
  readonly verdict?: string | null | undefined;
  readonly replacesId?: string | null | undefined;
}

export interface ShownDesignInput {
  readonly round: string;
  readonly name: string;
  readonly url?: string | null | undefined;
  readonly look: string;
  readonly shownOn: string;
  readonly checkId?: string | null | undefined;
  readonly shownReason?: string | null | undefined;
}

export interface ClientReadInput {
  readonly summary: string;
  readonly priorities: readonly string[];
  readonly meanings: readonly Meaning[];
  readonly setAside?: readonly SetAside[] | undefined;
  readonly tensions?: readonly GroundedLine[] | undefined;
  readonly rules: readonly GroundedLine[];
  readonly openQuestions?: readonly string[] | undefined;
}

export interface DesignCheckInput {
  readonly readVersion: number;
  readonly designName: string;
  readonly designUrl?: string | null | undefined;
  readonly designLook: string;
  readonly answers: readonly Omit<CheckAnswer, 'voice'>[];
  readonly differences?: readonly Difference[] | undefined;
}

export interface RecordContext<I extends string> {
  readonly id: I;
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly actor: Actor;
  readonly now: Date;
}

/**
 * Reads a request's fields one by one and keeps the first problem. Every line is cleaned, checked
 * for its length and has contact details replaced; what is returned after a problem is never used.
 */
class Fields {
  problem: AppError | undefined;
  redacted = 0;
  readonly #entity: string;

  constructor(entity: string) {
    this.#entity = entity;
  }

  fail(field: string, message: string): void {
    this.problem ??= invalid(this.#entity, field, message);
  }

  line(field: string, value: string, max: number): string {
    const cleaned = cleanLine(value);
    if (cleaned === '' || charLength(cleaned) > max) {
      this.fail(field, `${field} must be 1–${String(max)} characters`);
      return '';
    }
    const { text, counts } = redactPersonalData(cleaned);
    this.redacted += Object.values(counts).reduce((sum, count) => sum + count, 0);
    // A placeholder can be longer than what it replaces: cap again.
    return Array.from(text).slice(0, max).join('').trimEnd();
  }

  optionalLine(field: string, value: string | null | undefined, max: number): string | null {
    return cleanLine(value ?? '') === '' ? null : this.line(field, value ?? '', max);
  }

  lines(field: string, values: readonly string[], min: number, max: number): string[] {
    this.count(field, values.length, min, max);
    return values.map((value, index) =>
      this.line(`${field}[${String(index)}]`, value, MAX_READ_LABEL_CHARS),
    );
  }

  pick<T extends string>(field: string, values: readonly [T, ...T[]], value: string): T {
    const picked = pickOne(values, value);
    if (picked === undefined) this.fail(field, `${field} is one of ${values.join(', ')}`);
    return picked ?? values[0];
  }

  count(field: string, length: number, min: number, max: number): void {
    if (length < min || length > max) {
      this.fail(field, `${field} takes ${String(min)}–${String(max)} items`);
    }
  }

  url(field: string, value: string | null | undefined): string | null {
    if (value === null || value === undefined || value.trim() === '') return null;
    const url = httpsUrl(value);
    if (url === undefined) this.fail(field, `${field} must be a public https address`);
    return url ?? null;
  }

  pastDate(field: string, value: string, now: Date): string {
    const date = parseDate(value);
    if (date === undefined || date > bangkokDate(now)) {
      this.fail(field, `${field} must be a date YYYY-MM-DD, not in the future`);
      return '';
    }
    return date;
  }

  id(field: string, value: string): string {
    const id = value.trim().toLowerCase();
    if (!isUuid(id)) this.fail(field, `${field} must be an id`);
    return id;
  }

  optionalId(field: string, value: string | null | undefined): string | null {
    return value === null || value === undefined ? null : this.id(field, value);
  }
}

const settle = <T>(fields: Fields, value: () => T): Result<T, AppError> =>
  fields.problem === undefined ? ok(value()) : err(fields.problem);

export function newStatement(
  input: StatementInput,
  context: RecordContext<StatementId>,
): Result<ClientStatement, AppError> {
  const fields = new Fields('client statement');
  const voice = fields.pick('voice', VOICES, input.voice);
  const verdict =
    input.verdict === null || input.verdict === undefined
      ? null
      : fields.pick('verdict', VERDICTS, input.verdict);
  const shownDesignId = fields.optionalId('shownDesignId', input.shownDesignId);
  if ((verdict === null) !== (shownDesignId === null)) {
    fields.fail('verdict', 'a reaction to a shown design has both shownDesignId and verdict');
  }
  const replacesId = fields.optionalId('replacesId', input.replacesId);
  const quote = fields.line('quote', input.quote, MAX_QUOTE_CHARS);
  const about = fields.optionalLine('about', input.about, MAX_ABOUT_CHARS);
  const referenceUrl = fields.url('referenceUrl', input.referenceUrl);
  const referenceLook = fields.optionalLine(
    'referenceLook',
    input.referenceLook,
    MAX_REFERENCE_LOOK_CHARS,
  );
  const saidOn = fields.pastDate('saidOn', input.saidOn, context.now);
  return settle(fields, () => ({
    id: context.id,
    tenantId: context.tenantId,
    brandId: context.brandId,
    voice,
    quote,
    saidOn,
    about,
    referenceUrl,
    referenceLook,
    shownDesignId: shownDesignId as ShownDesignId | null,
    verdict,
    replacesId: replacesId as StatementId | null,
    redactedItems: fields.redacted,
    erasedAt: null,
    recordedBy: context.actor,
    createdAt: context.now,
  }));
}

/** The same words by the same voice on the same day about the same design: pasted twice. */
export const statementKey = (
  statement: Pick<ClientStatement, 'voice' | 'saidOn' | 'quote' | 'shownDesignId' | 'verdict'>,
): string =>
  JSON.stringify([
    statement.voice,
    statement.saidOn,
    phraseKey(statement.quote ?? ''),
    statement.shownDesignId,
    statement.verdict,
  ]);

const notReplaced = (statements: readonly ClientStatement[]): ClientStatement[] => {
  const replaced = new Set(statements.map((statement) => statement.replacesId));
  return statements.filter((statement) => !replaced.has(statement.id));
};

/** What counts now: neither corrected by a later statement nor erased. */
export const currentStatements = (statements: readonly ClientStatement[]): ClientStatement[] =>
  notReplaced(statements).filter((statement) => statement.erasedAt === null);

/** Reactions that count now. An erasure takes the words, never the verdict. */
export const currentVerdicts = (statements: readonly ClientStatement[]): ClientStatement[] =>
  notReplaced(statements).filter((statement) => statement.verdict !== null);

/** Designs somebody rejected, in the order given. */
export function rejectedDesigns(
  designs: readonly ShownDesign[],
  statements: readonly ClientStatement[],
): ShownDesign[] {
  const rejected = new Set(
    currentVerdicts(statements)
      .filter((statement) => statement.verdict === 'rejected')
      .map((statement) => statement.shownDesignId),
  );
  return designs.filter((design) => rejected.has(design.id));
}

const accountedFor = (read: Pick<ClientRead, 'meanings' | 'setAside'>): string[] =>
  [...read.meanings, ...read.setAside].map((row) => row.statementId);

/** Current statements the read has not taken in yet. */
export function unreadStatements(
  read: ClientRead | null,
  statements: readonly ClientStatement[],
): ClientStatement[] {
  const known = new Set(read === null ? [] : accountedFor(read));
  return currentStatements(statements).filter((statement) => !known.has(statement.id));
}

/** The read rests on other statements than those that count now: something new, corrected or erased. */
export function isStale(read: ClientRead, statements: readonly ClientStatement[]): boolean {
  const current = new Set<string>(currentStatements(statements).map((statement) => statement.id));
  return (
    unreadStatements(read, statements).length > 0 ||
    accountedFor(read).some((id) => !current.has(id))
  );
}

/**
 * A new version of the read. Every current statement is either given a meaning or set aside with a
 * reason, so the exact words cannot drop out, and every rule and tension names what it rests on.
 */
export function newClientRead(
  input: ClientReadInput,
  statements: readonly ClientStatement[],
  context: RecordContext<string> & { readonly version: number },
): Result<ClientRead, AppError> {
  const fields = new Fields('client read');
  const setAsideInput = input.setAside ?? [];
  const meanings = input.meanings.map((row, index) => ({
    statementId: fields.id(`meanings[${String(index)}].statementId`, row.statementId),
    meaning: fields.line(`meanings[${String(index)}].meaning`, row.meaning, MAX_READ_LINE_CHARS),
  }));
  const setAside = setAsideInput.map((row, index) => ({
    statementId: fields.id(`setAside[${String(index)}].statementId`, row.statementId),
    reason: fields.line(`setAside[${String(index)}].reason`, row.reason, MAX_READ_LINE_CHARS),
  }));
  const grounded = (name: string, rows: readonly GroundedLine[], min: number, max: number) => {
    fields.count(name, rows.length, min, max);
    return rows.map((row, index) => {
      const at = `${name}[${String(index)}]`;
      if (row.statementIds.length === 0) {
        fields.fail(`${at}.statementIds`, 'name at least one statement it rests on');
      }
      return {
        text: fields.line(`${at}.text`, row.text, MAX_READ_LINE_CHARS),
        statementIds: [
          ...new Set(row.statementIds.map((id) => fields.id(`${at}.statementIds`, id))),
        ],
      };
    });
  };
  const summary = fields.line('summary', input.summary, MAX_READ_SUMMARY_CHARS);
  const priorities = fields.lines('priorities', input.priorities, 1, MAX_PRIORITIES);
  const rules = grounded('rules', input.rules, 1, MAX_RULES);
  const tensions = grounded('tensions', input.tensions ?? [], 0, MAX_TENSIONS);
  const openQuestions = fields.lines(
    'openQuestions',
    input.openQuestions ?? [],
    0,
    MAX_OPEN_QUESTIONS,
  );
  const accounted = accountedFor({ meanings, setAside });
  if (new Set(accounted).size !== accounted.length) {
    fields.fail('meanings', 'each statement once: with its meaning, or set aside');
  }
  if (fields.problem !== undefined) return err(fields.problem);

  const current = new Set<string>(currentStatements(statements).map((statement) => statement.id));
  const unknown = accounted.filter((id) => !current.has(id));
  if (unknown.length > 0) {
    return err(
      conflict('The read cites a statement that is unknown, corrected or erased', {
        reason: 'unknown_statement',
        statementIds: unknown,
      }),
    );
  }
  const left = [...current].filter((id) => !accounted.includes(id));
  if (left.length > 0) {
    return err(
      conflict('Every statement needs its meaning, or a reason to set it aside', {
        reason: 'statements_unaccounted',
        statementIds: left,
      }),
    );
  }
  const meant = new Set(meanings.map((row) => row.statementId));
  const ungrounded = [...rules, ...tensions]
    .flatMap((row) => row.statementIds)
    .filter((id) => !meant.has(id));
  if (ungrounded.length > 0) {
    return err(
      conflict('Rules and tensions rest on statements the read gives a meaning', {
        reason: 'ungrounded_rule',
        statementIds: [...new Set(ungrounded)],
      }),
    );
  }
  return ok({
    id: context.id,
    tenantId: context.tenantId,
    brandId: context.brandId,
    version: context.version,
    summary,
    priorities,
    meanings,
    setAside,
    tensions,
    rules,
    openQuestions,
    createdBy: context.actor,
    createdAt: context.now,
  });
}

/** Contradicting the client stops a design; contradicting advice they passed on is a warning. */
export function outcomeOf(answers: readonly CheckAnswer[]): CheckOutcome {
  const against = answers.filter((answer) => answer.result === 'contradicts');
  if (against.some((answer) => answer.voice === 'client' || answer.voice === 'relayed')) {
    return 'not_ready';
  }
  return against.length > 0 ? 'warning' : 'ready';
}

/** The statements a design has to answer: those with a meaning, but for our own taste. */
export function statementsToCheck(
  read: ClientRead,
  statements: readonly ClientStatement[],
): ClientStatement[] {
  const meant = new Set(read.meanings.map((row) => row.statementId));
  return statements.filter((statement) => meant.has(statement.id) && statement.voice !== 'team');
}

/** Ids given against ids asked for: each exactly once. */
function coverage(given: readonly string[], asked: readonly string[]) {
  return {
    missing: asked.filter((id) => !given.includes(id)),
    unknown: given.filter((id) => !asked.includes(id)),
    repeated: new Set(given).size !== given.length,
  };
}

/**
 * One design tested against the newest read. It answers every statement but our own taste, and
 * says how it differs from every rejected design; nothing can be skipped.
 */
export function newDesignCheck(
  input: DesignCheckInput,
  facts: {
    readonly read: ClientRead | null;
    readonly statements: readonly ClientStatement[];
    readonly designs: readonly ShownDesign[];
  },
  context: RecordContext<DesignCheckId>,
): Result<DesignCheck, AppError> {
  const { read, statements, designs } = facts;
  if (read === null) {
    return err(conflict('There is no client read yet', { reason: 'client_read_missing' }));
  }
  if (input.readVersion !== read.version || isStale(read, statements)) {
    return err(
      conflict('The client read changed or is behind what the client said', {
        reason: 'client_read_stale',
        version: read.version,
      }),
    );
  }
  const fields = new Fields('design check');
  const designName = fields.line('designName', input.designName, MAX_DESIGN_NAME_CHARS);
  const designUrl = fields.url('designUrl', input.designUrl);
  const designLook = fields.line('designLook', input.designLook, MAX_DESIGN_LOOK_CHARS);
  const answered = input.answers.map((row, index) => {
    const at = `answers[${String(index)}]`;
    return {
      statementId: fields.id(`${at}.statementId`, row.statementId),
      result: fields.pick(`${at}.result`, CHECK_RESULTS, row.result),
      seenIn: fields.line(`${at}.seenIn`, row.seenIn, MAX_READ_LINE_CHARS),
    };
  });
  const differences = (input.differences ?? []).map((row, index) => {
    const at = `differences[${String(index)}]`;
    return {
      shownDesignId: fields.id(`${at}.shownDesignId`, row.shownDesignId),
      difference: fields.line(`${at}.difference`, row.difference, MAX_READ_LINE_CHARS),
    };
  });
  if (fields.problem !== undefined) return err(fields.problem);

  const asked = statementsToCheck(read, statements);
  const words = coverage(
    answered.map((row) => row.statementId),
    asked.map((statement) => statement.id),
  );
  if (words.missing.length + words.unknown.length > 0 || words.repeated) {
    return err(
      conflict('Answer each statement of the read once, but for the team’s own', {
        reason: 'statements_unanswered',
        missing: words.missing,
        unknown: words.unknown,
      }),
    );
  }
  const rejected = coverage(
    differences.map((row) => row.shownDesignId),
    rejectedDesigns(designs, statements).map((design) => design.id),
  );
  if (rejected.missing.length + rejected.unknown.length > 0 || rejected.repeated) {
    return err(
      conflict('Say once for each rejected design how this one differs', {
        reason: 'rejected_designs_unanswered',
        missing: rejected.missing,
        unknown: rejected.unknown,
      }),
    );
  }
  const answers = asked.flatMap((statement) =>
    answered
      .filter((row) => row.statementId === statement.id)
      .map((row) => ({ ...row, voice: statement.voice })),
  );
  return ok({
    id: context.id,
    tenantId: context.tenantId,
    brandId: context.brandId,
    readVersion: read.version,
    designName,
    designUrl,
    designLook,
    outcome: outcomeOf(answers),
    answers,
    differences,
    createdBy: context.actor,
    createdAt: context.now,
  });
}

/**
 * Why a design may not count as shown without a person's reason; undefined when it may. Designs
 * shown before the brand's first read are history: nothing could have checked them.
 */
export function gateProblem(
  design: Pick<ShownDesign, 'shownOn'>,
  facts: {
    readonly check: DesignCheck | null;
    readonly read: ClientRead | null;
    readonly firstReadAt: Date | null;
    readonly statements: readonly ClientStatement[];
  },
): GateProblem | undefined {
  const { check, read, firstReadAt, statements } = facts;
  if (read === null || firstReadAt === null) return undefined;
  if (design.shownOn < bangkokDate(firstReadAt)) return undefined;
  if (check === null) return 'design_not_checked';
  if (check.readVersion !== read.version || isStale(read, statements)) {
    return 'design_check_outdated';
  }
  return check.outcome === 'not_ready' ? 'design_not_ready' : undefined;
}

export function newShownDesign(
  input: ShownDesignInput,
  context: RecordContext<ShownDesignId>,
): Result<ShownDesign, AppError> {
  const fields = new Fields('shown design');
  const round = fields.line('round', input.round, MAX_ROUND_CHARS);
  const name = fields.line('name', input.name, MAX_DESIGN_NAME_CHARS);
  const url = fields.url('url', input.url);
  const look = fields.line('look', input.look, MAX_DESIGN_LOOK_CHARS);
  const shownOn = fields.pastDate('shownOn', input.shownOn, context.now);
  const checkId = fields.optionalId('checkId', input.checkId);
  const shownReason = fields.optionalLine('shownReason', input.shownReason, MAX_SHOWN_REASON_CHARS);
  return settle(fields, () => ({
    id: context.id,
    tenantId: context.tenantId,
    brandId: context.brandId,
    round,
    name,
    url,
    look,
    shownOn,
    checkId: checkId as DesignCheckId | null,
    shownReason,
    recordedBy: context.actor,
    createdAt: context.now,
  }));
}
