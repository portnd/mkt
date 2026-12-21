import type { Id } from '@agency-os/kernel';

export type BrandId = Id<'BrandId'>;
export type LocationId = Id<'LocationId'>;
export type RatingSnapshotId = Id<'RatingSnapshotId'>;
export type PerformancePeriodId = Id<'PerformancePeriodId'>;
export type SearchTermId = Id<'SearchTermId'>;
export type ReviewId = Id<'ReviewId'>;
export type ReviewReplyId = Id<'ReviewReplyId'>;
export type ReviewRequestId = Id<'ReviewRequestId'>;
export type AreaPageId = Id<'AreaPageId'>;
export type GeoFactCheckId = Id<'GeoFactCheckId'>;

/** Who did something: a person, an agent or the system. */
export interface ActorRef {
  readonly type: 'user' | 'agent' | 'system';
  readonly id: string;
}
