import type {
  BrandId,
  ContentItemId,
  LearningService,
  ProductionJob,
  ProductionJobId,
  ProductionService,
} from '@agency-os/content';
import { map } from '@agency-os/kernel';
import type { ContentProductionPort, ProductionJobDto, TenantAccessScope } from '../ports.js';

export function toProductionJobDto(job: ProductionJob): ProductionJobDto {
  return {
    id: job.id,
    brandId: job.brandId,
    ...(job.itemId !== null && { itemId: job.itemId }),
    kind: job.kind,
    ...(job.style !== null && { style: job.style }),
    ...(job.basis !== null && { basis: job.basis }),
    ...(job.instruction !== null && { instruction: job.instruction }),
    status: job.status,
    attempt: job.attempts,
    ...(job.note !== null && { note: job.note }),
    steps: job.steps.map(({ at, note }) => ({ at: at.toISOString(), note })),
    ...(job.plan !== null && {
      plan: {
        ...job.plan,
        rejected: [...job.plan.rejected],
        material: [...job.plan.material],
        facts: [...job.plan.facts],
      },
    }),
    ...(job.template !== null && { template: { ...job.template } }),
    requestedAt: job.requestedAt.toISOString(),
    ...(job.claimedAt !== null && { takenAt: job.claimedAt.toISOString() }),
    ...(job.finishedAt !== null && { finishedAt: job.finishedAt.toISOString() }),
  };
}

/** The production queue in the composition root (ADR 0062). */
export function createContentProductionAdapter(
  service: ProductionService,
  learning: Pick<LearningService, 'finish'>,
): ContentProductionPort {
  const brand = (scope: TenantAccessScope, brandId: string) => ({
    tenantId: scope.tenantId,
    brandId: brandId as BrandId,
  });
  const item = (scope: TenantAccessScope, brandId: string, itemId: string) => ({
    ...brand(scope, brandId),
    itemId: itemId as ContentItemId,
  });
  const actor = (scope: TenantAccessScope) => ({ type: 'user' as const, id: scope.userId });
  const orNull = (job: ProductionJob | null) => (job === null ? null : toProductionJobDto(job));

  return {
    queue: async (scope, brandId) =>
      map(await service.queue(brand(scope, brandId)), ({ jobs }) => jobs.map(toProductionJobDto)),
    state: async (scope, brandId, itemId) =>
      map(await service.state(item(scope, brandId, itemId)), orNull),
    order: async (scope, brandId, itemId, style, basis, instruction) =>
      map(
        await service.order({
          ...item(scope, brandId, itemId),
          actor: actor(scope),
          ...(style !== undefined && { style }),
          ...(basis !== undefined && { basis }),
          ...(instruction !== undefined && { instruction }),
        }),
        toProductionJobDto,
      ),
    cancel: async (scope, brandId, itemId) =>
      map(
        await service.cancel({ ...item(scope, brandId, itemId), actor: actor(scope) }),
        toProductionJobDto,
      ),
    keepAsTemplate: async (scope, brandId, itemId, keep) =>
      map(
        await service.keepAsTemplate({
          ...item(scope, brandId, itemId),
          actor: actor(scope),
          ...keep,
        }),
        toProductionJobDto,
      ),
    finishTemplate: async (scope, brandId, jobId, { attempt, name }) =>
      map(
        await service.finishTemplate({
          ...brand(scope, brandId),
          actor: actor(scope),
          jobId: jobId as ProductionJobId,
          attempt,
          name,
        }),
        toProductionJobDto,
      ),
    finishLearning: async (scope, brandId, jobId, { attempt }) =>
      map(
        await learning.finish({
          ...brand(scope, brandId),
          actor: actor(scope),
          jobId: jobId as ProductionJobId,
          attempt,
        }),
        toProductionJobDto,
      ),
    take: async (scope, kinds) =>
      map(
        await service.take({
          tenantId: scope.tenantId,
          actor: actor(scope),
          ...(kinds !== undefined && { kinds }),
        }),
        orNull,
      ),
    plan: async (scope, brandId, jobId, { attempt, plan }) =>
      map(
        await service.plan({
          ...brand(scope, brandId),
          actor: actor(scope),
          jobId: jobId as ProductionJobId,
          attempt,
          plan,
        }),
        toProductionJobDto,
      ),
    report: async (scope, brandId, jobId, { attempt, ...report }) =>
      map(
        await service.report({
          ...brand(scope, brandId),
          actor: actor(scope),
          jobId: jobId as ProductionJobId,
          attempt,
          report,
        }),
        toProductionJobDto,
      ),
  };
}
