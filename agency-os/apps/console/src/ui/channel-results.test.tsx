// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { channelResult } from '../../test/content-publishing-fixtures';
import { ChannelReport, ChannelTiles, TopPosts } from './channel-results';

afterEach(cleanup);

const tile = (name: string) => {
  const found = screen.getByRole('heading', { name }).closest('li');
  if (found === null) throw new Error(`no tile ${name}`);
  return within(found);
};

describe('ChannelTiles', () => {
  it('shows what the platform gave against the week before, and leaves out the rest', () => {
    render(<ChannelTiles result={channelResult()} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(tile('คนที่เห็น').getByText('1,200')).toBeTruthy();
    expect(tile('คนที่เห็น').getByText('เพิ่มขึ้น')).toBeTruthy();
    expect(tile('คนที่เห็น').getByText('สัปดาห์ก่อน 1,000')).toBeTruthy();
    expect(tile('การมีส่วนร่วม').getByText('เท่าเดิม')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'กดลิงก์' })).toBeNull();
  });

  it('says when there is nothing to compare with, or nothing yet', () => {
    const { lastWeek: _last, ...first } = channelResult();
    const { rerender } = render(<ChannelTiles result={first} />);
    expect(screen.getAllByText('ยังไม่มีสัปดาห์ก่อนให้เทียบ')).toHaveLength(3);
    const { thisWeek: _this, ...none } = first;
    rerender(<ChannelTiles result={none} />);
    expect(screen.getByText('ยังไม่มีตัวเลขของสัปดาห์นี้')).toBeTruthy();
  });
});

describe('TopPosts', () => {
  it('opens each post where it is, and says when its numbers are not known', () => {
    render(<TopPosts result={channelResult()} />);
    const [first, second] = screen.getAllByRole('listitem');
    if (first === undefined || second === undefined) throw new Error('expected two posts');
    expect(within(first).getByText('สีใหม่มาแล้ว')).toBeTruthy();
    expect(within(first).getByText('เซฟ')).toBeTruthy();
    const link = within(first).getByRole('link', { name: 'เปิดโพสต์' });
    expect(link.getAttribute('href')).toBe('https://www.instagram.com/reel/A/');
    expect(link.getAttribute('rel')).toBe('noreferrer');
    expect(within(second).getByText('ไม่มีข้อความ')).toBeTruthy();
    expect(within(second).getByText('ยังไม่มีตัวเลขของโพสต์นี้')).toBeTruthy();
    expect(within(second).queryByRole('link')).toBeNull();
  });

  it('shows no saves for Facebook, which does not report them', () => {
    render(<TopPosts result={channelResult({ channel: 'facebook' })} />);
    expect(screen.queryByText('เซฟ')).toBeNull();
    expect(screen.getByText('แชร์')).toBeTruthy();
  });

  it('says a number the platform refused is not known, and never shows it as 0', () => {
    const [first] = channelResult().topPosts;
    if (first === undefined) throw new Error('expected a post');
    const posts = [{ ...first, metrics: { reach: 400, saves: 0, shares: 6 } }];
    render(<TopPosts result={channelResult({ channel: 'facebook', topPosts: posts })} />);
    expect(screen.getByText('มีส่วนร่วม').nextElementSibling?.textContent).toBe('ไม่ทราบ');
    expect(screen.getByText('คนเห็น').nextElementSibling?.textContent).toBe('400');
  });

  it('says when there is no post', () => {
    render(<TopPosts result={channelResult({ topPosts: [] })} />);
    expect(screen.getByText('ยังไม่มีโพสต์ในช่วงนี้')).toBeTruthy();
  });
});

describe('ChannelReport', () => {
  it('says how many posts the best ones were chosen from', () => {
    render(<ChannelReport result={channelResult({ postCount: 14 })} postDays={90} />);
    expect(screen.getByText(/ใน 90 วันล่าสุด/)).toBeTruthy();
    expect(screen.getByText(/จากทั้งหมด 14 โพสต์/)).toBeTruthy();
  });
});
