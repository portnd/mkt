'use client';

import Link from 'next/link';
import { useId, useState, type ReactNode } from 'react';
import { ORDER_BASES, ORDER_STYLES } from '../../server/actions/content-inputs';
import type {
  ContentIdea,
  IdeaGroup,
  OrderBasis,
} from '../../server/api/content-production-client';
import type { FormState } from '../../server/actions/form-state';
import { Button, CHIP_CLASS, GO_CLASS, Icon, ICON, INPUT_CLASS } from '../components';
import { basisLabel, styleLabel, TEMPLATE_HINT } from '../content-labels';
import { FormNotice } from './form-notice';
import { useActionForm, type FormAction } from './use-action-form';

const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');

/**
 * Ideas per customer group; ticking some, keeping or changing the style and what the pieces start
 * from, and pressing once is all an order takes (ADR 0062).
 */
export function IdeaPicker({
  groups,
  action,
  base,
}: {
  readonly groups: readonly IdeaGroup[];
  readonly action: FormAction<FormState>;
  /** The content page's address, for the pieces already ordered. */
  readonly base: string;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action, undefined, null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const styleId = useId();
  const basisId = useId();
  const hintId = useId();
  const [basis, setBasis] = useState<OrderBasis>(ORDER_BASES[0]);
  // A refresh may have brought other ideas, or somebody else ordered one meanwhile.
  const free = (group: IdeaGroup) => group.ideas.filter((idea) => idea.itemId === undefined);
  const count = groups.flatMap(free).filter((idea) => ticked.has(idea.id)).length;

  function set(ids: readonly string[], on: boolean): void {
    setTicked((before) => {
      const after = new Set(before);
      for (const id of ids) {
        if (on) after.add(id);
        else after.delete(id);
      }
      return after;
    });
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} aria-label="เลือกคอนเทนต์" className="space-y-10">
      {groups.map((group) => {
        const open = free(group).map((idea) => idea.id);
        const all = open.length > 0 && open.every((id) => ticked.has(id));
        return (
          <fieldset key={group.name} className="min-w-0">
            <legend className="float-left mb-3 text-xl leading-snug font-semibold">
              {group.name}
            </legend>
            {open.length < 2 ? null : (
              <button
                type="button"
                onClick={() => {
                  set(open, !all);
                }}
                className={`${CHIP_CLASS} float-right`}
              >
                <Icon path={all ? ICON.close : ICON.check} className="size-4" />
                {all ? 'ไม่เลือกกลุ่มนี้' : 'เลือกทั้งกลุ่ม'}
              </button>
            )}
            <ul className="clear-both grid gap-3 sm:grid-cols-2 app:grid-cols-3">
              {group.ideas.map((idea) => (
                <Idea
                  key={idea.id}
                  idea={idea}
                  base={base}
                  ticked={ticked.has(idea.id)}
                  onTick={(on) => {
                    set([idea.id], on);
                  }}
                />
              ))}
            </ul>
          </fieldset>
        );
      })}
      {/* With something ticked the order button follows the thumb: in the dock's place on a phone,
          above the dock on a wide screen (ADR 0057). */}
      <div
        data-decide={count > 0 ? '' : undefined}
        className={`z-10 flex flex-wrap items-center gap-x-5 gap-y-2 border-line bg-film py-3 ${
          count > 0
            ? 'sticky bottom-0 border-t max-sm:-mx-4 max-sm:px-4 sm:bottom-24 sm:rounded-2xl sm:border sm:px-5'
            : 'border-t'
        }`}
      >
        <p aria-live="polite" className="grow">
          {count === 0 ? 'แตะคอนเทนต์ที่อยากให้ทำ เลือกได้หลายชิ้น' : `เลือกแล้ว ${String(count)} ชิ้น`}
        </p>
        <FormNotice state={state} />
        {/* How the pieces are arranged and paced; the brand's colours and fonts come anyway. */}
        <div className="flex items-center gap-2 max-sm:w-full">
          <label htmlFor={styleId} className="shrink-0 font-semibold">
            สไตล์
          </label>
          <select
            id={styleId}
            name="style"
            defaultValue={ORDER_STYLES[0]}
            className={`${INPUT_CLASS} cursor-pointer sm:w-auto`}
          >
            {ORDER_STYLES.map((style) => (
              <option key={style} value={style}>
                {styleLabel(style)}
              </option>
            ))}
          </select>
        </div>
        {/* A template is the founder's approved story in the style; Claude makes the piece new when
            none fits the message, so the order never stops for want of one. */}
        <div className="flex flex-col gap-1 max-sm:w-full">
          <div className="flex items-center gap-2">
            <span id={basisId} className="shrink-0 font-semibold">
              เริ่มจาก
            </span>
            <div
              role="radiogroup"
              aria-labelledby={basisId}
              aria-describedby={basis === 'template' ? hintId : undefined}
              className="inline-flex gap-1 rounded-full border border-ink/45 bg-panel p-1 max-sm:grow"
            >
              {ORDER_BASES.map((value) => (
                <label
                  key={value}
                  className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full px-4 whitespace-nowrap text-ink transition-colors hover:bg-ink/25 has-checked:bg-accent has-checked:font-semibold has-checked:text-on-accent has-focus-visible:ring-2 has-focus-visible:ring-accent/40 max-sm:grow"
                >
                  <input
                    type="radio"
                    name="basis"
                    value={value}
                    checked={basis === value}
                    onChange={() => {
                      setBasis(value);
                    }}
                    className="size-4 shrink-0 accent-current focus:outline-none"
                  />
                  {basisLabel(value)}
                </label>
              ))}
            </div>
          </div>
          {basis === 'template' ? (
            <p id={hintId} className="text-sm text-muted">
              {TEMPLATE_HINT}
            </p>
          ) : null}
        </div>
        <Button type="submit" disabled={pending || count === 0} className="max-sm:w-full">
          {pending ? 'กำลังส่ง…' : 'ให้ Claude ทำ'}
        </Button>
      </div>
    </form>
  );
}

function Idea({
  idea,
  base,
  ticked,
  onTick,
}: {
  readonly idea: ContentIdea;
  readonly base: string;
  readonly ticked: boolean;
  readonly onTick: (on: boolean) => void;
}): ReactNode {
  const { itemId } = idea;
  const ordered = itemId !== undefined;
  const words = (
    <span className="min-w-0 space-y-1.5">
      <span className="block text-lg leading-snug font-semibold break-words">{idea.title}</span>
      <span className="block break-words">“{idea.hook}”</span>
      <span className="block text-sm break-words text-muted">{idea.reason}</span>
    </span>
  );
  return (
    <li
      className={`flex flex-col rounded-2xl border bg-panel ${
        ticked && !ordered
          ? 'border-accent outline-2 -outline-offset-2 outline-accent'
          : 'border-line'
      } ${ordered ? 'opacity-70' : ''}`}
    >
      {itemId !== undefined ? (
        <div className="grow p-4">
          {words}
          <Link href={`${base}/${itemId}`} className={`${GO_CLASS} mt-3 text-sm`}>
            สั่งแล้ว ดูชิ้นนี้
            <Icon path={ICON.forward} className="size-4" />
          </Link>
        </div>
      ) : (
        <label className="flex grow cursor-pointer gap-3 p-4">
          <input
            type="checkbox"
            name="ideaIds"
            value={idea.id}
            checked={ticked}
            onChange={(event) => {
              onTick(event.currentTarget.checked);
            }}
            aria-label={idea.title}
            className="mt-1 size-5 shrink-0"
          />
          {words}
        </label>
      )}
      <details className="border-t border-line px-4 text-sm">
        <summary className={`${CHIP_CLASS} my-2 cursor-pointer list-none text-muted`}>
          <Icon path={ICON.down} className="size-4" />
          ดูรายละเอียด
        </summary>
        <p className="pb-3 break-words whitespace-pre-line">{idea.brief}</p>
        {idea.sources.length === 0 ? null : (
          <p className="flex flex-wrap items-center gap-2 pb-3 text-muted">
            อ้างอิง
            {idea.sources.map((source) => (
              <a
                key={source}
                href={source}
                target="_blank"
                rel="noopener noreferrer"
                className={CHIP_CLASS}
              >
                {host(source)}
                <Icon path={ICON.out} className="size-4" />
              </a>
            ))}
          </p>
        )}
      </details>
    </li>
  );
}
