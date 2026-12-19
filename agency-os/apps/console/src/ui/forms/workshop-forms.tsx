'use client';

import { useId, useRef, useState, useTransition, type ReactNode, type SubmitEvent } from 'react';
import type { UsesAnswer } from '../../server/actions/content-workshop-handlers';
import { IDLE, type FormState } from '../../server/actions/form-state';
import { sha256Of } from '../../server/content/sha256';
import {
  ADD_ACCEPT,
  addSource,
  MAX_ADD_BYTES,
  placeFor,
  type AddFolder,
  type Uses,
} from '../../server/content/workshop';
import {
  Button,
  describedBy,
  Field,
  FILE_INPUT_CLASS,
  Icon,
  ICON,
  INPUT_CLASS,
} from '../components';
import { FormNotice } from './form-notice';

/** The team's own hands on a brand's workshop (ADR 0067): add files, take one out. */

const failed = (message: string): FormState => ({ status: 'error', message });

/** One line on where a file is used, or that nothing uses it. */
export function usesLine(uses: Uses): string {
  const parts = [
    ...(uses.posts === 0 ? [] : [`ชิ้นที่ทำแล้ว ${String(uses.posts)} ชิ้น`]),
    ...(uses.templates.length === 0 ? [] : [`แม่แบบ: ${uses.templates.join(', ')}`]),
  ];
  return parts.length === 0 ? 'ยังไม่มีชิ้นงานหรือแม่แบบไหนใช้ไฟล์นี้' : `${parts.join(' / ')} ใช้ไฟล์นี้อยู่`;
}

interface FileRef {
  readonly path: string;
  readonly sha256: string;
}

/**
 * Takes a file out for good, after the person saw what goes and where it is used. A picture's
 * cut-out goes with it.
 */
export function WorkshopRemoveButton({
  name,
  files,
  findUses,
  remove,
}: {
  /** What the person calls it, e.g. the picture's id. */
  readonly name: string;
  /** The file first, then its cut-out when it has one. */
  readonly files: readonly FileRef[];
  readonly findUses: (path: string) => Promise<UsesAnswer>;
  readonly remove: (files: readonly FileRef[]) => Promise<FormState>;
}): ReactNode {
  const [asked, setAsked] = useState<UsesAnswer>();
  const [state, setState] = useState<FormState>(IDLE);
  const [pending, startTransition] = useTransition();
  const [first] = files;
  if (first === undefined) return null;
  const what = files.length > 1 ? `${name} และภาพตัดพื้น` : name;

  const ask = () => {
    setState(IDLE);
    startTransition(async () => {
      setAsked(await findUses(first.path));
    });
  };
  const confirm = () => {
    startTransition(async () => {
      const done = await remove(files);
      setState(done);
      if (done.status === 'success') setAsked(undefined);
    });
  };

  if (asked === undefined) {
    return (
      <div className="space-y-2">
        <Button variant="ghost" disabled={pending} onClick={ask} className="w-full">
          <Icon path={ICON.trash} className="size-4" />
          {pending ? 'กำลังดูว่าใช้ที่ไหน…' : 'ลบ'}
        </Button>
        <FormNotice state={state} />
      </div>
    );
  }
  return (
    <div
      role="group"
      aria-label={`ยืนยันการลบ ${name}`}
      className="space-y-3 rounded-xl border border-bad p-3"
    >
      <p className="text-sm font-semibold text-ink">ลบ {what} ลบแล้วกู้คืนไม่ได้</p>
      <p className="text-sm text-muted">
        {asked.status === 'found' ? usesLine(asked) : `ดูไม่ได้ว่าใช้ที่ไหนบ้าง: ${asked.message}`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" disabled={pending} onClick={confirm}>
          <Icon path={ICON.trash} className="size-4" />
          {pending ? 'กำลังลบ…' : 'ลบเลย'}
        </Button>
        <Button
          variant="ghost"
          disabled={pending}
          onClick={() => {
            setAsked(undefined);
            setState(IDLE);
          }}
        >
          <Icon path={ICON.close} className="size-4" />
          ไม่ลบ
        </Button>
      </div>
      <FormNotice state={state} />
    </div>
  );
}

/** Sends one file; the Thai reason when it was refused. */
async function send(folder: string, path: string, sha256: string, bytes: ArrayBuffer) {
  const query = new URLSearchParams({ path, sha256 });
  const response = await fetch(`${folder}/workshop?${query.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: bytes,
  });
  if (response.ok) return;
  const answer = (await response.json().catch(() => ({}))) as { message?: string };
  throw new Error(answer.message ?? 'ส่งไฟล์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
}

interface Chosen {
  readonly file: File;
  readonly bytes: ArrayBuffer;
  readonly sha256: string;
  readonly folder: AddFolder;
  readonly path: string;
}

/** Reads and names every chosen file before anything is sent; the first problem, if any. */
async function prepare(files: readonly File[], taken: ReadonlySet<string>) {
  const chosen: Chosen[] = [];
  for (const file of files) {
    if (file.size > MAX_ADD_BYTES) return `${file.name} ใหญ่เกิน 50 MB`;
    const bytes = await file.arrayBuffer();
    const sha256 = await sha256Of(new Uint8Array(bytes));
    const place = placeFor(file.name, sha256);
    if (place === undefined) {
      return `${file.name} ใช้ไม่ได้ รับเฉพาะรูป JPG PNG วิดีโอ MP4 MOV และเพลง MP3 M4A`;
    }
    const name = place.path.slice(place.folder.length + 1);
    if (taken.has(place.path) || chosen.some((one) => one.path === place.path)) {
      return `มีไฟล์ชื่อ ${name} อยู่แล้ว เปลี่ยนชื่อไฟล์แล้วลองใหม่`;
    }
    chosen.push({ file, bytes, sha256, ...place });
  }
  return chosen;
}

/**
 * Adds pictures and clips to `raw/` and songs to `music/`, and notes where they came from. Claude
 * finishes raw material before it is used.
 */
export function WorkshopAddForm({
  folder,
  taken,
  record,
}: {
  /** Where the workshop route of this brand is. */
  readonly folder: string;
  /** Paths already in the workshop, to refuse a second file of the same name. */
  readonly taken: readonly string[];
  readonly record: (added: {
    readonly folder: AddFolder;
    readonly names: readonly string[];
    readonly source: unknown;
  }) => Promise<FormState>;
}): ReactNode {
  const id = useId();
  const [state, setState] = useState<FormState>(IDLE);
  const [progress, setProgress] = useState<string>();
  const [from, setFrom] = useState<'ours' | 'stock'>('ours');
  const [pending, startTransition] = useTransition();
  const picker = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const errors = state.status === 'error' ? (state.fieldErrors ?? {}) : {};

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => {
      const value = data.get(name);
      return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
    };
    const source = addSource.safeParse({
      from,
      page: text('page'),
      licence: text('licence'),
      shows: text('shows'),
    });
    const files = [...(picker.current?.files ?? [])];
    if (files.length === 0) {
      setState(failed('เลือกไฟล์ก่อน'));
      return;
    }
    if (!source.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of source.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
      setState({ status: 'error', message: 'กรุณาตรวจสอบข้อมูลที่กรอก', fieldErrors });
      return;
    }
    startTransition(async () => {
      setProgress('กำลังอ่านไฟล์…');
      const chosen = await prepare(files, new Set(taken));
      if (typeof chosen === 'string') {
        setProgress(undefined);
        setState(failed(chosen));
        return;
      }
      const sent: Chosen[] = [];
      let problem: string | undefined;
      try {
        for (const [index, one] of chosen.entries()) {
          setProgress(`กำลังส่งไฟล์ ${String(index + 1)} จาก ${String(chosen.length)}…`);
          await send(folder, one.path, one.sha256, one.bytes);
          sent.push(one);
        }
      } catch (error) {
        problem =
          error instanceof Error && !(error instanceof TypeError)
            ? error.message
            : 'การเชื่อมต่อขาดระหว่างส่งไฟล์ กรุณาลองใหม่อีกครั้ง';
      }
      setProgress(undefined);
      // What did arrive is noted, also when a later file failed.
      let saved: FormState = IDLE;
      for (const place of ['raw', 'music'] as const) {
        const names = sent
          .filter((one) => one.folder === place)
          .map((one) => one.path.slice(place.length + 1));
        if (names.length === 0) continue;
        const noted = await record({ folder: place, names, source: source.data });
        if (saved.status !== 'error') saved = noted;
      }
      setState(problem === undefined || saved.status === 'error' ? saved : failed(problem));
      if (problem === undefined) form.current?.reset();
    });
  };

  const choice = (value: 'ours' | 'stock', label: string) => (
    <label
      className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm ${
        from === value ? 'border-ink font-semibold text-ink' : 'border-line text-muted'
      }`}
    >
      <input
        type="radio"
        name="from"
        value={value}
        checked={from === value}
        disabled={pending}
        onChange={() => {
          setFrom(value);
        }}
        className="size-4 accent-current"
      />
      {label}
    </label>
  );

  return (
    <form ref={form} onSubmit={submit} className="space-y-4" noValidate>
      <p className="text-sm text-muted">
        ไฟล์ใหม่เข้าไปที่ข้อมูลดิบก่อน Claude จะแต่งให้เรียบร้อยแล้วจึงนำไปใช้ เพลงเข้าไปที่เพลง
      </p>
      <Field
        id={`${id}-files`}
        label="เลือกไฟล์"
        hint="รูป JPG PNG วิดีโอ MP4 MOV เพลง MP3 M4A ไฟล์ละไม่เกิน 50 MB"
        error={undefined}
      >
        <input
          id={`${id}-files`}
          ref={picker}
          type="file"
          multiple
          accept={ADD_ACCEPT}
          disabled={pending}
          className={FILE_INPUT_CLASS}
        />
      </Field>
      <fieldset className="space-y-2">
        <legend className="font-semibold text-ink">ไฟล์นี้มาจากไหน</legend>
        <div className="flex flex-wrap gap-2">
          {choice('ours', 'ร้านถ่ายเอง')}
          {choice('stock', 'จากคลังฟรี')}
        </div>
      </fieldset>
      {from === 'stock' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={`${id}-page`} label="ลิงก์หน้าที่มา" error={errors['page']}>
            <input
              id={`${id}-page`}
              name="page"
              type="url"
              inputMode="url"
              placeholder="https://unsplash.com/photos/…"
              disabled={pending}
              className={INPUT_CLASS}
              {...describedBy(`${id}-page`, errors['page'])}
            />
          </Field>
          <Field id={`${id}-licence`} label="สัญญาอนุญาต" error={errors['licence']}>
            <input
              id={`${id}-licence`}
              name="licence"
              placeholder="เช่น Unsplash License"
              disabled={pending}
              className={INPUT_CLASS}
              {...describedBy(`${id}-licence`, errors['licence'])}
            />
          </Field>
        </div>
      ) : null}
      <Field id={`${id}-shows`} label="ในไฟล์มีอะไร (ไม่ใส่ก็ได้)" error={errors['shows']}>
        <input
          id={`${id}-shows`}
          name="shows"
          placeholder="เช่น มือลูกค้า เล็บสีชมพู"
          disabled={pending}
          className={INPUT_CLASS}
          {...describedBy(`${id}-shows`, errors['shows'])}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        <Icon path={ICON.add} className="size-4" />
        {pending ? 'กำลังเพิ่ม…' : 'เพิ่มไฟล์'}
      </Button>
      {progress === undefined ? <FormNotice state={state} /> : <p role="status">{progress}</p>}
    </form>
  );
}
