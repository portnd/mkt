'use client';

import { useRef, useState, useTransition, type ReactNode } from 'react';
import { IDLE, type FormState } from '../../server/actions/form-state';
import type { ContentMediaFile, MediaOrigin } from '../../server/api/content-media-client';
import { Button, EmptyState, FILE_INPUT_CLASS, INPUT_CLASS } from '../components';
import { MediaFigure, originLabel } from '../content-media';
import { FormNotice } from './form-notice';

const ORIGINS: readonly MediaOrigin[] = ['real', 'design', 'ai_generated'];
const ACCEPTED = 'image/jpeg,image/png,video/mp4,video/quicktime';
const MAX_BYTES = { image: 8 * 1024 * 1024, video: 200 * 1024 * 1024 };

const failed = (message: string): FormState => ({ status: 'error', message });

/** Sends one file; its id, or the Thai reason it was refused. */
async function upload(folder: string, file: File, origin: MediaOrigin): Promise<string> {
  const response = await fetch(`${folder}?origin=${origin}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
  });
  const answer = (await response.json().catch(() => ({}))) as { id?: string; message?: string };
  if (response.ok && answer.id !== undefined) return answer.id;
  throw new Error(answer.message ?? 'ส่งไฟล์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
}

/**
 * Uploads, orders and removes the files of a post that is still being written. Each change saves
 * at once. A file taken off the post stays in the brand's library.
 */
export function ContentMediaForm({
  files,
  library,
  folder,
  maxFiles,
  action,
}: {
  readonly files: readonly ContentMediaFile[];
  readonly library: readonly ContentMediaFile[];
  readonly folder: string;
  /** Ten for a post; a whole set holds more (ADR 0055). */
  readonly maxFiles: number;
  readonly action: (assetIds: readonly string[]) => Promise<FormState>;
}): ReactNode {
  const [state, setState] = useState<FormState>(IDLE);
  const [progress, setProgress] = useState<string>();
  const [origin, setOrigin] = useState<MediaOrigin>('real');
  const [pending, startTransition] = useTransition();
  const picker = useRef<HTMLInputElement>(null);
  const ids = files.map((file) => file.id);
  const unused = library.filter((file) => !ids.includes(file.id));

  const save = (next: readonly string[]) => {
    startTransition(async () => {
      setState(await action(next));
    });
  };

  const send = () => {
    const chosen = [...(picker.current?.files ?? [])];
    if (chosen.length === 0) {
      setState(failed('เลือกไฟล์ก่อน'));
      return;
    }
    if (ids.length + chosen.length > maxFiles) {
      setState(failed(`โพสต์หนึ่งใส่ได้ไม่เกิน ${String(maxFiles)} ไฟล์`));
      return;
    }
    const heavy = chosen.find(
      (file) => file.size > (file.type.startsWith('video/') ? MAX_BYTES.video : MAX_BYTES.image),
    );
    if (heavy !== undefined) {
      setState(failed(`${heavy.name} ใหญ่เกินไป รูปไม่เกิน 8 MB วิดีโอไม่เกิน 200 MB`));
      return;
    }
    startTransition(async () => {
      const added: string[] = [];
      let problem: string | undefined;
      try {
        for (const [index, file] of chosen.entries()) {
          setProgress(`กำลังส่งไฟล์ ${String(index + 1)} จาก ${String(chosen.length)}…`);
          added.push(await upload(folder, file, origin));
        }
      } catch (error) {
        problem =
          error instanceof Error && !(error instanceof TypeError)
            ? error.message
            : 'การเชื่อมต่อขาดระหว่างส่งไฟล์ กรุณาลองใหม่อีกครั้ง';
      }
      setProgress(undefined);
      // What did arrive is kept, also when a later file failed. The same file twice is one file.
      const next = [...new Set([...ids, ...added])];
      const saved = added.length === 0 ? IDLE : await action(next);
      setState(problem === undefined || saved.status === 'error' ? saved : failed(problem));
      if (problem === undefined && picker.current !== null) picker.current.value = '';
    });
  };

  const swap = (index: number) => {
    const next = [...ids];
    next.splice(index - 1, 2, ids[index] ?? '', ids[index - 1] ?? '');
    save(next);
  };

  return (
    <div className="space-y-5">
      {files.length === 0 ? (
        <EmptyState>ยังไม่มีรูปหรือวิดีโอ อัปโหลดด้านล่าง หรือให้ Claude ทำให้</EmptyState>
      ) : (
        <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5" aria-label="สื่อของโพสต์">
          {files.map((file, index) => (
            <li key={file.id} className="space-y-2">
              <MediaFigure file={file} folder={folder} position={index + 1} />
              <div className="flex flex-wrap gap-2">
                {index === 0 ? null : (
                  <Button
                    variant="ghost"
                    disabled={pending}
                    onClick={() => {
                      swap(index);
                    }}
                  >
                    เลื่อนขึ้นก่อน
                  </Button>
                )}
                <Button
                  variant="ghost"
                  disabled={pending}
                  onClick={() => {
                    save(ids.filter((id) => id !== file.id));
                  }}
                >
                  เอาออกจากโพสต์
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
        <label className="text-sm text-ink">
          เพิ่มรูปหรือวิดีโอ
          <input
            ref={picker}
            type="file"
            multiple
            accept={ACCEPTED}
            disabled={pending}
            className={FILE_INPUT_CLASS}
          />
        </label>
        <label className="text-sm text-ink">
          ไฟล์นี้เป็น
          <select
            value={origin}
            disabled={pending}
            onChange={(event) => {
              setOrigin(event.target.value as MediaOrigin);
            }}
            className={INPUT_CLASS}
          >
            {ORIGINS.map((value) => (
              <option key={value} value={value}>
                {originLabel(value)}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={pending} onClick={send}>
          {pending ? 'กำลังบันทึก…' : 'อัปโหลด'}
        </Button>
      </div>
      <p className="text-xs text-muted">
        รูป JPG หรือ PNG ไม่เกิน 8 MB วิดีโอ MP4 หรือ MOV ไม่เกิน 200 MB ใช้เฉพาะภาพที่แบรนด์มีสิทธิ์ใช้
        และคนในภาพยินยอมแล้ว
      </p>
      {progress === undefined ? <FormNotice state={state} /> : <p role="status">{progress}</p>}

      {unused.length === 0 ? null : (
        <details>
          <summary className="cursor-pointer text-sm text-accent">
            เลือกจากคลังสื่อของแบรนด์ ({unused.length})
          </summary>
          <ul
            className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5"
            aria-label="คลังสื่อ"
          >
            {unused.map((file) => (
              <li key={file.id} className="space-y-2">
                <MediaFigure file={file} folder={folder} />
                <Button
                  variant="ghost"
                  disabled={pending || ids.length >= maxFiles}
                  onClick={() => {
                    save([...ids, file.id]);
                  }}
                >
                  ใส่ในโพสต์
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
