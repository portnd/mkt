import type { ApiClient } from '../api/client';
import { attempt, invalidForm, type FormState } from './form-state';
import {
  inspirationStatus,
  parseGrowthSettingsForm,
  parseInboxKeyForm,
  parseInboxQuestionForm,
  parseInspirationForm,
  parseLessonDecisionForm,
  trendStatus,
} from './growth-inputs';
import type { Outcome } from './handlers';
import { id } from './inputs';

/**
 * The work behind the Growth Content Loop's Server Actions (ADR 0040), free of Next.js. Every
 * input, ids included, is validated: a Server Action is a public POST endpoint.
 */

const BAD_REFERENCE: Outcome = {
  state: { status: 'error', message: 'รหัสอ้างอิงไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่' },
};

function ids(...values: readonly unknown[]): readonly string[] | undefined {
  const parsed: string[] = [];
  for (const value of values) {
    const result = id.safeParse(value);
    if (!result.success) return undefined;
    parsed.push(result.data);
  }
  return parsed;
}

export function growthPath(tenantId: string, brandId: string): string {
  return `/t/${tenantId}/brands/${brandId}/growth`;
}

const STATUS_SET = {
  new: 'ย้ายกลับเป็นเทรนด์ใหม่แล้ว',
  used: 'บันทึกว่าใช้เทรนด์นี้แล้ว',
  dismissed: 'ซ่อนเทรนด์นี้จากบอร์ดแล้ว',
} as const;

export async function setTrendStatus(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawSignalId: unknown,
  rawStatus: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawSignalId);
  const status = trendStatus.safeParse(rawStatus);
  if (checked === undefined || !status.success) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', signalId = ''] = checked;
  const state = await attempt(async () => {
    await api.growth.setTrendStatus(tenantId, brandId, signalId, status.data);
  }, STATUS_SET[status.data]);
  return { state, revalidate: growthPath(tenantId, brandId) };
}

export async function decideLesson(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawLessonId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawLessonId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', lessonId = ''] = checked;
  const input = parseLessonDecisionForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(
    async () => {
      await api.growth.decideLesson(
        tenantId,
        brandId,
        lessonId,
        input.data.decision,
        input.data.note,
      );
    },
    input.data.decision === 'approve' ? 'บันทึกการอนุมัติแล้ว' : 'บันทึกว่าไม่อนุมัติแล้ว',
  );
  return { state, revalidate: growthPath(tenantId, brandId) };
}

export async function proposeLessonRetirement(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawLessonId: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawLessonId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', lessonId = ''] = checked;
  const state = await attempt(async () => {
    await api.growth.proposeRetirement(tenantId, brandId, lessonId);
  }, 'ส่งคำขอเลิกใช้บทเรียนนี้แล้ว ผู้มีสิทธิ์อนุมัติจะตัดสินใจ');
  return { state, revalidate: growthPath(tenantId, brandId) };
}

export async function saveGrowthSettings(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  const input = parseGrowthSettingsForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(async () => {
    await api.growth.saveSettings(tenantId, brandId, input.data);
  }, 'บันทึกการตั้งค่าแล้ว ลิงก์ติดตามของคอนเทนต์จะใช้หน้า landing ใหม่');
  return { state, revalidate: growthPath(tenantId, brandId) };
}

export function inspirationPath(tenantId: string, brandId: string): string {
  return `/t/${tenantId}/brands/${brandId}/inspiration`;
}

/** What an add came to, in the words the page shows. */
export function addedMessage(done: {
  readonly added: readonly unknown[];
  readonly duplicates: readonly unknown[];
  readonly restored: readonly unknown[];
  readonly rejected: readonly { readonly reason: string }[];
}): string {
  const parts = [`เพิ่มแล้ว ${String(done.added.length)} ลิงก์ เข้าคิวให้ Claude แล้ว`];
  if (done.restored.length > 0) parts.push(`นำกลับมา ${String(done.restored.length)} ลิงก์`);
  if (done.duplicates.length > 0) parts.push(`มีอยู่แล้ว ${String(done.duplicates.length)} ลิงก์`);
  const refused = (reason: string) => done.rejected.filter((row) => row.reason === reason).length;
  if (refused('invalid') > 0) parts.push(`ลิงก์ใช้ไม่ได้ ${String(refused('invalid'))}`);
  if (refused('personal_data') > 0) {
    parts.push(`ไม่รับโน้ตที่มีข้อมูลส่วนตัว ${String(refused('personal_data'))} ลิงก์`);
  }
  if (refused('too_many') > 0) {
    parts.push(`เกินครั้งละ 30 ลิงก์ ${String(refused('too_many'))} (วางส่วนที่เหลือใหม่)`);
  }
  if (refused('board_full') > 0) parts.push(`รอ Claude อ่านเต็มแล้ว ${String(refused('board_full'))}`);
  return parts.join(' · ');
}

export async function addInspiration(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  const input = parseInspirationForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  let message = '';
  const attempted = await attempt(async () => {
    const done = await api.growth.addInspiration(
      tenantId,
      brandId,
      input.data.text,
      input.data.note,
    );
    message = addedMessage(done);
  }, '');
  const state = attempted.status === 'success' ? { ...attempted, message } : attempted;
  return { state, revalidate: inspirationPath(tenantId, brandId) };
}

export async function requestInspirationReading(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  const state = await attempt(async () => {
    await api.growth.requestInspirationReading(tenantId, brandId);
  }, 'เข้าคิวให้ Claude แล้ว');
  return { state, revalidate: inspirationPath(tenantId, brandId) };
}

export async function setInspirationStatus(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawLinkId: unknown,
  rawStatus: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawLinkId);
  const status = inspirationStatus.safeParse(rawStatus);
  if (checked === undefined || !status.success) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', linkId = ''] = checked;
  const state = await attempt(
    async () => {
      await api.growth.setInspirationStatus(tenantId, brandId, linkId, status.data);
    },
    status.data === 'dismissed' ? 'ซ่อนลิงก์นี้แล้ว' : 'นำลิงก์กลับมาแล้ว',
  );
  return { state, revalidate: inspirationPath(tenantId, brandId) };
}

/** A form state that can carry a new key, to show (and copy) only this once. */
export type InboxKeyState =
  | FormState
  | {
      readonly status: 'made';
      readonly message: string;
      readonly label: string;
      readonly secret: string;
    };

export interface InboxKeyOutcome {
  readonly state: InboxKeyState;
  readonly revalidate?: string;
}

export async function createInboxKey(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<InboxKeyOutcome> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  const input = parseInboxKeyForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  let made: InboxKeyState | undefined;
  const attempted = await attempt(async () => {
    const created = await api.growth.createInspirationKey(tenantId, brandId, input.data);
    made = {
      status: 'made',
      message: `สร้างกุญแจ "${created.key.label}" แล้ว`,
      label: created.key.label,
      secret: created.secret,
    };
  }, '');
  return {
    state: attempted.status === 'success' && made !== undefined ? made : attempted,
    revalidate: inspirationPath(tenantId, brandId),
  };
}

export async function askInboxQuestion(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  const input = parseInboxQuestionForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(async () => {
    await api.growth.askInboxQuestion(tenantId, brandId, input.data.question);
  }, 'ฝากคำถามแล้ว บอตจะเห็นเมื่อเข้ามาเช็ก');
  return { state, revalidate: inspirationPath(tenantId, brandId) };
}

export async function withdrawInboxQuestion(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawQuestionId: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawQuestionId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', questionId = ''] = checked;
  const state = await attempt(async () => {
    await api.growth.withdrawInboxQuestion(tenantId, brandId, questionId);
  }, 'ถอนคำถามแล้ว');
  return { state, revalidate: inspirationPath(tenantId, brandId) };
}

export async function revokeInboxKey(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawKeyId: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawKeyId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', keyId = ''] = checked;
  const state = await attempt(async () => {
    await api.growth.revokeInspirationKey(tenantId, brandId, keyId);
  }, 'เพิกถอนกุญแจแล้ว ใช้ส่งลิงก์ไม่ได้อีก');
  return { state, revalidate: inspirationPath(tenantId, brandId) };
}
