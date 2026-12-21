'use client';

import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import type { FormState } from '../../server/actions/form-state';
import {
  CONTACT_KINDS,
  FACT_TOPICS,
  FIX_TARGETS,
  GEO_ASSISTANTS,
  MAX_ADDRESS_CHARS,
  MAX_ANSWER_EXCERPT_CHARS,
  MAX_CSV_BYTES,
  MAX_FIX_CHARS,
  MAX_GEO_QUESTION_CHARS,
  MAX_LOCATION_NAME_CHARS,
  MAX_NOTE_CHARS,
  MAX_PROFILE_FACT_CHARS,
  MAX_REPLY_CHARS,
  MAX_REQUEST_MESSAGE_CHARS,
  MAX_RESOLUTION_NOTE_CHARS,
  REQUEST_CHANNELS,
  VERDICTS,
} from '../../server/actions/local-search-inputs';
import type { Location, LocalGeoView, ReviewRequest } from '../../server/api/local-search-client';
import { Button, describedBy, Field, FILE_INPUT_CLASS, INPUT_CLASS } from '../components';
import {
  ASSISTANT_LABELS,
  CHANNEL_LABELS,
  CONTACT_KIND_LABELS,
  FIX_TARGET_LABELS,
  IMPORT_NOTE,
  TOPIC_LABELS,
  VERDICT_LABELS,
} from '../local-search-labels';
import { FormNotice } from './form-notice';
import { fieldError, useActionForm, type FormAction } from './use-action-form';

type Action = FormAction<FormState>;

/** A listing to pick in a form: its id and name. */
export interface ListingChoice {
  readonly id: string;
  readonly name: string;
}

/** Hours as the form types them: one `mon 08:00-17:00` per line. */
export function hoursText(hours: Location['hours']): string {
  return hours.map((entry) => `${entry.day} ${entry.opens}-${entry.closes}`).join('\n');
}

function ListingSelect({
  id,
  listings,
  error,
}: {
  readonly id: string;
  readonly listings: readonly ListingChoice[];
  readonly error: string | undefined;
}): ReactNode {
  return (
    <Field id={id} label="โปรไฟล์ธุรกิจ" error={error}>
      <select
        id={id}
        name="locationId"
        defaultValue={listings[0]?.id ?? ''}
        className={INPUT_CLASS}
        {...describedBy(id, error)}
      >
        {listings.map((listing) => (
          <option key={listing.id} value={listing.id}>
            {listing.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

/**
 * Records or updates a Google Business Profile listing (manual until GBP API access). Verified
 * and manager access are what the profile manager shows; onboarding readiness reads them.
 */
export function LocationForm({
  action,
  location,
}: {
  readonly action: Action;
  /** The listing being edited; absent for a new one. */
  readonly location?: Location;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(
    action,
    undefined,
    location === undefined ? 'success' : null,
  );
  const prefix = location === undefined ? 'location-new' : `location-${location.id}`;
  const error = (name: string) => fieldError(state, name);
  const text = (
    name: 'name' | 'placeId' | 'storeCode' | 'mapsUrl' | 'reviewUrl' | 'address',
    label: string,
    options: { readonly hint?: string; readonly max?: number } = {},
  ) => (
    <Field
      id={`${prefix}-${name}`}
      label={label}
      error={error(name)}
      {...(options.hint !== undefined && { hint: options.hint })}
    >
      <input
        id={`${prefix}-${name}`}
        name={name}
        defaultValue={location?.[name] ?? ''}
        maxLength={options.max ?? 2_048}
        className={INPUT_CLASS}
        {...describedBy(`${prefix}-${name}`, error(name))}
      />
    </Field>
  );
  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="space-y-3"
      aria-label={location === undefined ? 'บันทึกโปรไฟล์ธุรกิจ' : `แก้ไข ${location.name}`}
      noValidate
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {text('name', 'ชื่อบน Google', { max: MAX_LOCATION_NAME_CHARS })}
        {text('placeId', 'Place ID', { hint: 'เช่น ChIJ… จาก Google', max: 200 })}
        {text('storeCode', 'รหัสร้าน (Store code)', {
          hint: 'ตัวเลขจากคอลัมน์ Store code ในไฟล์ Insights ใช้จับคู่ไฟล์รายเดือนกับโปรไฟล์นี้',
          max: 40,
        })}
        {text('mapsUrl', 'ลิงก์ Google Maps', { hint: 'ใส่ Place ID หรือลิงก์อย่างน้อยหนึ่งอย่าง' })}
        {text('reviewUrl', 'ลิงก์ขอรีวิว', { hint: 'ลิงก์ “ขอรีวิว” จากตัวจัดการโปรไฟล์' })}
        {text('address', 'ที่อยู่', { max: MAX_ADDRESS_CHARS })}
      </div>
      <Field
        id={`${prefix}-categories`}
        label="หมวดหมู่"
        hint="คั่นด้วยจุลภาคหรือขึ้นบรรทัดใหม่ หมวดแรกคือหมวดหลัก"
        error={error('categories')}
      >
        <textarea
          id={`${prefix}-categories`}
          name="categories"
          rows={2}
          defaultValue={location?.categories.join('\n') ?? ''}
          className={INPUT_CLASS}
          {...describedBy(`${prefix}-categories`, error('categories'))}
        />
      </Field>
      <Field
        id={`${prefix}-hours`}
        label="เวลาทำการ"
        hint="บรรทัดละช่วง เช่น mon 08:00-17:00 (mon tue wed thu fri sat sun)"
        error={error('hours')}
      >
        <textarea
          id={`${prefix}-hours`}
          name="hours"
          rows={3}
          defaultValue={location === undefined ? '' : hoursText(location.hours)}
          className={INPUT_CLASS}
          {...describedBy(`${prefix}-hours`, error('hours'))}
        />
      </Field>
      <div className="flex flex-wrap gap-4 text-sm text-ink">
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" name="verified" defaultChecked={location?.verified ?? false} />
          Google ยืนยันโปรไฟล์แล้ว
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            name="managerAccess"
            defaultChecked={location?.managerAccess ?? false}
          />
          เอเจนซี่เป็น manager แล้ว
        </label>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? 'กำลังบันทึก…' : location === undefined ? 'บันทึกโปรไฟล์' : 'บันทึกการแก้ไข'}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}

/** The listing's rating and review count on a day, as Google shows them (aggregates only). */
export function RatingForm({
  action,
  listings,
  today,
}: {
  readonly action: Action;
  readonly listings: readonly ListingChoice[];
  /** Today in Bangkok, `YYYY-MM-DD`. */
  readonly today: string;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action);
  const error = (name: string) => fieldError(state, name);
  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="space-y-3"
      aria-label="บันทึกคะแนนรีวิว"
      noValidate
    >
      <ListingSelect id="rating-location" listings={listings} error={error('locationId')} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="rating-date" label="วันที่ดู" error={error('capturedOn')}>
          <input
            id="rating-date"
            name="capturedOn"
            type="date"
            defaultValue={today}
            className={INPUT_CLASS}
            {...describedBy('rating-date', error('capturedOn'))}
          />
        </Field>
        <Field id="rating-value" label="คะแนนเฉลี่ย" hint="เช่น 4.7" error={error('rating')}>
          <input
            id="rating-value"
            name="rating"
            inputMode="decimal"
            className={INPUT_CLASS}
            {...describedBy('rating-value', error('rating'))}
          />
        </Field>
        <Field id="rating-count" label="จำนวนรีวิว" error={error('reviewCount')}>
          <input
            id="rating-count"
            name="reviewCount"
            inputMode="numeric"
            className={INPUT_CLASS}
            {...describedBy('rating-count', error('reviewCount'))}
          />
        </Field>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? 'กำลังบันทึก…' : 'บันทึกคะแนน'}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}

/**
 * Imports the brand's own reviews from a CSV export. A chosen file is read in the browser into
 * the text box, so the person sees what is sent; the API de-identifies it before storing.
 */
export function ReviewImportForm({
  action,
  listings,
}: {
  readonly action: Action;
  readonly listings: readonly ListingChoice[];
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action);
  // Uncontrolled, so the form's reset after a successful import clears it too.
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [fileError, setFileError] = useState<string | undefined>(undefined);
  const csvError = fileError ?? fieldError(state, 'csv');

  function readFile(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.currentTarget.files?.[0];
    if (file === undefined) return;
    if (file.size > MAX_CSV_BYTES) {
      setFileError('ไฟล์ใหญ่เกิน 1 MB');
      return;
    }
    setFileError(undefined);
    void file.text().then((text) => {
      if (textRef.current !== null) textRef.current.value = text;
    });
  }

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="space-y-3"
      aria-label="นำเข้ารีวิวจาก CSV"
      noValidate
    >
      <p className="rounded-md bg-panel px-3 py-2 text-xs text-ink">{IMPORT_NOTE}</p>
      <ListingSelect
        id="import-location"
        listings={listings}
        error={fieldError(state, 'locationId')}
      />
      <Field id="import-file" label="ไฟล์ CSV" hint="ต้องมีคอลัมน์ rating และ date" error={undefined}>
        <input
          id="import-file"
          type="file"
          accept=".csv,text/csv"
          onChange={readFile}
          className={FILE_INPUT_CLASS}
        />
      </Field>
      <Field id="import-csv" label="ข้อมูลรีวิว (CSV)" error={csvError}>
        <textarea
          id="import-csv"
          name="csv"
          rows={6}
          ref={textRef}
          className={`${INPUT_CLASS} font-mono`}
          {...describedBy('import-csv', csvError)}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? 'กำลังนำเข้า…' : 'นำเข้ารีวิว'}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}

/** A note on how something was handled: a negative review offline, a wrong AI answer's source. */
export function ResolveForm({
  action,
  id,
  label,
  submitLabel,
}: {
  readonly action: Action;
  readonly id: string;
  readonly label: string;
  readonly submitLabel: string;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action);
  const error = fieldError(state, 'note');
  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="space-y-2"
      aria-label={submitLabel}
      noValidate
    >
      <Field id={id} label={label} error={error}>
        <textarea
          id={id}
          name="note"
          rows={2}
          maxLength={MAX_RESOLUTION_NOTE_CHARS}
          className={INPUT_CLASS}
          {...describedBy(id, error)}
        />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? 'กำลังบันทึก…' : submitLabel}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}

/** An owner reply's words: a new draft for a review, or a draft being rewritten. */
export function ReplyForm({
  action,
  id,
  defaultBody = '',
  negative,
}: {
  readonly action: Action;
  readonly id: string;
  readonly defaultBody?: string;
  /** A 1–3 star review: the reply must apologise and invite the reviewer offline. */
  readonly negative: boolean;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(
    action,
    undefined,
    defaultBody === '' ? 'success' : null,
  );
  const error = fieldError(state, 'body');
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-2" aria-label="คำตอบรีวิว" noValidate>
      <Field
        id={id}
        label={defaultBody === '' ? 'ร่างคำตอบ' : 'แก้ไขคำตอบ'}
        hint={
          negative
            ? 'รีวิว 1–3 ดาว: ขอโทษ และชวนคุยต่อทางช่องทางของร้าน ห้ามสัญญาคืนเงิน ส่วนลด หรือรับประกัน และห้ามใส่เบอร์โทรหรืออีเมล'
            : 'ห้ามสัญญาคืนเงิน ส่วนลด หรือรับประกัน และห้ามใส่เบอร์โทรหรืออีเมล'
        }
        error={error}
      >
        <textarea
          id={id}
          name="body"
          rows={3}
          maxLength={MAX_REPLY_CHARS}
          defaultValue={defaultBody}
          className={INPUT_CLASS}
          {...describedBy(id, error)}
        />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? 'กำลังบันทึก…' : 'บันทึกร่าง'}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}

/** Approve or reject a pending reply or request; rejecting needs a reason. */
export function LocalDecisionForm({
  action,
  id,
  label,
}: {
  readonly action: Action;
  readonly id: string;
  readonly label: string;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action);
  const error = fieldError(state, 'note');
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-2" aria-label={label} noValidate>
      <Field id={id} label="หมายเหตุ" hint="จำเป็นเมื่อไม่อนุมัติ" error={error}>
        <textarea
          id={id}
          name="note"
          rows={2}
          maxLength={MAX_NOTE_CHARS}
          className={INPUT_CLASS}
          {...describedBy(id, error)}
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" name="decision" value="approve" disabled={pending}>
          อนุมัติ
        </Button>
        <Button type="submit" name="decision" value="reject" variant="secondary" disabled={pending}>
          ไม่อนุมัติ
        </Button>
      </div>
      <FormNotice state={state} />
    </form>
  );
}

function ChannelSelect({
  id,
  defaultValue,
  error,
}: {
  readonly id: string;
  readonly defaultValue: string;
  readonly error: string | undefined;
}): ReactNode {
  return (
    <Field id={id} label="ช่องทางที่จะส่ง" error={error}>
      <select
        id={id}
        name="channel"
        defaultValue={defaultValue}
        className={INPUT_CLASS}
        {...describedBy(id, error)}
      >
        {REQUEST_CHANNELS.map((channel) => (
          <option key={channel} value={channel}>
            {CHANNEL_LABELS[channel]}
          </option>
        ))}
      </select>
    </Field>
  );
}

/**
 * Asks a contact for a review. Who is a reference into the module that holds the person (or an
 * opaque job number), never a name or number; a person sends it after approval.
 */
export function RequestForm({
  action,
  listings,
}: {
  readonly action: Action;
  readonly listings: readonly ListingChoice[];
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action);
  const error = (name: string) => fieldError(state, name);
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3" aria-label="ขอรีวิว" noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="request-kind" label="ประเภทผู้ติดต่อ" error={error('contactKind')}>
          <select
            id="request-kind"
            name="contactKind"
            defaultValue="external"
            className={INPUT_CLASS}
            {...describedBy('request-kind', error('contactKind'))}
          >
            {CONTACT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {CONTACT_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="request-ref"
          label="รหัสอ้างอิง"
          hint="รหัสจากระบบ หรือเลขงาน ห้ามใส่ชื่อ เบอร์โทร หรืออีเมล"
          error={error('contactRef')}
        >
          <input
            id="request-ref"
            name="contactRef"
            maxLength={64}
            className={INPUT_CLASS}
            {...describedBy('request-ref', error('contactRef'))}
          />
        </Field>
        <ChannelSelect id="request-channel" defaultValue="line" error={error('channel')} />
        <Field id="request-location" label="โปรไฟล์ธุรกิจ" error={error('locationId')}>
          <select id="request-location" name="locationId" defaultValue="" className={INPUT_CLASS}>
            <option value="">อัตโนมัติ (โปรไฟล์ที่มีลิงก์ขอรีวิว)</option>
            {listings.map((listing) => (
              <option key={listing.id} value={listing.id}>
                {listing.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field
        id="request-message"
        label="ข้อความ"
        hint="เว้นว่างเพื่อใช้ข้อความขอบคุณพร้อมลิงก์ขอรีวิว ห้ามให้ของตอบแทน และห้ามขอเฉพาะรีวิวดีหรือ 5 ดาว"
        error={error('message')}
      >
        <textarea
          id="request-message"
          name="message"
          rows={3}
          maxLength={MAX_REQUEST_MESSAGE_CHARS}
          className={INPUT_CLASS}
          {...describedBy('request-message', error('message'))}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? 'กำลังบันทึก…' : 'สร้างร่างคำขอรีวิว'}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}

/** A draft request's channel and words. */
export function RequestEditForm({
  action,
  request,
}: {
  readonly action: Action;
  readonly request: ReviewRequest;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action, undefined, null);
  const prefix = `request-${request.id}`;
  const error = (name: string) => fieldError(state, name);
  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="space-y-2"
      aria-label="แก้ไขคำขอรีวิว"
      noValidate
    >
      <ChannelSelect
        id={`${prefix}-channel`}
        defaultValue={request.channel}
        error={error('channel')}
      />
      <Field id={`${prefix}-message`} label="ข้อความ" error={error('message')}>
        <textarea
          id={`${prefix}-message`}
          name="message"
          rows={3}
          maxLength={MAX_REQUEST_MESSAGE_CHARS}
          defaultValue={request.message ?? ''}
          className={INPUT_CLASS}
          {...describedBy(`${prefix}-message`, error('message'))}
        />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? 'กำลังบันทึก…' : 'บันทึกข้อความ'}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}

/**
 * An AI assistant's answer checked against the approved Brand Profile. A wrong answer needs the
 * fix proposed at its source; the answer excerpt is de-identified by the API.
 */
export function FactCheckForm({
  action,
  observations,
  today,
}: {
  readonly action: Action;
  readonly observations: LocalGeoView['research']['observations'];
  readonly today: string;
}): ReactNode {
  const { state, pending, formRef, onSubmit } = useActionForm(action);
  const error = (name: string) => fieldError(state, name);
  const select = <T extends string>(
    name: string,
    label: string,
    options: readonly T[],
    labels: Readonly<Record<T, string>>,
    blank?: string,
  ) => (
    <Field id={`fact-${name}`} label={label} error={error(name)}>
      <select
        id={`fact-${name}`}
        name={name}
        defaultValue={blank === undefined ? options[0] : ''}
        className={INPUT_CLASS}
        {...describedBy(`fact-${name}`, error(name))}
      >
        {blank === undefined ? null : <option value="">{blank}</option>}
        {options.map((option) => (
          <option key={option} value={option}>
            {labels[option]}
          </option>
        ))}
      </select>
    </Field>
  );
  const textarea = (name: string, label: string, max: number) => (
    <Field id={`fact-${name}`} label={label} error={error(name)}>
      <textarea
        id={`fact-${name}`}
        name={name}
        rows={2}
        maxLength={max}
        className={INPUT_CLASS}
        {...describedBy(`fact-${name}`, error(name))}
      />
    </Field>
  );
  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="space-y-3"
      aria-label="ตรวจคำตอบของ AI"
      noValidate
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {select('assistant', 'ผู้ช่วย AI', GEO_ASSISTANTS, ASSISTANT_LABELS)}
        <Field id="fact-observedOn" label="วันที่ถาม" error={error('observedOn')}>
          <input
            id="fact-observedOn"
            name="observedOn"
            type="date"
            defaultValue={today}
            className={INPUT_CLASS}
            {...describedBy('fact-observedOn', error('observedOn'))}
          />
        </Field>
        {select('topic', 'หัวข้อ', FACT_TOPICS, TOPIC_LABELS)}
      </div>
      {observations.length === 0 ? null : (
        <Field
          id="fact-observationId"
          label="คำตอบที่บันทึกในงานวิจัย (ถ้ามี)"
          error={error('observationId')}
        >
          <select
            id="fact-observationId"
            name="observationId"
            defaultValue=""
            className={INPUT_CLASS}
          >
            <option value="">ไม่อ้างอิง</option>
            {observations.map((observation) => (
              <option key={observation.id} value={observation.id}>
                {`${ASSISTANT_LABELS[observation.assistant]} · ${observation.observedOn} · ${observation.question}`}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field id="fact-question" label="คำถาม" error={error('question')}>
        <input
          id="fact-question"
          name="question"
          maxLength={MAX_GEO_QUESTION_CHARS}
          className={INPUT_CLASS}
          {...describedBy('fact-question', error('question'))}
        />
      </Field>
      {textarea('answerExcerpt', 'AI ตอบว่า', MAX_ANSWER_EXCERPT_CHARS)}
      {textarea('profileFact', 'Brand Profile ที่อนุมัติบอกว่า', MAX_PROFILE_FACT_CHARS)}
      <div className="grid gap-3 sm:grid-cols-2">
        {select('verdict', 'ผลการตรวจ', VERDICTS, VERDICT_LABELS)}
        {select('fixTarget', 'ต้องแก้ที่', FIX_TARGETS, FIX_TARGET_LABELS, 'ไม่ต้องแก้')}
      </div>
      {textarea('proposedFix', 'วิธีแก้ที่ต้นทาง', MAX_FIX_CHARS)}
      <Button type="submit" disabled={pending}>
        {pending ? 'กำลังบันทึก…' : 'บันทึกการตรวจ'}
      </Button>
      <FormNotice state={state} />
    </form>
  );
}
