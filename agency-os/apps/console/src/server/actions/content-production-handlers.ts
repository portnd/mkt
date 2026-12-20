import { z } from 'zod';
import type { ApiClient } from '../api/client';
import { ApiProblem, problemMessage } from '../api/problem';
import { contentPath } from './content-handlers';
import {
  DEFAULT_HELPER_NAME,
  ORDER_BASES,
  ORDER_STYLES,
  templateKeepForm,
  templateTrialForm,
} from './content-inputs';
import { attempt, field, invalidForm, UNREACHABLE, type FormState } from './form-state';
import type { Outcome } from './handlers';
import { id } from './inputs';

/**
 * Asking Claude for ideas and for pieces (ADR 0062). Pressing a button only writes an order: Claude
 * on the agency's computer looks at the queue by itself, and its work comes back to this console.
 */

const STALE: Outcome = { state: { status: 'error', message: 'กรุณารีเฟรชหน้าแล้วลองใหม่' } };
const brandInput = z.tuple([id, id]);
const itemInput = z.tuple([id, id, id]);
/** As many as one round of ideas holds (modules/content). */
const ideaIds = z.array(id).min(1).max(48);
/** Missing on a page from before styles: the API then makes the piece in its default. */
const style = z.enum(ORDER_STYLES).optional();
/** Missing on a page from before the choice: the API then starts the piece from a template. */
const basis = z.enum(ORDER_BASES).optional();

const newPath = (tenantId: string, brandId: string) => `${contentPath(tenantId, brandId)}/new`;

export async function askForIdeas(api: ApiClient, ...raw: readonly unknown[]): Promise<Outcome> {
  const input = brandInput.safeParse(raw);
  if (!input.success) return STALE;
  const state = await attempt(
    () => api.contentProduction.askForIdeas(...input.data),
    'ส่งให้ Claude แล้ว',
  );
  return { state, revalidate: newPath(...input.data) };
}

export async function cancelIdeas(api: ApiClient, ...raw: readonly unknown[]): Promise<Outcome> {
  const input = brandInput.safeParse(raw);
  if (!input.success) return STALE;
  const state = await attempt(() => api.contentProduction.cancelIdeas(...input.data), 'ยกเลิกแล้ว');
  return { state, revalidate: newPath(...input.data) };
}

/** The picked ideas become pieces in the queue; the page then shows the work that is under way. */
export async function orderIdeas(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<Outcome> {
  const input = brandInput.safeParse([rawTenantId, rawBrandId]);
  if (!input.success) return STALE;
  const picked = ideaIds.safeParse(form.getAll('ideaIds'));
  if (!picked.success) {
    const state: FormState = { status: 'error', message: 'เลือกคอนเทนต์อย่างน้อยหนึ่งชิ้น' };
    return { state };
  }
  const styled = style.safeParse(form.get('style') ?? undefined);
  if (!styled.success) {
    const state: FormState = { status: 'error', message: 'เลือกสไตล์จากรายการ' };
    return { state };
  }
  const based = basis.safeParse(form.get('basis') ?? undefined);
  if (!based.success) {
    const state: FormState = { status: 'error', message: 'เลือกว่าจะเริ่มจากแม่แบบหรือสร้างใหม่' };
    return { state };
  }
  const state = await attempt(
    () => api.contentProduction.orderIdeas(...input.data, picked.data, styled.data, based.data),
    'ส่งให้ Claude ทำแล้ว',
  );
  return state.status === 'success'
    ? { state, redirectTo: `${contentPath(...input.data)}?stage=making` }
    : { state };
}

/** Characters as people count them (a Thai or emoji character is one), as the API does. */
function charCount(text: string): number {
  let count = 0;
  for (const _char of text) count += 1;
  return count;
}

/** What the team may tell Claude with an order (ADR 0073; the API checks the same limit). */
export const MAX_INSTRUCTION_CHARS = 600;
const instructionField = z
  .string()
  .trim()
  .refine((text) => charCount(text) <= MAX_INSTRUCTION_CHARS, {
    error: `ยาวเกินไป ไม่เกิน ${String(MAX_INSTRUCTION_CHARS)} ตัวอักษร`,
  });

/**
 * Orders a piece (again). `form` may carry `instruction`: the team's words to Claude, which Claude
 * reads first. Left empty, nothing is sent and the order is as it was.
 */
export async function orderPiece(
  api: ApiClient,
  tenantId: unknown,
  brandId: unknown,
  itemId: unknown,
  form?: FormData,
): Promise<Outcome> {
  const input = itemInput.safeParse([tenantId, brandId, itemId]);
  if (!input.success) return STALE;
  const [tenant, brand, item] = input.data;
  const said = instructionField.safeParse(form === undefined ? '' : field(form, 'instruction'));
  if (!said.success) {
    const message = said.error.issues[0]?.message ?? 'ข้อความยาวเกินไป';
    return {
      state: {
        status: 'error',
        message: 'กรุณาตรวจสอบข้อความ',
        fieldErrors: { instruction: message },
      },
    };
  }
  const instruction = said.data === '' ? undefined : said.data;
  const state = await attempt(
    () => api.contentProduction.order(tenant, brand, item, undefined, instruction),
    'ส่งให้ Claude แล้ว',
  );
  return { state, revalidate: `${contentPath(tenant, brand)}/${item}` };
}

const formOf = (form: FormData, names: readonly string[]) =>
  Object.fromEntries(names.map((name) => [name, field(form, name)]));
const templatesPath = (tenantId: string, brandId: string) =>
  `${contentPath(tenantId, brandId)}/templates`;
/** The title a trial piece carries, so the team knows it is one. */
export const trialTitle = (title: string): string => `ลองแม่แบบ: ${title}`;

/**
 * Keeps an approved piece as a template (ADR 0068): writes the order, which Claude on the agency's
 * computer turns into `templates/<name>.json`. The templates page shows it while it is prepared.
 */
export async function keepTemplate(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<Outcome> {
  const input = brandInput.safeParse([rawTenantId, rawBrandId]);
  if (!input.success) return STALE;
  const keep = templateKeepForm.safeParse(formOf(form, ['itemId', 'title', 'use', 'group']));
  if (!keep.success) return { state: invalidForm(keep.error) };
  const [tenantId, brandId] = input.data;
  const { itemId, ...words } = keep.data;
  const state = await attempt(async () => {
    await api.contentProduction.keepAsTemplate(tenantId, brandId, itemId, words);
  }, 'ส่งให้ Claude เตรียมแม่แบบแล้ว');
  return state.status === 'success'
    ? { state, redirectTo: templatesPath(tenantId, brandId) }
    : { state };
}

/**
 * A story no approved piece tells yet: a trial piece made new in the style, with the story as its
 * notes. Once the founder approves it, its page offers to keep it as a template.
 */
export async function orderTemplateTrial(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<Outcome> {
  const input = brandInput.safeParse([rawTenantId, rawBrandId]);
  if (!input.success) return STALE;
  const trial = templateTrialForm.safeParse(formOf(form, ['style', 'title', 'story']));
  if (!trial.success) return { state: invalidForm(trial.error) };
  const [tenantId, brandId] = input.data;
  let itemId: string | undefined;
  const state = await attempt(async () => {
    itemId = (
      await api.createContent(tenantId, brandId, {
        status: 'idea',
        format: 'media_set',
        channel: 'multi',
        audience: 'b2c',
        language: 'th',
        title: trialTitle(trial.data.title),
        body: '',
        hashtags: [],
        mediaLinks: [],
        trendSignalIds: [],
        mediaNotes: trial.data.story,
      })
    ).id;
    await api.contentProduction.order(tenantId, brandId, itemId, {
      style: trial.data.style,
      basis: 'new',
    });
  }, 'ส่งให้ Claude ทำชิ้นทดลองแล้ว');
  if (itemId === undefined) return { state };
  return { state, redirectTo: `${contentPath(tenantId, brandId)}/${itemId}` };
}

export async function cancelPiece(api: ApiClient, ...raw: readonly unknown[]): Promise<Outcome> {
  const input = itemInput.safeParse(raw);
  if (!input.success) return STALE;
  const [tenantId, brandId, itemId] = input.data;
  const state = await attempt(
    () => api.contentProduction.cancel(tenantId, brandId, itemId),
    'ยกเลิกแล้ว',
  );
  return { state, revalidate: `${contentPath(tenantId, brandId)}/${itemId}` };
}

// The computers that start Claude as soon as an order waits (ADR 0066).

const helperName = z
  .string()
  .trim()
  .max(80, 'ชื่อเครื่องยาวได้ไม่เกิน 80 ตัวอักษร')
  .refine((name) => !/\p{Cc}/u.test(name), 'ชื่อเครื่องต้องอยู่ในบรรทัดเดียว')
  .transform((name) => (name === '' ? DEFAULT_HELPER_NAME : name));
const helperForm = z.object({ name: helperName });

/** A form state that can carry a computer's key, to show (and copy) only this once. */
export type HelperKeyState =
  | FormState
  | {
      readonly status: 'connected';
      readonly message: string;
      readonly name: string;
      readonly token: string;
    };

export interface HelperKeyOutcome {
  readonly state: HelperKeyState;
  readonly revalidate?: string;
}

/** Where the computers are listed: the brand's settings (the workspace has no settings page). */
export const helperSettingsPath = (tenantId: string, brandId: string): string =>
  `/t/${tenantId}/brands/${brandId}/settings`;

export async function connectHelper(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<HelperKeyOutcome> {
  const input = brandInput.safeParse([rawTenantId, rawBrandId]);
  if (!input.success) return STALE;
  const parsed = helperForm.safeParse({ name: field(form, 'name') });
  if (!parsed.success) return { state: invalidForm(parsed.error) };
  const { name } = parsed.data;
  const [tenantId, brandId] = input.data;
  try {
    const connected = await api.contentProduction.connectHelper(tenantId, name);
    return {
      state: {
        status: 'connected',
        message: `เชื่อม "${connected.name}" แล้ว`,
        name: connected.name,
        token: connected.token,
      },
      revalidate: helperSettingsPath(tenantId, brandId),
    };
  } catch (error) {
    const message = !(error instanceof ApiProblem)
      ? UNREACHABLE
      : error.reason === 'too_many_helpers'
        ? 'เชื่อมได้สูงสุด 10 เครื่อง เลิกเชื่อมเครื่องที่ไม่ใช้ก่อน'
        : problemMessage(error);
    return { state: { status: 'error', message } };
  }
}

export async function disconnectHelper(
  api: ApiClient,
  ...raw: readonly unknown[]
): Promise<Outcome> {
  const input = itemInput.safeParse(raw);
  if (!input.success) return STALE;
  const [tenantId, brandId, helperId] = input.data;
  const state = await attempt(
    () => api.contentProduction.disconnectHelper(tenantId, helperId),
    'เลิกเชื่อมแล้ว',
  );
  return { state, revalidate: helperSettingsPath(tenantId, brandId) };
}
