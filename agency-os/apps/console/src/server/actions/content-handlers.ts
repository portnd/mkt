import type { ApiClient, SimpleContentAction } from '../api/client';
import {
  parseContentForm,
  parseMetricsForm,
  parsePublishForm,
  parseScheduleForm,
  parseTeamReviewForm,
  simpleContentAction,
  type ContentForm,
} from './content-inputs';
import { attemptMedia } from './attempt-media';
import { attempt, invalidForm } from './form-state';
import type { Outcome } from './handlers';
import { id } from './inputs';

/**
 * The work behind the Content Engine's Server Actions (ADR 0037), free of Next.js. Every input,
 * ids included, is validated: a Server Action is a public POST endpoint.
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

export function contentPath(tenantId: string, brandId: string): string {
  return `/t/${tenantId}/brands/${brandId}/content`;
}

/** The fields as the API takes them; on create, blank optional fields are left out. */
function fieldsOf(input: ContentForm) {
  return {
    format: input.format,
    channel: input.channel,
    audience: input.audience,
    language: input.language,
    title: input.title,
    body: input.body,
    hashtags: input.hashtags,
    mediaLinks: input.mediaLinks,
    trendSignalIds: input.trendSignalIds,
  };
}

/** The creator brief (ADR 0040): blank boxes clear on update and are left out on create. */
function briefOf(input: ContentForm) {
  return {
    goal: input.goal,
    hook: input.hook,
    hookType: input.hookType,
    variantGroup: input.variantGroup,
    variantLabel: input.variantLabel,
  };
}

function presentBrief(input: ContentForm) {
  return Object.fromEntries(
    Object.entries(briefOf(input)).filter(([, value]) => value !== null),
  ) as Partial<{
    [K in keyof ReturnType<typeof briefOf>]: NonNullable<ReturnType<typeof briefOf>[K]>;
  }>;
}

export async function createContentItem(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  const input = parseContentForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const status = input.data.body === '' ? 'idea' : 'draft';
  let itemId: string | undefined;
  const state = await attempt(
    async () => {
      itemId = (
        await api.createContent(tenantId, brandId, {
          status,
          ...fieldsOf(input.data),
          ...presentBrief(input.data),
          ...(input.data.mediaNotes === '' ? {} : { mediaNotes: input.data.mediaNotes }),
          ...(input.data.plannedAt === null ? {} : { plannedAt: input.data.plannedAt }),
        })
      ).id;
    },
    status === 'idea' ? 'บันทึกไอเดียแล้ว' : 'บันทึกฉบับร่างแล้ว',
  );
  if (itemId === undefined) return { state };
  return { state, redirectTo: `${contentPath(tenantId, brandId)}/${itemId}` };
}

export async function updateContentItem(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawItemId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawItemId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', itemId = ''] = checked;
  const input = parseContentForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(async () => {
    await api.updateContent(tenantId, brandId, itemId, {
      ...fieldsOf(input.data),
      ...briefOf(input.data),
      // An emptied box clears what was saved.
      mediaNotes: input.data.mediaNotes === '' ? null : input.data.mediaNotes,
      plannedAt: input.data.plannedAt,
    });
  }, 'บันทึกการแก้ไขแล้ว ตรวจคำต้องห้ามอีกครั้งก่อนส่งตรวจ');
  return { state, revalidate: `${contentPath(tenantId, brandId)}/${itemId}` };
}

export async function checkContentGuardrails(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawItemId: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawItemId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', itemId = ''] = checked;
  const state = await attempt(async () => {
    await api.checkContent(tenantId, brandId, itemId);
  }, 'ตรวจคำต้องห้ามแล้ว ดูผลด้านล่าง');
  return { state, revalidate: `${contentPath(tenantId, brandId)}/${itemId}` };
}

const MOVED: Readonly<Record<SimpleContentAction, string>> = {
  draft: 'เริ่มเขียนฉบับร่างแล้ว',
  submit: 'ส่งตรวจแล้ว ทีมเราตรวจก่อน แล้วค่อยส่งให้ลูกค้า',
  unschedule: 'ยกเลิกการตั้งเวลาแล้ว',
  archive: 'เก็บเข้าคลังแล้ว',
  revise: 'นำกลับมาแก้ไขแล้ว ต้องส่งตรวจใหม่ก่อนเผยแพร่',
};

export async function moveContentItem(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawItemId: unknown,
  rawAction: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawItemId);
  const action = simpleContentAction.safeParse(rawAction);
  if (checked === undefined || !action.success) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', itemId = ''] = checked;
  const state = await attemptMedia(async () => {
    await api.moveContent(tenantId, brandId, itemId, action.data);
  }, MOVED[action.data]);
  return { state, revalidate: `${contentPath(tenantId, brandId)}/${itemId}` };
}

const REVIEWED = {
  pass_to_client: 'ส่งแล้ว ลูกค้าเห็นชิ้นนี้ในหน้าของลูกค้า',
  approve: 'อนุมัติแล้ว ไฟล์อยู่ในไฟล์พร้อมใช้',
  request_changes: 'ส่งกลับไปแก้แล้ว',
} as const;

export async function reviewContentItem(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawItemId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawItemId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', itemId = ''] = checked;
  const input = parseTeamReviewForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const { decision, comment, soundHeard } = input.data;
  const state = await attemptMedia(async () => {
    if (decision === 'pass_to_client') {
      await api.passContentToClient(tenantId, brandId, itemId, soundHeard);
    } else {
      await api.reviewContent(tenantId, brandId, itemId, decision, comment, soundHeard);
    }
  }, REVIEWED[decision]);
  const here = `${contentPath(tenantId, brandId)}/${itemId}`;
  if (state.status !== 'success') return { state, revalidate: here };
  // The person is going down a line of pieces: on to the next one at the step they were reviewing,
  // or the list when none is left, saying what was done (founder, 20 Dec 2026).
  const next = id.safeParse(form.get('next'));
  return {
    state,
    revalidate: here,
    redirectTo: next.success
      ? `${contentPath(tenantId, brandId)}/${next.data}?decided=${decision}`
      : `${contentPath(tenantId, brandId)}?decided=${decision}&last=1`,
  };
}

export async function scheduleContentItem(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawItemId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawItemId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', itemId = ''] = checked;
  const input = parseScheduleForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(async () => {
    await api.scheduleContent(tenantId, brandId, itemId, input.data.plannedAt);
  }, 'ตั้งเวลาเผยแพร่แล้ว (ระบบไม่โพสต์ให้อัตโนมัติ)');
  return { state, revalidate: `${contentPath(tenantId, brandId)}/${itemId}` };
}

export async function publishContentItem(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawItemId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawItemId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', itemId = ''] = checked;
  const input = parsePublishForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(async () => {
    await api.publishContent(tenantId, brandId, itemId, input.data.liveUrl, input.data.publishedAt);
  }, 'บันทึกว่าเผยแพร่แล้ว');
  return { state, revalidate: `${contentPath(tenantId, brandId)}/${itemId}` };
}

export async function recordContentMetrics(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawItemId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawItemId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', itemId = ''] = checked;
  const input = parseMetricsForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(async () => {
    await api.recordContentMetrics(tenantId, brandId, itemId, input.data);
  }, 'บันทึกผลลัพธ์แล้ว');
  return { state, revalidate: `${contentPath(tenantId, brandId)}/${itemId}` };
}
