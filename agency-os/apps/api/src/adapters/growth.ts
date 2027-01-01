import type {
  BrandId,
  Evaluation,
  GrowthScorecard,
  GrowthService,
  GrowthSettings,
  InboxQuestion,
  InboxQuestionId,
  InspirationKey,
  InspirationKeyId,
  InspirationLink,
  InspirationLinkId,
  LandingPages,
  Lesson,
  LessonId,
  QualitySignals,
  TrendRef,
  TrendSignal,
  TrendSignalId,
  NextTests,
  WinningExamples,
} from '@agency-os/growth';
import type { LearningService, ProductionJob, TrendSignalCheck } from '@agency-os/content';
import { map } from '@agency-os/kernel';
import type {
  EvaluationDto,
  GrowthPort,
  GrowthScorecardDto,
  GrowthSettingsDto,
  InboxQuestionDto,
  InspirationKeyDto,
  InspirationLinkDto,
  InspirationReadingDto,
  LessonDto,
  QualityDto,
  TenantAccessScope,
  TrendRefDto,
  TrendSignalDto,
  NextTestsDto,
  WinningExamplesDto,
} from '../ports.js';

/** Adds `key: value` only when the value is present (the DTOs leave absent values out). */
const present = <K extends string, V>(key: K, value: V | null): Partial<Record<K, V>> =>
  value === null ? {} : ({ [key]: value } as Record<K, V>);

export function toTrendSignalDto(signal: TrendSignal): TrendSignalDto {
  return {
    id: signal.id,
    brandId: signal.brandId,
    sourceType: signal.sourceType,
    topic: signal.topic,
    summary: signal.summary,
    ...present('sourceUrl', signal.sourceUrl),
    ...present('relatedOffer', signal.relatedOffer),
    ...present('relatedAudience', signal.relatedAudience),
    status: signal.status,
    state: signal.state,
    momentum: signal.momentum,
    peakMomentum: signal.peakMomentum,
    stateChangedAt: signal.stateChangedAt.toISOString(),
    firstObservedOn: signal.firstObservedOn,
    lastObservedOn: signal.lastObservedOn,
    observationCount: signal.observationCount,
    createdBy: signal.createdBy,
    createdAt: signal.createdAt.toISOString(),
    updatedAt: signal.updatedAt.toISOString(),
  };
}

export function toInspirationReadingDto(job: ProductionJob): InspirationReadingDto {
  return {
    jobId: job.id,
    status: job.status,
    ...present('note', job.note),
    requestedAt: job.requestedAt.toISOString(),
    ...(job.finishedAt !== null && { finishedAt: job.finishedAt.toISOString() }),
  };
}

export function toInspirationKeyDto(key: InspirationKey): InspirationKeyDto {
  return {
    id: key.id,
    brandId: key.brandId,
    label: key.label,
    answersQuestions: key.answersQuestions,
    createdAt: key.createdAt.toISOString(),
    ...(key.lastUsedAt !== null && { lastUsedAt: key.lastUsedAt.toISOString() }),
  };
}

export function toInboxQuestionDto(question: InboxQuestion): InboxQuestionDto {
  return {
    id: question.id,
    brandId: question.brandId,
    question: question.question,
    status: question.status,
    askedBy: question.askedBy,
    askedAt: question.askedAt.toISOString(),
    ...present('fetchedAt', question.fetchedAt?.toISOString() ?? null),
    ...present('answer', question.answer),
    ...present('answeredAt', question.answeredAt?.toISOString() ?? null),
  };
}

export function toInspirationDto(link: InspirationLink): InspirationLinkDto {
  return {
    id: link.id,
    brandId: link.brandId,
    url: link.url,
    host: link.host,
    platform: link.platform,
    ...present('note', link.note),
    status: link.status,
    ...present('learnedSummary', link.learnedSummary),
    ...present('learnedTakeaway', link.learnedTakeaway),
    ...(link.learnedAt !== null && { learnedAt: link.learnedAt.toISOString() }),
    ...(link.learnedBy !== null && { learnedBy: link.learnedBy }),
    addedVia: link.addedVia,
    addedBy: link.addedBy,
    createdAt: link.createdAt.toISOString(),
    updatedAt: link.updatedAt.toISOString(),
  };
}

function toEvaluationDto(evaluation: Evaluation): EvaluationDto {
  return {
    outcome: evaluation.outcome,
    from: evaluation.from,
    to: evaluation.to,
    scopeItems: evaluation.scopeItems,
    otherItems: evaluation.otherItems,
    ...present('scopeValue', evaluation.scopeValue),
    ...present('otherValue', evaluation.otherValue),
  };
}

export function toLessonDto(lesson: Lesson): LessonDto {
  return {
    id: lesson.id,
    brandId: lesson.brandId,
    statement: lesson.statement,
    area: lesson.area,
    metric: lesson.metric,
    direction: lesson.direction,
    scope: {
      ...present('format', lesson.scope.format),
      ...present('channel', lesson.scope.channel),
      ...present('hookType', lesson.scope.hookType),
      ...present('audience', lesson.scope.audience),
      ...present('goal', lesson.scope.goal),
    },
    evidence: {
      itemIds: [...lesson.evidence.itemIds],
      metricDeltas: lesson.evidence.metricDeltas.map((delta) => ({ ...delta })),
      reviewerComments: lesson.evidence.reviewerComments,
    },
    evidenceFrom: lesson.evidenceFrom,
    evidenceTo: lesson.evidenceTo,
    evaluation: toEvaluationDto(lesson.evaluation),
    status: lesson.status,
    ...present('pendingAction', lesson.pendingAction),
    ...present('openApprovalId', lesson.openApprovalId),
    ...present('lastConfirmedAt', lesson.lastConfirmedAt?.toISOString() ?? null),
    ...present('lastCheckedAt', lesson.lastCheckedAt?.toISOString() ?? null),
    ...(lesson.lastCheck !== null && { lastCheck: toEvaluationDto(lesson.lastCheck) }),
    ...present('staleReason', lesson.staleReason),
    ...present('staleSince', lesson.staleSince?.toISOString() ?? null),
    ...present('decidedBy', lesson.decidedBy),
    ...present('decidedAt', lesson.decidedAt?.toISOString() ?? null),
    createdBy: lesson.createdBy,
    createdAt: lesson.createdAt.toISOString(),
    updatedAt: lesson.updatedAt.toISOString(),
  };
}

function toQualityDto(quality: QualitySignals): QualityDto {
  return {
    firstDecisions: quality.firstDecisions,
    ...present('firstPassRate', quality.firstPassRate),
    firstApprovals: quality.firstApprovals,
    ...present('revisionsPerItem', quality.revisionsPerItem),
    ...present('medianHoursToApprove', quality.medianHoursToApprove),
    submissions: quality.submissions,
    ...present('findingsPerSubmission', quality.findingsPerSubmission),
  };
}

const toTrendRefDto = (ref: TrendRef): TrendRefDto => ({
  ...ref,
  since: ref.since.toISOString(),
});

export function toScorecardDto(card: GrowthScorecard): GrowthScorecardDto {
  return {
    generatedAt: card.generatedAt.toISOString(),
    today: card.today,
    halfLifeWeeks: card.halfLifeWeeks,
    attributionDays: card.attributionDays,
    weeks: card.weeks.map((week) => ({
      week: week.week,
      published: week.published,
      sessions: week.sessions,
      leads: week.leads,
      ...present('leadsPerPublished', week.leadsPerPublished),
      ...toQualityDto(week),
    })),
    topItems: card.topItems.map((item) => ({
      itemId: item.itemId,
      title: item.title,
      format: item.format,
      channel: item.channel,
      ...present('hookType', item.hookType),
      ...present('goal', item.goal),
      ...present('variantGroup', item.variantGroup),
      ...present('variantLabel', item.variantLabel),
      publishedOn: item.publishedOn,
      sessions: item.sessions,
      keyEvents: item.keyEvents,
      metaLeads: item.metaLeads,
      leads: item.leads,
      revenue: item.revenue.map((revenue) => ({ ...revenue })),
      score: item.score,
    })),
    workingNow: card.workingNow.map((ranked) => ({ ...ranked })),
    stoppedWorking: {
      fatigued: card.stoppedWorking.fatigued.map((flag) => ({ ...flag })),
      fadingTrends: card.stoppedWorking.fadingTrends.map(toTrendRefDto),
    },
    abTests: card.abTests.map((test) => ({
      variantGroup: test.variantGroup,
      ...(test.window !== null && { window: { ...test.window } }),
      variants: test.variants.map((variant) => ({ ...variant })),
      status: test.status,
      ...present('winner', test.winner),
      reason: test.reason,
    })),
    itemsOnFadingTrends: card.itemsOnFadingTrends.map((item) => ({
      itemId: item.itemId,
      title: item.title,
      status: item.status,
      trends: item.trends.map(toTrendRefDto),
    })),
    quality: toQualityDto(card.quality),
  };
}

const toSettingsDto = (settings: GrowthSettings): GrowthSettingsDto => ({
  landingPages: { ...settings.landingPages },
  halfLifeWeeks: settings.halfLifeWeeks,
  staleAfterWeeks: settings.staleAfterWeeks,
});

export function toWinningExamplesDto(found: WinningExamples): WinningExamplesDto {
  return {
    status: found.status,
    rankedBy: found.rankedBy,
    note: found.note,
    generatedAt: found.generatedAt.toISOString(),
    halfLifeWeeks: found.halfLifeWeeks,
    includeComebacks: found.includeComebacks,
    sample: { ...found.sample },
    examples: found.examples.map((example) => ({
      itemId: example.itemId,
      title: example.title,
      ...present('hook', example.hook),
      ...present('hookType', example.hookType),
      format: example.format,
      channel: example.channel,
      audience: example.audience,
      ...present('goal', example.goal),
      bodyExcerpt: example.bodyExcerpt,
      bodyTruncated: example.bodyTruncated,
      publishedOn: example.publishedOn,
      similarity: example.similarity,
      leads: example.leads,
      sessions: example.sessions,
      decayedLeads: example.decayedLeads,
      score: example.score,
      comeback: example.comeback,
      fatigued: example.fatigued.map((flag) => ({ ...flag })),
      fadedTrends: example.fadedTrends.map((trend) => ({ ...trend })),
    })),
  };
}

export function toNextTestsDto(next: NextTests): NextTestsDto {
  const family = (view: NextTests['families']['format']) => ({
    trials: view.trials,
    effectiveTrials: view.effectiveTrials,
    arms: view.arms.map((arm) => ({ ...arm })),
  });
  return {
    status: next.status,
    note: next.note,
    generatedAt: next.generatedAt.toISOString(),
    week: next.week,
    halfLifeWeeks: next.halfLifeWeeks,
    ...present('channel', next.channel),
    rule: { ...next.rule },
    trials: next.trials,
    slots: next.slots.map((slot) => ({
      slot: slot.slot,
      format: { ...slot.format },
      hookType: { ...slot.hookType },
    })),
    families: { format: family(next.families.format), hookType: family(next.families.hookType) },
  };
}

/** Adapts the growth service to the HTTP layer's port. Every call acts as the signed-in user. */
export function createGrowthAdapter(
  service: GrowthService,
  /** Orders for Claude to learn from the board, in the production queue (ADR 0078). */
  learning: Pick<LearningService, 'request' | 'state'>,
): GrowthPort {
  const brand = (scope: TenantAccessScope, brandId: string) => ({
    tenantId: scope.tenantId,
    brandId: brandId as BrandId,
  });
  const user = (scope: TenantAccessScope) => ({ type: 'user' as const, id: scope.userId });
  return {
    async listTrends(scope, brandId, query) {
      return map(await service.listTrends(brand(scope, brandId), query), (signals) =>
        signals.map(toTrendSignalDto),
      );
    },
    async recordSignal(scope, brandId, input) {
      return map(
        await service.recordSignal(brand(scope, brandId), input, user(scope)),
        (recorded) => ({
          signal: toTrendSignalDto(recorded.signal),
          created: recorded.created,
        }),
      );
    },
    async setSignalStatus(scope, brandId, signalId, status) {
      return map(
        await service.setSignalStatus(
          brand(scope, brandId),
          signalId as TrendSignalId,
          status,
          user(scope),
        ),
        toTrendSignalDto,
      );
    },
    async listInspiration(scope, brandId, query) {
      return map(await service.listInspiration(brand(scope, brandId), query), (links) =>
        links.map(toInspirationDto),
      );
    },
    async addInspiration(scope, brandId, input) {
      return map(
        await service.addInspirationLinks(
          brand(scope, brandId),
          {
            ...(input.links !== undefined && { items: input.links }),
            text: input.text,
            note: input.note,
            source: input.source,
          },
          user(scope),
        ),
        (outcome) => ({
          added: outcome.added.map(toInspirationDto),
          duplicates: outcome.duplicates.map(toInspirationDto),
          restored: outcome.restored.map(toInspirationDto),
          rejected: outcome.rejected.map((row) => ({ ...row })),
        }),
      );
    },
    async inspirationReading(scope, brandId) {
      return map(await learning.state(brand(scope, brandId)), (job) =>
        job === null ? null : toInspirationReadingDto(job),
      );
    },
    async requestInspirationReading(scope, brandId) {
      return map(
        await learning.request({ ...brand(scope, brandId), actor: user(scope) }),
        toInspirationReadingDto,
      );
    },
    async listInspirationKeys(scope, brandId) {
      return map(await service.listInspirationKeys(brand(scope, brandId)), (keys) =>
        keys.map(toInspirationKeyDto),
      );
    },
    async createInspirationKey(scope, brandId, { label, answersQuestions }) {
      return map(
        await service.createInspirationKey(brand(scope, brandId), label, user(scope), {
          answersQuestions,
        }),
        (made) => ({ key: toInspirationKeyDto(made.key), secret: made.secret }),
      );
    },
    async revokeInspirationKey(scope, brandId, keyId) {
      return service.revokeInspirationKey(
        brand(scope, brandId),
        keyId as InspirationKeyId,
        user(scope),
      );
    },
    async addFromInspirationKey(rawKey, input) {
      return map(
        await service.acceptFromKey(rawKey, {
          ...(input.links !== undefined && { items: input.links }),
          text: input.text,
          note: input.note,
        }),
        (outcome) => ({
          added: outcome.added.length,
          duplicates: outcome.duplicates.length,
          restored: outcome.restored.length,
          rejected: outcome.rejected.map((row) => ({ ...row })),
        }),
      );
    },
    async listInboxQuestions(scope, brandId, limit) {
      return map(await service.listInboxQuestions(brand(scope, brandId), limit), (questions) =>
        questions.map(toInboxQuestionDto),
      );
    },
    async askInboxQuestion(scope, brandId, question) {
      return map(
        await service.askInboxQuestion(brand(scope, brandId), question, user(scope)),
        toInboxQuestionDto,
      );
    },
    async withdrawInboxQuestion(scope, brandId, questionId) {
      return map(
        await service.withdrawInboxQuestion(
          brand(scope, brandId),
          questionId as InboxQuestionId,
          user(scope),
        ),
        toInboxQuestionDto,
      );
    },
    async questionsForKey(rawKey) {
      return map(await service.questionsForKey(rawKey), (questions) =>
        questions.map(toInboxQuestionDto),
      );
    },
    async answerFromKey(rawKey, questionId, answer) {
      return map(
        await service.answerFromKey(rawKey, questionId as InboxQuestionId, answer),
        toInboxQuestionDto,
      );
    },
    async learnInspiration(scope, brandId, linkId, learning) {
      return map(
        await service.learnInspiration(
          brand(scope, brandId),
          linkId as InspirationLinkId,
          learning,
          user(scope),
        ),
        toInspirationDto,
      );
    },
    async setInspirationStatus(scope, brandId, linkId, status) {
      return map(
        await service.setInspirationStatus(
          brand(scope, brandId),
          linkId as InspirationLinkId,
          status,
          user(scope),
        ),
        toInspirationDto,
      );
    },
    async scorecard(scope, brandId, weeks) {
      return map(await service.scorecard(brand(scope, brandId), weeks), toScorecardDto);
    },
    async listLessons(scope, brandId, query) {
      return map(await service.listLessons(brand(scope, brandId), query), (lessons) =>
        lessons.map(toLessonDto),
      );
    },
    async proposeLesson(scope, brandId, input) {
      return map(
        await service.proposeLesson(brand(scope, brandId), input, user(scope)),
        toLessonDto,
      );
    },
    async decideLesson(scope, brandId, lessonId, decision, note) {
      return map(
        await service.decideLesson(
          brand(scope, brandId),
          lessonId as LessonId,
          decision,
          scope.userId,
          note,
        ),
        toLessonDto,
      );
    },
    async proposeRetirement(scope, brandId, lessonId) {
      return map(
        await service.proposeRetirement(brand(scope, brandId), lessonId as LessonId, user(scope)),
        toLessonDto,
      );
    },
    async getSettings(scope, brandId) {
      return map(await service.getSettings(brand(scope, brandId)), toSettingsDto);
    },
    async updateSettings(scope, brandId, input) {
      return map(
        await service.updateSettings(brand(scope, brandId), input, user(scope)),
        toSettingsDto,
      );
    },
    async findWinningExamples(scope, brandId, brief) {
      return map(
        await service.findWinningExamples(brand(scope, brandId), brief),
        toWinningExamplesDto,
      );
    },
    async recommendNextTests(scope, brandId, query) {
      return map(await service.recommendNextTests(brand(scope, brandId), query), toNextTestsDto);
    },
  };
}

/** The content brief's trend check, answered by the growth service. */
export function createTrendSignalCheck(
  service: Pick<GrowthService, 'unknownSignals'>,
): TrendSignalCheck {
  return { unknownSignals: (ref, ids) => service.unknownSignals(ref, ids) };
}

/**
 * Landing pages per brand for the content items' tracking links. A brand without settings has
 * none; a failure to read them propagates (the item read fails rather than showing no link).
 */
export function createLandingPageSource(service: Pick<GrowthService, 'getSettings'>): {
  landingPages(ref: {
    tenantId: TenantAccessScope['tenantId'];
    brandId: string;
  }): Promise<LandingPages | null>;
} {
  return {
    async landingPages(ref) {
      const settings = await service.getSettings({
        tenantId: ref.tenantId,
        brandId: ref.brandId as BrandId,
      });
      if (settings.ok) return settings.value.landingPages;
      if (settings.error.code === 'NOT_FOUND') return null;
      throw settings.error;
    },
  };
}
