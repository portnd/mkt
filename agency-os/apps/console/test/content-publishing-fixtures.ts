import type {
  ChannelAccount,
  ChannelResult,
  ChannelResults,
  ItemPublishing,
  PostingProblem,
} from '../src/server/api/content-publishing-client';
import { ITEM } from './content-media-fixtures';

export const account = (overrides: Partial<ChannelAccount> = {}): ChannelAccount => ({
  channel: 'facebook',
  externalId: '100',
  displayName: 'ร้านหลังคา',
  status: 'active',
  autoPost: false,
  ...overrides,
});

export const problem = (overrides: Partial<PostingProblem> = {}): PostingProblem => ({
  itemId: ITEM,
  title: 'ราคาหลังคาเมทัลชีท',
  channel: 'facebook',
  status: 'needs_check',
  error: 'unknown_outcome',
  plannedAt: '2026-12-17T04:00:00.000Z',
  ...overrides,
});

export const publication = (
  overrides: Partial<NonNullable<ItemPublishing['publication']>> = {},
): NonNullable<ItemPublishing['publication']> => ({
  status: 'published',
  plannedAt: '2026-12-17T04:00:00.000Z',
  ...overrides,
});

export const channelResult = (overrides: Partial<ChannelResult> = {}): ChannelResult => ({
  channel: 'instagram',
  name: 'nailshop',
  status: 'active',
  readAt: '2026-12-28T03:00:00.000Z',
  thisWeek: { followers: 790, reach: 1200, engagements: 90 },
  lastWeek: { followers: 785, reach: 1000, engagements: 90 },
  postCount: 2,
  topPosts: [
    {
      kind: 'reel',
      excerpt: 'สีใหม่มาแล้ว',
      permalink: 'https://www.instagram.com/reel/A/',
      postedAt: '2026-12-20T03:00:00.000Z',
      metrics: { reach: 400, engagements: 52, saves: 21, shares: 6 },
    },
    { kind: 'image', postedAt: '2026-12-19T03:00:00.000Z' },
  ],
  ...overrides,
});

export const channelResults = (
  channels: readonly ChannelResult[] = [channelResult()],
): ChannelResults => ({
  week: { start: '2026-12-21', end: '2026-12-27' },
  previousWeek: { start: '2026-12-14', end: '2026-12-20' },
  postDays: 90,
  channels: [...channels],
});
