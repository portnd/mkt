// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Approval } from '../server/api/client';
import type {
  GeoFactCheck,
  LocalGeoView,
  LocationView,
  Review,
  ReviewReply,
  ReviewRequest,
} from '../server/api/local-search-client';
import { moduleDecisionHref } from './approval-links';
import {
  bangkokDate,
  formatShare,
  formatShareDelta,
  formatStars,
  IMPORT_NOTE,
  MANUAL_MODE_NOTE,
} from './local-search-labels';
import {
  AreaPageList,
  AreaSkipList,
  FactCheckList,
  GbpBanner,
  GeoSummary,
  LocationList,
  ReplyList,
  RequestList,
  ReviewList,
} from './local-search-view';

afterEach(cleanup);

const ID = '01938f3e-0000-7000-8000-000000000003';
const B = '01938f3e-0000-7000-8000-000000000002';
const AT = '2026-12-01T03:00:00.000Z';
const actor = { type: 'user' as const, id: ID };

/** Overrides that may also clear an optional field (undefined removes it). */
type Loose<T> = { [K in keyof T]?: T[K] | undefined };

function build<T extends object>(base: T, overrides: Loose<T>): T {
  const entries = Object.entries({ ...base, ...overrides }).filter(
    ([, value]) => value !== undefined,
  );
  return Object.fromEntries(entries) as T;
}

const location = (overrides: Loose<LocationView> = {}): LocationView =>
  build<LocationView>(
    {
      id: 'loc-1',
      name: 'โซลาร์ลำปาง',
      placeId: 'ChIJ_fictional_123',
      storeCode: '14102936934552325159',
      mapsUrl: 'https://maps.example.com/solar',
      reviewUrl: 'https://g.page/r/fictional/review',
      address: 'ถนนสมมติ ลำปาง',
      categories: ['ผู้ติดตั้งโซลาร์'],
      hours: [{ day: 'mon', opens: '08:00', closes: '17:00' }],
      verified: true,
      managerAccess: false,
      latestRating: {
        id: 'r1',
        locationId: 'loc-1',
        capturedOn: '2026-12-01',
        rating: 4.7,
        ratingX100: 470,
        reviewCount: 23,
        source: 'manual',
        createdAt: AT,
      },
      createdAt: AT,
      updatedAt: AT,
    },
    overrides,
  );

const review = (overrides: Loose<Review> = {}): Review =>
  build<Review>(
    {
      id: 'rev-1',
      locationId: 'loc-1',
      rating: 5,
      reviewedOn: '2026-11-30',
      body: 'ทีมงานติดตั้งเรียบร้อย',
      redactedItems: 0,
      ownerReplied: false,
      escalation: 'none',
      createdAt: AT,
    },
    overrides,
  );

const reply = (overrides: Loose<ReviewReply> = {}): ReviewReply =>
  build<ReviewReply>(
    {
      id: 'rep-1',
      reviewId: 'rev-1',
      body: 'ขอบคุณค่ะ',
      status: 'pending_approval',
      createdBy: actor,
      createdAt: AT,
      updatedAt: AT,
    },
    overrides,
  );

const request = (overrides: Loose<ReviewRequest> = {}): ReviewRequest =>
  build<ReviewRequest>(
    {
      id: 'req-1',
      contact: { kind: 'external', ref: 'JOB-1' },
      trigger: 'deal_won',
      triggerRef: ID,
      channel: 'line',
      message: 'ขอบคุณที่ใช้บริการ',
      status: 'draft',
      createdBy: actor,
      createdAt: AT,
      updatedAt: AT,
    },
    overrides,
  );

const check = (overrides: Loose<GeoFactCheck> = {}): GeoFactCheck =>
  build<GeoFactCheck>(
    {
      id: 'fc-1',
      assistant: 'chatgpt',
      observedOn: '2026-12-01',
      question: 'ร้านเปิดวันอาทิตย์ไหม',
      answerExcerpt: 'เปิดทุกวัน',
      topic: 'hours',
      profileFact: 'ปิดวันอาทิตย์',
      verdict: 'inaccurate',
      proposedFix: 'แก้เวลาทำการ',
      fixTarget: 'google_business_profile',
      status: 'open',
      createdBy: actor,
      createdAt: AT,
    },
    overrides,
  );

describe('labels', () => {
  it('formats stars, shares and the Bangkok date', () => {
    expect(formatStars(4.7)).toBe('4.7★');
    expect(formatShare(0.4231)).toBe('42.3%');
    expect(formatShare(null)).toBe('-');
    expect(formatShareDelta(0.05)).toBe('+5.0 จุด');
    expect(formatShareDelta(-0.1)).toBe('-10.0 จุด');
    expect(formatShareDelta(null)).toBe('-');
    expect(bangkokDate(new Date('2026-12-01T18:00:00.000Z'))).toBe('2026-12-02');
  });
});

describe('approval links', () => {
  const approval = (kind: string, payload: Record<string, unknown>): Approval => ({
    id: ID,
    kind,
    status: 'pending',
    subject: { type: 'local_search_review_reply', id: ID },
    payload,
    requestedBy: actor,
    createdAt: AT,
  });

  it('links replies and requests to the brand’s Local tab, only with well-formed ids', () => {
    expect(
      moduleDecisionHref('t', approval('local_search.review_reply', { brandId: B, replyId: ID })),
    ).toBe(`/t/t/brands/${B}/local#reply-${ID}`);
    expect(
      moduleDecisionHref(
        't',
        approval('local_search.review_request', { brandId: B, requestId: ID }),
      ),
    ).toBe(`/t/t/brands/${B}/local#request-${ID}`);
    expect(
      moduleDecisionHref(
        't',
        approval('local_search.review_reply', { brandId: B, replyId: '../x' }),
      ),
    ).toBeUndefined();
    expect(
      moduleDecisionHref('t', approval('local_search.review_request', { brandId: B })),
    ).toBeUndefined();
  });
});

describe('touch targets', () => {
  it('gives the Maps and review links a 44px target', () => {
    render(<LocationList locations={[location()]} />);
    for (const name of ['เปิดใน Google Maps', 'ลิงก์ขอรีวิว']) {
      expect(screen.getByRole('link', { name }).className).toContain('min-h-11');
    }
  });
});

describe('views', () => {
  it('shows manual mode until the GBP API is ready', () => {
    render(<GbpBanner gbp={{ state: 'not_configured', reason: 'gbp_not_configured' }} />);
    expect(screen.getByRole('note').textContent).toBe(MANUAL_MODE_NOTE);
    cleanup();
    render(<GbpBanner gbp={{ state: 'ready' }} />);
    expect(screen.getByText('เชื่อม Google Business Profile API แล้ว')).toBeTruthy();
  });

  it('lists listings with their rating, flags, hours and https links only', () => {
    render(
      <LocationList
        locations={[
          location(),
          location({
            id: 'loc-2',
            name: 'สาขาสอง',
            latestRating: undefined,
            storeCode: undefined,
            verified: false,
            managerAccess: true,
            mapsUrl: 'javascript:alert(1)',
            reviewUrl: undefined,
            address: undefined,
            categories: [],
            hours: [],
          }),
        ]}
        actions={(item) => <span>{`edit ${item.id}`}</span>}
      />,
    );
    expect(screen.getByText('4.7★ จาก 23 รีวิว', { exact: false })).toBeTruthy();
    expect(screen.getByText('ยังไม่มีคะแนน')).toBeTruthy();
    // Only the listing that has a store code shows one.
    expect(screen.getAllByText(/รหัสร้าน:/u).map((node) => node.textContent)).toEqual([
      'รหัสร้าน: 14102936934552325159',
    ]);
    expect(screen.getByText('Google ยืนยันแล้ว')).toBeTruthy();
    expect(screen.getByText('ยังไม่ยืนยัน')).toBeTruthy();
    expect(screen.getByText('เอเจนซี่เป็น manager')).toBeTruthy();
    expect(screen.getByText('ยังไม่ได้สิทธิ์ manager')).toBeTruthy();
    expect(screen.getByText('เวลาทำการ: จันทร์ 08:00–17:00')).toBeTruthy();
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      'https://maps.example.com/solar',
      'https://g.page/r/fictional/review',
    ]);
    expect(screen.getByText('edit loc-2')).toBeTruthy();
  });

  it('says when there is nothing yet', () => {
    render(
      <>
        <LocationList locations={[]} />
        <ReviewList reviews={[]} />
        <ReplyList replies={[]} />
        <RequestList requests={[]} />
        <AreaPageList pages={[]} />
        <FactCheckList checks={[]} />
        <AreaSkipList skipped={[]} />
      </>,
    );
    expect(screen.getByText('ยังไม่ได้บันทึกโปรไฟล์ธุรกิจบน Google')).toBeTruthy();
    expect(screen.getByText('ยังไม่มีรีวิวที่นำเข้า')).toBeTruthy();
    expect(screen.getByText('ยังไม่มีร่างคำตอบรีวิว')).toBeTruthy();
    expect(screen.getByText('ยังไม่มีคำขอรีวิว')).toBeTruthy();
    expect(screen.getByText('ยังไม่มีหน้าพื้นที่ที่ส่งเข้าคอนเทนต์')).toBeTruthy();
    expect(screen.getByText('ยังไม่มีการตรวจคำตอบของ AI')).toBeTruthy();
  });

  it('puts open escalations first and renders review text as text', () => {
    const { container } = render(
      <ReviewList
        reviews={[
          review(),
          review({
            id: 'rev-2',
            rating: 2,
            escalation: 'open',
            body: '<img src=x onerror=alert(1)> รอนานมาก [redacted-phone]',
            redactedItems: 1,
          }),
          review({
            id: 'rev-3',
            rating: 3,
            escalation: 'resolved',
            body: undefined,
            ownerReplied: true,
            resolutionNote: 'โทรคุยแล้ว',
          }),
        ]}
        actions={(item) => <span>{`act ${item.id}`}</span>}
      />,
    );
    const items = [...container.querySelectorAll('li')].map((li) => li.id);
    expect(items[0]).toBe('review-rev-2');
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('<img src=x onerror=alert(1)> รอนานมาก [redacted-phone]')).toBeTruthy();
    expect(screen.getByText('รอทีมดูแล')).toBeTruthy();
    expect(screen.getByText('ดูแลแล้ว')).toBeTruthy();
    expect(screen.getByText('ตัดข้อมูลส่วนบุคคล 1 จุด')).toBeTruthy();
    expect(screen.getByText('ให้คะแนนโดยไม่เขียนข้อความ')).toBeTruthy();
    expect(screen.getByText('เจ้าของตอบบน Google แล้ว')).toBeTruthy();
    expect(screen.getByText('วิธีดูแล: โทรคุยแล้ว')).toBeTruthy();
    expect(screen.getByText('act rev-1')).toBeTruthy();
  });

  it('lists replies with their status, the review link and the approver’s note', () => {
    const { container } = render(
      <ReplyList
        replies={[reply(), reply({ id: 'rep-2', status: 'rejected', decisionNote: 'ยาวไป' })]}
        actions={(item) => <span>{`act ${item.id}`}</span>}
      />,
    );
    expect(container.querySelector('#reply-rep-1')).not.toBeNull();
    expect(screen.getByText('รออนุมัติ')).toBeTruthy();
    expect(screen.getByText('ไม่อนุมัติ')).toBeTruthy();
    expect(screen.getByText('หมายเหตุผู้อนุมัติ: ยาวไป')).toBeTruthy();
    expect(screen.getAllByText('ดูรีวิว')[0]?.getAttribute('href')).toBe('#review-rev-1');
    expect(screen.getByText('act rep-2')).toBeTruthy();
  });

  it('lists requests with their trigger, contact reference and skip reason', () => {
    render(
      <RequestList
        requests={[
          request(),
          request({
            id: 'req-2',
            status: 'skipped',
            skipReason: 'frequency_cap',
            message: undefined,
            trigger: 'booking_completed',
            contact: { kind: 'booking_customer', ref: ID },
          }),
          request({ id: 'req-3', message: undefined }),
          request({ id: 'req-4', status: 'rejected', decisionNote: 'ลูกค้าไม่สะดวก' }),
        ]}
        actions={(item) => <span>{`act ${item.id}`}</span>}
      />,
    );
    expect(screen.getAllByText('ปิดดีลได้', { exact: false })[0]?.textContent).toContain('JOB-1');
    expect(screen.getByText('ขอรีวิวคนนี้ไปแล้วภายใน 180 วัน')).toBeTruthy();
    expect(screen.getAllByText('ยังไม่มีข้อความ เขียนก่อนส่งขออนุมัติ')).toHaveLength(1);
    expect(screen.getByText('หมายเหตุผู้อนุมัติ: ลูกค้าไม่สะดวก')).toBeTruthy();
    expect(screen.getByText('act req-4')).toBeTruthy();
  });

  it('lists area pages and why areas were skipped', () => {
    render(
      <>
        <AreaPageList
          pages={[
            {
              id: 'a1',
              area: 'ลำปาง',
              keywords: ['โซลาร์ ลำปาง'],
              contentItemId: ID,
              createdAt: AT,
            },
          ]}
        />
        <AreaSkipList
          skipped={[
            { area: 'ลำพูน', reason: 'no_keyword' },
            { area: 'ลำปาง', reason: 'already_planned' },
          ]}
        />
      </>,
    );
    expect(screen.getByText('keyword: โซลาร์ ลำปาง')).toBeTruthy();
    expect(screen.getByText('ลำพูน: ยังไม่มี keyword จากงานวิจัยที่พูดถึงพื้นที่นี้')).toBeTruthy();
  });

  it('summarises the GEO baseline, with or without one', () => {
    const research: LocalGeoView['research'] = {
      baseline: { capturedOn: '2026-11-01', mentionRate: 0.2, shareOfVoice: 0.1 },
      current: { answers: 12, mentionRate: 0.25, shareOfVoice: 0.15 },
      comparison: { daysSinceBaseline: 30, mentionRateDelta: 0.05, shareOfVoiceDelta: 0.05 },
      observations: [],
    };
    render(<GeoSummary research={research} />);
    expect(screen.getByText('25.0% จาก 12 คำตอบ')).toBeTruthy();
    expect(screen.getByText('การถูกพูดถึง +5.0 จุด · share of voice +5.0 จุด')).toBeTruthy();
    cleanup();
    render(
      <GeoSummary
        research={{
          current: { answers: 0, mentionRate: null, shareOfVoice: null },
          observations: [],
        }}
      />,
    );
    expect(screen.getByText('ยังไม่ได้เก็บ baseline (เก็บได้ในหน้าวิจัยตลาด)')).toBeTruthy();
  });

  it('lists fact checks with the fix at the source', () => {
    render(
      <FactCheckList
        checks={[
          check(),
          check({
            id: 'fc-2',
            verdict: 'accurate',
            status: 'no_action',
            proposedFix: undefined,
            fixTarget: undefined,
          }),
          check({ id: 'fc-3', status: 'fixed', resolutionNote: 'แก้ GBP แล้ว' }),
        ]}
        actions={(item) => <span>{`act ${item.id}`}</span>}
      />,
    );
    expect(screen.getAllByText('แก้ที่ Google Business Profile: แก้เวลาทำการ')).toHaveLength(2);
    expect(screen.getByText('ไม่ต้องแก้')).toBeTruthy();
    expect(screen.getByText('แก้แล้ว: แก้ GBP แล้ว')).toBeTruthy();
    expect(screen.getByText('act fc-3')).toBeTruthy();
  });

  it('warns about competitors and names in the import note', () => {
    expect(IMPORT_NOTE).toContain('ห้ามนำเข้ารีวิวของคู่แข่ง');
    expect(IMPORT_NOTE).toContain('ไม่เก็บชื่อผู้รีวิว');
  });
});
