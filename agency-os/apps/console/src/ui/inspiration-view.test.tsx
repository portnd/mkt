// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  InboxQuestion,
  InspirationKey,
  InspirationLink,
  InspirationReading,
} from '../server/api/growth-client';
import {
  InboxKeyList,
  InboxQuestionList,
  InspirationBoard,
  inspirationPlatformLabel,
  inspirationStatusLabel,
  mayAskToRead,
  readingLine,
} from './inspiration-view';

afterEach(cleanup);

const link = (over: Partial<InspirationLink> = {}): InspirationLink => ({
  id: 'l1',
  brandId: 'b1',
  url: 'https://www.instagram.com/p/AAA/',
  host: 'www.instagram.com',
  platform: 'instagram',
  status: 'new',
  addedVia: 'page',
  addedBy: { type: 'user', id: 'u1' },
  createdAt: '2026-12-02T03:00:00.000Z',
  updatedAt: '2026-12-02T03:00:00.000Z',
  ...over,
});

describe('InspirationBoard', () => {
  it('says so when nothing was pasted', () => {
    render(<InspirationBoard links={[]} actions={() => null} />);
    expect(screen.getByText(/ยังไม่มีลิงก์/)).toBeTruthy();
  });

  it('shows the address as a safe new-tab link, the note, and what Claude learned', () => {
    render(
      <InspirationBoard
        links={[
          link({
            status: 'learned',
            note: 'โทนสีนู้ด',
            learnedSummary: 'รีลเล็บมินิมอล',
            learnedTakeaway: 'ใช้โทนนู้ด',
          }),
        ]}
        actions={(item) => <button type="button">ซ่อน {item.id}</button>}
      />,
    );
    const anchor = screen.getByRole('link', { name: 'https://www.instagram.com/p/AAA/' });
    expect(anchor.getAttribute('target')).toBe('_blank');
    expect(anchor.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText('Claude เรียนรู้แล้ว')).toBeTruthy();
    expect(screen.getByText('Instagram')).toBeTruthy();
    expect(screen.getByText(/โทนสีนู้ด/)).toBeTruthy();
    expect(screen.getByText(/รีลเล็บมินิมอล/)).toBeTruthy();
    expect(screen.getByText(/ใช้โทนนู้ด/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ซ่อน l1' })).toBeTruthy();
  });

  it('shows a waiting link without a note or a learning box', () => {
    render(<InspirationBoard links={[link()]} actions={() => null} />);
    expect(screen.getByText('รอ Claude เรียนรู้')).toBeTruthy();
    expect(screen.queryByText(/ชอบตรงไหน/)).toBeNull();
    expect(screen.queryByText(/Claude เห็นว่า/)).toBeNull();
  });

  it('names every platform and status in Thai', () => {
    expect(inspirationPlatformLabel('web')).toBe('เว็บ');
    expect(inspirationPlatformLabel('tiktok')).toBe('TikTok');
    expect(inspirationStatusLabel('unreadable')).toBe('ยังไม่มีข้อมูลพอ');
    expect(inspirationStatusLabel('dismissed')).toBe('ซ่อนไว้');
  });
});

describe('InboxKeyList', () => {
  const key = (over: Partial<InspirationKey> = {}): InspirationKey => ({
    id: 'k1',
    brandId: 'b1',
    label: 'Grok Bot ของแกม',
    answersQuestions: false,
    createdAt: '2026-12-02T03:00:00.000Z',
    ...over,
  });

  it('says when there are none', () => {
    render(<InboxKeyList keys={[]} revoke={() => null} />);
    expect(screen.getByText('ยังไม่มีกุญแจ')).toBeTruthy();
  });

  it('shows a working key with its revoke button and never a key', () => {
    render(
      <InboxKeyList
        keys={[key()]}
        revoke={(item) => <button type="button">เพิกถอน {item.id}</button>}
      />,
    );
    expect(screen.getByText('Grok Bot ของแกม')).toBeTruthy();
    expect(screen.getByText(/ยังไม่เคยใช้/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'เพิกถอน k1' })).toBeTruthy();
    expect(document.body.textContent).not.toContain('ik_');
  });

  it('shows when a key was made and last used the way people write it, never a raw time', () => {
    render(
      <InboxKeyList keys={[key({ lastUsedAt: '2026-12-05T03:00:00.000Z' })]} revoke={() => null} />,
    );
    expect(screen.getByText(/สร้างเมื่อ 2 ธ\.ค\. 2569.*ใช้ล่าสุด 5 ธ\.ค\. 2569/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/T\d\d:|Z/);
  });
});

describe('how the learning goes', () => {
  const reading = (over: Partial<InspirationReading> = {}): InspirationReading => ({
    jobId: 'j1',
    status: 'queued',
    requestedAt: '2026-12-22T03:00:00.000Z',
    ...over,
  });

  it('says where the order is, and offers to ask only when links wait and nothing is open', () => {
    expect(readingLine(reading(), 2)).toContain('เข้าคิวแล้ว');
    expect(readingLine(reading({ status: 'working', note: 'กำลังอ่านลิงก์ที่ชอบ' }), 2)).toBe(
      'กำลังอ่านลิงก์ที่ชอบ',
    );
    expect(readingLine(reading({ status: 'working' }), 2)).toBe('Claude กำลังเรียนรู้จากลิงก์');
    expect(readingLine(reading({ status: 'blocked', note: 'ขอโปรไฟล์แบรนด์' }), 1)).toBe(
      'Claude หยุดไว้: ขอโปรไฟล์แบรนด์',
    );
    expect(readingLine(reading({ status: 'blocked' }), 1)).toContain('ไม่ได้บอกเหตุผล');
    expect(readingLine(null, 3)).toBe('มี 3 ลิงก์ที่ยังไม่ได้เรียนรู้');
    expect(readingLine(reading({ status: 'done' }), 0)).toBeUndefined();
    expect(mayAskToRead(null, 1)).toBe(true);
    expect(mayAskToRead(reading({ status: 'done' }), 1)).toBe(true);
    expect(mayAskToRead(reading(), 1)).toBe(false);
    expect(mayAskToRead(reading({ status: 'working' }), 1)).toBe(false);
    expect(mayAskToRead(null, 0)).toBe(false);
  });

  it('tells a person what to do about a link with too little to learn from', () => {
    render(<InspirationBoard links={[link({ status: 'unreadable' })]} actions={() => null} />);
    expect(screen.getByText(/วางลิงก์เดิมอีกครั้งพร้อมบอกว่า/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('2026-12-02T');
  });
});

describe('InboxQuestionList', () => {
  const question = (over: Partial<InboxQuestion> = {}): InboxQuestion => ({
    id: 'q1',
    brandId: 'b1',
    question: 'ชอบทรงไหน',
    status: 'open',
    askedBy: { type: 'user', id: 'u1' },
    askedAt: '2027-01-02T03:00:00.000Z',
    ...over,
  });

  it('says where each question is, shows the answer, and lets only an open one be taken back', () => {
    render(
      <InboxQuestionList
        questions={[
          question(),
          question({ id: 'q2', fetchedAt: '2027-01-02T04:00:00.000Z' }),
          question({ id: 'q3', status: 'answered', answer: 'ทรงอัลมอนด์' }),
          question({ id: 'q4', status: 'withdrawn' }),
        ]}
        withdraw={(row) => <button type="button">ถอน {row.id}</button>}
      />,
    );
    for (const label of ['รอบอตมารับ', 'บอตรับไปแล้ว รอคำตอบ', 'ตอบแล้ว', 'ถอนแล้ว']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByText('ทรงอัลมอนด์')).toBeTruthy();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'ถอน q1',
      'ถอน q2',
    ]);
  });

  it('says when there are none', () => {
    render(<InboxQuestionList questions={[]} withdraw={() => null} />);
    expect(screen.getByText('ยังไม่มีคำถาม')).toBeTruthy();
  });
});
