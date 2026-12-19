// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormState } from '../server/actions/form-state';
import type { LooseFile, PictureCard, TemplateCard } from '../server/content/workshop';
import {
  LibraryTabs,
  parseLibraryTab,
  PictureLibrary,
  RawLibrary,
  SongLibrary,
  TemplateList,
  workshopSrc,
} from './workshop-view';

afterEach(cleanup);

const SHA = 'a'.repeat(64);
const FOLDER = '/content-media/t/b';
const entry = (path: string, byteSize = 2_048) => ({ path, byteSize, sha256: SHA });
const actions = {
  findUses: vi.fn(() => Promise.resolve({ status: 'found' as const, posts: 0, templates: [] })),
  remove: vi.fn(() => Promise.resolve<FormState>({ status: 'idle' })),
};

describe('LibraryTabs', () => {
  it('shows each part with its count as a chip, the open one marked', () => {
    render(<LibraryTabs base="/lib" current="raw" counts={{ pictures: 163, raw: 6, music: 25 }} />);
    const links = screen.getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['รูปพร้อมใช้ (163)', '/lib?tab=pictures'],
      ['ข้อมูลดิบ (6)', '/lib?tab=raw'],
      ['เพลง (25)', '/lib?tab=music'],
    ]);
    expect(links[1]?.getAttribute('aria-current')).toBe('page');
    expect(links.every((link) => link.className.includes('min-h-11'))).toBe(true);
  });

  it('opens the pictures unless another part is named', () => {
    expect([parseLibraryTab('music'), parseLibraryTab('x'), parseLibraryTab(undefined)]).toEqual([
      'music',
      'pictures',
      'pictures',
    ]);
    expect(workshopSrc(FOLDER, entry('pictures/a b.jpg'))).toBe(
      `${FOLDER}/workshop?path=pictures%2Fa+b.jpg&v=${SHA}`,
    );
  });
});

describe('PictureLibrary', () => {
  const cards: PictureCard[] = [
    {
      id: 'mod',
      file: entry('pictures/mod.jpg', 900_000),
      cut: entry('pictures/mod-cut.png', 100_000),
      source: 'stock',
      entry: {
        kind: 'stock',
        photographer: '@m_sajur',
        licence: 'Unsplash License',
        page: 'https://unsplash.com/photos/x',
      },
    },
    {
      id: 'odd',
      file: entry('pictures/odd.jpg'),
      source: 'stock',
      entry: { kind: 'stock', page: 'javascript:alert(1)' },
    },
    {
      id: 'real-hand',
      file: entry('pictures/real-hand.png'),
      source: 'ours',
      entry: { kind: 'work' },
    },
    { id: 'lost', file: entry('pictures/lost.jpg'), source: 'unknown' },
  ];

  it('groups the shop’s pictures apart from found ones, and credits the found ones', () => {
    render(<PictureLibrary cards={cards} folder={FOLDER} actions={actions} />);
    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
      'ของร้าน (1)',
      'ภาพจากคลังฟรี (2)',
      'ยังไม่รู้ที่มา (1)',
    ]);
    const found = screen.getByRole('region', { name: 'ภาพจากคลังฟรี (2)' });
    expect(found.textContent).toContain('ภาพโดย @m_sajur · Unsplash License');
    expect(found.textContent).toContain('ยังไม่ได้บันทึกสัญญาอนุญาต');
    expect(found.textContent).toContain('977 KB · มีภาพตัดพื้น');
    // Only a web address becomes a link, and it opens elsewhere.
    const pages = within(found).getAllByRole('link', { name: 'หน้าที่มา' });
    expect(pages.map((link) => link.getAttribute('href'))).toEqual([
      'https://unsplash.com/photos/x',
    ]);
    expect(pages[0]?.getAttribute('rel')).toBe('noopener noreferrer');
    const images = within(found).getAllByRole('img');
    expect(images.map((image) => image.getAttribute('alt'))).toEqual(['mod', 'mod ภาพตัดพื้น', 'odd']);
    expect(images.every((image) => image.getAttribute('loading') === 'lazy')).toBe(true);
    expect(screen.getAllByRole('button', { name: 'ลบ' })).toHaveLength(4);
  });

  it('shows no controls to a reader, and says when there is nothing', () => {
    const { rerender } = render(
      <PictureLibrary cards={cards} folder={FOLDER} actions={undefined} />,
    );
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    rerender(<PictureLibrary cards={[]} folder={FOLDER} actions={actions} />);
    expect(screen.getByText(/ยังไม่มีรูปพร้อมใช้/)).toBeTruthy();
  });
});

describe('RawLibrary and SongLibrary', () => {
  const raw: LooseFile[] = [
    {
      file: entry('raw/shop.mp4', 5_000_000),
      name: 'shop.mp4',
      stem: 'shop',
      kind: 'video',
      note: { from: 'ours', shows: 'มือลูกค้า', addedAt: 'today' },
    },
    {
      file: entry('raw/found.jpg'),
      name: 'found.jpg',
      stem: 'found',
      kind: 'picture',
      note: { from: 'stock', page: 'https://pexels.com/x', licence: 'Pexels', addedAt: 'today' },
    },
  ];

  it('plays raw clips and shows raw stills with where they came from', () => {
    const { container } = render(<RawLibrary items={raw} folder={FOLDER} actions={actions} />);
    const video = container.querySelector('video');
    expect(video?.getAttribute('src')).toBe(`${FOLDER}/workshop?path=raw%2Fshop.mp4&v=${SHA}`);
    expect(video?.hasAttribute('controls')).toBe(true);
    expect(container.textContent).toContain('วิดีโอ · 4.8 MB');
    expect(container.textContent).toContain('ร้านถ่ายเอง');
    expect(container.textContent).toContain('มือลูกค้า');
    expect(container.textContent).toContain('จากคลังฟรี · Pexels');
    expect(screen.getByRole('link', { name: 'หน้าที่มา' }).getAttribute('href')).toBe(
      'https://pexels.com/x',
    );
    expect(screen.getAllByRole('button', { name: 'ลบ' })).toHaveLength(2);
  });

  it('plays songs with their names', () => {
    const songs: LooseFile[] = [
      {
        file: entry('music/371.mp3'),
        name: '371.mp3',
        stem: '371',
        kind: 'song',
        title: 'A Special Feeling',
        by: 'Michael Ramir C.',
        licence: 'Mixkit',
      },
      { file: entry('music/new.m4a'), name: 'new.m4a', stem: 'new', kind: 'song' },
    ];
    const { container } = render(<SongLibrary items={songs} folder={FOLDER} actions={actions} />);
    expect(container.textContent).toContain('A Special Feeling · Michael Ramir C.');
    expect(container.textContent).toContain('371.mp3 · 2 KB · Mixkit');
    expect(
      [...container.querySelectorAll('audio')].map((audio) => audio.getAttribute('aria-label')),
    ).toEqual(['ฟังเพลง A Special Feeling', 'ฟังเพลง new.m4a']);
    render(<SongLibrary items={songs} folder={FOLDER} actions={undefined} />);
  });

  it('says when there is nothing yet', () => {
    render(
      <>
        <RawLibrary items={[]} folder={FOLDER} actions={actions} />
        <SongLibrary items={[]} folder={FOLDER} actions={actions} />
      </>,
    );
    expect(screen.getByText(/ยังไม่มีข้อมูลดิบ/)).toBeTruthy();
    expect(screen.getByText(/ยังไม่มีเพลง/)).toBeTruthy();
  });
});

describe('TemplateList', () => {
  const card = (name: string, on: boolean, extra: Partial<TemplateCard> = {}): TemplateCard => ({
    name,
    title: name,
    file: entry(`${on ? 'templates' : 'templates-off'}/${name}.json`),
    on,
    ...extra,
  });
  const cards = [
    card('every-nail', true, {
      use: 'art on every nail',
      group: 'hook',
      format: 'A2 cut',
      approved: 'founder',
    }),
    card('old', false),
  ];

  it('shows templates in use apart from switched-off ones, each with its one switch', () => {
    const switchTo = vi.fn((_card: TemplateCard) =>
      vi.fn(() => Promise.resolve<FormState>({ status: 'idle' })),
    );
    render(<TemplateList cards={cards} switchTo={switchTo} />);
    const using = screen.getByRole('region', { name: 'ใช้อยู่ (1)' });
    expect(using.textContent).toContain('ใช้เมื่อ: art on every nail');
    expect(using.textContent).toContain('อนุมัติโดย: founder');
    expect(within(using).getByRole('button', { name: 'ไม่เอาแบบนี้' })).toBeTruthy();
    const off = screen.getByRole('region', { name: 'ปิดไว้ (1)' });
    expect(within(off).getByText('ปิดไว้', { selector: 'span' })).toBeTruthy();
    expect(within(off).getByRole('button', { name: 'เอากลับมาใช้' })).toBeTruthy();
    expect(switchTo.mock.calls.map(([one]) => one.name)).toEqual(['every-nail', 'old']);
    // Templates are switched, never deleted here.
    expect(screen.queryByRole('button', { name: /ลบ/ })).toBeNull();
  });

  it('shows no switch to a reader, and says when there are none', () => {
    const { rerender } = render(<TemplateList cards={cards} switchTo={undefined} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    rerender(<TemplateList cards={[]} switchTo={undefined} />);
    expect(screen.getByText(/ยังไม่มีแม่แบบ/)).toBeTruthy();
  });
});
