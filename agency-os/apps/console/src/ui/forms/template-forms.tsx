'use client';

import { useState, type ReactNode } from 'react';
import {
  MAX_TEMPLATE_STORY_CHARS,
  MAX_TEMPLATE_TITLE_CHARS,
  MAX_TEMPLATE_USE_CHARS,
  ORDER_STYLES,
  TEMPLATE_GROUPS,
} from '../../server/actions/content-inputs';
import type { FormState } from '../../server/actions/form-state';
import { groupLabel } from '../../server/content/workshop';
import { Button, describedBy, Field, Icon, ICON, INPUT_CLASS } from '../components';
import { styleLabel } from '../content-labels';
import { FormNotice } from './form-notice';
import { fieldError, useActionForm, type FormAction } from './use-action-form';

/** Making a new template (ADR 0068): keep an approved piece, or order a trial of a new story. */

/** An approved piece the team may keep, as the picker shows it. */
export interface KeepablePiece {
  readonly id: string;
  readonly title: string;
  /** Its first picture, or its clip, under the brand's media folder; none shows its title alone. */
  readonly cover?: { readonly src: string; readonly clip: boolean } | undefined;
  /** When it was approved, as the page says it. */
  readonly when?: string | undefined;
}

const TEXTAREA_CLASS = `${INPUT_CLASS} min-h-24 leading-relaxed`;
const STEP_CLASS = 'text-xl font-semibold text-ink';

function Cover({ piece }: { readonly piece: KeepablePiece }): ReactNode {
  const fill = 'h-full w-full object-cover';
  if (piece.cover === undefined) {
    return (
      <span className="flex h-full items-end p-2 text-xs leading-snug text-muted">
        {piece.title}
      </span>
    );
  }
  return piece.cover.clip ? (
    <video
      src={`${piece.cover.src}#t=0.5`}
      preload="metadata"
      muted
      playsInline
      aria-hidden="true"
      className={fill}
    />
  ) : (
    <img src={piece.cover.src} alt="" loading="lazy" className={fill} />
  );
}

/** Picks one approved piece, names it and says when to use it; Claude then prepares the file. */
export function KeepTemplateForm({
  action,
  pieces,
  chosen,
}: {
  readonly action: FormAction<FormState>;
  readonly pieces: readonly KeepablePiece[];
  /** The piece the page was opened for, from its own page. */
  readonly chosen?: string | undefined;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action);
  const [picked, setPicked] = useState(
    pieces.some((piece) => piece.id === chosen) ? chosen : undefined,
  );
  const pieceError = fieldError(state, 'itemId');
  const titleError = fieldError(state, 'title');
  const useError = fieldError(state, 'use');
  const groupError = fieldError(state, 'group');
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-8" noValidate>
      <fieldset className="space-y-3" {...describedBy('keep-piece', pieceError)}>
        <legend className={STEP_CLASS}>1. เลือกชิ้นต้นแบบ</legend>
        <p className="text-muted">เฉพาะชิ้นที่อนุมัติแล้วและยังไม่ได้เป็นแม่แบบ</p>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {pieces.map((piece) => {
            const on = picked === piece.id;
            return (
              <li key={piece.id}>
                <label
                  className={`group block cursor-pointer rounded-2xl p-1 transition-colors hover:bg-ink/10 ${
                    on ? 'bg-ink/15 ring-2 ring-ink' : ''
                  }`}
                >
                  <input
                    type="radio"
                    name="itemId"
                    value={piece.id}
                    checked={on}
                    onChange={() => {
                      setPicked(piece.id);
                    }}
                    className="sr-only"
                  />
                  <span className="relative block aspect-9/16 overflow-hidden rounded-xl bg-panel">
                    <Cover piece={piece} />
                    {on ? (
                      <span className="absolute top-2 right-2 grid size-8 place-items-center rounded-full bg-ink text-paper">
                        <Icon path={ICON.check} className="size-5" />
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-1.5 block px-1 text-sm leading-snug text-ink">
                    {piece.title}
                  </span>
                  {piece.when === undefined ? null : (
                    <span className="block px-1 text-xs text-muted">{piece.when}</span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
        {pieceError === undefined ? null : (
          <p id="keep-piece-error" className="text-sm text-bad">
            {pieceError}
          </p>
        )}
      </fieldset>

      <fieldset className="space-y-4">
        <legend className={STEP_CLASS}>2. ตั้งชื่อและบอกว่าใช้เมื่อไหร่</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="keep-title" label="ชื่อแม่แบบ" error={titleError}>
            <input
              id="keep-title"
              name="title"
              required
              maxLength={MAX_TEMPLATE_TITLE_CHARS}
              placeholder="ถาม-ตอบราคา"
              className={INPUT_CLASS}
              {...describedBy('keep-title', titleError)}
            />
          </Field>
          <Field id="keep-group" label="กลุ่ม" error={groupError}>
            <select
              id="keep-group"
              name="group"
              defaultValue={TEMPLATE_GROUPS[0]}
              className={INPUT_CLASS}
              {...describedBy('keep-group', groupError)}
            >
              {TEMPLATE_GROUPS.map((group) => (
                <option key={group} value={group}>
                  {groupLabel(group)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field
          id="keep-use"
          label="ใช้เมื่อ"
          hint="Claude เลือกแม่แบบจากข้อนี้ เขียนว่าเรื่องแบบไหนควรใช้แม่แบบนี้"
          error={useError}
        >
          <textarea
            id="keep-use"
            name="use"
            required
            maxLength={MAX_TEMPLATE_USE_CHARS}
            rows={3}
            placeholder="ลูกค้ากังวลเรื่องราคา บอกว่ารวมอะไรบ้าง ไม่มีบวกเพิ่ม"
            className={TEXTAREA_CLASS}
            {...describedBy('keep-use', useError)}
          />
        </Field>
      </fieldset>

      <section className="space-y-3">
        <h3 className={STEP_CLASS}>3. ยืนยัน</h3>
        <p className="rounded-2xl border border-line bg-panel px-4 py-3 text-ink">
          ลำดับหน้า รูป จังหวะ และเพลงของชิ้นนี้จะถูกล็อกไว้ Claude บนเครื่องที่ทำงานจะเตรียมแม่แบบให้ ใช้เวลาไม่กี่นาที
          แล้วแม่แบบจะขึ้นในรายการว่า “ใช้อยู่”
        </p>
        <FormNotice state={state} />
        <Button type="submit" disabled={pending}>
          <span className="inline-flex items-center gap-2">
            <Icon path={ICON.template} className="size-5" />
            {pending ? 'กำลังส่ง…' : 'เก็บเป็นแม่แบบ'}
          </span>
        </Button>
      </section>
    </form>
  );
}

/** A story no approved piece tells yet: Claude makes one trial piece, reviewed as any other. */
export function TemplateTrialForm({
  action,
}: {
  readonly action: FormAction<FormState>;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action);
  const styleError = fieldError(state, 'style');
  const titleError = fieldError(state, 'title');
  const storyError = fieldError(state, 'story');
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="trial-style" label="สไตล์" error={styleError}>
          <select
            id="trial-style"
            name="style"
            defaultValue={ORDER_STYLES[0]}
            className={INPUT_CLASS}
            {...describedBy('trial-style', styleError)}
          >
            {ORDER_STYLES.map((style) => (
              <option key={style} value={style}>
                {styleLabel(style)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="trial-title" label="ชื่อแม่แบบ" error={titleError}>
          <input
            id="trial-title"
            name="title"
            required
            maxLength={MAX_TEMPLATE_TITLE_CHARS}
            placeholder="ก่อน-หลัง"
            className={INPUT_CLASS}
            {...describedBy('trial-title', titleError)}
          />
        </Field>
      </div>
      <Field id="trial-story" label="เรื่องเดินยังไง" error={storyError}>
        <textarea
          id="trial-story"
          name="story"
          required
          maxLength={MAX_TEMPLATE_STORY_CHARS}
          rows={4}
          placeholder="หน้าแรกเล็บเก่าที่ลอก หน้าสองมือหลังทำ หน้าสุดท้ายราคา"
          className={TEXTAREA_CLASS}
          {...describedBy('trial-story', storyError)}
        />
      </Field>
      <p className="rounded-2xl border border-line bg-panel px-4 py-3 text-ink">
        Claude จะทำชิ้นทดลอง 1 ชิ้น แล้วส่งเข้าตรวจตามปกติ ถ้าคุณอนุมัติ หน้าชิ้นงานจะมีปุ่ม “เก็บเป็นแม่แบบ” ให้กดต่อ
      </p>
      <FormNotice state={state} />
      <Button type="submit" disabled={pending}>
        <span className="inline-flex items-center gap-2">
          <Icon path={ICON.add} className="size-5" />
          {pending ? 'กำลังส่ง…' : 'สั่งทำชิ้นทดลอง'}
        </span>
      </Button>
    </form>
  );
}
