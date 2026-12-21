import type { ButtonHTMLAttributes, ReactNode } from 'react';

/**
 * Small building blocks in the shadcn/ui style (ADR 0027 §1): plain elements with Tailwind
 * classes, written into the repository and grown as pages need them.
 */

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

/**
 * What every pressable thing does under the pointer (the founder, 2026-12-20: "hover แล้วไม่มีอะไร
 * เปลี่ยนเลย"): a hand cursor, a lift and a change you cannot miss, and a press that gives a little.
 * Nothing moves for people who ask for less motion.
 */
export const PRESS =
  'cursor-pointer transition-[background-color,color,border-color,box-shadow,translate,scale] ' +
  'duration-150 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/40 active:translate-y-0 ' +
  'active:scale-[0.97] motion-reduce:transform-none motion-reduce:transition-colors';

/** A light button lights up further; an outlined one fills in, so its words turn dark. */
const FILLS = 'hover:border-ink hover:bg-ink hover:text-paper';

const BUTTON_BASE =
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2 text-base font-semibold ${PRESS} ` +
  'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 disabled:hover:shadow-none';

const BUTTON_VARIANTS: Readonly<Record<ButtonVariant, string>> = {
  primary:
    'bg-accent text-on-accent hover:bg-accent-strong hover:ring-4 hover:ring-accent/35 ' +
    'disabled:hover:ring-0',
  secondary: `border border-ink/45 text-ink ${FILLS}`,
  danger: 'bg-bad text-paper hover:ring-4 hover:ring-bad/40',
  // The quiet one still has an edge: nothing pressable is bare text (ADR 0057).
  ghost: `border border-line text-ink ${FILLS}`,
};

export function buttonClass(variant: ButtonVariant = 'primary'): string {
  return `${BUTTON_BASE} ${BUTTON_VARIANTS[variant]}`;
}

/**
 * What can be pressed looks pressable (ADR 0057): never bare or underlined text. A way somewhere
 * is a bordered pill with an arrow; a quieter one in a bar of tools is a smaller chip; an arrow
 * alone is a round, filled button. Every one is at least 44 px tall.
 */
export const GO_CLASS =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-ink/35 px-4 ' +
  `font-medium text-ink ${PRESS} ${FILLS}`;

export const CHIP_CLASS =
  'inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line px-3.5 text-sm ' +
  `text-ink ${PRESS} ${FILLS}`;

export const ROUND_CLASS =
  'grid size-11 shrink-0 place-items-center rounded-full border border-ink/35 bg-raised ' +
  `text-ink ${PRESS} ${FILLS}`;

/** A round arrow that cannot go anywhere: there, but plainly out of use. */
export const ROUND_OFF_CLASS =
  'grid size-11 shrink-0 place-items-center rounded-full border border-line text-muted opacity-40';

/** Line drawings for controls, 24 × 24. */
export const ICON = {
  back: 'M19 12H5M11 6l-6 6 6 6',
  home: 'M4 11l8-7 8 7M6 10v10h4v-6h4v6h4V10',
  forward: 'M5 12h14M13 6l6 6-6 6',
  previous: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  out: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  signOut: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  add: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  compare: 'M8 4v16M16 4v16M4 8h4M16 16h4',
  people:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M21.5 20a6.5 6.5 0 0 0-4-6',
  swap: 'M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  check: 'M5 12.5l4.5 4.5L19 7',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  clock: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  power: 'M12 3v8M6.5 6.5a8 8 0 1 0 11 0',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  picture: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9.5h.01',
  template: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  bookmark: 'M6 4h12v17l-6-4-6 4z',
} as const;

export function Icon({
  path,
  className = 'size-5',
}: {
  readonly path: string;
  readonly className?: string;
}): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`${className} shrink-0 fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]`}
    >
      <path d={path} />
    </svg>
  );
}

/** One word in a row of links: the open one is bright, the rest wait. */
export const rowLink = (current: boolean): string =>
  `-mx-2.5 flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 whitespace-nowrap transition-colors focus-visible:-outline-offset-3 hover:bg-ink/10 ${
    current ? 'font-semibold text-ink' : 'text-muted hover:text-ink'
  }`;

/** A word in the top bar: as quiet as a row link, and it shows the same pill under the pointer. */
export const BAR_LINK =
  '-mx-2.5 inline-flex min-h-11 cursor-pointer items-center rounded-full px-2.5 text-muted ' +
  'transition-colors hover:bg-ink/10 hover:text-ink';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
}

export function Button({ variant = 'primary', className, type, ...rest }: ButtonProps): ReactNode {
  return (
    <button
      type={type ?? 'button'}
      className={`${buttonClass(variant)} ${className ?? ''}`}
      {...rest}
    />
  );
}

/**
 * A file picker: its "choose files" part is a real bordered pill at least 44 px tall, so it never
 * reads as a text field (ADR 0057).
 */
export const FILE_INPUT_CLASS =
  'block w-full text-base text-muted cursor-pointer ' +
  'file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-full file:border file:border-solid ' +
  'file:border-ink/45 file:bg-raised file:px-5 file:py-2 file:text-base file:font-semibold ' +
  'file:text-ink hover:file:border-ink disabled:cursor-not-allowed disabled:opacity-60';

export const INPUT_CLASS =
  'block min-h-11 w-full rounded-xl border border-ink/45 bg-panel px-3 py-2 text-base text-ink ' +
  'placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 ' +
  'focus:ring-accent/40 aria-[invalid=true]:border-bad';

export function Card({
  children,
  title,
}: {
  readonly children: ReactNode;
  readonly title?: string;
}): ReactNode {
  return (
    <section className="rounded-2xl border border-line bg-panel p-5">
      {title === undefined ? null : (
        <h2 className="mb-4 text-xl leading-snug font-semibold text-ink">{title}</h2>
      )}
      {children}
    </section>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  readonly title: string;
  readonly description?: string;
  readonly actions?: ReactNode;
}): ReactNode {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-3xl font-semibold text-ink">{title}</h1>
        {description === undefined ? null : <p className="mt-1 text-muted">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

/** The space around a page that has no brand menu beside it. */
export function PageFrame({ children }: { readonly children: ReactNode }): ReactNode {
  return <div className="mx-auto max-w-[1240px] px-4 py-8 sm:px-8">{children}</div>;
}

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const TONES: Readonly<Record<Tone, string>> = {
  neutral: 'bg-panel text-ink',
  success: 'bg-ok-soft text-ok',
  warning: 'bg-warn-soft text-warn',
  danger: 'bg-bad-soft text-bad',
  info: 'bg-accent-soft text-accent',
};

export function Badge({
  tone = 'neutral',
  children,
}: {
  readonly tone?: Tone;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 text-xs leading-6 font-semibold ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

export function EmptyState({ children }: { readonly children: ReactNode }): ReactNode {
  return (
    <p className="rounded-xl border border-dashed border-ink/35 p-6 text-center text-muted">
      {children}
    </p>
  );
}

/** A labelled form control with its error, wired for screen readers. */
export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly error: string | undefined;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-semibold text-ink">
        {label}
      </label>
      {children}
      {hint === undefined ? null : <p className="text-xs text-muted">{hint}</p>}
      {error === undefined ? null : (
        <p id={`${id}-error`} className="text-xs text-bad">
          {error}
        </p>
      )}
    </div>
  );
}

type DescribedBy =
  | { readonly 'aria-invalid': false }
  | { readonly 'aria-invalid': true; readonly 'aria-describedby': string };

/** Props that link a control to its {@link Field} error. */
export function describedBy(id: string, error: string | undefined): DescribedBy {
  return error === undefined
    ? { 'aria-invalid': false }
    : { 'aria-invalid': true, 'aria-describedby': `${id}-error` };
}
