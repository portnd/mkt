import { describe, expect, it } from 'vitest';
import {
  minutesOf,
  parseDecisionForm,
  parseFactCheckForm,
  parseImportForm,
  parseLocationForm,
  parseRatingForm,
  parseReplyForm,
  parseRequestEditForm,
  parseRequestForm,
  parseResolutionForm,
} from './local-search-inputs';

const L = '01938f3e-0000-7000-8000-000000000004';

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const errorsOf = (result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) =>
  Object.fromEntries(
    (result.error?.issues ?? []).map((issue) => [issue.path.map(String).join('.'), issue.message]),
  );

describe('minutesOf', () => {
  it.each<[string, number | undefined]>([
    ['00:00', 0],
    ['08:30', 510],
    ['24:00', 1_440],
    ['24:01', undefined],
    ['25:00', undefined],
    ['08:60', undefined],
    ['8:30', undefined],
    ['08-30', undefined],
    ['0a:30', undefined],
  ])('%s reads as %s', (text, minutes) => {
    expect(minutesOf(text)).toBe(minutes);
  });
});

describe('location form', () => {
  it('reads a listing with categories, hours and the two flags', () => {
    const result = parseLocationForm(
      form({
        name: ' โซลาร์ลำปาง ',
        placeId: 'ChIJ_fictional_123',
        storeCode: ' 14102936934552325159 ',
        mapsUrl: '',
        reviewUrl: 'https://g.page/r/fictional/review',
        address: '',
        categories: 'ผู้ติดตั้งโซลาร์, ร้านไฟฟ้า\nช่างไฟ',
        hours: 'mon 08:00-17:00\n\nSAT 09:00-12:00',
        verified: 'on',
      }),
    );
    expect(result).toEqual({
      success: true,
      data: {
        name: 'โซลาร์ลำปาง',
        placeId: 'ChIJ_fictional_123',
        storeCode: '14102936934552325159',
        reviewUrl: 'https://g.page/r/fictional/review',
        categories: ['ผู้ติดตั้งโซลาร์', 'ร้านไฟฟ้า', 'ช่างไฟ'],
        hours: [
          { day: 'mon', opens: '08:00', closes: '17:00' },
          { day: 'sat', opens: '09:00', closes: '12:00' },
        ],
        verified: true,
        managerAccess: false,
      },
    });
  });

  it.each(['12-34', 'abc', '1'.repeat(41)])('refuses the store code %j', (storeCode) => {
    const result = parseLocationForm(
      form({ name: 'ร้าน', placeId: 'ChIJ_fictional_123', storeCode }),
    );
    expect(result.success).toBe(false);
    expect(errorsOf(result)).toMatchObject({ storeCode: 'รหัสร้านต้องเป็นตัวเลขไม่เกิน 40 หลัก' });
  });

  it('treats a blank store code as none', () => {
    const result = parseLocationForm(
      form({ name: 'ร้าน', placeId: 'ChIJ_fictional_123', storeCode: '  ' }),
    );
    expect(result.success && 'storeCode' in result.data).toBe(false);
  });

  it('accepts a Maps link instead of a place id', () => {
    const result = parseLocationForm(
      form({ name: 'ร้าน', mapsUrl: 'https://maps.example.com/x', managerAccess: 'on' }),
    );
    expect(result.success && result.data).toMatchObject({
      mapsUrl: 'https://maps.example.com/x',
      managerAccess: true,
      hours: [],
      categories: [],
    });
  });

  it('names the fields a person must fix', () => {
    const result = parseLocationForm(form({ name: '', mapsUrl: 'http://maps.example.com' }));
    expect(result.success).toBe(false);
    expect(errorsOf(result)).toMatchObject({
      name: 'กรุณากรอกชื่อโปรไฟล์ธุรกิจ',
      mapsUrl: 'ลิงก์ต้องขึ้นต้นด้วย https://',
    });
  });

  it.each([
    'monday 08:00-17:00',
    'tue 17:00-08:00',
    'wed 08:00-17:00 extra',
    'thu 08:00-12:00-13:00',
    'fri 08:00',
  ])('refuses the hours line %j and names it', (line) => {
    const result = parseLocationForm(
      form({ name: 'ร้าน', placeId: 'ChIJ_fictional_123', hours: `\n${line}` }),
    );
    expect(errorsOf(result)['hours']).toContain('บรรทัด 2');
  });

  it('refuses more than ten categories', () => {
    const result = parseLocationForm(
      form({
        name: 'ร้าน',
        placeId: 'ChIJ_fictional_123',
        categories: Array.from({ length: 11 }, (_, i) => `c${String(i)}`).join(','),
      }),
    );
    expect(errorsOf(result)).toMatchObject({ categories: 'ใส่หมวดหมู่ได้ไม่เกิน 10 หมวด' });
  });

  it('refuses a listing with neither place id nor Maps link, long categories and too many hours', () => {
    const result = parseLocationForm(
      form({
        name: 'ร้าน',
        categories: 'ก'.repeat(101),
        hours: Array.from({ length: 15 }, () => 'mon 08:00-09:00').join('\n'),
      }),
    );
    expect(errorsOf(result)).toMatchObject({
      placeId: 'ใส่ Place ID หรือลิงก์ Google Maps อย่างน้อยหนึ่งอย่าง',
      categories: 'แต่ละหมวดหมู่ยาวได้ไม่เกิน 100 ตัวอักษร',
      hours: 'ใส่เวลาทำการได้ไม่เกิน 14 ช่วง',
    });
  });

  it('refuses an over-long link', () => {
    const result = parseLocationForm(
      form({ name: 'ร้าน', mapsUrl: `https://example.com/${'a'.repeat(2_100)}` }),
    );
    expect(errorsOf(result)).toMatchObject({ mapsUrl: 'ลิงก์ยาวเกินไป' });
  });
});

describe('rating and import forms', () => {
  it('reads a rating snapshot', () => {
    expect(
      parseRatingForm(
        form({ locationId: L, capturedOn: '2026-12-01', rating: '4.7', reviewCount: '23' }),
      ),
    ).toEqual({
      success: true,
      data: { locationId: L, capturedOn: '2026-12-01', rating: 4.7, reviewCount: 23 },
    });
    const bad = parseRatingForm(
      form({ locationId: 'x', capturedOn: '1/12/2026', rating: '6', reviewCount: '0' }),
    );
    expect(Object.keys(errorsOf(bad)).sort()).toEqual([
      'capturedOn',
      'locationId',
      'rating',
      'reviewCount',
    ]);
  });

  it('reads an import and refuses an empty or oversized file', () => {
    expect(parseImportForm(form({ locationId: L, csv: 'rating,date' }))).toEqual({
      success: true,
      data: { locationId: L, csv: 'rating,date' },
    });
    expect(errorsOf(parseImportForm(form({ locationId: L, csv: '' })))).toMatchObject({
      csv: 'กรุณาเลือกไฟล์ CSV หรือวางข้อมูลรีวิว',
    });
    expect(
      errorsOf(parseImportForm(form({ locationId: L, csv: 'ก'.repeat(400_000) }))),
    ).toMatchObject({ csv: 'ไฟล์ใหญ่เกิน 1 MB' });
  });
});

describe('notes, replies and decisions', () => {
  it('reads a resolution note, empty allowed, and caps it', () => {
    expect(parseResolutionForm(form({ note: ' โทรคุยแล้ว ' }))).toEqual({
      success: true,
      data: { note: 'โทรคุยแล้ว' },
    });
    expect(parseResolutionForm(form({})).success).toBe(true);
    expect(parseResolutionForm(form({ note: 'ก'.repeat(1_001) })).success).toBe(false);
  });

  it('needs reply words within Google’s cap', () => {
    expect(parseReplyForm(form({ body: ' ขอบคุณค่ะ ' }))).toEqual({
      success: true,
      data: { body: 'ขอบคุณค่ะ' },
    });
    expect(errorsOf(parseReplyForm(form({ body: ' ' })))).toEqual({ body: 'กรุณาเขียนคำตอบ' });
    expect(parseReplyForm(form({ body: 'ก'.repeat(4_097) })).success).toBe(false);
  });

  it('approves without a note and rejects only with a reason', () => {
    expect(parseDecisionForm(form({ decision: 'approve' }))).toEqual({
      success: true,
      data: { decision: 'approve', note: undefined },
    });
    expect(errorsOf(parseDecisionForm(form({ decision: 'reject' })))).toEqual({
      note: 'กรุณาบอกเหตุผลที่ไม่อนุมัติ',
    });
    expect(parseDecisionForm(form({ decision: 'maybe' })).success).toBe(false);
  });
});

describe('review request forms', () => {
  it('reads an external reference as typed and a record id in lower case', () => {
    expect(
      parseRequestForm(
        form({ contactKind: 'external', contactRef: 'JOB-2026_01', channel: 'line' }),
      ),
    ).toEqual({
      success: true,
      data: { contact: { kind: 'external', ref: 'JOB-2026_01' }, channel: 'line' },
    });
    const upper = '01938F3E-0000-7000-8000-00000000000A';
    expect(
      parseRequestForm(
        form({
          contactKind: 'booking_customer',
          contactRef: upper,
          channel: 'sms',
          message: 'ขอบคุณที่ใช้บริการ',
          locationId: L,
        }),
      ),
    ).toEqual({
      success: true,
      data: {
        contact: { kind: 'booking_customer', ref: upper.toLowerCase() },
        channel: 'sms',
        message: 'ขอบคุณที่ใช้บริการ',
        locationId: L,
      },
    });
  });

  it.each([
    ['external', 'โทร 0812345678', 'ห้ามใส่เบอร์โทรหรืออีเมล'],
    ['external', 'a'.repeat(65), 'ไม่เกิน 64'],
    ['pipeline_contact', 'not-a-uuid', 'UUID'],
  ])('refuses a %s reference %j', (kind, ref, message) => {
    const result = parseRequestForm(form({ contactKind: kind, contactRef: ref, channel: 'line' }));
    expect(errorsOf(result)['contactRef']).toContain(message);
  });

  it('refuses an unknown kind or channel and an empty reference', () => {
    const result = parseRequestForm(form({ contactKind: 'phone', contactRef: '', channel: 'fax' }));
    expect(Object.keys(errorsOf(result)).sort()).toEqual(['channel', 'contactKind', 'contactRef']);
  });

  it('edits a draft’s channel and words', () => {
    expect(parseRequestEditForm(form({ channel: 'email', message: 'ขอบคุณค่ะ' }))).toEqual({
      success: true,
      data: { channel: 'email', message: 'ขอบคุณค่ะ' },
    });
    expect(parseRequestEditForm(form({ channel: 'email', message: '' })).success).toBe(false);
  });
});

describe('GEO fact check form', () => {
  const base = {
    assistant: 'chatgpt',
    observedOn: '2026-12-01',
    question: 'ติดตั้งโซลาร์ลำปางที่ไหนดี',
    answerExcerpt: 'ร้านเปิดทุกวัน',
    topic: 'hours',
    profileFact: 'เปิดจันทร์ถึงเสาร์',
  };

  it('drops a fix typed for an accurate answer', () => {
    expect(
      parseFactCheckForm(
        form({ ...base, verdict: 'accurate', proposedFix: 'ไม่ต้อง', fixTarget: 'website' }),
      ),
    ).toEqual({ success: true, data: { ...base, verdict: 'accurate' } });
  });

  it('keeps the fix and the observation for a wrong answer', () => {
    expect(
      parseFactCheckForm(
        form({
          ...base,
          observationId: L,
          verdict: 'inaccurate',
          proposedFix: 'แก้เวลาทำการใน GBP',
          fixTarget: 'google_business_profile',
        }),
      ),
    ).toEqual({
      success: true,
      data: {
        ...base,
        observationId: L,
        verdict: 'inaccurate',
        proposedFix: 'แก้เวลาทำการใน GBP',
        fixTarget: 'google_business_profile',
      },
    });
  });

  it('needs a fix and its target for a wrong answer', () => {
    expect(errorsOf(parseFactCheckForm(form({ ...base, verdict: 'outdated' })))).toEqual({
      proposedFix: 'คำตอบผิด ต้องเสนอวิธีแก้ที่ต้นทาง',
      fixTarget: 'กรุณาเลือกจุดที่ต้องแก้',
    });
  });

  it('refuses unknown lists and empty texts', () => {
    const result = parseFactCheckForm(
      form({
        observationId: 'x',
        assistant: 'bard',
        observedOn: 'yesterday',
        question: '',
        answerExcerpt: '',
        topic: 'weather',
        profileFact: '',
        verdict: 'meh',
      }),
    );
    expect(Object.keys(errorsOf(result)).sort()).toEqual([
      'answerExcerpt',
      'assistant',
      'observationId',
      'observedOn',
      'profileFact',
      'question',
      'topic',
      'verdict',
    ]);
  });
});
