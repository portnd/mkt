import { ok, type AppError } from '@agency-os/kernel';
import type {
  ChannelAccountDto,
  ChannelResultsDto,
  ContentPublishingPort,
  InstagramPostReadDto,
  PublicationDto,
} from '../src/ports.js';

export const LINK_BYTES = Buffer.from('jpeg bytes');
export const LINK_TOKEN = 'A'.repeat(118);

export const accountDto = (overrides: Partial<ChannelAccountDto> = {}): ChannelAccountDto => ({
  channel: 'facebook',
  externalId: '100',
  displayName: 'เพจร้าน',
  status: 'active',
  autoPost: true,
  autoPostSince: '2026-12-17T03:00:00.000Z',
  ...overrides,
});
export const publicationDto = (overrides: Partial<PublicationDto> = {}): PublicationDto => ({
  status: 'needs_check',
  plannedAt: '2026-12-17T04:00:00.000Z',
  sentAt: '2026-12-17T04:01:00.000Z',
  error: 'unknown_outcome',
  ...overrides,
});

export const channelResultsDto = (): ChannelResultsDto => ({
  week: { start: '2026-12-21', end: '2026-12-27' },
  previousWeek: { start: '2026-12-14', end: '2026-12-20' },
  postDays: 90,
  channels: [
    {
      channel: 'instagram',
      name: 'brand100',
      status: 'active',
      readAt: '2026-12-28T03:00:00.000Z',
      thisWeek: { followers: 790, reach: 1200 },
      postCount: 1,
      topPosts: [
        {
          kind: 'reel',
          excerpt: 'สีใหม่',
          permalink: 'https://www.instagram.com/reel/A/',
          postedAt: '2026-12-20T03:00:00.000Z',
          metrics: { reach: 400, engagements: 52, saves: 21, shares: 6 },
        },
      ],
    },
  ],
});

export const instagramPostDto = (): InstagramPostReadDto => ({
  id: '00000000-0000-7000-8000-0000000000e1',
  status: 'found',
  post: {
    permalink: 'https://www.instagram.com/p/DhjFkxNDylL/',
    kind: 'carousel',
    caption: 'เทรนด์เล็บ',
    likes: 11195,
    postedAt: '2026-12-29T21:54:00.000Z',
    pictures: [{ url: 'https://scontent.cdninstagram.com/v/1.jpg', of: 'image' }],
  },
});

async function* bytes(): AsyncGenerator<Uint8Array> {
  yield await Promise.resolve(LINK_BYTES);
}

/** Scripted posting that records its calls; `next` fails the next call once. */
export function fakeContentPublishing() {
  const port = {
    calls: [] as { method: keyof ContentPublishingPort; args: unknown[] }[],
    next: undefined as { ok: false; error: AppError } | undefined,
  };
  const answer = <T>(method: keyof ContentPublishingPort, args: unknown[], value: T) => {
    port.calls.push({ method, args });
    const failure = port.next;
    port.next = undefined;
    return Promise.resolve(failure ?? ok(value));
  };
  const methods: ContentPublishingPort = {
    listChannels: (...args) =>
      answer('listChannels', args, {
        accounts: [accountDto()],
        problems: [
          {
            itemId: '00000000-0000-7000-8000-0000000000d1',
            title: 'ราคาหลังคา',
            channel: 'facebook' as const,
            status: 'needs_check' as const,
            error: 'unknown_outcome',
            plannedAt: '2026-12-17T04:00:00.000Z',
          },
        ],
      }),
    connect: (...args) =>
      answer(
        'connect',
        args,
        args[2].pageId === undefined
          ? { outcome: 'choose_page' as const, pages: [{ id: '100', name: 'เพจร้าน' }] }
          : { outcome: 'connected' as const, accounts: [accountDto({ autoPost: false })] },
      ),
    setAutoPost: (...args) => answer('setAutoPost', args, accountDto({ autoPost: args[3] })),
    itemPublishing: (...args) =>
      answer('itemPublishing', args, {
        text: 'คำโพสต์',
        account: accountDto(),
        willPost: true,
        publication: publicationDto(),
      }),
    markNotPosted: (...args) =>
      answer('markNotPosted', args, publicationDto({ status: 'failed', error: 'not_posted' })),
    channelResults: (...args) => answer('channelResults', args, channelResultsDto()),
    requestInstagramPost: (...args) =>
      answer('requestInstagramPost', args, { id: instagramPostDto().id, status: 'waiting' }),
    instagramPost: (...args) => answer('instagramPost', args, instagramPostDto()),
    openLink: (token) => {
      port.calls.push({ method: 'openLink', args: [token] });
      return Promise.resolve(token === LINK_TOKEN ? bytes() : undefined);
    },
  };
  return Object.assign(port, methods);
}
