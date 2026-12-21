import { z } from 'zod';
import type {
  ContactKind,
  Day,
  FactTopic,
  FixTarget,
  GeoAssistant,
  RequestChannel,
  Verdict,
} from '../api/local-search-client';
import { field } from './form-state';

/**
 * Form schemas for Local Search's Server Actions (ADR 0050), with Thai messages. The API checks
 * every rule again (reply rules, review policy, frequency cap); these catch what a person can fix
 * before the round trip.
 */

/** The API's limits (modules/local-search contract). */
export const MAX_LOCATION_NAME_CHARS = 200;
export const MAX_ADDRESS_CHARS = 500;
export const MAX_CATEGORIES = 10;
export const MAX_CATEGORY_CHARS = 100;
export const MAX_HOURS_ENTRIES = 14;
export const MAX_CSV_BYTES = 1_048_576;
export const MAX_REPLY_CHARS = 4_096;
export const MAX_NOTE_CHARS = 2_000;
export const MAX_RESOLUTION_NOTE_CHARS = 1_000;
export const MAX_REQUEST_MESSAGE_CHARS = 1_000;
export const MAX_EXTERNAL_REF_CHARS = 64;
export const MAX_GEO_QUESTION_CHARS = 300;
export const MAX_ANSWER_EXCERPT_CHARS = 1_000;
export const MAX_PROFILE_FACT_CHARS = 500;
export const MAX_FIX_CHARS = 1_000;

export const DAYS = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
] as const satisfies readonly Day[];
export const CONTACT_KINDS = [
  'booking_customer',
  'pipeline_account',
  'pipeline_contact',
  'external',
] as const satisfies readonly ContactKind[];
export const REQUEST_CHANNELS = [
  'line',
  'sms',
  'email',
  'in_person',
  'other',
] as const satisfies readonly RequestChannel[];
export const GEO_ASSISTANTS = [
  'chatgpt',
  'gemini',
  'perplexity',
  'google_ai_overviews',
  'copilot',
  'claude',
] as const satisfies readonly GeoAssistant[];
export const FACT_TOPICS = [
  'price',
  'service',
  'area',
  'hours',
  'contact',
  'claim',
  'other',
] as const satisfies readonly FactTopic[];
export const VERDICTS = [
  'accurate',
  'inaccurate',
  'outdated',
  'unsupported_claim',
] as const satisfies readonly Verdict[];
export const FIX_TARGETS = [
  'website',
  'google_business_profile',
  'brand_profile',
  'social_profile',
  'third_party_listing',
  'other',
] as const satisfies readonly FixTarget[];

type Parsed<T> = z.ZodSafeParseResult<T>;

/** A parse whose output is reshaped after the schema ran. */
type Checked<T> =
  | { readonly success: true; readonly data: T }
  | { readonly success: false; readonly error: z.ZodError };

const isDigit = (char: string | undefined): boolean =>
  char !== undefined && char >= '0' && char <= '9';

/** `HH:MM` from 00:00 to 24:00, as minutes after midnight; undefined otherwise. */
export function minutesOf(value: string): number | undefined {
  if (value.length !== 5 || value[2] !== ':') return undefined;
  if (![0, 1, 3, 4].every((index) => isDigit(value[index]))) return undefined;
  const hours = Number(value.slice(0, 2));
  const minutes = Number(value.slice(3));
  if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return undefined;
  return hours * 60 + minutes;
}

export interface HoursEntry {
  readonly day: (typeof DAYS)[number];
  readonly opens: string;
  readonly closes: string;
}

/**
 * Opening hours typed one period per line: `mon 08:00-17:00`. Blank lines are skipped; a line
 * that does not read as a day and a later closing time is an error naming the line.
 */
export function parseHours(text: string, context: z.RefinementCtx): HoursEntry[] {
  const entries: HoursEntry[] = [];
  const lines = text.split('\n').map((line) => line.trim());
  lines.forEach((line, index) => {
    if (line === '') return;
    const [rawDay = '', range = '', ...rest] = line.split(' ').filter((part) => part !== '');
    const [opens = '', closes = '', ...more] = range.split('-');
    const day = DAYS.find((candidate) => candidate === rawDay.toLowerCase());
    const from = minutesOf(opens);
    const to = minutesOf(closes);
    if (
      day === undefined ||
      rest.length > 0 ||
      more.length > 0 ||
      from === undefined ||
      to === undefined ||
      to <= from
    ) {
      context.addIssue({
        code: 'custom',
        path: ['hours'],
        message: `บรรทัด ${String(index + 1)}: ใช้รูปแบบ "mon 08:00-17:00" และเวลาปิดต้องหลังเวลาเปิด`,
      });
      return;
    }
    entries.push({ day, opens, closes });
  });
  if (entries.length > MAX_HOURS_ENTRIES) {
    context.addIssue({
      code: 'custom',
      path: ['hours'],
      message: `ใส่เวลาทำการได้ไม่เกิน ${String(MAX_HOURS_ENTRIES)} ช่วง`,
    });
  }
  return entries;
}

/** Categories typed one per line or separated by commas, blanks dropped. */
function splitList(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((value) => value.trim())
    .filter((value) => value !== '');
}

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .transform((value) => (value === '' ? undefined : value));

const optionalHttps = z
  .string()
  .trim()
  .refine((value) => value === '' || (value.startsWith('https://') && !value.includes(' ')), {
    error: 'ลิงก์ต้องขึ้นต้นด้วย https://',
  })
  .refine((value) => value.length <= 2_048, { error: 'ลิงก์ยาวเกินไป' })
  .transform((value) => (value === '' ? undefined : value));

/** Google's store code: digits only, as the monthly Insights file lists it. */
const optionalStoreCode = z
  .string()
  .trim()
  .refine((value) => value === '' || /^[0-9]{1,40}$/u.test(value), {
    error: 'รหัสร้านต้องเป็นตัวเลขไม่เกิน 40 หลัก',
  })
  .transform((value) => (value === '' ? undefined : value));

export interface LocationFormInput {
  readonly placeId?: string;
  readonly storeCode?: string;
  readonly mapsUrl?: string;
  readonly reviewUrl?: string;
  readonly name: string;
  readonly address?: string;
  readonly categories: string[];
  readonly hours: HoursEntry[];
  readonly verified: boolean;
  readonly managerAccess: boolean;
}

const locationForm = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'กรุณากรอกชื่อโปรไฟล์ธุรกิจ')
      .max(MAX_LOCATION_NAME_CHARS, 'ชื่อยาวได้ไม่เกิน 200 ตัวอักษร'),
    placeId: optionalText(200, 'Place ID ยาวเกินไป'),
    storeCode: optionalStoreCode,
    mapsUrl: optionalHttps,
    reviewUrl: optionalHttps,
    address: optionalText(MAX_ADDRESS_CHARS, 'ที่อยู่ยาวได้ไม่เกิน 500 ตัวอักษร'),
    categories: z.string(),
    hours: z.string(),
    verified: z.boolean(),
    managerAccess: z.boolean(),
  })
  .transform((value, context) => {
    const categories = splitList(value.categories);
    if (categories.length > MAX_CATEGORIES) {
      context.addIssue({
        code: 'custom',
        path: ['categories'],
        message: `ใส่หมวดหมู่ได้ไม่เกิน ${String(MAX_CATEGORIES)} หมวด`,
      });
    }
    if (categories.some((category) => category.length > MAX_CATEGORY_CHARS)) {
      context.addIssue({
        code: 'custom',
        path: ['categories'],
        message: 'แต่ละหมวดหมู่ยาวได้ไม่เกิน 100 ตัวอักษร',
      });
    }
    if (value.placeId === undefined && value.mapsUrl === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['placeId'],
        message: 'ใส่ Place ID หรือลิงก์ Google Maps อย่างน้อยหนึ่งอย่าง',
      });
    }
    const input: LocationFormInput = {
      name: value.name,
      ...(value.placeId !== undefined && { placeId: value.placeId }),
      ...(value.storeCode !== undefined && { storeCode: value.storeCode }),
      ...(value.mapsUrl !== undefined && { mapsUrl: value.mapsUrl }),
      ...(value.reviewUrl !== undefined && { reviewUrl: value.reviewUrl }),
      ...(value.address !== undefined && { address: value.address }),
      categories,
      hours: parseHours(value.hours, context),
      verified: value.verified,
      managerAccess: value.managerAccess,
    };
    return input;
  });

/** A listing: name, place id or Maps link, links, address, categories, hours and the two flags. */
export function parseLocationForm(form: FormData): Parsed<LocationFormInput> {
  return locationForm.safeParse({
    name: field(form, 'name'),
    placeId: field(form, 'placeId'),
    storeCode: field(form, 'storeCode'),
    mapsUrl: field(form, 'mapsUrl'),
    reviewUrl: field(form, 'reviewUrl'),
    address: field(form, 'address'),
    categories: field(form, 'categories'),
    hours: field(form, 'hours'),
    verified: field(form, 'verified') === 'on',
    managerAccess: field(form, 'managerAccess') === 'on',
  });
}

const locationId = z.uuid({ error: 'กรุณาเลือกโปรไฟล์ธุรกิจ' });
const isoDate = z.iso.date({ error: 'วันที่ต้องเป็นรูปแบบ YYYY-MM-DD' });

const ratingForm = z.object({
  locationId,
  capturedOn: isoDate,
  rating: z.coerce
    .number({ error: 'คะแนนต้องเป็นตัวเลข' })
    .min(1, 'คะแนนต้องอยู่ระหว่าง 1.0–5.0')
    .max(5, 'คะแนนต้องอยู่ระหว่าง 1.0–5.0'),
  reviewCount: z.coerce
    .number({ error: 'จำนวนรีวิวต้องเป็นตัวเลข' })
    .int('จำนวนรีวิวต้องเป็นจำนวนเต็ม')
    .min(1, 'มีคะแนนแล้วต้องมีรีวิวอย่างน้อย 1 รายการ'),
});

/** The listing's rating and review count on a day, as Google shows them. */
export function parseRatingForm(form: FormData): ReturnType<typeof ratingForm.safeParse> {
  return ratingForm.safeParse({
    locationId: field(form, 'locationId'),
    capturedOn: field(form, 'capturedOn'),
    rating: field(form, 'rating'),
    reviewCount: field(form, 'reviewCount'),
  });
}

const importForm = z.object({
  locationId,
  csv: z
    .string()
    .min(1, 'กรุณาเลือกไฟล์ CSV หรือวางข้อมูลรีวิว')
    .refine((value) => new TextEncoder().encode(value).length <= MAX_CSV_BYTES, {
      error: 'ไฟล์ใหญ่เกิน 1 MB',
    }),
});

/** The brand's own review export: the listing it belongs to and the CSV text. */
export function parseImportForm(form: FormData): ReturnType<typeof importForm.safeParse> {
  return importForm.safeParse({ locationId: field(form, 'locationId'), csv: field(form, 'csv') });
}

const noteForm = (max: number) =>
  z.object({
    note: z
      .string()
      .trim()
      .max(max, `บันทึกยาวได้ไม่เกิน ${max.toLocaleString('en-US')} ตัวอักษร`),
  });

const resolutionForm = noteForm(MAX_RESOLUTION_NOTE_CHARS);

/** How a negative review or a wrong AI answer was handled (optional, at most 1,000 characters). */
export function parseResolutionForm(form: FormData): ReturnType<typeof resolutionForm.safeParse> {
  return resolutionForm.safeParse({ note: field(form, 'note') });
}

const replyForm = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'กรุณาเขียนคำตอบ')
    .max(MAX_REPLY_CHARS, 'คำตอบยาวได้ไม่เกิน 4,096 ตัวอักษร'),
});

/** An owner reply's words. */
export function parseReplyForm(form: FormData): ReturnType<typeof replyForm.safeParse> {
  return replyForm.safeParse({ body: field(form, 'body') });
}

const decisionForm = z
  .object({
    decision: z.enum(['approve', 'reject'], { error: 'กรุณาเลือกอนุมัติหรือไม่อนุมัติ' }),
    note: optionalText(MAX_NOTE_CHARS, 'หมายเหตุยาวได้ไม่เกิน 2,000 ตัวอักษร'),
  })
  .refine((value) => value.decision === 'approve' || value.note !== undefined, {
    path: ['note'],
    error: 'กรุณาบอกเหตุผลที่ไม่อนุมัติ',
  });

/** Approve or reject a reply or request; rejecting needs a reason. */
export function parseDecisionForm(form: FormData): ReturnType<typeof decisionForm.safeParse> {
  return decisionForm.safeParse({ decision: field(form, 'decision'), note: field(form, 'note') });
}

const UUID_TEXT = z.uuid();
const isRefChar = (char: string): boolean =>
  (char >= 'a' && char <= 'z') ||
  (char >= 'A' && char <= 'Z') ||
  isDigit(char) ||
  char === '_' ||
  char === '-';

const requestForm = z
  .object({
    contactKind: z.enum(CONTACT_KINDS, { error: 'กรุณาเลือกประเภทผู้ติดต่อ' }),
    contactRef: z.string().trim().min(1, 'กรุณาใส่รหัสอ้างอิงผู้ติดต่อ'),
    channel: z.enum(REQUEST_CHANNELS, { error: 'กรุณาเลือกช่องทาง' }),
    message: optionalText(MAX_REQUEST_MESSAGE_CHARS, 'ข้อความยาวได้ไม่เกิน 1,000 ตัวอักษร'),
    locationId: z
      .union([z.literal(''), z.uuid({ error: 'กรุณาเลือกโปรไฟล์ธุรกิจ' })])
      .transform((value) => (value === '' ? undefined : value)),
  })
  .superRefine((value, context) => {
    const valid =
      value.contactKind === 'external'
        ? value.contactRef.length <= MAX_EXTERNAL_REF_CHARS &&
          Array.from(value.contactRef).every(isRefChar)
        : UUID_TEXT.safeParse(value.contactRef.toLowerCase()).success;
    if (!valid) {
      context.addIssue({
        code: 'custom',
        path: ['contactRef'],
        message:
          value.contactKind === 'external'
            ? 'รหัสภายนอกใช้ตัวอักษรอังกฤษ ตัวเลข _ และ - ได้ไม่เกิน 64 ตัว (ห้ามใส่เบอร์โทรหรืออีเมล)'
            : 'ใส่รหัส (UUID) ของลูกค้าหรือผู้ติดต่อจากระบบ',
      });
    }
  });

export interface RequestFormInput {
  readonly contact: { readonly kind: ContactKind; readonly ref: string };
  readonly channel: RequestChannel;
  readonly message?: string;
  readonly locationId?: string;
}

/** Who to ask (a reference, never a name or number), how, and optionally the words. */
export function parseRequestForm(form: FormData): Checked<RequestFormInput> {
  const parsed = requestForm.safeParse({
    contactKind: field(form, 'contactKind'),
    contactRef: field(form, 'contactRef'),
    channel: field(form, 'channel'),
    message: field(form, 'message'),
    locationId: field(form, 'locationId'),
  });
  if (!parsed.success) return { success: false, error: parsed.error };
  const { contactKind, contactRef, channel, message, locationId: location } = parsed.data;
  return {
    success: true,
    data: {
      contact: {
        kind: contactKind,
        ref: contactKind === 'external' ? contactRef : contactRef.toLowerCase(),
      },
      channel,
      ...(message !== undefined && { message }),
      ...(location !== undefined && { locationId: location }),
    },
  };
}

const requestEditForm = z.object({
  channel: z.enum(REQUEST_CHANNELS, { error: 'กรุณาเลือกช่องทาง' }),
  message: z
    .string()
    .trim()
    .min(1, 'กรุณาเขียนข้อความ')
    .max(MAX_REQUEST_MESSAGE_CHARS, 'ข้อความยาวได้ไม่เกิน 1,000 ตัวอักษร'),
});

/** A draft request's channel and words. */
export function parseRequestEditForm(form: FormData): ReturnType<typeof requestEditForm.safeParse> {
  return requestEditForm.safeParse({
    channel: field(form, 'channel'),
    message: field(form, 'message'),
  });
}

const factCheckForm = z
  .object({
    observationId: z
      .union([z.literal(''), z.uuid({ error: 'รหัสคำตอบที่บันทึกไว้ไม่ถูกต้อง' })])
      .transform((value) => (value === '' ? undefined : value)),
    assistant: z.enum(GEO_ASSISTANTS, { error: 'กรุณาเลือกผู้ช่วย AI' }),
    observedOn: isoDate,
    question: z
      .string()
      .trim()
      .min(1, 'กรุณาใส่คำถาม')
      .max(MAX_GEO_QUESTION_CHARS, 'คำถามยาวได้ไม่เกิน 300 ตัวอักษร'),
    answerExcerpt: z
      .string()
      .trim()
      .min(1, 'กรุณาใส่คำตอบของ AI')
      .max(MAX_ANSWER_EXCERPT_CHARS, 'คำตอบยาวได้ไม่เกิน 1,000 ตัวอักษร'),
    topic: z.enum(FACT_TOPICS, { error: 'กรุณาเลือกหัวข้อ' }),
    profileFact: z
      .string()
      .trim()
      .min(1, 'กรุณาใส่ข้อเท็จจริงจาก Brand Profile')
      .max(MAX_PROFILE_FACT_CHARS, 'ข้อเท็จจริงยาวได้ไม่เกิน 500 ตัวอักษร'),
    verdict: z.enum(VERDICTS, { error: 'กรุณาเลือกผลการตรวจ' }),
    proposedFix: optionalText(MAX_FIX_CHARS, 'วิธีแก้ยาวได้ไม่เกิน 1,000 ตัวอักษร'),
    fixTarget: z
      .union([z.literal(''), z.enum(FIX_TARGETS, { error: 'กรุณาเลือกจุดที่ต้องแก้' })])
      .transform((value) => (value === '' ? undefined : value)),
  })
  .superRefine((value, context) => {
    if (value.verdict === 'accurate') return;
    if (value.proposedFix === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['proposedFix'],
        message: 'คำตอบผิด ต้องเสนอวิธีแก้ที่ต้นทาง',
      });
    }
    if (value.fixTarget === undefined) {
      context.addIssue({ code: 'custom', path: ['fixTarget'], message: 'กรุณาเลือกจุดที่ต้องแก้' });
    }
  });

export interface FactCheckFormInput {
  readonly observationId?: string;
  readonly assistant: (typeof GEO_ASSISTANTS)[number];
  readonly observedOn: string;
  readonly question: string;
  readonly answerExcerpt: string;
  readonly topic: (typeof FACT_TOPICS)[number];
  readonly profileFact: string;
  readonly verdict: (typeof VERDICTS)[number];
  readonly proposedFix?: string;
  readonly fixTarget?: (typeof FIX_TARGETS)[number];
}

/**
 * An AI answer checked against the approved profile. An accurate answer sends no fix (whatever
 * was typed in those fields is dropped); a wrong one needs both.
 */
export function parseFactCheckForm(form: FormData): Checked<FactCheckFormInput> {
  const parsed = factCheckForm.safeParse({
    observationId: field(form, 'observationId'),
    assistant: field(form, 'assistant'),
    observedOn: field(form, 'observedOn'),
    question: field(form, 'question'),
    answerExcerpt: field(form, 'answerExcerpt'),
    topic: field(form, 'topic'),
    profileFact: field(form, 'profileFact'),
    verdict: field(form, 'verdict'),
    proposedFix: field(form, 'proposedFix'),
    fixTarget: field(form, 'fixTarget'),
  });
  if (!parsed.success) return { success: false, error: parsed.error };
  const { observationId, proposedFix, fixTarget, ...rest } = parsed.data;
  const wrong = rest.verdict !== 'accurate';
  return {
    success: true,
    data: {
      ...rest,
      ...(observationId !== undefined && { observationId }),
      ...(wrong && proposedFix !== undefined && { proposedFix }),
      ...(wrong && fixTarget !== undefined && { fixTarget }),
    },
  };
}
