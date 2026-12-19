import type { ReactNode } from 'react';
import type { ContentMediaFile } from '../server/api/content-media-client';
import { byUrgency, inStage } from '../server/content/stages';
import { filesText, type Piece } from './content-cards';
import { contentFormatLabel } from './content-labels';
import { PieceSpot } from './piece-spot';
import type { PostLook } from './post-look';
import type { Queue } from './queue';
import { QueueNav } from './queue-nav';
import type { ReelPiece } from './reel';
import type { Light } from './room';
import { RoomLight } from './room-light';
import { SetViewer } from './set-viewer';

/** What lights the room for a set: the clip, which opens first, else the first picture. */
export function setLight(files: readonly ContentMediaFile[], folder: string): Light | undefined {
  const file = files.find(({ kind }) => kind === 'video') ?? files[0];
  return file === undefined ? undefined : { src: `${folder}/${file.id}`, kind: file.kind };
}

/** The picture of a list's item with the tall frame of a clip, else its cover. */
const posterId = (item: Pick<Piece, 'media'>): string | undefined =>
  item.media?.storyId ?? item.media?.coverId;

/** What lights a page that lists work: the first piece that has a picture. */
export function listLight(
  items: readonly Pick<Piece, 'media'>[],
  folder: string,
): Light | undefined {
  const id = items.map(posterId).find((found) => found !== undefined);
  return id === undefined ? undefined : { src: `${folder}/${id}`, kind: 'image' };
}

/**
 * What lights all of a brand's pages: its finished work first (what the brand looks like now),
 * else any piece still in hand. Undefined for a brand with no pictures yet: the room's own colour.
 */
export function brandLight(
  items: readonly Pick<Piece, 'media' | 'status'>[],
  folder: string,
): Light | undefined {
  return listLight(inStage(items, 'ready'), folder) ?? listLight(byUrgency(items), folder);
}

/** A list's item as a poster in the reel (ADR 0057). */
export function reelPiece(
  item: Piece,
  folder: string,
  say: { readonly href: string; readonly line?: string; readonly action: string },
): ReelPiece {
  const image = posterId(item);
  const clip = item.media?.clipId;
  const files = filesText(item.media) ?? contentFormatLabel(item.format);
  const words = item.body === '' ? item.mediaNotes : item.body;
  return {
    id: item.id,
    title: item.title,
    href: say.href,
    line: say.line === undefined ? files : `${say.line} · ${files}`,
    action: say.action,
    ...(image !== undefined && { imageSrc: `${folder}/${image}` }),
    ...(clip !== undefined && { clipSrc: `${folder}/${clip}` }),
    ...(words !== undefined && { words }),
  };
}

/**
 * One piece on its own (ADR 0057): the work large on one side, its name and the decision beside.
 * The viewer tells the decision which picture or moment is on screen, so a fix can point at it.
 * The way back, and the pieces either side, sit above both.
 */
export function PiecePage({
  title,
  files,
  folder,
  downloadable,
  back,
  tag,
  about,
  queue,
  post,
  children,
}: {
  readonly title: string;
  readonly files: readonly ContentMediaFile[];
  readonly folder: string;
  readonly downloadable: boolean;
  readonly back: { readonly href: string; readonly label: string };
  readonly tag: ReactNode;
  readonly about: string;
  /** Where the piece stands among those waiting, while it waits. */
  readonly queue?: Queue;
  /** Shows the files as the post will look in its app. */
  readonly post?: PostLook;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <PieceSpot>
      <div className="mb-3">
        <QueueNav back={back} {...(queue !== undefined && { queue })} />
      </div>
      <div className="grid items-start gap-x-[clamp(20px,4vw,64px)] gap-y-5 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] app:grid-cols-[minmax(0,1.35fr)_minmax(320px,1fr)]">
        <RoomLight light={setLight(files, folder)} />
        <div className="app:sticky app:top-4">
          <SetViewer
            files={files}
            folder={folder}
            title={title}
            downloadable={downloadable}
            {...(post !== undefined && { post })}
          />
        </div>
        <div className="space-y-6 app:pt-[2dvh]">
          <div>
            <h2 className="text-4xl font-semibold break-words">{title}</h2>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted">
              {tag}
              <span>{about}</span>
            </p>
          </div>
          {children}
        </div>
      </div>
    </PieceSpot>
  );
}
