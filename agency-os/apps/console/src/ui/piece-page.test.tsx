// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IMAGE_ID, imageFile, VIDEO_ID, videoFile } from '../../test/content-media-fixtures';
import { brandLight, listLight, PiecePage, reelPiece, setLight } from './piece-page';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('./room-light', () => ({
  RoomLight: ({ light }: { light?: { src: string } }) => <i data-testid="light">{light?.src}</i>,
}));
afterEach(cleanup);

const media = { clips: 1, feed: 4, stories: 5, bytes: 10 };
const item = {
  id: 'i1',
  title: 'งานตัวอย่าง',
  status: 'in_review',
  format: 'content_pack',
  body: 'แคปชัน',
  media: { ...media, coverId: 'cover', storyId: 'story', clipId: 'clip' },
} as unknown as Parameters<typeof reelPiece>[0];

describe('what lights the room', () => {
  it('is the clip of a set, else its first picture', () => {
    expect(setLight([imageFile(), videoFile()], '/m')).toEqual({
      src: `/m/${VIDEO_ID}`,
      kind: 'video',
    });
    expect(setLight([imageFile()], '/m')).toEqual({ src: `/m/${IMAGE_ID}`, kind: 'image' });
    expect(setLight([], '/m')).toBeUndefined();
  });

  it('is the first piece of a list that has a picture', () => {
    expect(listLight([{}, item], '/m')).toEqual({ src: '/m/story', kind: 'image' });
    expect(listLight([{ media: { ...media, coverId: 'cover' } }], '/m')?.src).toBe('/m/cover');
    expect(listLight([{}], '/m')).toBeUndefined();
  });

  it('behind a brand is its finished work first, else work in hand, never a shelved piece', () => {
    const piece = (status: string, storyId: string) =>
      ({ status, media: { ...media, storyId } }) as unknown as Parameters<
        typeof brandLight
      >[0][number];
    expect(brandLight([piece('draft', 'draft'), piece('published', 'live')], '/m')?.src).toBe(
      '/m/live',
    );
    expect(brandLight([piece('archived', 'old'), piece('in_review', 'new')], '/m')?.src).toBe(
      '/m/new',
    );
    expect(brandLight([piece('archived', 'old')], '/m')).toBeUndefined();
    expect(brandLight([], '/m')).toBeUndefined();
  });
});

describe('reelPiece', () => {
  it('turns an item into a poster', () => {
    expect(reelPiece(item, '/m', { href: '/i1', line: 'รอเราตรวจ', action: 'ตรวจงานนี้' })).toEqual({
      id: 'i1',
      title: 'งานตัวอย่าง',
      href: '/i1',
      line: 'รอเราตรวจ · คลิป 1 ภาพฟีด 4 สตอรี่ 5',
      action: 'ตรวจงานนี้',
      imageSrc: '/m/story',
      clipSrc: '/m/clip',
      words: 'แคปชัน',
    });
  });

  it('falls back on what was asked for while there are no files', () => {
    const { media: _media, ...bare } = item;
    const piece = reelPiece({ ...bare, body: '', mediaNotes: 'ขอคลิป' }, '/m', {
      href: '/i1',
      action: 'เปิดดู',
    });
    expect(piece.words).toBe('ขอคลิป');
    expect(piece.line).not.toContain('·');
    expect(piece).not.toHaveProperty('imageSrc');
    expect(piece).not.toHaveProperty('clipSrc');
  });
});

describe('PiecePage', () => {
  it('shows the work, its name and the decision', () => {
    render(
      <PiecePage
        title="งานตัวอย่าง"
        files={[imageFile()]}
        folder="/m"
        downloadable={false}
        back={{ href: '/list', label: 'งานที่ทำอยู่' }}
        tag={<b>รอเราตรวจ</b>}
        about="ชุดไฟล์"
      >
        <button type="button">ผ่าน</button>
      </PiecePage>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'งานตัวอย่าง' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'งานที่ทำอยู่' }).getAttribute('href')).toBe('/list');
    // Not waiting in a line: no count of pieces.
    expect(screen.queryByText(/ชิ้นที่/)).toBeNull();
    expect(screen.getByRole('img').getAttribute('src')).toBe(`/m/${IMAGE_ID}`);
    expect(screen.getByTestId('light').textContent).toBe(`/m/${IMAGE_ID}`);
    expect(screen.getByRole('button', { name: 'ผ่าน' })).toBeTruthy();
  });

  it('dresses the files as the post and says which waiting piece this is', () => {
    render(
      <PiecePage
        title="งานตัวอย่าง"
        files={[imageFile()]}
        folder="/m"
        downloadable={false}
        back={{ href: '/list', label: 'รออนุมัติ' }}
        tag={<b>รออนุมัติ</b>}
        about="ภาพชุด · Facebook"
        queue={{ position: 2, total: 3, previous: '/p1', next: '/p3' }}
        post={{ channel: 'facebook', brandName: 'Faculty Nails', caption: 'ลายใหม่', hashtags: [] }}
      >
        <button type="button">อนุมัติ</button>
      </PiecePage>,
    );
    expect(screen.getByText('ชิ้นที่ 2 จาก 3')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ชิ้นถัดไป' }).getAttribute('href')).toBe('/p3');
    expect(screen.getByRole('article', { name: 'ตัวอย่างโพสต์บน Faculty Nails' })).toBeTruthy();
    expect(screen.getByText('ลายใหม่')).toBeTruthy();
  });
});
