'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type { ContentMediaFile } from '../server/api/content-media-client';
import { FILE_USES, type FileUse } from '../server/content/stages';
import { Badge, EmptyState, GO_CLASS, ROUND_CLASS } from './components';
import { clipLength, originLabel } from './content-media';
import { placeWords, spotOf, useAim, useSetSpot, withPlace } from './piece-spot';
import { FeedCard, TallFrame } from './post-frame';
import { postShape, type PostLook } from './post-look';
import { PostVideo } from './post-video';

const USE_LABEL: Readonly<Record<FileUse, string>> = {
  clip: 'คลิป',
  feed: 'ภาพฟีด',
  story: 'สตอรี่',
};

const within = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * A file that takes a mark while a note is written: a press marks the place the note is about.
 * From the keyboard the mark goes to the middle.
 */
function Aim({
  fileId,
  fill = false,
  children,
}: {
  readonly fileId: string;
  /** The file fills its frame (the tall screen). */
  readonly fill?: boolean;
  readonly children: ReactNode;
}): ReactNode {
  const { aiming, point, setPoint } = useAim();
  const marked = point?.fileId === fileId ? point : undefined;
  return (
    <div className={fill ? 'absolute inset-0' : 'relative max-w-full'}>
      {children}
      {aiming ? (
        <button
          type="button"
          aria-label="แตะตรงที่อยากให้แก้"
          className="absolute inset-0 z-[25] cursor-crosshair"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const pressed = event.detail > 0 && box.width > 0 && box.height > 0;
            setPoint({
              fileId,
              x: pressed ? within((event.clientX - box.left) / box.width) : 0.5,
              y: pressed ? within((event.clientY - box.top) / box.height) : 0.5,
            });
          }}
        />
      ) : null}
      {marked === undefined ? null : (
        <span
          aria-hidden="true"
          data-testid="mark"
          className="pointer-events-none absolute z-[26] size-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-ink bg-paper/25 shadow-[0_0_0_2px_#0009]"
          style={{ left: `${String(marked.x * 100)}%`, top: `${String(marked.y * 100)}%` }}
        />
      )}
    </div>
  );
}

function Glyph({ path }: { readonly path: string }): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-5 shrink-0 fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]"
    >
      <path d={path} />
    </svg>
  );
}

/** A round arrow to the file before or after: large enough for a thumb. */
function Step({
  label,
  disabled,
  onClick,
  path,
}: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
  readonly path: string;
}): ReactNode {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`${ROUND_CLASS} cursor-pointer disabled:cursor-default disabled:border-line disabled:bg-transparent disabled:text-muted disabled:opacity-40 disabled:hover:translate-y-0 disabled:hover:border-line disabled:hover:bg-transparent disabled:hover:text-muted disabled:hover:shadow-none disabled:active:scale-100`}
    >
      <Glyph path={path} />
    </button>
  );
}

/** One side of a two-way switch: the side that is on stands out. */
function Choice({
  pressed,
  onClick,
  path,
  children,
}: {
  readonly pressed: boolean;
  readonly onClick: () => void;
  readonly path: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full px-4 font-medium whitespace-nowrap ${
        pressed ? 'bg-ink text-paper' : 'text-muted hover:text-ink'
      }`}
    >
      <Glyph path={path} />
      {children}
    </button>
  );
}

const EXTENSION: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

/**
 * A finished piece looked at one file at a time, large (ADR 0055): clip, feed images or stories,
 * as the approver decides on them. File names match the ones in the downloaded ZIP. Given how the
 * post looks, each file is shown inside its app's frame first, with the file alone one press away.
 */
export function SetViewer({
  files,
  folder,
  title,
  downloadable = false,
  post,
}: {
  readonly files: readonly ContentMediaFile[];
  readonly folder: string;
  readonly title: string;
  /** Only finished work is taken out of the system. */
  readonly downloadable?: boolean;
  /** The client sees the post as its app will show it, and no file sizes. */
  readonly post?: PostLook;
}): ReactNode {
  const groups = FILE_USES.map((use) => ({
    use,
    files: files.filter((file) => file.use === use),
  })).filter((group) => group.files.length > 0);
  const [chosen, setChosen] = useState<{ readonly use: FileUse; readonly index: number }>();
  // The moment a clip is at, kept with the clip it belongs to: another file starts with none.
  const [moment, setMoment] = useState<{ readonly id: string; readonly seconds: number }>();
  const [plain, setPlain] = useState(false);
  const setSpot = useSetSpot();
  const { point, setPointable } = useAim();
  const group = groups.find(({ use }) => use === chosen?.use) ?? groups[0];
  const index =
    group === undefined
      ? 0
      : Math.min(chosen?.use === group.use ? chosen.index : 0, group.files.length - 1);
  const file = group?.files[index];
  const name = group === undefined ? '' : `${USE_LABEL[group.use]}ที่ ${String(index + 1)}`;
  const seconds = moment !== undefined && moment.id === file?.id ? moment.seconds : undefined;
  const marked = point !== undefined && point.fileId === file?.id ? point : undefined;
  const spot =
    file === undefined
      ? undefined
      : withPlace(
          spotOf(name, file, files.length, seconds),
          marked === undefined ? undefined : placeWords(marked.x, marked.y),
        );
  const shapeNow =
    post === undefined || plain || group === undefined
      ? undefined
      : postShape(post.channel, group.use);
  const pointable = file !== undefined && (file.kind === 'image' || shapeNow === 'tall');
  useEffect(() => {
    setPointable(pointable);
  }, [pointable, setPointable]);
  useEffect(() => {
    setSpot(spot);
  }, [spot, setSpot]);
  useEffect(
    () => () => {
      setSpot(undefined);
    },
    [setSpot],
  );
  if (group === undefined) {
    // A post of words only still looks like a post.
    return post !== undefined && postShape(post.channel, undefined) === 'feed' ? (
      <FeedCard look={post} />
    ) : (
      <EmptyState>ยังไม่มีรูปหรือวิดีโอ</EmptyState>
    );
  }
  if (file === undefined) return null;
  const src = `${folder}/${file.id}`;
  const follow = (video: HTMLVideoElement): void => {
    const at = Math.floor(video.currentTime);
    setMoment((previous) =>
      previous?.id === file.id && previous.seconds === at ? previous : { id: file.id, seconds: at },
    );
  };
  const shown =
    'max-h-[62dvh] w-auto max-w-full rounded-[10px] shadow-[0_30px_90px_#000b] sm:max-h-[min(calc(100dvh-310px),860px)]';
  const shape = shapeNow;
  const alt = file.altText ?? `${title} ${name}`;
  // What is worth knowing about the file under its name: how long a clip runs; the team's size.
  const details = [
    ...(file.durationMs === undefined ? [] : [`ยาว ${clipLength(file.durationMs)} นาที`]),
    ...(post === undefined ? [`${String(file.width)}×${String(file.height)}`] : []),
  ];
  const inFrame =
    shape === 'tall' ? (
      <Aim fileId={file.id} fill>
        {file.kind === 'video' ? (
          <PostVideo
            key={file.id}
            src={src}
            label={`${title} ${name}`}
            width={file.width}
            height={file.height}
            onMoment={follow}
          />
        ) : (
          <img
            src={src}
            width={file.width}
            height={file.height}
            alt={alt}
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
      </Aim>
    ) : file.kind === 'video' ? (
      <video
        key={file.id}
        controls
        playsInline
        preload="metadata"
        src={src}
        width={file.width}
        height={file.height}
        aria-label={`${title} ${name}`}
        className="max-h-[70dvh] w-full object-contain"
        onTimeUpdate={(event) => {
          follow(event.currentTarget);
        }}
        onSeeked={(event) => {
          follow(event.currentTarget);
        }}
      />
    ) : (
      <Aim fileId={file.id}>
        <img
          src={src}
          width={file.width}
          height={file.height}
          alt={alt}
          className="max-h-[70dvh] w-full object-contain"
        />
      </Aim>
    );

  return (
    // The strip of thumbnails scrolls inside the viewer; it must not widen a phone's page.
    <section aria-label="ไฟล์ในชุดนี้" className="min-w-0 space-y-3.5">
      <div className="grid place-items-center">
        {shape === 'tall' && post !== undefined ? (
          <TallFrame
            look={post}
            {...(group.use === 'story' && {
              story: { at: index + 1, of: group.files.length },
            })}
          >
            {inFrame}
          </TallFrame>
        ) : shape === 'feed' && post !== undefined ? (
          <FeedCard look={post}>{inFrame}</FeedCard>
        ) : file.kind === 'video' ? (
          <video
            key={file.id}
            controls
            playsInline
            preload="metadata"
            src={src}
            width={file.width}
            height={file.height}
            aria-label={`${title} ${name}`}
            className={shown}
            onTimeUpdate={(event) => {
              follow(event.currentTarget);
            }}
            onSeeked={(event) => {
              follow(event.currentTarget);
            }}
          />
        ) : (
          <Aim fileId={file.id}>
            <img src={src} width={file.width} height={file.height} alt={alt} className={shown} />
          </Aim>
        )}
      </div>
      {group.files.length < 2 ? null : (
        <ul
          aria-label={`${USE_LABEL[group.use]}ทั้งหมด`}
          className="mx-auto flex w-max max-w-full gap-2 overflow-x-auto p-1 [scrollbar-width:none]"
        >
          {group.files.map((member, position) => (
            <li key={member.id} className="shrink-0">
              <button
                type="button"
                aria-label={`${USE_LABEL[group.use]}ที่ ${String(position + 1)}`}
                aria-pressed={position === index}
                onClick={() => {
                  setChosen({ use: group.use, index: position });
                }}
                className={`grid h-20 w-16 place-items-center overflow-hidden rounded-md border-2 ${
                  position === index
                    ? 'border-ink'
                    : 'border-transparent opacity-55 hover:opacity-100'
                }`}
              >
                {member.kind === 'video' ? (
                  <span className="relative h-19 w-full">
                    <video
                      src={`${folder}/${member.id}#t=0.5`}
                      preload="metadata"
                      muted
                      playsInline
                      aria-hidden="true"
                      className="h-full w-full object-cover"
                    />
                    <svg
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      className="absolute inset-0 m-auto size-6 fill-app-ink drop-shadow-[0_1px_3px_#000]"
                    >
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </span>
                ) : (
                  <img
                    src={`${folder}/${member.id}`}
                    alt=""
                    loading="lazy"
                    className="h-19 w-full object-cover"
                  />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {groups.length < 2 ? null : (
        <div
          role="group"
          aria-label="ชนิดไฟล์"
          className="relative mx-auto flex w-max max-w-full overflow-x-auto rounded-full border border-line bg-panel p-1"
        >
          {groups.map(({ use, files: members }) => (
            <button
              key={use}
              type="button"
              aria-pressed={use === group.use}
              onClick={() => {
                setChosen({ use, index: 0 });
              }}
              className={`min-h-11 shrink-0 cursor-pointer rounded-full px-[18px] whitespace-nowrap ${
                use === group.use ? 'bg-ink font-semibold text-paper' : 'text-muted hover:text-ink'
              }`}
            >
              {USE_LABEL[use]} {members.length}
            </button>
          ))}
        </div>
      )}
      <div className="mx-auto w-full max-w-xl space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-panel p-1.5">
          <div
            className={`flex items-center gap-1 max-sm:w-full ${
              group.files.length < 2 ? 'max-sm:justify-center' : 'max-sm:justify-between'
            }`}
          >
            {group.files.length < 2 ? null : (
              <Step
                label={`${USE_LABEL[group.use]}ก่อนหน้า`}
                disabled={index === 0}
                onClick={() => {
                  setChosen({ use: group.use, index: index - 1 });
                }}
                path="M15 5l-7 7 7 7"
              />
            )}
            <p aria-live="polite" className="px-2 text-center">
              <span className="block font-semibold text-ink">
                {group.files.length < 2
                  ? USE_LABEL[group.use]
                  : `${name} จาก ${String(group.files.length)}`}
              </span>
              {details.length === 0 ? null : (
                <span className="block text-sm text-muted">{details.join(' · ')}</span>
              )}
            </p>
            {group.files.length < 2 ? null : (
              <Step
                label={`${USE_LABEL[group.use]}ถัดไป`}
                disabled={index === group.files.length - 1}
                onClick={() => {
                  setChosen({ use: group.use, index: index + 1 });
                }}
                path="M9 5l7 7-7 7"
              />
            )}
          </div>
          {post !== undefined && postShape(post.channel, group.use) !== undefined ? (
            <div
              role="group"
              aria-label="ดูแบบไหน"
              className="flex rounded-full bg-film p-1 max-sm:w-full"
            >
              <Choice
                pressed={!plain}
                onClick={() => {
                  setPlain(false);
                }}
                path="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM10 18h4"
              >
                แบบโพสต์
              </Choice>
              <Choice
                pressed={plain}
                onClick={() => {
                  setPlain(true);
                }}
                path="M4 5h16v14H4zM4 15l5-5 4 4 2-2 5 5M15 9h.01"
              >
                ไฟล์อย่างเดียว
              </Choice>
            </div>
          ) : null}
        </div>
        {file.origin === 'ai_generated' || downloadable ? (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {file.origin === 'ai_generated' ? (
              <Badge tone="warning">{originLabel(file.origin)}</Badge>
            ) : null}
            {downloadable ? (
              <a
                href={src}
                download={`${group.use}-${String(index + 1)}.${EXTENSION[file.mimeType] ?? 'bin'}`}
                className={GO_CLASS}
              >
                <Glyph path="M12 4v11M7 10l5 5 5-5M5 20h14" />
                ดาวน์โหลดไฟล์นี้
              </a>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
