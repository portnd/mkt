import { map } from '@agency-os/kernel';
import type {
  BrandId,
  ClientRead,
  ClientReadService,
  ClientReadView,
  ClientStatement,
  DesignCheck,
  ShownDesign,
} from '@agency-os/web';
import type { ClientReadPort, TenantAccessScope } from '../ports.js';
import type {
  ClientReadDto,
  ClientReadViewDto,
  DesignCheckDto,
  ShownDesignDto,
  StatementDto,
} from '../routes/client-read-schemas.js';

const statementDto = (row: ClientStatement): StatementDto => ({
  id: row.id,
  voice: row.voice,
  quote: row.quote,
  saidOn: row.saidOn,
  about: row.about,
  referenceUrl: row.referenceUrl,
  referenceLook: row.referenceLook,
  shownDesignId: row.shownDesignId,
  verdict: row.verdict,
  replacesId: row.replacesId,
  redactedItems: row.redactedItems,
});

const designDto = (row: ShownDesign): ShownDesignDto => ({
  id: row.id,
  round: row.round,
  name: row.name,
  url: row.url,
  look: row.look,
  shownOn: row.shownOn,
  checkId: row.checkId,
  shownReason: row.shownReason,
});

const groundedDto = (rows: ClientRead['rules']) =>
  rows.map((row) => ({ text: row.text, statementIds: [...row.statementIds] }));

const readDto = (read: ClientRead): ClientReadDto => ({
  version: read.version,
  summary: read.summary,
  priorities: [...read.priorities],
  meanings: read.meanings.map((row) => ({ ...row })),
  setAside: read.setAside.map((row) => ({ ...row })),
  tensions: groundedDto(read.tensions),
  rules: groundedDto(read.rules),
  openQuestions: [...read.openQuestions],
  createdBy: read.createdBy,
  createdAt: read.createdAt.toISOString(),
});

const checkSummary = (check: DesignCheck) => ({
  id: check.id,
  readVersion: check.readVersion,
  designName: check.designName,
  outcome: check.outcome,
  createdAt: check.createdAt.toISOString(),
});

const checkDto = (check: DesignCheck): DesignCheckDto => ({
  ...checkSummary(check),
  designUrl: check.designUrl,
  designLook: check.designLook,
  answers: check.answers.map((row) => ({ ...row })),
  differences: check.differences.map((row) => ({ ...row })),
});

const viewDto = (view: ClientReadView): ClientReadViewDto => ({
  state: view.state,
  read: view.read === null ? null : readDto(view.read),
  statements: view.statements.map(statementDto),
  unread: [...view.unread],
  designs: view.designs.map((row) => ({
    ...designDto(row.design),
    rejected: row.rejected,
    checkOutcome: row.outcome,
    verdicts: row.verdicts.flatMap(({ id, voice, verdict }) =>
      verdict === null ? [] : [{ statementId: id, voice, verdict }],
    ),
  })),
  checks: view.checks.map((check) => ({
    ...checkSummary(check),
    contradictions: check.answers
      .filter((answer) => answer.result === 'contradicts')
      .map((answer) => ({ ...answer })),
  })),
});

const brand = (scope: TenantAccessScope, brandId: string) => ({
  tenantId: scope.tenantId,
  brandId: brandId as BrandId,
});
const user = (scope: TenantAccessScope) => ({ type: 'user' as const, id: scope.userId });

/** The client read (ADR 0079) as the HTTP layer sees it: the actor is the caller. */
export function createClientReadAdapter(service: ClientReadService): ClientReadPort {
  return {
    async view(scope, brandId) {
      return map(await service.view(brand(scope, brandId)), viewDto);
    },
    async recordStatements(scope, brandId, items) {
      return map(
        await service.recordStatements(brand(scope, brandId), items, user(scope)),
        ({ recorded, duplicates }) => ({ recorded: recorded.map(statementDto), duplicates }),
      );
    },
    eraseStatement: (scope, brandId, statementId) =>
      service.eraseStatement(brand(scope, brandId), statementId, user(scope)),
    async recordShownDesign(scope, brandId, input) {
      return map(
        await service.recordShownDesign(brand(scope, brandId), input, user(scope)),
        designDto,
      );
    },
    async save(scope, brandId, input) {
      return map(await service.saveRead(brand(scope, brandId), input, user(scope)), readDto);
    },
    async checkDesign(scope, brandId, input) {
      return map(await service.checkDesign(brand(scope, brandId), input, user(scope)), checkDto);
    },
  };
}
