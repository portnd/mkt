import type { AppError, Result, TenantId } from '@agency-os/kernel';
import { describe, expect, it } from 'vitest';
import {
  currentStatements,
  currentVerdicts,
  gateProblem,
  isStale,
  MAX_QUOTE_CHARS,
  MAX_RULES,
  newClientRead,
  newDesignCheck,
  newShownDesign,
  newStatement,
  outcomeOf,
  rejectedDesigns,
  statementKey,
  statementsToCheck,
  unreadStatements,
  type CheckAnswer,
  type ClientRead,
  type ClientReadInput,
  type ClientStatement,
  type DesignCheck,
  type DesignCheckId,
  type DesignCheckInput,
  type RecordContext,
  type ShownDesign,
  type ShownDesignId,
  type StatementId,
  type StatementInput,
} from './client-read.js';
import type { BrandId } from './common.js';

const uuid = (n: number) => `01938f3e-0000-7000-8000-${String(n).padStart(12, '0')}`;
const NOW = new Date('2026-12-29T03:00:00.000Z');
const context = <I extends string>(id: string): RecordContext<I> => ({
  id: id as I,
  tenantId: uuid(900) as TenantId,
  brandId: uuid(901) as BrandId,
  actor: { type: 'user' as const, id: 'u-1' },
  now: NOW,
});

function value<T>(result: Result<T, AppError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}
const problem = (result: Result<unknown, AppError>) =>
  result.ok ? 'ok' : (result.error.details?.['reason'] ?? result.error.details?.['field']);
const detail = (result: Result<unknown, AppError>, key: string) =>
  result.ok ? undefined : result.error.details?.[key];

const input = (over: Partial<StatementInput> = {}): StatementInput => ({
  voice: 'client',
  quote: 'ภาพดูอึดอัดไป',
  saidOn: '2026-12-29',
  ...over,
});
const make = (over: Partial<StatementInput> = {}) =>
  newStatement(input(over), context<StatementId>(uuid(1)));
const statement = (n: number, over: Partial<ClientStatement> = {}): ClientStatement => ({
  ...value(newStatement(input({ quote: `คำพูด ${String(n)}` }), context<StatementId>(uuid(n)))),
  ...over,
});
const design = (n: number, over: Partial<ShownDesign> = {}): ShownDesign => ({
  ...value(
    newShownDesign(
      { round: '1', name: `แบบ ${String(n)}`, look: 'พื้นขาว', shownOn: '2026-12-20' },
      context<ShownDesignId>(uuid(n)),
    ),
  ),
  ...over,
});
const reaction = (n: number, to: number, verdict: ClientStatement['verdict'] = 'rejected') =>
  statement(n, { shownDesignId: uuid(to) as ShownDesignId, verdict });

describe('newStatement', () => {
  it('keeps the exact words, cleaned, with whose they are', () => {
    const made = value(
      make({
        quote: '  อยากให้\nคนรู้จักแบรนด์ก่อนคน ',
        about: 'ภาพแรก',
        referenceUrl: 'https://calm.example/#top',
        referenceLook: 'พื้นขาว ตัวหนังสือบาง',
      }),
    );
    expect(made).toMatchObject({
      voice: 'client',
      quote: 'อยากให้ คนรู้จักแบรนด์ก่อนคน',
      about: 'ภาพแรก',
      referenceUrl: 'https://calm.example/',
      referenceLook: 'พื้นขาว ตัวหนังสือบาง',
      shownDesignId: null,
      verdict: null,
      replacesId: null,
      redactedItems: 0,
      erasedAt: null,
    });
  });

  it('replaces contact details and leaves prices alone', () => {
    const made = value(
      make({ quote: 'คอร์ส 25000 บาท หรือ 1,000 ต่อครั้ง โทร 081-234-5678', about: 'a@b.co' }),
    );
    expect(made.quote).toContain('25000');
    expect(made.quote).toContain('1,000');
    expect(made.quote).not.toContain('081-234-5678');
    expect(made.about).not.toContain('a@b.co');
    expect(made.redactedItems).toBe(2);
  });

  it('never grows past the limit when a placeholder is longer than what it replaces', () => {
    const quote = `${'ก'.repeat(MAX_QUOTE_CHARS - 7)} a@b.co`;
    expect(Array.from(value(make({ quote })).quote ?? '').length).toBeLessThanOrEqual(
      MAX_QUOTE_CHARS,
    );
  });

  it('accepts today in Bangkok and refuses tomorrow', () => {
    const late = { ...context<StatementId>(uuid(1)), now: new Date('2026-12-29T18:00:00Z') };
    expect(newStatement(input({ saidOn: '2026-12-30' }), late).ok).toBe(true);
    expect(problem(make({ saidOn: '2026-12-30' }))).toBe('saidOn');
  });

  it.each([
    [{ voice: 'claude' }, 'voice'],
    [{ quote: ' ' }, 'quote'],
    [{ quote: 'ก'.repeat(MAX_QUOTE_CHARS + 1) }, 'quote'],
    [{ about: 'ก'.repeat(201) }, 'about'],
    [{ referenceUrl: 'http://calm.example/' }, 'referenceUrl'],
    [{ referenceLook: 'ก'.repeat(501) }, 'referenceLook'],
    [{ saidOn: '2026-02-30' }, 'saidOn'],
    [{ verdict: 'rejected' }, 'verdict'],
    [{ shownDesignId: uuid(5) }, 'verdict'],
    [{ shownDesignId: uuid(5), verdict: 'loved' }, 'verdict'],
    [{ shownDesignId: 'x', verdict: 'liked' }, 'shownDesignId'],
    [{ replacesId: 'x' }, 'replacesId'],
  ] satisfies [Partial<StatementInput>, string][])('refuses %j', (over, field) => {
    expect(problem(make(over))).toBe(field);
  });

  it('treats blank optional fields as absent', () => {
    expect(value(make({ about: ' ', referenceUrl: '', verdict: null }))).toMatchObject({
      about: null,
      referenceUrl: null,
      verdict: null,
    });
  });
});

describe('statementKey', () => {
  it('is the same for the same words, voice, day and design only', () => {
    const base = statement(1, { quote: 'Too Dark' });
    expect(statementKey({ ...base, quote: ' too  dark' })).toBe(statementKey(base));
    for (const other of [
      { voice: 'relayed' as const },
      { saidOn: '2026-12-28' },
      { quote: 'Too light' },
      { shownDesignId: uuid(5) as ShownDesignId },
      { verdict: 'partly' as const },
      { quote: null },
    ]) {
      expect(statementKey({ ...base, ...other })).not.toBe(statementKey(base));
    }
  });
});

describe('what counts now', () => {
  const old = reaction(1, 50, 'liked');
  const corrected = { ...reaction(2, 50), replacesId: old.id };
  const erased = { ...reaction(3, 51), quote: null, erasedAt: NOW };
  const plain = statement(4);
  const all = [old, corrected, erased, plain];

  it('drops corrected and erased statements, but an erasure keeps the verdict', () => {
    expect(currentStatements(all)).toEqual([corrected, plain]);
    expect(currentVerdicts(all)).toEqual([corrected, erased]);
  });

  it('lists the designs somebody rejected, by the reactions that count now', () => {
    const designs = [design(50), design(51), design(52)];
    expect(rejectedDesigns(designs, all).map((row) => row.id)).toEqual([uuid(50), uuid(51)]);
    expect(rejectedDesigns(designs, [old])).toEqual([]);
  });
});

const readInput = (over: Partial<ClientReadInput> = {}): ClientReadInput => ({
  summary: 'นุ่มนวลแต่มืออาชีพ',
  priorities: ['แบรนด์ก่อนคน'],
  meanings: [
    { statementId: uuid(1), meaning: 'เปิดหน้าด้วยแบรนด์' },
    { statementId: uuid(2), meaning: 'พื้นที่ว่าง' },
  ],
  setAside: [{ statementId: uuid(3), reason: 'เรื่องราคา ไม่ใช่ดีไซน์' }],
  tensions: [{ text: 'นุ่มแต่มืออาชีพ', statementIds: [uuid(1), uuid(2)] }],
  rules: [{ text: 'ภาพแรกไม่ใช่รูปผู้ก่อตั้ง', statementIds: [uuid(1), uuid(1)] }],
  openQuestions: ['ใช้รูปคนได้กี่รูป'],
  ...over,
});
const WORDS = [statement(1), statement(2, { voice: 'forwarded' }), statement(3)];
const save = (
  over: Partial<ClientReadInput> = {},
  statements: readonly ClientStatement[] = WORDS,
) => newClientRead(readInput(over), statements, { ...context<string>(uuid(70)), version: 1 });
const READ: ClientRead = value(save());

describe('newClientRead', () => {
  it('keeps the read as given, each citation once', () => {
    expect(READ).toMatchObject({
      version: 1,
      summary: 'นุ่มนวลแต่มืออาชีพ',
      priorities: ['แบรนด์ก่อนคน'],
      rules: [{ text: 'ภาพแรกไม่ใช่รูปผู้ก่อตั้ง', statementIds: [uuid(1)] }],
      openQuestions: ['ใช้รูปคนได้กี่รูป'],
    });
  });

  it('needs no tensions, questions or set-aside statements', () => {
    const made = value(
      save(
        { setAside: undefined, tensions: undefined, openQuestions: undefined },
        WORDS.slice(0, 2),
      ),
    );
    expect(made).toMatchObject({ setAside: [], tensions: [], openQuestions: [] });
  });

  it('refuses to lose a statement, whoever said it', () => {
    const left = save({ setAside: [] });
    expect(problem(left)).toBe('statements_unaccounted');
    expect(detail(left, 'statementIds')).toEqual([uuid(3)]);
  });

  it('refuses a statement that is unknown, corrected or erased', () => {
    const replaced = [...WORDS, statement(4, { replacesId: uuid(3) as StatementId })];
    const refused = save({}, replaced);
    expect(problem(refused)).toBe('unknown_statement');
    expect(detail(refused, 'statementIds')).toEqual([uuid(3)]);
  });

  it('refuses a rule or tension resting on a statement without a meaning', () => {
    for (const over of [
      { rules: [{ text: 'กฎ', statementIds: [uuid(3)] }] },
      { tensions: [{ text: 'ขัดกัน', statementIds: [uuid(3)] }] },
    ]) {
      const refused = save(over);
      expect(problem(refused)).toBe('ungrounded_rule');
      expect(detail(refused, 'statementIds')).toEqual([uuid(3)]);
    }
  });

  it.each([
    [{ summary: '' }, 'summary'],
    [{ priorities: [] }, 'priorities'],
    [{ priorities: ['ก'.repeat(201)] }, 'priorities[0]'],
    [{ rules: [] }, 'rules'],
    [
      {
        rules: Array.from({ length: MAX_RULES + 1 }, () => ({
          text: 'ก',
          statementIds: [uuid(1)],
        })),
      },
      'rules',
    ],
    [{ rules: [{ text: 'กฎ', statementIds: [] }] }, 'rules[0].statementIds'],
    [{ rules: [{ text: 'กฎ', statementIds: ['x'] }] }, 'rules[0].statementIds'],
    [{ meanings: [{ statementId: 'x', meaning: 'ก' }] }, 'meanings[0].statementId'],
    [{ meanings: [{ statementId: uuid(1), meaning: '' }] }, 'meanings[0].meaning'],
    [{ setAside: [{ statementId: uuid(3), reason: '' }] }, 'setAside[0].reason'],
    [{ setAside: [{ statementId: uuid(1), reason: 'ซ้ำ' }] }, 'meanings'],
    [{ openQuestions: Array.from({ length: 8 }, () => 'ถาม') }, 'openQuestions'],
  ] satisfies [Partial<ClientReadInput>, string][])('refuses %j', (over, field) => {
    expect(problem(save(over))).toBe(field);
  });
});

describe('staleness', () => {
  it('is fresh while it holds exactly what counts now', () => {
    expect(isStale(READ, WORDS)).toBe(false);
    expect(unreadStatements(READ, WORDS)).toEqual([]);
    expect(unreadStatements(null, WORDS)).toEqual(WORDS);
  });

  it('is stale with new words, and after an erasure or a correction', () => {
    const fresh = statement(4);
    expect(isStale(READ, [...WORDS, fresh])).toBe(true);
    expect(unreadStatements(READ, [...WORDS, fresh])).toEqual([fresh]);
    const erased = WORDS.map((row, n) => (n === 0 ? { ...row, quote: null, erasedAt: NOW } : row));
    expect(isStale(READ, erased)).toBe(true);
    expect(unreadStatements(READ, erased)).toEqual([]);
  });
});

describe('newDesignCheck', () => {
  // The rejection of design 50 has its meaning in the read like any other statement.
  const words = [
    statement(1),
    statement(2, { voice: 'forwarded' }),
    reaction(3, 50),
    statement(4, { voice: 'team' }),
  ];
  const read = value(
    save(
      {
        meanings: [1, 2, 3, 4].map((n) => ({ statementId: uuid(n), meaning: 'ความหมาย' })),
        setAside: [],
      },
      words,
    ),
  );
  const facts = { read, statements: words, designs: [design(50), design(51)] };
  const answer = (n: number, result = 'answers' as CheckAnswer['result']) => ({
    statementId: uuid(n),
    result,
    seenIn: 'หัวหน้าแรก',
  });
  const checkInput = (over: Partial<DesignCheckInput> = {}): DesignCheckInput => ({
    readVersion: 1,
    designName: 'หน้าแรก',
    designLook: 'พื้นขาว ภาพขันหนึ่งใบ',
    answers: [answer(3), answer(1), answer(2)],
    differences: [{ shownDesignId: uuid(50), difference: 'ไม่มีรูปคนบนสุด' }],
    ...over,
  });
  const check = (over: Partial<DesignCheckInput> = {}, given: Partial<typeof facts> = {}) =>
    newDesignCheck(checkInput(over), { ...facts, ...given }, context<DesignCheckId>(uuid(80)));

  it('asks for every statement with a meaning but our own taste', () => {
    expect(statementsToCheck(read, words).map((row) => row.id)).toEqual([
      uuid(1),
      uuid(2),
      uuid(3),
    ]);
    expect(statementsToCheck({ ...read, meanings: [] }, words)).toEqual([]);
  });

  it('computes the outcome and stores each answer with its voice', () => {
    const made = value(check());
    expect(made).toMatchObject({ outcome: 'ready', readVersion: 1, designUrl: null });
    expect(made.answers.map((row) => [row.statementId, row.voice])).toEqual([
      [uuid(1), 'client'],
      [uuid(2), 'forwarded'],
      [uuid(3), 'client'],
    ]);
    expect(
      value(check({ answers: [answer(1, 'contradicts'), answer(2), answer(3)] })).outcome,
    ).toBe('not_ready');
    expect(
      value(check({ answers: [answer(1), answer(2, 'contradicts'), answer(3)] })).outcome,
    ).toBe('warning');
  });

  it('needs a read that holds everything said, and the newest version of it', () => {
    expect(problem(newDesignCheck(checkInput(), { ...facts, read: null }, context(uuid(80))))).toBe(
      'client_read_missing',
    );
    expect(problem(check({ readVersion: 2 }))).toBe('client_read_stale');
    expect(problem(check({}, { statements: [...words, statement(9)] }))).toBe('client_read_stale');
  });

  it('refuses a statement skipped, repeated or not asked for', () => {
    const skipped = check({ answers: [answer(1), answer(3)] });
    expect(problem(skipped)).toBe('statements_unanswered');
    expect(detail(skipped, 'missing')).toEqual([uuid(2)]);
    const extra = check({ answers: [answer(1), answer(2), answer(3), answer(4)] });
    expect(problem(extra)).toBe('statements_unanswered');
    expect(detail(extra, 'unknown')).toEqual([uuid(4)]);
    expect(problem(check({ answers: [answer(1), answer(1), answer(2), answer(3)] }))).toBe(
      'statements_unanswered',
    );
  });

  it('refuses to stay silent about a rejected design', () => {
    const silent = check({ differences: undefined });
    expect(problem(silent)).toBe('rejected_designs_unanswered');
    expect(detail(silent, 'missing')).toEqual([uuid(50)]);
    const difference = 'ต่าง';
    const other = check({
      differences: [50, 51].map((n) => ({ shownDesignId: uuid(n), difference })),
    });
    expect(detail(other, 'unknown')).toEqual([uuid(51)]);
    expect(
      problem(
        check({ differences: [50, 50].map((n) => ({ shownDesignId: uuid(n), difference })) }),
      ),
    ).toBe('rejected_designs_unanswered');
  });

  it.each([
    [{ designName: '' }, 'designName'],
    [{ designLook: '' }, 'designLook'],
    [{ designUrl: 'nope' }, 'designUrl'],
    [{ answers: [{ ...answer(1), result: 'maybe' as 'answers' }] }, 'answers[0].result'],
    [{ answers: [{ ...answer(1), seenIn: '' }] }, 'answers[0].seenIn'],
    [{ answers: [{ ...answer(1), statementId: 'x' }] }, 'answers[0].statementId'],
    [{ differences: [{ shownDesignId: 'x', difference: 'ต่าง' }] }, 'differences[0].shownDesignId'],
    [{ differences: [{ shownDesignId: uuid(50), difference: '' }] }, 'differences[0].difference'],
  ] satisfies [Partial<DesignCheckInput>, string][])('refuses %j', (over, field) => {
    expect(problem(check(over))).toBe(field);
  });

  it('is stopped by the client’s words, their own or relayed; warned by the rest', () => {
    const against = (voice: CheckAnswer['voice']): CheckAnswer[] => [
      { statementId: uuid(1), voice, result: 'contradicts', seenIn: 'x' },
    ];
    expect(outcomeOf(against('client'))).toBe('not_ready');
    expect(outcomeOf(against('relayed'))).toBe('not_ready');
    expect(outcomeOf(against('forwarded'))).toBe('warning');
    expect(
      outcomeOf([{ statementId: uuid(1), voice: 'client', result: 'ignores', seenIn: 'x' }]),
    ).toBe('ready');
  });

  describe('gateProblem', () => {
    const passed: DesignCheck = value(check());
    const gate = (over: Partial<Parameters<typeof gateProblem>[1]> = {}, shownOn = '2026-12-29') =>
      gateProblem(
        { shownOn },
        { check: passed, read, firstReadAt: NOW, statements: words, ...over },
      );

    it('lets a design with a fresh check through, also with a warning', () => {
      expect(gate()).toBeUndefined();
      expect(gate({ check: { ...passed, outcome: 'warning' } })).toBeUndefined();
    });

    it('stops one without a check, with an outdated one or one against the client', () => {
      expect(gate({ check: null })).toBe('design_not_checked');
      expect(gate({ read: { ...read, version: 2 } })).toBe('design_check_outdated');
      expect(gate({ statements: [...words, statement(9)] })).toBe('design_check_outdated');
      expect(gate({ check: { ...passed, outcome: 'not_ready' } })).toBe('design_not_ready');
    });

    it('leaves what was shown before the first read as history', () => {
      expect(gate({ check: null }, '2026-12-28')).toBeUndefined();
      expect(gate({ check: null, read: null, firstReadAt: null })).toBeUndefined();
      expect(gate({ check: null, firstReadAt: null })).toBeUndefined();
    });
  });
});

describe('newShownDesign', () => {
  const show = (over: object = {}) =>
    newShownDesign(
      { round: '2', name: 'หน้าแรก', look: 'พื้นขาว', shownOn: '2026-12-29', ...over },
      context<ShownDesignId>(uuid(60)),
    );

  it('keeps what was shown, in words, with its check and reason', () => {
    expect(
      value(show({ url: 'https://claude.ai/a', checkId: uuid(80), shownReason: 'ลูกค้าขอดู' })),
    ).toMatchObject({
      round: '2',
      name: 'หน้าแรก',
      url: 'https://claude.ai/a',
      checkId: uuid(80),
      shownReason: 'ลูกค้าขอดู',
    });
    expect(value(show())).toMatchObject({ url: null, checkId: null, shownReason: null });
  });

  it.each([
    [{ round: '' }, 'round'],
    [{ name: '' }, 'name'],
    [{ look: '' }, 'look'],
    [{ url: 'ftp://x' }, 'url'],
    [{ shownOn: '2026-12-31' }, 'shownOn'],
    [{ checkId: 'x' }, 'checkId'],
    [{ shownReason: 'ก'.repeat(301) }, 'shownReason'],
  ])('refuses %j', (over, field) => {
    expect(problem(show(over))).toBe(field);
  });
});
