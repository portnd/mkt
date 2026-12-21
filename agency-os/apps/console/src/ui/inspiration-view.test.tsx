// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { InspirationKey, InspirationLink } from '../server/api/growth-client';
import {
  InboxKeyList,
  InspirationBoard,
  inspirationPlatformLabel,
  inspirationStatusLabel,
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
    expect(screen.getByText('Claude อ่านแล้ว')).toBeTruthy();
    expect(screen.getByText('Instagram')).toBeTruthy();
    expect(screen.getByText(/โทนสีนู้ด/)).toBeTruthy();
    expect(screen.getByText(/รีลเล็บมินิมอล/)).toBeTruthy();
    expect(screen.getByText(/ใช้โทนนู้ด/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ซ่อน l1' })).toBeTruthy();
  });

  it('shows a waiting link without a note or a learning box', () => {
    render(<InspirationBoard links={[link()]} actions={() => null} />);
    expect(screen.getByText('รอ Claude อ่าน')).toBeTruthy();
    expect(screen.queryByText(/ชอบตรงไหน/)).toBeNull();
    expect(screen.queryByText(/Claude เห็นว่า/)).toBeNull();
  });

  it('names every platform and status in Thai', () => {
    expect(inspirationPlatformLabel('web')).toBe('เว็บ');
    expect(inspirationPlatformLabel('tiktok')).toBe('TikTok');
    expect(inspirationStatusLabel('unreadable')).toBe('อ่านไม่ได้');
    expect(inspirationStatusLabel('dismissed')).toBe('ซ่อนไว้');
  });
});

describe('InboxKeyList', () => {
  const key = (over: Partial<InspirationKey> = {}): InspirationKey => ({
    id: 'k1',
    brandId: 'b1',
    label: 'Grok Bot ของแกม',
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
    expect(screen.getByText('ใช้งานได้')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'เพิกถอน k1' })).toBeTruthy();
    expect(document.body.textContent).not.toContain('ik_');
  });

  it('shows when a key was last used, and a revoked key without a button', () => {
    render(
      <InboxKeyList
        keys={[
          key({ lastUsedAt: '2026-12-05T03:00:00.000Z' }),
          key({ id: 'k2', label: 'เก่า', revokedAt: '2026-12-06T03:00:00.000Z' }),
        ]}
        revoke={(item) => <button type="button">เพิกถอน {item.id}</button>}
      />,
    );
    expect(screen.getByText(/ใช้ล่าสุด/)).toBeTruthy();
    expect(screen.getByText(/เพิกถอนแล้ว/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'เพิกถอน k2' })).toBeNull();
    expect(screen.getByRole('button', { name: 'เพิกถอน k1' })).toBeTruthy();
  });
});
