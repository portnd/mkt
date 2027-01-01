import { z } from 'zod';
import { field } from './form-state';

/**
 * Growth Content Loop forms (ADR 0040). The limits mirror the API's so a person sees a Thai
 * message on the field instead of a generic refusal; the API checks everything again.
 */

export const TREND_STATUSES = ['new', 'used', 'dismissed'] as const;
export const trendStatus = z.enum(TREND_STATUSES);

/** Landing pages per lead goal (ADR 0049), with a default: where the tracking links point. */
export const LANDING_PAGE_KEYS = [
  'default',
  'line_add',
  'booking_request',
  'quote_request',
  'b2b_quote',
  'phone_call',
  'form_lead',
  'purchase',
] as const;

/** An https page, or null when the box is left empty (clears what was saved). */
const landingPage = z
  .string()
  .trim()
  .transform((value) => (value === '' ? null : value))
  .pipe(
    z
      .url({ protocol: /^https$/, error: 'หน้า landing ต้องขึ้นต้นด้วย https://' })
      .max(2048, 'ลิงก์ยาวได้ไม่เกิน 2,048 ตัวอักษร')
      .nullable(),
  );

const weeks = (min: number, max: number) =>
  z.coerce
    .number({ error: 'กรุณากรอกตัวเลข' })
    .int('กรุณากรอกจำนวนเต็ม')
    .min(min, `ต้องอยู่ระหว่าง ${String(min)}–${String(max)} สัปดาห์`)
    .max(max, `ต้องอยู่ระหว่าง ${String(min)}–${String(max)} สัปดาห์`);

const settingsForm = z.object({
  landingPages: z.object({
    default: landingPage,
    line_add: landingPage,
    booking_request: landingPage,
    quote_request: landingPage,
    b2b_quote: landingPage,
    phone_call: landingPage,
    form_lead: landingPage,
    purchase: landingPage,
  }),
  halfLifeWeeks: weeks(1, 52),
  staleAfterWeeks: weeks(2, 52),
});

export function parseGrowthSettingsForm(form: FormData): ReturnType<typeof settingsForm.safeParse> {
  return settingsForm.safeParse({
    landingPages: Object.fromEntries(LANDING_PAGE_KEYS.map((key) => [key, field(form, key)])),
    halfLifeWeeks: field(form, 'halfLifeWeeks'),
    staleAfterWeeks: field(form, 'staleAfterWeeks'),
  });
}

const lessonDecisionForm = z.object({
  decision: z.enum(['approve', 'reject'], { error: 'กรุณาเลือกอนุมัติหรือไม่อนุมัติ' }),
  note: z
    .string()
    .trim()
    .max(2000, 'หมายเหตุยาวได้ไม่เกิน 2,000 ตัวอักษร')
    .transform((value) => (value === '' ? undefined : value)),
});

export function parseLessonDecisionForm(
  form: FormData,
): ReturnType<typeof lessonDecisionForm.safeParse> {
  return lessonDecisionForm.safeParse({
    decision: field(form, 'decision'),
    note: field(form, 'note'),
  });
}

/** Inspiration links (ADR 0076): a paste with links in it, and one short note. */
export const INSPIRATION_TEXT_MAX = 40_000;
export const INSPIRATION_NOTE_MAX = 500;

const inspirationForm = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'วางลิงก์อย่างน้อย 1 ลิงก์')
    .max(INSPIRATION_TEXT_MAX, 'ข้อความยาวเกินไป ลองแบ่งวางทีละส่วน')
    .refine((value) => /https:\/\/\S+/u.test(value), 'ต้องมีลิงก์ที่ขึ้นต้นด้วย https:// อย่างน้อย 1 ลิงก์'),
  note: z
    .string()
    .trim()
    .max(INSPIRATION_NOTE_MAX, `โน้ตยาวได้ไม่เกิน ${String(INSPIRATION_NOTE_MAX)} ตัวอักษร`)
    .transform((value) => (value === '' ? undefined : value)),
});

export function parseInspirationForm(form: FormData): ReturnType<typeof inspirationForm.safeParse> {
  return inspirationForm.safeParse({ text: field(form, 'text'), note: field(form, 'note') });
}

export const INSPIRATION_SET_STATUSES = ['new', 'dismissed'] as const;
export const inspirationStatus = z.enum(INSPIRATION_SET_STATUSES);

/** The name of a send-only key (ADR 0077), as the API checks it. */
export const INBOX_KEY_LABEL_MAX = 60;
export const DEFAULT_INBOX_KEY_LABEL = 'Grok Bot';

/** A question left for the client's bot (ADR 0083), as the API checks it. */
export const INBOX_QUESTION_MAX = 500;
const inboxQuestionForm = z.object({
  question: z
    .string()
    .trim()
    .min(1, 'พิมพ์คำถามก่อน')
    .max(INBOX_QUESTION_MAX, `คำถามยาวได้ไม่เกิน ${String(INBOX_QUESTION_MAX)} ตัวอักษร`),
});

export function parseInboxQuestionForm(
  form: FormData,
): ReturnType<typeof inboxQuestionForm.safeParse> {
  return inboxQuestionForm.safeParse({ question: field(form, 'question') });
}

const inboxKeyForm = z.object({
  answersQuestions: z.boolean(),
  label: z
    .string()
    .trim()
    .max(INBOX_KEY_LABEL_MAX, `ชื่อยาวได้ไม่เกิน ${String(INBOX_KEY_LABEL_MAX)} ตัวอักษร`)
    .transform((value) => (value === '' ? DEFAULT_INBOX_KEY_LABEL : value)),
});

export function parseInboxKeyForm(form: FormData): ReturnType<typeof inboxKeyForm.safeParse> {
  return inboxKeyForm.safeParse({
    label: field(form, 'label'),
    answersQuestions: form.get('answersQuestions') === 'on',
  });
}
