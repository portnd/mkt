import type { ClientReadPort } from '../src/ports.js';
import type {
  ClientReadDto,
  ClientReadViewDto,
  DesignCheckDto,
  ShownDesignDto,
  StatementDto,
} from '../src/routes/client-read-schemas.js';
import { scripted, type Scripted } from './launch-fakes.js';

const AT = '2026-12-03T03:00:00.000Z';
export const STATEMENT_ID = '0190b000-0000-7000-8000-00000000cc01';
const CHECK_ID = '0190b000-0000-7000-8000-00000000cc02';
const DESIGN_ID = '0190b000-0000-7000-8000-00000000cc03';

export const statementDto = (): StatementDto => ({
  id: STATEMENT_ID,
  voice: 'client',
  quote: 'อยากให้เห็นงานจริงก่อน',
  saidOn: '2026-12-01',
  about: null,
  referenceUrl: null,
  referenceLook: null,
  shownDesignId: null,
  verdict: null,
  replacesId: null,
  redactedItems: 0,
});

export const readDto = (): ClientReadDto => ({
  version: 1,
  summary: 'แบรนด์มาก่อนตัวบุคคล',
  priorities: ['แบรนด์'],
  meanings: [{ statementId: STATEMENT_ID, meaning: 'เปิดหน้าด้วยแบรนด์' }],
  setAside: [],
  tensions: [],
  rules: [{ text: 'ภาพแรกไม่ใช่รูปผู้ก่อตั้ง', statementIds: [STATEMENT_ID] }],
  openQuestions: [],
  createdBy: { type: 'user', id: 'u-1' },
  createdAt: AT,
});

export const shownDesignDto = (): ShownDesignDto => ({
  id: DESIGN_ID,
  round: '1',
  name: 'หน้าแรก',
  url: null,
  look: 'พื้นขาว ภาพขันหนึ่งใบ',
  shownOn: '2026-12-02',
  checkId: CHECK_ID,
  shownReason: null,
});

export const designCheckDto = (): DesignCheckDto => ({
  id: CHECK_ID,
  readVersion: 1,
  designName: 'หน้าแรก',
  designUrl: null,
  designLook: 'พื้นขาว ภาพขันหนึ่งใบ',
  outcome: 'ready',
  answers: [
    { statementId: STATEMENT_ID, voice: 'client', result: 'answers', seenIn: 'ชื่อแบรนด์บนสุด' },
  ],
  differences: [],
  createdAt: AT,
});

export const clientReadViewDto = (): ClientReadViewDto => ({
  state: 'ready',
  read: readDto(),
  statements: [statementDto()],
  unread: [],
  designs: [{ ...shownDesignDto(), rejected: false, checkOutcome: 'ready', verdicts: [] }],
  checks: [
    {
      id: CHECK_ID,
      readVersion: 1,
      designName: 'หน้าแรก',
      outcome: 'ready',
      createdAt: AT,
      contradictions: [],
    },
  ],
});

/** A scripted client read port that records its calls; `next` fails the next call once. */
export function fakeClientRead(): Scripted<ClientReadPort> {
  const { port, answer } = scripted<ClientReadPort>();
  const methods: ClientReadPort = {
    view: (...args) => answer('view', args, clientReadViewDto()),
    save: (...args) => answer('save', args, readDto()),
    recordStatements: (...args) =>
      answer('recordStatements', args, { recorded: [statementDto()], duplicates: 0 }),
    eraseStatement: (...args) => answer('eraseStatement', args, undefined),
    recordShownDesign: (...args) => answer('recordShownDesign', args, shownDesignDto()),
    checkDesign: (...args) => answer('checkDesign', args, designCheckDto()),
  };
  return Object.assign(port, methods);
}
