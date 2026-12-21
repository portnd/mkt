// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormState } from '../../server/actions/form-state';
import type { Location, ReviewRequest } from '../../server/api/local-search-client';
import {
  FactCheckForm,
  hoursText,
  LocalDecisionForm,
  LocationForm,
  RatingForm,
  ReplyForm,
  RequestEditForm,
  RequestForm,
  ResolveForm,
  ReviewImportForm,
} from './local-search-forms';

afterEach(cleanup);

type Seen = Record<string, FormDataEntryValue>;

function actionReturning(state: FormState) {
  const seen: Seen[] = [];
  const action = vi.fn((_previous: FormState, form: FormData) => {
    seen.push(Object.fromEntries(form.entries()));
    return Promise.resolve(state);
  });
  return { action, seen };
}

const OK: FormState = { status: 'success', message: 'บันทึกแล้ว' };
const AT = '2026-12-01T03:00:00.000Z';
const LISTINGS = [
  { id: 'loc-1', name: 'โซลาร์ลำปาง' },
  { id: 'loc-2', name: 'สาขาสอง' },
];

const LOCATION: Location = {
  id: 'loc-1',
  name: 'โซลาร์ลำปาง',
  placeId: 'ChIJ_fictional_123',
  storeCode: '14102936934552325159',
  categories: ['ผู้ติดตั้งโซลาร์', 'ช่างไฟ'],
  hours: [
    { day: 'mon', opens: '08:00', closes: '17:00' },
    { day: 'sat', opens: '09:00', closes: '12:00' },
  ],
  verified: true,
  managerAccess: false,
  createdAt: AT,
  updatedAt: AT,
};

describe('hoursText', () => {
  it('writes hours back as the form types them', () => {
    expect(hoursText(LOCATION.hours)).toBe('mon 08:00-17:00\nsat 09:00-12:00');
  });
});

describe('LocationForm', () => {
  it('submits a new listing with its flags', async () => {
    const { action, seen } = actionReturning(OK);
    render(<LocationForm action={action} />);
    await userEvent.type(screen.getByLabelText('ชื่อบน Google'), 'ร้านสมมติ');
    await userEvent.type(screen.getByLabelText('Place ID'), 'ChIJ_fictional_999');
    await userEvent.type(screen.getByLabelText('รหัสร้าน (Store code)'), '4110');
    await userEvent.click(screen.getByLabelText('เอเจนซี่เป็น manager แล้ว'));
    await userEvent.click(screen.getByRole('button', { name: 'บันทึกโปรไฟล์' }));
    await waitFor(() => {
      expect(seen).toHaveLength(1);
    });
    expect(seen[0]).toMatchObject({
      name: 'ร้านสมมติ',
      placeId: 'ChIJ_fictional_999',
      storeCode: '4110',
      managerAccess: 'on',
    });
    expect(seen[0]?.['verified']).toBeUndefined();
    expect(await screen.findByRole('status')).toBeTruthy();
  });

  it('gives the two flag checkboxes a 44px row', () => {
    const { action } = actionReturning(OK);
    render(<LocationForm action={action} />);
    for (const name of ['Google ยืนยันโปรไฟล์แล้ว', 'เอเจนซี่เป็น manager แล้ว']) {
      const row = screen.getByLabelText(name).closest('label');
      expect(row?.className).toContain('min-h-11');
    }
  });

  it('prefills an existing listing and shows field errors', async () => {
    const { action } = actionReturning({
      status: 'error',
      message: 'กรุณาตรวจสอบข้อมูลที่กรอก',
      fieldErrors: { hours: 'บรรทัด 1: ใช้รูปแบบ "mon 08:00-17:00"' },
    });
    render(<LocationForm action={action} location={LOCATION} />);
    expect(screen.getByRole('form', { name: 'แก้ไข โซลาร์ลำปาง' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('ชื่อบน Google').value).toBe('โซลาร์ลำปาง');
    // The update replaces every field: the recorded store code must come back with the form.
    expect(screen.getByLabelText<HTMLInputElement>('รหัสร้าน (Store code)').value).toBe(
      '14102936934552325159',
    );
    expect(screen.getByLabelText<HTMLTextAreaElement>('หมวดหมู่').value).toBe('ผู้ติดตั้งโซลาร์\nช่างไฟ');
    expect(screen.getByLabelText<HTMLInputElement>('Google ยืนยันโปรไฟล์แล้ว').checked).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'บันทึกการแก้ไข' }));
    expect(await screen.findByText('บรรทัด 1: ใช้รูปแบบ "mon 08:00-17:00"')).toBeTruthy();
    expect(screen.getByLabelText('เวลาทำการ').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('RatingForm', () => {
  it('submits the rating for the chosen listing on today by default', async () => {
    const { action, seen } = actionReturning(OK);
    render(<RatingForm action={action} listings={LISTINGS} today="2026-12-02" />);
    await userEvent.selectOptions(screen.getByLabelText('โปรไฟล์ธุรกิจ'), 'loc-2');
    await userEvent.type(screen.getByLabelText('คะแนนเฉลี่ย'), '4.6');
    await userEvent.type(screen.getByLabelText('จำนวนรีวิว'), '12');
    await userEvent.click(screen.getByRole('button', { name: 'บันทึกคะแนน' }));
    await waitFor(() => {
      expect(seen[0]).toEqual({
        locationId: 'loc-2',
        capturedOn: '2026-12-02',
        rating: '4.6',
        reviewCount: '12',
      });
    });
  });
});

describe('ReviewImportForm', () => {
  it('reads a chosen file into the text box and sends it', async () => {
    const { action, seen } = actionReturning({
      status: 'success',
      message: 'นำเข้า 1 จาก 1 รีวิว',
    });
    render(<ReviewImportForm action={action} listings={LISTINGS} />);
    expect(screen.getByText(/ห้ามนำเข้ารีวิวของคู่แข่ง/)).toBeTruthy();
    const file = new File(['rating,date\n5,2026-12-01'], 'reviews.csv', { type: 'text/csv' });
    await userEvent.upload(screen.getByLabelText('ไฟล์ CSV'), file);
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('ข้อมูลรีวิว (CSV)').value).toBe(
        'rating,date\n5,2026-12-01',
      );
    });
    await userEvent.click(screen.getByRole('button', { name: 'นำเข้ารีวิว' }));
    await waitFor(() => {
      expect(seen[0]).toEqual({ locationId: 'loc-1', csv: 'rating,date\n5,2026-12-01' });
    });
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('ข้อมูลรีวิว (CSV)').value).toBe('');
    });
  });

  it('refuses a file over 1 MB in the browser and accepts typed text', async () => {
    const { action, seen } = actionReturning(OK);
    render(<ReviewImportForm action={action} listings={LISTINGS} />);
    const big = new File(['x'], 'big.csv', { type: 'text/csv' });
    Object.defineProperty(big, 'size', { value: 2_000_000 });
    await userEvent.upload(screen.getByLabelText('ไฟล์ CSV'), big);
    expect(await screen.findByText('ไฟล์ใหญ่เกิน 1 MB')).toBeTruthy();
    await userEvent.upload(screen.getByLabelText('ไฟล์ CSV'), []);
    await userEvent.type(screen.getByLabelText('ข้อมูลรีวิว (CSV)'), 'rating');
    await userEvent.click(screen.getByRole('button', { name: 'นำเข้ารีวิว' }));
    await waitFor(() => {
      expect(seen[0]?.['csv']).toBe('rating');
    });
  });
});

describe('notes, replies and decisions', () => {
  it('sends a resolution note', async () => {
    const { action, seen } = actionReturning(OK);
    render(
      <ResolveForm action={action} id="resolve-1" label="ดูแลอย่างไร" submitLabel="บันทึกว่าดูแลแล้ว" />,
    );
    await userEvent.type(screen.getByLabelText('ดูแลอย่างไร'), 'โทรคุยแล้ว');
    await userEvent.click(screen.getByRole('button', { name: 'บันทึกว่าดูแลแล้ว' }));
    await waitFor(() => {
      expect(seen[0]).toEqual({ note: 'โทรคุยแล้ว' });
    });
  });

  it('drafts a reply with the negative-review hint and rewrites a draft', async () => {
    const { action, seen } = actionReturning(OK);
    render(<ReplyForm action={action} id="reply-1" negative />);
    expect(screen.getByText(/ขอโทษ และชวนคุยต่อ/)).toBeTruthy();
    await userEvent.type(screen.getByLabelText('ร่างคำตอบ'), 'ขออภัยค่ะ');
    await userEvent.click(screen.getByRole('button', { name: 'บันทึกร่าง' }));
    await waitFor(() => {
      expect(seen[0]).toEqual({ body: 'ขออภัยค่ะ' });
    });
    cleanup();
    render(<ReplyForm action={action} id="reply-2" defaultBody="ขอบคุณค่ะ" negative={false} />);
    expect(screen.getByLabelText<HTMLTextAreaElement>('แก้ไขคำตอบ').value).toBe('ขอบคุณค่ะ');
    expect(screen.queryByText(/ขอโทษ และชวนคุยต่อ/)).toBeNull();
  });

  it('sends the clicked decision with the note', async () => {
    const { action, seen } = actionReturning({
      status: 'error',
      message: 'กรุณาตรวจสอบข้อมูลที่กรอก',
      fieldErrors: { note: 'กรุณาบอกเหตุผลที่ไม่อนุมัติ' },
    });
    render(<LocalDecisionForm action={action} id="decide-1" label="ตัดสินคำตอบรีวิว" />);
    await userEvent.click(screen.getByRole('button', { name: 'ไม่อนุมัติ' }));
    expect(await screen.findByText('กรุณาบอกเหตุผลที่ไม่อนุมัติ')).toBeTruthy();
    expect(seen[0]).toMatchObject({ decision: 'reject' });
    await userEvent.click(screen.getByRole('button', { name: 'อนุมัติ' }));
    await waitFor(() => {
      expect(seen[1]).toMatchObject({ decision: 'approve' });
    });
  });
});

describe('review request forms', () => {
  it('asks a contact by reference with the chosen channel', async () => {
    const { action, seen } = actionReturning(OK);
    render(<RequestForm action={action} listings={LISTINGS} />);
    await userEvent.selectOptions(screen.getByLabelText('ประเภทผู้ติดต่อ'), 'pipeline_account');
    await userEvent.type(screen.getByLabelText('รหัสอ้างอิง'), 'abc');
    await userEvent.selectOptions(screen.getByLabelText('ช่องทางที่จะส่ง'), 'email');
    await userEvent.click(screen.getByRole('button', { name: 'สร้างร่างคำขอรีวิว' }));
    await waitFor(() => {
      expect(seen[0]).toEqual({
        contactKind: 'pipeline_account',
        contactRef: 'abc',
        channel: 'email',
        locationId: '',
        message: '',
      });
    });
  });

  it('edits a draft request prefilled with its message', async () => {
    const request: ReviewRequest = {
      id: 'req-1',
      contact: { kind: 'external', ref: 'JOB-1' },
      trigger: 'manual',
      channel: 'sms',
      status: 'draft',
      createdBy: { type: 'user', id: 'u' },
      createdAt: AT,
      updatedAt: AT,
    };
    const { action, seen } = actionReturning(OK);
    render(<RequestEditForm action={action} request={request} />);
    expect(screen.getByLabelText<HTMLSelectElement>('ช่องทางที่จะส่ง').value).toBe('sms');
    await userEvent.type(screen.getByLabelText('ข้อความ'), 'ขอบคุณค่ะ');
    await userEvent.click(screen.getByRole('button', { name: 'บันทึกข้อความ' }));
    await waitFor(() => {
      expect(seen[0]).toEqual({ channel: 'sms', message: 'ขอบคุณค่ะ' });
    });
  });
});

describe('FactCheckForm', () => {
  it('records a wrong answer with its fix and the observation it cites', async () => {
    const { action, seen } = actionReturning(OK);
    render(
      <FactCheckForm
        action={action}
        today="2026-12-02"
        observations={[
          {
            id: 'obs-1',
            question: 'ร้านไหนดี',
            assistant: 'gemini',
            observedOn: '2026-12-01',
            brandMentioned: true,
          },
        ]}
      />,
    );
    await userEvent.selectOptions(screen.getByLabelText('คำตอบที่บันทึกในงานวิจัย (ถ้ามี)'), 'obs-1');
    await userEvent.type(screen.getByLabelText('คำถาม'), 'ร้านเปิดกี่โมง');
    await userEvent.type(screen.getByLabelText('AI ตอบว่า'), 'เปิด 7 โมง');
    await userEvent.type(screen.getByLabelText('Brand Profile ที่อนุมัติบอกว่า'), 'เปิด 8 โมง');
    await userEvent.selectOptions(screen.getByLabelText('ผลการตรวจ'), 'outdated');
    await userEvent.selectOptions(screen.getByLabelText('ต้องแก้ที่'), 'website');
    await userEvent.type(screen.getByLabelText('วิธีแก้ที่ต้นทาง'), 'แก้หน้าเว็บ');
    await userEvent.click(screen.getByRole('button', { name: 'บันทึกการตรวจ' }));
    await waitFor(() => {
      expect(seen[0]).toEqual({
        assistant: 'chatgpt',
        observedOn: '2026-12-02',
        topic: 'price',
        observationId: 'obs-1',
        question: 'ร้านเปิดกี่โมง',
        answerExcerpt: 'เปิด 7 โมง',
        profileFact: 'เปิด 8 โมง',
        verdict: 'outdated',
        fixTarget: 'website',
        proposedFix: 'แก้หน้าเว็บ',
      });
    });
  });

  it('has no observation picker without research observations', () => {
    const { action } = actionReturning(OK);
    render(<FactCheckForm action={action} today="2026-12-02" observations={[]} />);
    expect(screen.queryByLabelText('คำตอบที่บันทึกในงานวิจัย (ถ้ามี)')).toBeNull();
  });
});
