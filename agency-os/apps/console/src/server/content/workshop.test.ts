import { describe, expect, it } from 'vitest';
import { sha256Of } from './sha256';
import {
  addSource,
  approvedOn,
  fileSize,
  groupLabel,
  humanise,
  isTemplateName,
  isUser,
  parseLibrary,
  parseNotes,
  pictureCards,
  pictureFile,
  piecesByTemplate,
  placeFor,
  rawFiles,
  sceneLabel,
  songFiles,
  sourcePiece,
  templateCard,
  templateCover,
  templateFiles,
  templatePath,
  usesOf,
  worldStyle,
  withNotes,
  withoutEntry,
} from './workshop';

const SHA = 'a'.repeat(64);
const entry = (path: string, byteSize = 2_048) => ({ path, byteSize, sha256: SHA });

describe('reading a workshop', () => {
  it('shows sizes as people read them', () => {
    expect([fileSize(10), fileSize(870_000), fileSize(2_516_582)]).toEqual([
      '1 KB',
      '850 KB',
      '2.4 MB',
    ]);
  });

  it('groups finished pictures by where they came from, cut-outs with their picture', () => {
    const library = parseLibrary(
      JSON.stringify({
        mod: { kind: 'stock', photographer: '@m_sajur', licence: 'Unsplash License', page: 'x' },
        'real-hand': { kind: 'work', photographer: 42 },
        broken: 'not an object',
      }),
    );
    const cards = pictureCards(
      [
        entry('pictures/mod.jpg'),
        entry('pictures/mod-cut.png'),
        entry('pictures/real-hand.png'),
        entry('pictures/lone-cut.png'),
        entry('pictures/library.json'),
        entry('pictures/deep/a.jpg'),
        entry('raw/x.jpg'),
      ],
      library,
    );
    expect(cards.map(({ id, source, cut }) => [id, source, cut?.path])).toEqual([
      ['lone-cut', 'unknown', undefined],
      ['mod', 'stock', 'pictures/mod-cut.png'],
      ['real-hand', 'ours', undefined],
    ]);
    expect(cards[1]?.entry).toEqual({
      kind: 'stock',
      photographer: '@m_sajur',
      licence: 'Unsplash License',
      page: 'x',
    });
    // What a worker wrote wrong is left out, never shown as something else.
    expect(library.get('real-hand')).toEqual({ kind: 'work' });
    expect(library.get('broken')).toEqual({});
  });

  it('reads anything that is not a JSON object as empty', () => {
    for (const json of [undefined, '', '[1]', 'null', '{oops']) {
      expect(parseLibrary(json).size).toBe(0);
      expect(parseNotes(json).size).toBe(0);
    }
  });

  it('cuts a worker’s long words short', () => {
    const library = parseLibrary(JSON.stringify({ a: { licence: 'x'.repeat(600) } }));
    const licence = library.get('a')?.licence ?? '';
    expect(licence).toHaveLength(500);
    expect(licence.endsWith('…')).toBe(true);
  });

  it('lists raw stills and clips with their notes', () => {
    const notes = parseNotes(
      JSON.stringify({
        'shop.mp4': { from: 'ours', shows: 'มือลูกค้า', addedAt: '2026-12-20T03:00:00.000Z' },
        'odd.jpg': { from: 'somewhere' },
      }),
    );
    const files = rawFiles(
      [
        entry('raw/shop.mp4'),
        entry('raw/DeRhg3_ppbZ-14.3s.png'),
        entry('raw/odd.jpg'),
        entry('raw/README.md'),
        entry('raw/notes.json'),
      ],
      notes,
    );
    expect(files.map(({ name, stem, kind, note }) => [name, stem, kind, note?.shows])).toEqual([
      ['shop.mp4', 'shop', 'video', 'มือลูกค้า'],
      ['DeRhg3_ppbZ-14.3s.png', 'DeRhg3_ppbZ-14.3s', 'picture', undefined],
      ['odd.jpg', 'odd', 'picture', undefined],
    ]);
  });

  it('names songs from songs.json', () => {
    const songs = JSON.stringify({
      '371': { title: 'A Special Feeling', by: 'Michael Ramir C.', licence: 'Mixkit' },
    });
    const listed = songFiles(
      [entry('music/371.mp3'), entry('music/new.m4a'), entry('music/songs.json')],
      songs,
      new Map(),
    );
    expect(
      listed.map(({ name, title, by, licence, kind }) => [name, title, by, licence, kind]),
    ).toEqual([
      ['371.mp3', 'A Special Feeling', 'Michael Ramir C.', 'Mixkit', 'song'],
      ['new.m4a', undefined, undefined, undefined, 'song'],
    ]);
  });
});

describe('usesOf', () => {
  const doc = (path: string, value: unknown) => ({ path, text: JSON.stringify(value) });
  const documents = [
    doc('posts/1.json', { cut: [{ pic: 'mod' }, { pic: 'modside' }] }),
    doc('posts/2.json', { accent: 'mode.', pics: ['pictures/mod-cut.png'] }),
    doc('posts/3.json', { music: '371', words: 'mod is a picture' }),
    doc('templates/every-nail.json', { cut: [{ pic: 'mod' }] }),
    doc('templates-off/old.json', { first: 'mod.jpg' }),
    { path: 'posts/4.json', text: '{broken' },
  ];

  it('counts the pieces and names the templates that use a file, by its exact name', () => {
    expect(usesOf('mod', documents)).toEqual({ posts: 2, templates: ['every-nail', 'old'] });
    expect(usesOf('modside', documents)).toEqual({ posts: 1, templates: [] });
    expect(usesOf('371', documents)).toEqual({ posts: 1, templates: [] });
    expect(usesOf('gaze', documents)).toEqual({ posts: 0, templates: [] });
  });

  it('knows which files can use pictures', () => {
    expect(
      [
        'posts/1.json',
        'templates/a.json',
        'templates-off/a.json',
        'posts/a/b.json',
        'brand.json',
      ].map(isUser),
    ).toEqual([true, true, true, false, false]);
  });
});

describe('changing the lists', () => {
  it('takes a picture out of library.json, and changes nothing when it is not there', () => {
    const json = JSON.stringify({ a: { kind: 'stock' }, b: { kind: 'work' } });
    expect(JSON.parse(withoutEntry(json, 'a') ?? '')).toEqual({ b: { kind: 'work' } });
    expect(withoutEntry(json, 'c')).toBeUndefined();
    expect(withoutEntry(json, 'a')?.endsWith('}\n')).toBe(true);
  });

  it('adds notes to the ones there', () => {
    const note = { from: 'ours' as const, addedAt: '2026-12-20T03:00:00.000Z' };
    const json = withNotes(JSON.stringify({ 'a.jpg': { from: 'stock' } }), { 'b.jpg': note });
    expect(JSON.parse(json)).toEqual({ 'a.jpg': { from: 'stock' }, 'b.jpg': note });
    expect(JSON.parse(withNotes(undefined, { 'b.jpg': note }))).toEqual({ 'b.jpg': note });
  });
});

describe('placeFor', () => {
  it.each([
    ['Shop photo 1.JPG', 'raw/Shop-photo-1.jpg'],
    ['clip.mov', 'raw/clip.mov'],
    ['café.png', 'raw/cafe.png'],
    ['..hidden.mp4', 'raw/hidden.mp4'],
    ['a---b...c.jpeg', 'raw/a-b-c.jpeg'],
    ['รูปร้าน.jpg', `raw/file-${SHA.slice(0, 8)}.jpg`],
    ['song.MP3', 'music/song.mp3'],
    ['tune.m4a', 'music/tune.m4a'],
  ])('puts %j at %s', (name, path) => {
    expect(placeFor(name, SHA)?.path).toBe(path);
  });

  it('takes no other type, and keeps names short', () => {
    for (const name of ['run.sh', 'notes.json', 'noext', 'a.html']) {
      expect(placeFor(name, SHA)).toBeUndefined();
    }
    expect(placeFor(`${'x'.repeat(200)}.jpg`, SHA)?.path).toBe(`raw/${'x'.repeat(60)}.jpg`);
  });
});

describe('addSource', () => {
  it('asks a found file for its page and licence', () => {
    expect(addSource.safeParse({ from: 'ours' }).success).toBe(true);
    const found = addSource.safeParse({
      from: 'stock',
      page: 'https://unsplash.com/photos/x',
      licence: 'Unsplash License',
    });
    expect(found.success).toBe(true);
    for (const wrong of [
      { from: 'stock', licence: 'Unsplash License' },
      { from: 'stock', page: 'javascript:alert(1)', licence: 'x' },
      { from: 'stock', page: 'https://unsplash.com', licence: ' ' },
      { from: 'elsewhere' },
    ]) {
      expect(addSource.safeParse(wrong).success).toBe(false);
    }
  });
});

describe('templates', () => {
  it('reads a card from its file, on or off', () => {
    const on = templateCard(
      entry('templates/every-nail.json'),
      JSON.stringify({
        name: 'x',
        use: 'art on every nail',
        group: 'hook',
        format: 'A2 cut',
        approved: 'founder',
      }),
    );
    expect(on).toMatchObject({
      name: 'every-nail',
      title: 'Every nail',
      on: true,
      use: 'art on every nail',
      group: 'hook',
      format: 'A2 cut',
      approved: 'founder',
    });
    expect(templateCard(entry('templates-off/old_one.json'), '{oops')).toMatchObject({
      name: 'old_one',
      title: 'Old one',
      on: false,
    });
    expect(humanise('a')).toBe('A');
  });

  it('reads its Thai name, its piece, its world, its song and its story place by place', () => {
    const piece = '01a28d93-7465-7166-a770-8222500d81a4';
    const card = templateCard(
      entry('templates/worry-answer.json'),
      JSON.stringify({
        title: 'ถาม-ตอบราคา',
        piece,
        world: 'chat',
        music: '983',
        approved: 'founder, 19 Dec 2026 (gel 750, piece 01a28d93-0000)',
        cut: [
          { scene: 'page', pic: 'arms', head: 'Extras?', line: 'ต้องจ่ายเพิ่มไหม', beats: 9 },
          { scene: 'close', pic: '../etc/passwd' },
          { scene: 'sign' },
          'nonsense',
          { scene: 'Weird Scene!', head: 3 },
        ],
      }),
    );
    expect(card).toMatchObject({ title: 'ถาม-ตอบราคา', piece, world: 'chat', music: '983' });
    // A full id wins: the start of one in `approved` is not needed.
    expect(card.pieceHint).toBeUndefined();
    expect(card.pages).toEqual([
      { scene: 'page', pic: 'arms', head: 'Extras?', line: 'ต้องจ่ายเพิ่มไหม' },
      { scene: 'close', pic: undefined, head: undefined, line: undefined },
      { scene: 'sign', pic: undefined, head: undefined, line: undefined },
      { scene: 'page', pic: undefined, head: undefined, line: undefined },
      { scene: 'page', pic: undefined, head: undefined, line: undefined },
    ]);
  });

  it("finds an older file's piece by the start of its id, and draws it in the cut world", () => {
    const card = templateCard(
      entry('templates/morning-order.json'),
      JSON.stringify({
        piece: 'not-an-id',
        world: 42,
        approved:
          'founder, 19 Dec 2026 (open at 8, piece 01A28D24-172B; as in piece 01a28e0e-cc0b)',
      }),
    );
    expect(card).toMatchObject({ piece: undefined, pieceHint: '01a28d24-172b', world: 'cut' });
    expect(card.pages).toEqual([]);
    const items = [
      { id: '01a28d24-0000-7000-8000-000000000000' },
      { id: '01a28d24-172b-7000-8000-000000000001' },
    ];
    expect(sourcePiece(card, items)?.id).toBe('01a28d24-172b-7000-8000-000000000001');
    expect(sourcePiece({ piece: items[0]?.id }, items)).toBe(items[0]);
    expect(sourcePiece({ piece: '01a28d24-ffff-7000-8000-000000000000' }, items)).toBeUndefined();
    expect(sourcePiece({}, items)).toBeUndefined();
  });

  it('names groups, places and styles in Thai, and leaves unknown ones as written', () => {
    expect(['hook', 'work', 'care', 'promo'].map(groupLabel)).toEqual([
      'ดึงความสนใจ',
      'โชว์งาน',
      'ดูแลลูกค้า',
      'promo',
    ]);
    expect(['page', 'close', 'sign', 'chat'].map(sceneLabel)).toEqual([
      'หน้า',
      'ภาพใกล้',
      'ป้ายปิดท้าย',
      'ฉาก',
    ]);
    expect([worldStyle('cut'), worldStyle('filmstrip'), worldStyle('moon')]).toEqual([
      'cutout-poster',
      'film-strip',
      undefined,
    ]);
  });

  it('reads the day a template was approved', () => {
    expect(approvedOn('founder, 19 Dec 2026 (gel 750)')).toBe('2026-12-19');
    expect(approvedOn('founder, 3 March 2027')).toBe('2027-03-03');
    expect(approvedOn('founder, 40 Dec 2026')).toBeUndefined();
    expect(approvedOn('founder, 19 Foo 2026')).toBeUndefined();
    expect(approvedOn(undefined)).toBeUndefined();
  });

  it('takes only names that fit the path rules', () => {
    expect(['worry-answer', 'a.b_c', 'x'.repeat(80)].every(isTemplateName)).toBe(true);
    expect(['', '-a', '../a', 'a/b', 'new name', 'x'.repeat(81)].some(isTemplateName)).toBe(false);
  });

  it("finds each place's picture, its photograph before its cut-out, and the one it opens with", () => {
    const files = [
      entry('pictures/arms-cut.png'),
      entry('pictures/arms.jpg'),
      entry('pictures/hand-cut.png'),
      entry('raw/melon.jpg'),
    ];
    expect(pictureFile(files, 'arms')?.path).toBe('pictures/arms.jpg');
    expect(pictureFile(files, 'hand')?.path).toBe('pictures/hand-cut.png');
    expect(pictureFile(files, 'melon')).toBeUndefined();
    expect(
      templateCover(files, { pages: [{ scene: 'sign' }, { scene: 'page', pic: 'hand' }] })?.path,
    ).toBe('pictures/hand-cut.png');
    expect(templateCover(files, { pages: [{ scene: 'sign' }] })).toBeUndefined();
  });

  it('finds the made pieces each template filled', () => {
    const made = piecesByTemplate([
      { path: 'posts/a.json', text: JSON.stringify({ template: 'worry-answer' }) },
      { path: 'posts/b.json', text: JSON.stringify({ template: 'worry-answer' }) },
      { path: 'posts/c.json', text: JSON.stringify({ template: 'rest-day' }) },
      { path: 'posts/d.json', text: JSON.stringify({ format: 'new' }) },
      { path: 'posts/e.json', text: '{oops' },
      { path: 'templates/worry-answer.json', text: JSON.stringify({ template: 'x' }) },
    ]);
    expect(Object.fromEntries(made)).toEqual({ 'worry-answer': ['a', 'b'], 'rest-day': ['c'] });
  });

  it('finds the templates and where one goes', () => {
    expect(
      templateFiles([
        entry('templates/a.json'),
        entry('templates-off/b.json'),
        entry('templates/notes.md'),
        entry('posts/c.json'),
      ]).map(({ path }) => path),
    ).toEqual(['templates/a.json', 'templates-off/b.json']);
    expect([templatePath('a', true), templatePath('a', false)]).toEqual([
      'templates/a.json',
      'templates-off/a.json',
    ]);
  });
});

describe('sha256Of', () => {
  it('hashes bytes as the API does', async () => {
    expect(await sha256Of(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
