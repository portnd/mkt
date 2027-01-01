import type { BrandBrainService } from '@agency-os/brand-brain';
import type {
  BrandId,
  ContentIdea,
  CustomerSource,
  IdeaBatch,
  IdeaService,
  ProductionJobId,
  WeeklyIdeas,
  WeeklyIdeasService,
} from '@agency-os/content';
import type { InsightService } from '@agency-os/insight';
import { map } from '@agency-os/kernel';
import type {
  ContentIdeaDto,
  ContentIdeasPort,
  IdeaBoardDto,
  TenantAccessScope,
  WeeklyIdeasDto,
} from '../ports.js';
import { toProductionJobDto } from './content-production.js';

/** More confirmed personas than one round of ideas can cover is a brand to split, not to page. */
const MAX_PERSONAS = 200;

/** Who a brand sells to: the personas a person confirmed, and the approved profile's audiences. */
export function createCustomerSource(
  insight: Pick<InsightService, 'listPersonas'>,
  brandBrain: Pick<BrandBrainService, 'getApprovedProfile'>,
): CustomerSource {
  return {
    async customers(ref) {
      const [personas, profile] = await Promise.all([
        insight.listPersonas(ref, { status: 'confirmed', limit: MAX_PERSONAS }),
        brandBrain.getApprovedProfile(ref),
      ]);
      if (!personas.ok) throw personas.error;
      if (!profile.ok && profile.error.code !== 'NOT_FOUND') throw profile.error;
      return {
        personas: personas.value.map(({ id, name, audience }) => ({ id, name, audience })),
        audiences: profile.ok ? profile.value.profile.audiences.map(({ name }) => name) : [],
      };
    },
  };
}

const toIdeaDto = (idea: ContentIdea): ContentIdeaDto => ({
  id: idea.id,
  audience: idea.audience,
  ...(idea.personaId !== null && { personaId: idea.personaId }),
  title: idea.title,
  hook: idea.hook,
  ...(idea.hookType !== null && { hookType: idea.hookType }),
  ...(idea.goal !== null && { goal: idea.goal }),
  reason: idea.reason,
  brief: idea.brief,
  sources: [...idea.sources],
  ...(idea.itemId !== null && { itemId: idea.itemId }),
});

function toBatchDto(batch: IdeaBatch): NonNullable<IdeaBoardDto['batch']> {
  const groups = new Map<string, ContentIdeaDto[]>();
  for (const idea of batch.ideas) {
    groups.set(idea.group, [...(groups.get(idea.group) ?? []), toIdeaDto(idea)]);
  }
  return {
    id: batch.id,
    createdAt: batch.createdAt.toISOString(),
    learned: {
      worked: [...batch.learned.worked],
      notWorked: [...batch.learned.notWorked],
      gaps: [...batch.learned.gaps],
    },
    groups: [...groups].map(([name, ideas]) => ({ name, ideas })),
  };
}

const toWeeklyDto = (setting: WeeklyIdeas): WeeklyIdeasDto => ({
  enabled: setting.enabled,
  ...(setting.changedAt !== null && { changedAt: setting.changedAt.toISOString() }),
  ...(setting.lastOrderedAt !== null && { lastOrderedAt: setting.lastOrderedAt.toISOString() }),
});

/** Ideas to pick from, in the composition root (ADR 0062), and their weekly order (ADR 0082). */
export function createContentIdeasAdapter(
  service: IdeaService,
  weekly: WeeklyIdeasService,
): ContentIdeasPort {
  const brand = (scope: TenantAccessScope, brandId: string) => ({
    tenantId: scope.tenantId,
    brandId: brandId as BrandId,
  });
  const acting = (scope: TenantAccessScope, brandId: string) => ({
    ...brand(scope, brandId),
    actor: { type: 'user' as const, id: scope.userId },
  });
  return {
    weekly: async (scope, brandId) => map(await weekly.get(brand(scope, brandId)), toWeeklyDto),
    setWeekly: async (scope, brandId, enabled) =>
      map(await weekly.set({ ...acting(scope, brandId), enabled }), toWeeklyDto),
    board: async (scope, brandId) =>
      map(await service.board(brand(scope, brandId)), ({ batch, research }) => ({
        batch: batch === null ? null : toBatchDto(batch),
        research: research === null ? null : toProductionJobDto(research),
      })),
    research: async (scope, brandId) =>
      map(await service.research(acting(scope, brandId)), toProductionJobDto),
    cancelResearch: async (scope, brandId) =>
      map(await service.cancelResearch(acting(scope, brandId)), toProductionJobDto),
    save: async (scope, brandId, { jobId, ...found }) =>
      map(
        await service.save({
          ...acting(scope, brandId),
          ...found,
          jobId: jobId as ProductionJobId,
        }),
        ({ ideas }) => ({ saved: ideas.length }),
      ),
    order: async (scope, brandId, ideaIds, style, basis) =>
      map(
        await service.order({
          ...acting(scope, brandId),
          ideaIds,
          ...(style !== undefined && { style }),
          ...(basis !== undefined && { basis }),
        }),
        (jobs) => jobs.map(toProductionJobDto),
      ),
  };
}
