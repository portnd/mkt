import type { ContentItem, ContentStatus } from '../api/client';
import { queueOf, type Queue } from '../../ui/queue';

/** Where a piece of work stands, in the words the team uses (ADR 0055): five steps to a file. */

export const STAGES = ['making', 'team', 'client', 'fix', 'ready'] as const;
export type Stage = (typeof STAGES)[number];

const STAGE_OF: Readonly<Record<ContentStatus, Stage | undefined>> = {
  idea: 'making',
  draft: 'making',
  in_review: 'team',
  client_review: 'client',
  changes_requested: 'fix',
  approved: 'ready',
  scheduled: 'ready',
  published: 'ready',
  archived: undefined,
};

export const STAGE_LABEL: Readonly<Record<Stage, string>> = {
  making: 'กำลังผลิต',
  team: 'รอเราตรวจ',
  client: 'รอลูกค้าอนุมัติ',
  fix: 'ต้องแก้',
  ready: 'พร้อมใช้',
};

export const stageOf = (status: ContentStatus): Stage | undefined => STAGE_OF[status];

export function inStage<T extends Pick<ContentItem, 'status'>>(
  items: readonly T[],
  stage: Stage,
): T[] {
  return items.filter((item) => stageOf(item.status) === stage);
}

/** Work in hand, what waits for the team first; finished and shelved pieces are left out. */
export function byUrgency<T extends Pick<ContentItem, 'status'>>(items: readonly T[]): T[] {
  return (['team', 'fix', 'client', 'making'] as const).flatMap((stage) => inStage(items, stage));
}

export function countStages(
  items: readonly Pick<ContentItem, 'status'>[],
): Readonly<Record<Stage, number>> {
  const counts = { making: 0, team: 0, client: 0, fix: 0, ready: 0 };
  for (const item of items) {
    const stage = stageOf(item.status);
    if (stage !== undefined) counts[stage] += 1;
  }
  return counts;
}

/** The step asked for in the address; anything else shows all the work in hand. */
export function parseStage(
  value: string | readonly string[] | undefined,
): Exclude<Stage, 'ready'> | undefined {
  return (['making', 'team', 'client', 'fix'] as const).find((stage) => stage === value);
}

/** What a ready set can be narrowed to. */
export const FILE_USES = ['clip', 'feed', 'story'] as const;
export type FileUse = (typeof FILE_USES)[number];

export function parseFileUse(value: string | readonly string[] | undefined): FileUse | undefined {
  return FILE_USES.find((use) => use === value);
}

export function hasUse(item: Pick<ContentItem, 'media'>, use: FileUse): boolean {
  const { media } = item;
  if (media === undefined) return false;
  return { clip: media.clips, feed: media.feed, story: media.stories }[use] > 0;
}

/**
 * Where a piece stands among those at the same step, in the order the list shows them, with the
 * pieces either side: previous and next without going back to the list each time (founder, 20 Dec
 * 2026). Undefined for a piece that is archived, which belongs to no step.
 */
export function neighboursOf(
  items: readonly Pick<ContentItem, 'id' | 'status'>[],
  piece: Pick<ContentItem, 'id' | 'status'>,
  href: (id: string) => string,
): Queue | undefined {
  const stage = stageOf(piece.status);
  return stage === undefined ? undefined : queueOf(inStage(items, stage), piece.id, href);
}
