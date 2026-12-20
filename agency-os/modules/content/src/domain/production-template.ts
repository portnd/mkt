import { AppError, err, ok, type Result } from '@agency-os/kernel';
import { charLength } from './content-item.js';

/**
 * What a template is for, as the house groups them (ADR 0068). The list lives here, not in the
 * database, which checks only the shape of the id.
 */
export const TEMPLATE_GROUPS = [
  { id: 'hook', label: 'ดึงความสนใจ' },
  { id: 'work', label: 'โชว์งาน' },
  { id: 'care', label: 'ดูแลลูกค้า' },
] as const satisfies readonly { readonly id: string; readonly label: string }[];

export type TemplateGroup = (typeof TEMPLATE_GROUPS)[number]['id'];

export const TEMPLATE_GROUP_IDS: readonly TemplateGroup[] = TEMPLATE_GROUPS.map((g) => g.id);

export const MAX_TEMPLATE_TITLE_CHARS = 60;
export const MAX_TEMPLATE_USE_CHARS = 300;
export const MAX_TEMPLATE_NAME_CHARS = 40;

/** The file name a worker saves the template under: `templates/<name>.json`. */
const TEMPLATE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Names the console's own pages take. */
const RESERVED_NAMES: readonly string[] = ['new'];

/** What the team asks for when it keeps a piece as a template, and the name it was saved under. */
export interface TemplateOrder {
  /** The name people see, in Thai. */
  readonly title: string;
  /** When Claude should start from it: the message it fits. */
  readonly use: string;
  readonly group: TemplateGroup;
  /** Set once a worker saved it. */
  readonly name?: string;
}

const invalid = (field: string, message: string) =>
  err(new AppError('VALIDATION_FAILED', message, { details: { field } }));

const isGroup = (value: string): value is TemplateGroup =>
  (TEMPLATE_GROUP_IDS as readonly string[]).includes(value);

/** The team's words, trimmed and checked; `VALIDATION_FAILED` names the field that is wrong. */
export function checkTemplateOrder(input: {
  readonly title: string;
  readonly use: string;
  readonly group: string;
}): Result<TemplateOrder, AppError> {
  const title = input.title.trim();
  const use = input.use.trim();
  if (title === '' || charLength(title) > MAX_TEMPLATE_TITLE_CHARS) {
    return invalid('title', `Name it in 1–${String(MAX_TEMPLATE_TITLE_CHARS)} characters`);
  }
  if (use === '' || charLength(use) > MAX_TEMPLATE_USE_CHARS) {
    return invalid('use', `Say when to use it in 1–${String(MAX_TEMPLATE_USE_CHARS)} characters`);
  }
  if (!isGroup(input.group)) return invalid('group', 'Pick one of the template groups');
  return ok({ title, use, group: input.group });
}

/** `VALIDATION_FAILED` unless `name` is a file name the workshop and the console both take. */
export function checkTemplateName(name: string): Result<string, AppError> {
  if (
    name.length > MAX_TEMPLATE_NAME_CHARS ||
    !TEMPLATE_NAME.test(name) ||
    RESERVED_NAMES.includes(name)
  ) {
    return invalid('name', 'Use lower-case letters, digits and single dashes, up to 40, not "new"');
  }
  return ok(name);
}
