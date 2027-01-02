import { Secret } from '@agency-os/config';
import type {
  AssetRef,
  BrandId,
  ChannelAccount,
  ChannelFigures,
  ChannelResultsService,
  ContentItemId,
  InstagramPostRead,
  InstagramPostReadId,
  InstagramPostService,
  MediaStore,
  PostNumbers,
  Publication,
  PublishingService,
} from '@agency-os/content';
import { map } from '@agency-os/kernel';
import type {
  ChannelAccountDto,
  ChannelFiguresDto,
  ChannelPostDto,
  ContentPublishingPort,
  InstagramPostReadDto,
  PublicationDto,
  TenantAccessScope,
} from '../ports.js';

const toAccountDto = (account: ChannelAccount): ChannelAccountDto => ({
  channel: account.channel,
  externalId: account.externalId,
  displayName: account.displayName,
  status: account.status,
  ...(account.lastError !== null && { lastError: account.lastError }),
  autoPost: account.autoPostSince !== null,
  ...(account.autoPostSince !== null && { autoPostSince: account.autoPostSince.toISOString() }),
});

const toPublicationDto = (publication: Publication): PublicationDto => ({
  status: publication.status,
  plannedAt: publication.plannedAt.toISOString(),
  ...(publication.sentAt !== null && { sentAt: publication.sentAt.toISOString() }),
  ...(publication.retryAt !== null && { retryAt: publication.retryAt.toISOString() }),
  ...(publication.liveUrl !== null && { liveUrl: publication.liveUrl }),
  ...(publication.error !== null && { error: publication.error }),
});

/** A number the platform did not give is left out, so nobody reads it as 0. */
function toFiguresDto(figures: ChannelFigures): ChannelFiguresDto {
  return Object.fromEntries(Object.entries(figures).filter(([, value]) => value !== null));
}

function toPostNumbersDto(numbers: PostNumbers): NonNullable<ChannelPostDto['metrics']> {
  return Object.fromEntries(Object.entries(numbers).filter(([, value]) => value !== null));
}

const toPostReadDto = ({ id, status, error, post }: InstagramPostRead): InstagramPostReadDto => ({
  id,
  status,
  ...(error !== null && { error }),
  ...(post !== null && {
    post: {
      permalink: post.permalink,
      kind: post.kind,
      ...(post.caption !== null && { caption: post.caption }),
      ...(post.likes !== null && { likes: post.likes }),
      ...(post.comments !== null && { comments: post.comments }),
      postedAt: post.postedAt.toISOString(),
      pictures: post.pictures.map((picture) => ({ ...picture })),
    },
  }),
});

/** Posting in the composition root (ADR 0053 §4). Without a key or a media folder no link opens. */
export function createContentPublishingAdapter(
  service: PublishingService,
  results: ChannelResultsService,
  posts: InstagramPostService,
  files: {
    readonly links: { open(token: string): AssetRef | undefined } | undefined;
    readonly store: Pick<MediaStore, 'open'> | undefined;
  },
): ContentPublishingPort {
  const brand = (scope: TenantAccessScope, brandId: string) => ({
    tenantId: scope.tenantId,
    brandId: brandId as BrandId,
  });
  const acting = (scope: TenantAccessScope, brandId: string) => ({
    ...brand(scope, brandId),
    actor: { type: 'user' as const, id: scope.userId },
  });

  return {
    async listChannels(scope, brandId) {
      return map(await service.listChannels(brand(scope, brandId)), (channels) => ({
        accounts: channels.accounts.map(toAccountDto),
        problems: channels.problems.map(({ plannedAt, ...problem }) => ({
          ...problem,
          plannedAt: plannedAt.toISOString(),
        })),
      }));
    },

    async connect(scope, brandId, { token, pageId }) {
      const command = { ...acting(scope, brandId), token: new Secret(token), pageId };
      return map(await service.connect(command), (outcome) =>
        outcome.kind === 'connected'
          ? { outcome: outcome.kind, accounts: outcome.accounts.map(toAccountDto) }
          : { outcome: outcome.kind, pages: outcome.pages.map((page) => ({ ...page })) },
      );
    },

    async setAutoPost(scope, brandId, channel, on) {
      return map(
        await service.setAutoPost({ ...acting(scope, brandId), channel, on }),
        toAccountDto,
      );
    },

    async itemPublishing(scope, brandId, itemId) {
      const ref = { ...brand(scope, brandId), itemId: itemId as ContentItemId };
      return map(await service.itemPublishing(ref), (item) => ({
        text: item.text,
        ...(item.problem !== null && { problem: item.problem }),
        ...(item.account !== null && { account: toAccountDto(item.account) }),
        willPost: item.willPost,
        ...(item.publication !== null && { publication: toPublicationDto(item.publication) }),
      }));
    },

    async markNotPosted(scope, brandId, itemId) {
      const command = { ...acting(scope, brandId), itemId: itemId as ContentItemId };
      return map(await service.markNotPosted(command), toPublicationDto);
    },

    async channelResults(scope, brandId, weekStart) {
      return map(await results.results({ ...brand(scope, brandId), weekStart }), (found) => ({
        week: found.week,
        previousWeek: found.previousWeek,
        postDays: found.postDays,
        channels: found.channels.map((result) => ({
          channel: result.channel,
          name: result.name,
          status: result.status,
          ...(result.readAt !== null && { readAt: result.readAt.toISOString() }),
          ...(result.error !== null && { error: result.error }),
          ...(result.thisWeek !== null && { thisWeek: toFiguresDto(result.thisWeek) }),
          ...(result.lastWeek !== null && { lastWeek: toFiguresDto(result.lastWeek) }),
          postCount: result.postCount,
          topPosts: result.topPosts.map((post) => ({
            kind: post.kind,
            ...(post.excerpt !== null && { excerpt: post.excerpt }),
            ...(post.permalink !== null && { permalink: post.permalink }),
            postedAt: post.postedAt.toISOString(),
            ...(post.metrics !== null && { metrics: toPostNumbersDto(post.metrics) }),
          })),
        })),
      }));
    },

    async requestInstagramPost(scope, brandId, { url, account }) {
      return map(await posts.request({ ...acting(scope, brandId), url, account }), toPostReadDto);
    },

    async instagramPost(scope, brandId, readId) {
      const query = { ...brand(scope, brandId), readId: readId as InstagramPostReadId };
      return map(await posts.get(query), toPostReadDto);
    },

    async openLink(token) {
      const ref = files.links?.open(token);
      return ref === undefined ? undefined : files.store?.open(ref);
    },
  };
}
