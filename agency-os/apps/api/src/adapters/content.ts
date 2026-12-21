import type { BrandBrainService } from '@agency-os/brand-brain';
import {
  allowedActions,
  type BrandId,
  type BrandSource,
  type ContentFieldsInput,
  type ContentItem,
  type ContentItemId,
  type ContentService,
  type GuardrailCheck,
  type ItemMediaSummary,
  type RecordedMetrics,
  type ReviewSide,
} from '@agency-os/content';
import { campaignCode, trackingLink, type LandingPages } from '@agency-os/growth';
import { map, type AppError, type Result, type TenantId } from '@agency-os/kernel';
import { resolvePlaybook } from '@agency-os/onboarding';
import type {
  ContentAccessScope,
  ContentFieldsDto,
  ContentItemDto,
  ContentPort,
  GuardrailCheckDto,
  ItemMediaSummaryDto,
  RecordedMetricsDto,
  TenantAccessScope,
} from '../ports.js';
import { toMediaAssetDto } from './content-media.js';

/**
 * The Content Engine in the composition root (ADR 0037). The guardrails and the business model
 * (ADR 0049) come from Brand Brain's public service (the approved profile, the brand), never its
 * tables; the claim packs the guardrails apply are the brand's resolved ones (a brand without a
 * business model keeps `health_wellness`, so nothing changes for it).
 */
export function createContentBrandSource(
  brandBrain: Pick<BrandBrainService, 'getBrand' | 'getApprovedProfile'>,
): BrandSource {
  /** NOT_FOUND is an answer here; any other failure is not, so it propagates. */
  function orNull<T>(result: Result<T, AppError>): T | null {
    if (result.ok) return result.value;
    if (result.error.code === 'NOT_FOUND') return null;
    throw result.error;
  }
  return {
    async brandExists(ref) {
      return orNull(await brandBrain.getBrand(ref)) !== null;
    },
    async approvedGuardrails(ref) {
      const [profile, brand] = await Promise.all([
        brandBrain.getApprovedProfile(ref),
        brandBrain.getBrand(ref),
      ]);
      const approved = orNull(profile);
      const facts = orNull(brand);
      if (approved === null || facts === null) return null;
      return {
        profileVersion: approved.version,
        prohibitedClaims: approved.profile.guardrails.prohibitedClaims,
        avoidTerms: approved.profile.voice.avoidTerms,
        requiredDisclaimers: approved.profile.guardrails.requiredDisclaimers,
        claimPacks: resolvePlaybook(facts).claimPacks,
      };
    },
    async businessModel(ref) {
      const brand = orNull(await brandBrain.getBrand(ref));
      return brand === null
        ? null
        : { businessModel: brand.businessModel, claimPacks: brand.claimPacks };
    },
  };
}

export function toGuardrailCheckDto(check: GuardrailCheck): GuardrailCheckDto {
  return {
    profileVersion: check.profileVersion,
    checkedAt: check.checkedAt.toISOString(),
    findings: check.findings.map((finding) => ({
      kind: finding.kind,
      term: finding.term,
      field: finding.field,
      ...(finding.index !== null && { index: finding.index }),
      start: finding.start,
      end: finding.end,
    })),
    missingDisclaimers: [...check.missingDisclaimers],
    truncated: check.truncated,
  };
}

/** Where an item's tracking link points: the brand's landing pages (modules/growth). */
export interface LandingPageSource {
  landingPages(ref: { tenantId: TenantId; brandId: string }): Promise<LandingPages | null>;
}

export function toContentItemDto(
  item: ContentItem,
  pages: LandingPages | null = null,
  side: ReviewSide = 'team',
): ContentItemDto {
  const link = pages === null ? null : trackingLink(item, pages);
  return {
    id: item.id,
    brandId: item.brandId,
    format: item.format,
    channel: item.channel,
    audience: item.audience,
    language: item.language,
    title: item.title,
    body: item.body,
    hashtags: [...item.hashtags],
    ...(item.mediaNotes !== null && { mediaNotes: item.mediaNotes }),
    mediaLinks: [...item.mediaLinks],
    status: item.status,
    ...(item.plannedAt !== null && { plannedAt: item.plannedAt.toISOString() }),
    ...(item.liveUrl !== null && { liveUrl: item.liveUrl }),
    ...(item.publishedAt !== null && { publishedAt: item.publishedAt.toISOString() }),
    ...(item.guardrailCheck !== null && {
      guardrailCheck: toGuardrailCheckDto(item.guardrailCheck),
    }),
    ...(item.review !== null && {
      review: {
        approvalId: item.review.approvalId,
        submittedAt: item.review.submittedAt.toISOString(),
        submittedBy: item.review.submittedBy,
      },
    }),
    ...(item.teamPass !== null && {
      teamPass: { by: item.teamPass.by, at: item.teamPass.at.toISOString() },
    }),
    ...(item.decision !== null && {
      decision: {
        outcome: item.decision.outcome,
        by: item.decision.by,
        ...(item.decision.side !== null && { side: item.decision.side }),
        at: item.decision.at.toISOString(),
        ...(item.decision.comment !== null && { comment: item.decision.comment }),
      },
    }),
    allowedActions: allowedActions(item.status, side),
    ...(item.goal !== null && { goal: item.goal }),
    ...(item.hook !== null && { hook: item.hook }),
    ...(item.hookType !== null && { hookType: item.hookType }),
    trendSignalIds: [...item.trendSignalIds],
    ...(item.variantGroup !== null && { variantGroup: item.variantGroup }),
    ...(item.variantLabel !== null && { variantLabel: item.variantLabel }),
    ...(item.personaId !== null && { personaId: item.personaId }),
    campaign: campaignCode(item.id),
    ...(link !== null && { trackingLink: link }),
    createdBy: item.createdBy,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

export function toItemMediaSummaryDto(summary: ItemMediaSummary): ItemMediaSummaryDto {
  const { coverId, storyId, clipId, ...counts } = summary;
  return {
    ...counts,
    ...(coverId !== null && { coverId }),
    ...(storyId !== null && { storyId }),
    ...(clipId !== null && { clipId }),
  };
}

export function toRecordedMetricsDto(metrics: RecordedMetrics): RecordedMetricsDto {
  return {
    reach: metrics.reach,
    engagements: metrics.engagements,
    linkClicks: metrics.linkClicks,
    bookings: metrics.bookings,
    saves: metrics.saves,
    shares: metrics.shares,
    source: metrics.source,
    collectedAt: metrics.collectedAt?.toISOString() ?? null,
    recordedAt: metrics.recordedAt.toISOString(),
    recordedBy: metrics.recordedBy,
  };
}

/** HTTP fields to the module's input: ISO times become instants; null still clears. */
export function toFieldsInput(dto: ContentFieldsDto): ContentFieldsInput {
  return {
    format: dto.format,
    channel: dto.channel,
    audience: dto.audience,
    language: dto.language,
    title: dto.title,
    body: dto.body,
    hashtags: dto.hashtags,
    mediaNotes: dto.mediaNotes,
    mediaLinks: dto.mediaLinks,
    plannedAt:
      dto.plannedAt === undefined || dto.plannedAt === null
        ? dto.plannedAt
        : new Date(dto.plannedAt),
    goal: dto.goal,
    hook: dto.hook,
    hookType: dto.hookType,
    trendSignalIds: dto.trendSignalIds,
    variantGroup: dto.variantGroup,
    variantLabel: dto.variantLabel,
    personaId: dto.personaId,
  };
}

/** Adapts the content service to the HTTP layer's port. Every call acts as the signed-in user. */
export function createContentAdapter(
  service: ContentService,
  links?: LandingPageSource,
): ContentPort {
  /** One settings read per request; without a source no item has a link. */
  const pagesFor = async (scope: TenantAccessScope, brandId: string) =>
    links === undefined ? null : links.landingPages({ tenantId: scope.tenantId, brandId });
  const dto = async (scope: TenantAccessScope & Partial<ContentAccessScope>, brandId: string) => {
    const pages = await pagesFor(scope, brandId);
    return (item: ContentItem) => toContentItemDto(item, pages, scope.side);
  };
  const brand = (scope: TenantAccessScope, brandId: string) => ({
    tenantId: scope.tenantId,
    brandId: brandId as BrandId,
  });
  const acting = (scope: TenantAccessScope, brandId: string, itemId: string) => ({
    ...brand(scope, brandId),
    itemId: itemId as ContentItemId,
    actor: { type: 'user' as const, id: scope.userId },
  });

  return {
    async listItems(scope, brandId, query) {
      const page = await service.listItems({
        ...brand(scope, brandId),
        side: scope.side,
        status: query.status,
        limit: query.limit,
        before: query.before as ContentItemId | undefined,
      });
      const toDto = await dto(scope, brandId);
      return map(page, (value) => ({
        items: value.items.map((item) => {
          const media = value.media.get(item.id);
          return {
            ...toDto(item),
            ...(media !== undefined && { media: toItemMediaSummaryDto(media) }),
          };
        }),
        ...(value.nextBefore !== undefined && { nextBefore: value.nextBefore }),
      }));
    },

    async createItem(scope, brandId, input) {
      const created = await service.createItem({
        ...brand(scope, brandId),
        input: toFieldsInput(input),
        status: input.status,
        actor: { type: 'user', id: scope.userId },
      });
      return map(created, await dto(scope, brandId));
    },

    async getItem(scope, brandId, itemId) {
      const found = await service.getItem({
        ...brand(scope, brandId),
        itemId: itemId as ContentItemId,
        side: scope.side,
      });
      const toDto = await dto(scope, brandId);
      return map(found, ({ item, metrics }) => ({
        ...toDto(item),
        ...(metrics !== null && { metrics: toRecordedMetricsDto(metrics) }),
      }));
    },

    async reviewRounds(scope, brandId, itemId) {
      const rounds = await service.reviewRounds({
        ...brand(scope, brandId),
        itemId: itemId as ContentItemId,
        side: scope.side,
      });
      return map(rounds, (list) =>
        list.map((round) => ({
          round: round.round,
          outcome: round.outcome,
          decidedAt: round.decidedAt.toISOString(),
          ...(round.side !== null && { side: round.side }),
          ...(round.comment !== null && { comment: round.comment }),
          ...(round.shown !== null && {
            shown: {
              body: round.shown.body,
              hashtags: [...round.shown.hashtags],
              files: round.shown.files.map(toMediaAssetDto),
            },
          }),
        })),
      );
    },

    async updateItem(scope, brandId, itemId, input) {
      const updated = await service.updateItem({
        ...acting(scope, brandId, itemId),
        input: toFieldsInput(input),
      });
      return map(updated, await dto(scope, brandId));
    },

    async checkGuardrails(scope, brandId, itemId) {
      return map(
        await service.checkGuardrails(acting(scope, brandId, itemId)),
        toGuardrailCheckDto,
      );
    },

    async act(scope, brandId, itemId, action) {
      const command = acting(scope, brandId, itemId);
      const moved =
        action === 'start_draft'
          ? await service.startDraft(command)
          : action === 'submit'
            ? await service.submit(command)
            : action === 'unschedule'
              ? await service.unschedule(command)
              : action === 'archive'
                ? await service.archive(command)
                : await service.revise(command);
      return map(moved, await dto(scope, brandId));
    },

    async decide(scope, brandId, itemId, decision) {
      const command = {
        ...brand(scope, brandId),
        itemId: itemId as ContentItemId,
        userId: scope.userId,
        side: scope.side,
        soundHeard: decision.soundHeard,
      };
      const decided =
        decision.outcome === 'approve'
          ? await service.approve({ ...command, comment: decision.comment })
          : await service.requestChanges({ ...command, comment: decision.comment ?? '' });
      return map(decided, await dto(scope, brandId));
    },

    async passToClient(scope, brandId, itemId, soundHeard) {
      const passed = await service.passToClient({
        ...brand(scope, brandId),
        itemId: itemId as ContentItemId,
        userId: scope.userId,
        soundHeard,
      });
      return map(passed, await dto(scope, brandId));
    },

    async schedule(scope, brandId, itemId, plannedAt) {
      const scheduled = await service.schedule({
        ...acting(scope, brandId, itemId),
        plannedAt: new Date(plannedAt),
      });
      return map(scheduled, await dto(scope, brandId));
    },

    async publish(scope, brandId, itemId, publication) {
      const published = await service.publish({
        ...acting(scope, brandId, itemId),
        liveUrl: publication.liveUrl,
        publishedAt:
          publication.publishedAt === undefined ? undefined : new Date(publication.publishedAt),
      });
      return map(published, await dto(scope, brandId));
    },

    async calendar(scope, brandId, query) {
      const view = await service.calendar({ ...brand(scope, brandId), side: scope.side, ...query });
      const toDto = await dto(scope, brandId);
      return map(view, ({ window, items }) => ({
        period: window.period,
        from: window.from,
        to: window.to,
        items: items.map(toDto),
      }));
    },

    async recordMetrics(scope, brandId, itemId, metrics) {
      const recorded = await service.recordMetrics({
        ...acting(scope, brandId, itemId),
        metrics,
      });
      return map(recorded, toRecordedMetricsDto);
    },

    async metricsSummary(scope, brandId, range) {
      const rows = await service.metricsSummary({ ...brand(scope, brandId), ...range });
      return map(rows, (value) => value.map((row) => ({ ...row })));
    },
  };
}
