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
  countText,
  TemplateDetail,
  templateCounts,
  templateFacts,
  templateLight,
  TemplateList,
  workshopSrc,
} from './workshop-view';
import type { Piece } from './content-cards';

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

const card = (name: string, on: boolean, extra: Partial<TemplateCard> = {}): TemplateCard => ({
  name,
  title: name,
  file: entry(`${on ? 'templates' : 'templates-off'}/${name}.json`),
  on,
  world: 'cut',
  pages: [],
  ...extra,
});

describe('TemplateList', () => {
  const cards = [
    card('every-nail', true, {
      title: 'ทุกนิ้ว',
      use: 'art on every nail',
      group: 'hook',
      pages: [{ scene: 'page', pic: 'hand' }, { scene: 'sign' }],
    }),
    card('old', false),
  ];
  const list = (switchTo: Parameters<typeof TemplateList>[0]['switchTo']) => (
    <TemplateList
      cards={cards}
      folder={FOLDER}
      hrefOf={(one) => `/templates/${one.name}`}
      covers={new Map([['every-nail', entry('pictures/hand.jpg')]])}
      counts={new Map([['every-nail', { made: 6, passed: 5 }]])}
      switchTo={switchTo}
    />
  );

  it('opens each template from its card, apart from its one switch', () => {
    const switchTo = vi.fn((_card: TemplateCard) =>
      vi.fn(() => Promise.resolve<FormState>({ status: 'idle' })),
    );
    render(list(switchTo));
    const using = screen.getByRole('region', { name: 'ใช้อยู่ (1)' });
    const way = within(using).getByRole('link');
    expect(way.getAttribute('href')).toBe('/templates/every-nail');
    expect(way.className).toContain('min-h-11');
    expect(way.className).toContain('hover:bg-ink/10');
    expect(way.textContent).toContain('ทุกนิ้ว');
    expect(way.textContent).toContain('every-nail · 2 หน้า');
    expect(way.textContent).toContain('ดึงความสนใจ');
    expect(way.textContent).toContain('ใช้ 6 ครั้ง · ผ่านตรวจ 5');
    expect(way.querySelector('img')?.getAttribute('src')).toBe(
      workshopSrc(FOLDER, entry('pictures/hand.jpg')),
    );
    expect(way.querySelector('img')?.getAttribute('loading')).toBe('lazy');
    expect(using.textContent).toContain('ใช้เมื่อ: art on every nail');
    // The switch is not inside the way in.
    const button = within(using).getByRole('button', { name: 'ไม่เอาแบบนี้' });
    expect(way.contains(button)).toBe(false);
    const off = screen.getByRole('region', { name: 'ปิดไว้ (1)' });
    expect(within(off).getByText('ปิดไว้', { selector: 'span' })).toBeTruthy();
    expect(within(off).getByRole('link').textContent).not.toContain('ครั้ง');
    expect(within(off).getByRole('button', { name: 'เอากลับมาใช้' })).toBeTruthy();
    expect(switchTo.mock.calls.map(([one]) => one.name)).toEqual(['every-nail', 'old']);
    // Templates are switched, never deleted here.
    expect(screen.queryByRole('button', { name: /ลบ/ })).toBeNull();
  });

  it('shows no switch to a reader, and says when there are none', () => {
    const { rerender } = render(list(undefined));
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    rerender(
      <TemplateList
        cards={[]}
        folder={FOLDER}
        hrefOf={() => '/'}
        covers={new Map()}
        counts={new Map()}
        switchTo={undefined}
      />,
    );
    expect(screen.getByText(/ยังไม่มีแม่แบบ/)).toBeTruthy();
  });
});

describe('template counts', () => {
  it('counts the pieces still kept, and those that passed review', () => {
    const counts = templateCounts(
      new Map([
        ['a', ['1', '2', '3', '4', 'gone']],
        ['b', ['5']],
      ]),
      [
        { id: '1', status: 'approved' },
        { id: '2', status: 'published' },
        { id: '3', status: 'in_review' },
        { id: '4', status: 'archived' },
        { id: '5', status: 'draft' },
      ],
    );
    expect(Object.fromEntries(counts)).toEqual({
      a: { made: 3, passed: 2 },
      b: { made: 1, passed: 0 },
    });
    expect(countText(counts.get('a'))).toBe('ใช้ 3 ครั้ง · ผ่านตรวจ 2');
    expect(countText({ made: 0, passed: 0 })).toBeUndefined();
    expect(countText(undefined)).toBeUndefined();
  });
});

const piece = (id: string, status: Piece['status'], media?: Piece['media']): Piece => ({
  id,
  title: `ชิ้น ${id}`,
  body: '',
  format: 'media_set',
  status,
  ...(media !== undefined && { media }),
});
const media = (extra: Partial<NonNullable<Piece['media']>>): NonNullable<Piece['media']> =>
  ({ clips: 0, feed: 0, stories: 0, ...extra }) as NonNullable<Piece['media']>;

describe('templateLight and templateFacts', () => {
  const opening = entry('pictures/arms.jpg');

  it("lights the page from the approved piece, else the story's first picture", () => {
    expect(
      templateLight(piece('p', 'approved', media({ storyId: 's', clipId: 'c' })), opening, FOLDER),
    ).toEqual({
      src: `${FOLDER}/s`,
      kind: 'image',
    });
    expect(templateLight(piece('p', 'approved', media({ clipId: 'c' })), opening, FOLDER)).toEqual({
      src: `${FOLDER}/c`,
      kind: 'video',
    });
    expect(templateLight(undefined, opening, FOLDER)).toEqual({
      src: workshopSrc(FOLDER, opening),
      kind: 'image',
    });
    expect(templateLight(undefined, undefined, FOLDER)).toBeUndefined();
  });

  it('says when it was approved, its style and its song', () => {
    expect(
      templateFacts({ approved: 'founder, 19 Dec 2026 (gel 750)', world: 'cut', music: '983' }),
    ).toMatch(/^ชิ้นที่คุณอนุมัติ 19 ธ\.ค\. 2569 · Cutout Poster · เพลง 983$/);
    expect(templateFacts({ world: 'moon' })).toBe('ชิ้นที่คุณอนุมัติ · moon');
  });
});

describe('TemplateDetail', () => {
  const worry = card('worry-answer', true, {
    title: 'ถาม-ตอบราคา',
    use: 'ลูกค้ากังวลเรื่องราคา',
    group: 'hook',
    approved: 'founder, 19 Dec 2026',
    music: '983',
    pages: [
      { scene: 'page', pic: 'arms', head: 'Extras?', line: 'ต้องจ่ายเพิ่มไหม' },
      { scene: 'close', pic: 'arms' },
      { scene: 'sign' },
    ],
  });
  const pictures = new Map([['arms', entry('pictures/arms.jpg')]]);
  const detail = (extra: Partial<Parameters<typeof TemplateDetail>[0]> = {}) => (
    <TemplateDetail
      card={worry}
      folder={FOLDER}
      pictures={pictures}
      source={piece('src', 'approved', media({ clipId: 'clip', storyId: 'story' }))}
      made={[piece('m1', 'approved'), piece('m2', 'in_review')]}
      backHref="/templates"
      orderHref="/content/new"
      pieceHref={(id) => `/content/${id}`}
      switchAction={vi.fn(() => Promise.resolve<FormState>({ status: 'idle' }))}
      {...extra}
    />
  );

  it('plays the approved piece and says what the template is for', () => {
    render(detail());
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('ถาม-ตอบราคา');
    const clip = screen.getByLabelText('คลิปของชิ้นต้นแบบ ถาม-ตอบราคา');
    expect(clip.getAttribute('src')).toBe(`${FOLDER}/clip`);
    expect(clip.getAttribute('poster')).toBe(`${FOLDER}/story`);
    expect(screen.getByText(/ชิ้นที่คุณอนุมัติ 19 ธ\.ค\. 2569 · Cutout Poster · เพลง 983/)).toBeTruthy();
    expect(screen.getByRole('region', { name: 'ใช้เมื่อ' }).textContent).toContain('ลูกค้ากังวลเรื่องราคา');
    const links = screen
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]);
    expect(links).toContainEqual(['แม่แบบทั้งหมด', '/templates']);
    expect(links).toContainEqual(['เปิดชิ้นต้นแบบ', '/content/src']);
    expect(links).toContainEqual(['สั่งผลิตจากแม่แบบนี้', '/content/new']);
    expect(screen.getByRole('button', { name: 'ไม่เอาแบบนี้' })).toBeTruthy();
  });

  it('shows the story place by place, with what stays and what Claude may change', () => {
    render(detail());
    const story = screen.getByRole('region', { name: 'เรื่องทีละหน้า' });
    const places = within(story).getAllByRole('listitem');
    expect(places.map((one) => one.textContent)).toEqual([
      expect.stringContaining('1 · หน้า'),
      expect.stringContaining('2 · ภาพใกล้'),
      expect.stringContaining('3 · ป้ายปิดท้าย'),
    ]);
    expect(places[0]?.textContent).toContain('Extras?');
    expect(places[0]?.textContent).toContain('ต้องจ่ายเพิ่มไหม');
    expect(places[0]?.querySelector('img')?.getAttribute('src')).toBe(
      workshopSrc(FOLDER, entry('pictures/arms.jpg')),
    );
    expect(places[2]?.querySelector('img')).toBeNull();
    expect(story.textContent).toContain('ล็อกไว้: ลำดับหน้า รูป จังหวะ เพลง');
    expect(story.textContent).toContain('Claude เปลี่ยนได้: คำในแต่ละหน้า');
  });

  it('lists the pieces made from it and how many passed review', () => {
    render(detail());
    const made = screen.getByRole('region', { name: 'ชิ้นที่ทำจากแม่แบบนี้ (2)' });
    expect(made.textContent).toContain('ผ่านตรวจ 1 จาก 2');
    expect(
      within(made)
        .getAllByRole('link')
        .map((link) => [link.getAttribute('aria-label'), link.getAttribute('href')]),
    ).toEqual([
      ['เปิดชิ้นงาน ชิ้น m1', '/content/m1'],
      ['เปิดชิ้นงาน ชิ้น m2', '/content/m2'],
    ]);
  });

  it('shows the first picture without a piece, no switch to a reader, and says what is missing', () => {
    render(
      detail({
        source: undefined,
        made: [],
        switchAction: undefined,
        card: { ...worry, use: undefined },
      }),
    );
    expect(screen.getByAltText('ภาพแรกของแม่แบบ ถาม-ตอบราคา').getAttribute('src')).toBe(
      workshopSrc(FOLDER, entry('pictures/arms.jpg')),
    );
    expect(screen.queryByRole('link', { name: 'เปิดชิ้นต้นแบบ' })).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByText('ยังไม่ได้บอกว่าใช้เมื่อไหร่')).toBeTruthy();
    expect(screen.getByText('ยังไม่มีชิ้นที่ทำจากแม่แบบนี้')).toBeTruthy();
  });

  it("shows the approved piece's picture when it has no clip, and an empty story plainly", () => {
    render(
      detail({
        source: piece('src', 'approved', media({ coverId: 'cover' })),
        card: { ...worry, on: false, pages: [] },
      }),
    );
    expect(screen.getByAltText('ชิ้นต้นแบบ ถาม-ตอบราคา').getAttribute('src')).toBe(`${FOLDER}/cover`);
    expect(screen.getByText('ไฟล์แม่แบบนี้ไม่ได้บอกลำดับหน้า')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'เอากลับมาใช้' })).toBeTruthy();
  });
});
