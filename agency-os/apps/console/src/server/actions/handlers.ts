import type { ApiClient, SearchHit } from '../api/client';
import { ApiProblem, problemMessage } from '../api/problem';
import { attempt, invalidForm, type FormState } from './form-state';
import {
  id,
  parseBrandForm,
  parseBrandToolsForm,
  parseBusinessModelForm,
  parseDecisionForm,
  parseDocumentForm,
  parseErasureForm,
  parseConnectionForm,
  parseReportChannelsForm,
  parseRequirementStatusForm,
  parseSearchForm,
  profileVersion,
  requirementKey,
} from './inputs';

/**
 * The work behind each Server Action, free of Next.js so it can be tested directly. The action
 * wrappers in `src/app` only add revalidation and redirects. Every handler validates all of its
 * inputs, ids included, because a Server Action is a public POST endpoint (ADR 0027 §5).
 */
export interface Outcome {
  readonly state: FormState;
  /** Path whose cached render is now stale. */
  readonly revalidate?: string;
  /** Path to open next (only after success). */
  readonly redirectTo?: string;
}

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

function brandPath(tenantId: string, brandId: string): string {
  return `/t/${tenantId}/brands/${brandId}`;
}

export async function createBrand(
  api: ApiClient,
  rawTenantId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = ''] = checked;
  const input = parseBrandForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(async () => {
    await api.createBrand(tenantId, input.data.name);
  }, `สร้างแบรนด์ "${input.data.name}" แล้ว`);
  return { state, revalidate: `/t/${tenantId}` };
}

/**
 * Sets how the brand sells (ADR 0049). The API allows it to people who sign off the profile
 * (brand.profile.approve), because claim packs switch guards on and off.
 */
export async function setBusinessModel(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  const input = parseBusinessModelForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(async () => {
    await api.setBusinessModel(tenantId, brandId, input.data);
  }, 'บันทึกรูปแบบธุรกิจแล้ว ทุกส่วนของระบบจะใช้ playbook ของรูปแบบนี้');
  return { state, revalidate: brandPath(tenantId, brandId) };
}

/** Switches the brand's extra tools on and off (ADR 0056); it changes menus, never data. */
export async function setBrandTools(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  const input = parseBrandToolsForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(async () => {
    await api.setBrandTools(tenantId, brandId, input.data);
  }, 'บันทึกแล้ว เมนูของแบรนด์นี้เปลี่ยนตามทันที');
  return { state, revalidate: `${brandPath(tenantId, brandId)}/settings` };
}

/** Chooses the channels the brand's report is about (ADR 0080); it changes the page, never data. */
export async function setReportChannels(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  const input = parseReportChannelsForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(async () => {
    await api.setReportChannels(tenantId, brandId, input.data);
  }, 'บันทึกแล้ว หน้ารายงานเปลี่ยนตามทันที');
  return { state, revalidate: `${brandPath(tenantId, brandId)}/settings` };
}

export async function addDocument(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  const input = parseDocumentForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const { sourceUri, ...rest } = input.data;
  const state = await attempt(async () => {
    await api.addDocument(tenantId, brandId, {
      ...rest,
      ...(sourceUri === undefined ? {} : { sourceUri }),
    });
  }, `เพิ่มเอกสาร "${input.data.title}" แล้ว ระบบกำลังเตรียมให้ค้นหาได้`);
  return { state, revalidate: `${brandPath(tenantId, brandId)}/documents` };
}

export async function eraseDocument(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawDocumentId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawDocumentId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', documentId = ''] = checked;
  const input = parseErasureForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(async () => {
    await api.eraseDocument(tenantId, brandId, documentId, input.data.reason);
  }, 'ลบเอกสารพร้อมข้อมูลที่ใช้ค้นหาแล้ว');
  return { state, revalidate: `${brandPath(tenantId, brandId)}/documents` };
}

export type SearchState =
  | FormState
  | { readonly status: 'results'; readonly query: string; readonly hits: readonly SearchHit[] };

export async function searchBrand(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  form: FormData,
): Promise<SearchState> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined) return BAD_REFERENCE.state;
  const [tenantId = '', brandId = ''] = checked;
  const input = parseSearchForm(form);
  if (!input.success) return invalidForm(input.error);
  try {
    const hits = await api.search(tenantId, brandId, input.data.query);
    return { status: 'results', query: input.data.query, hits };
  } catch (error) {
    if (error instanceof ApiProblem) return { status: 'error', message: problemMessage(error) };
    return { status: 'error', message: 'ไม่สามารถค้นหาได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง' };
  }
}

export async function approveProfile(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawVersion: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  const version = profileVersion.safeParse(rawVersion);
  if (checked === undefined || !version.success) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  const state = await attempt(
    async () => {
      await api.approveProfile(tenantId, brandId, version.data);
    },
    `อนุมัติโปรไฟล์เวอร์ชัน ${String(version.data)} แล้ว เอเจนต์จะใช้เวอร์ชันนี้ต่อจากนี้`,
  );
  return { state, revalidate: `${brandPath(tenantId, brandId)}/profiles` };
}

export async function requestProfileExtraction(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  let extractionId: string | undefined;
  const state = await attempt(async () => {
    extractionId = (await api.requestProfileExtraction(tenantId, brandId)).id;
  }, 'เริ่มให้ AI ร่างโปรไฟล์แล้ว');
  if (extractionId === undefined) return { state };
  return {
    state,
    redirectTo: `${brandPath(tenantId, brandId)}/profiles/extractions/${extractionId}`,
  };
}

export async function decideApproval(
  api: ApiClient,
  rawTenantId: unknown,
  rawApprovalId: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawApprovalId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', approvalId = ''] = checked;
  const input = parseDecisionForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(
    async () => {
      await api.decideApproval(tenantId, approvalId, input.data.decision, input.data.note);
    },
    input.data.decision === 'approve' ? 'อนุมัติแล้ว' : 'ไม่อนุมัติแล้ว',
  );
  return { state, revalidate: `/t/${tenantId}/approvals` };
}

function dataPath(tenantId: string, brandId: string): string {
  return `${brandPath(tenantId, brandId)}/data`;
}

const CONNECTED: Readonly<Record<'search_console' | 'ga4' | 'meta_ads', string>> = {
  search_console: 'เชื่อม Search Console แล้ว ระบบจะเริ่มดึงข้อมูลย้อนหลังในรอบถัดไป (ภายใน 1 ชั่วโมง)',
  ga4: 'เชื่อม Google Analytics 4 แล้ว ระบบจะเริ่มดึงข้อมูลย้อนหลังในรอบถัดไป (ภายใน 1 ชั่วโมง)',
  meta_ads:
    'เชื่อม Meta Ads แล้ว token ถูกเข้ารหัสเก็บในตู้นิรภัย ระบบจะเริ่มดึงข้อมูลย้อนหลังในรอบถัดไป (ภายใน 1 ชั่วโมง)',
};

const isProvider = (value: unknown): value is keyof typeof CONNECTED =>
  value === 'search_console' || value === 'ga4' || value === 'meta_ads';

export async function addConnection(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawProvider: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  if (checked === undefined || !isProvider(rawProvider)) {
    return BAD_REFERENCE;
  }
  const [tenantId = '', brandId = ''] = checked;
  const input = parseConnectionForm(rawProvider, form);
  if (!input.success) return { state: invalidForm(input.error) };
  const state = await attempt(async () => {
    await api.addConnection(
      tenantId,
      brandId,
      rawProvider,
      input.data.property,
      input.data.accessToken,
    );
  }, CONNECTED[rawProvider]);
  return { state, revalidate: dataPath(tenantId, brandId) };
}

export async function setConnectionStatus(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawConnectionId: unknown,
  rawStatus: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawConnectionId);
  if (checked === undefined || (rawStatus !== 'active' && rawStatus !== 'paused')) {
    return BAD_REFERENCE;
  }
  const [tenantId = '', brandId = '', connectionId = ''] = checked;
  const state = await attempt(
    async () => {
      await api.setConnectionStatus(tenantId, brandId, connectionId, rawStatus);
    },
    rawStatus === 'paused' ? 'หยุดดึงข้อมูลแล้ว' : 'กลับมาดึงข้อมูลแล้ว ระบบจะซิงก์ในรอบถัดไป',
  );
  return { state, revalidate: dataPath(tenantId, brandId) };
}

export async function setRequirementStatus(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawKey: unknown,
  form: FormData,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId);
  const key = requirementKey.safeParse(rawKey);
  if (checked === undefined || !key.success) return BAD_REFERENCE;
  const [tenantId = '', brandId = ''] = checked;
  const input = parseRequirementStatusForm(form);
  if (!input.success) return { state: invalidForm(input.error) };
  const { note, evidenceUrl, ...rest } = input.data;
  const state = await attempt(async () => {
    await api.setRequirementStatus(tenantId, brandId, key.data, {
      ...rest,
      ...(note === undefined ? {} : { note }),
      ...(evidenceUrl === undefined ? {} : { evidenceUrl }),
    });
  }, 'บันทึกสถานะแล้ว');
  return { state, revalidate: `${brandPath(tenantId, brandId)}/readiness` };
}

export async function acknowledgeAnomaly(
  api: ApiClient,
  rawTenantId: unknown,
  rawBrandId: unknown,
  rawAnomalyId: unknown,
): Promise<Outcome> {
  const checked = ids(rawTenantId, rawBrandId, rawAnomalyId);
  if (checked === undefined) return BAD_REFERENCE;
  const [tenantId = '', brandId = '', anomalyId = ''] = checked;
  const state = await attempt(async () => {
    await api.acknowledgeAnomaly(tenantId, brandId, anomalyId);
  }, 'รับทราบแล้ว');
  return { state, revalidate: `${brandPath(tenantId, brandId)}/reports` };
}
