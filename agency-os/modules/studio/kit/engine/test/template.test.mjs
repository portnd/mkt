import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fill,
  keepFaults,
  keepTemplate,
  limits,
  choicesAt,
  lockPlaces,
  ownWords,
  setPath,
  slots,
} from '../template.mjs';

const t = {
  name: 'worry-answer',
  approved: 'founder, 19 Dec 2026',
  music: '983',
  format: 'A2 cut',
  look: { ground: '#89ddfa' },
  cut: [
    { scene: 'page', beats: 9, pic: 'arms', head: 'Extras?', line: 'ล้างสีเก่า ต้องจ่ายเพิ่มไหม' },
    { scene: 'page', beats: 8, pic: 'hand-melon', head: 'Any color', line: 'เลือกได้ทุกสี' },
    { scene: 'close', beats: 6, pic: 'hand-melon', at: [650, 900], line: 'ผสมสีได้' },
    { scene: 'page', beats: 10, pic: 'hairbow', head: 'Extras', accent: 'none.', line: '750 บาท' },
    { scene: 'sign', beats: 11 },
  ],
  choices: { 1: [{ pic: 'real-hand', spot: 1, close: { at: [600, 500] } }] },
};
const base = {
  template: 'worry-answer',
  id: 'p1',
  job: 'ทัก LINE',
  facts: ['gel-750', 'place'],
  caption: 'x',
  cut: [
    { head: 'Pricey?', line: 'ราคารวมแล้ว' },
    { head: 'Any hue', line: 'ทุกสี' },
    { line: 'ผสมได้' },
    { head: 'Extras', accent: 'zero.', line: '750 บาท' },
    {},
  ],
};

test('a filled template keeps the approved order, beats, song and placements, and takes the new words', () => {
  const { post, faults } = fill(t, base);
  assert.equal(faults, undefined);
  assert.deepEqual(
    post.cut.map((c) => [c.scene, c.beats, c.pic]),
    t.cut.map((c) => [c.scene, c.beats, c.pic]),
  );
  assert.equal(post.cut[0].head, 'Pricey?');
  assert.equal(post.cut[3].accent, 'zero.');
  assert.deepEqual(post.cut[2].at, [650, 900]);
  assert.equal(post.music, '983');
  assert.equal(post.world, 'cut');
  assert.equal(post.template, 'worry-answer');
});

test('words longer than the place was proven for are refused, with the limit', () => {
  const f = structuredClone(base);
  f.cut[0].line = 'ล้างสีเก่าต้องจ่ายเพิ่มไหมคะ ถามก่อนนะ';
  const { faults } = fill(t, f);
  assert.ok(faults.some((x) => x.includes('place 0') && x.includes('at most')));
  // Thai marks above and below the line do not count as letters
  assert.equal(limits(t)[0].line, [...'ลางสเกา ตองจายเพมไหม'].length + 2);
});

test('a place that had words must get new ones, and one that had none gets none', () => {
  const f = structuredClone(base);
  delete f.cut[3].accent;
  f.cut[1].accent = 'wow.';
  const { faults } = fill(t, f);
  assert.ok(faults.some((x) => x.includes('place 3') && x.includes('accent')));
  assert.ok(faults.some((x) => x.includes('place 1') && x.includes('no accent')));
});

test('the structure cannot change: no place added or dropped, no beats or placement edited', () => {
  const f = structuredClone(base);
  f.cut.pop();
  assert.ok(fill(t, f).faults.some((x) => x.includes('5 places')));
  const g = structuredClone(base);
  g.cut[0].beats = 4;
  assert.ok(fill(t, g).faults.some((x) => x.includes('"beats" cannot change')));
});

test('a picture changes only for one proven in that place, and its close follows with the proven placement', () => {
  const f = structuredClone(base);
  f.cut[1].pic = 'real-hand';
  const { post } = fill(t, f);
  assert.equal(post.cut[1].pic, 'real-hand');
  assert.equal(post.cut[1].spot, 1);
  assert.equal(post.cut[2].pic, 'real-hand');
  assert.deepEqual(post.cut[2].at, [600, 500]);
  assert.equal(post.cut[1].close, undefined);
  const g = structuredClone(base);
  g.cut[0].pic = 'noir';
  assert.ok(
    fill(t, g).faults.some((x) => x.includes('"noir" was not proven') && x.includes('arms')),
  );
  assert.deepEqual(
    choicesAt(t, 1).map((x) => x.pic),
    ['hand-melon', 'real-hand'],
  );
});

test('a fill without the order id, job, facts or caption is refused', () => {
  const f = structuredClone(base);
  delete f.caption;
  assert.ok(fill(t, f).faults.some((x) => x.includes('"caption"')));
});

test('a template keeps the places its own words were given, and a fill carries them, a swapped picture dropping them', () => {
  const found = {
    feed: [
      { x: 700, flip: false, spot: 0, dy: 80 },
      { x: 540, flip: false, spot: 1, dy: 0 },
      null,
      null,
      null,
    ],
    story: [
      { x: 724, flip: true, spot: 4, dy: 0 },
      { x: 574, flip: false, spot: 0, dy: 0 },
      null,
      null,
      null,
    ],
  };
  const locked = lockPlaces(t, found);
  assert.deepEqual(locked.cut[0].place, { feed: found.feed[0], story: found.story[0] });
  assert.equal(locked.cut[4].place, undefined);
  // locking again replaces the places, never stacks them
  assert.deepEqual(lockPlaces(locked, { feed: [], story: [] }).cut[0].place, undefined);
  // the approved words fill the template as they are
  const own = fill(t, ownWords(t));
  assert.equal(own.faults, undefined);
  assert.equal(own.post.cut[3].accent, 'none.');
  const { post } = fill(locked, base);
  assert.deepEqual(post.cut[0].place, locked.cut[0].place);
  const f = structuredClone(base);
  f.cut[1].pic = 'real-hand';
  assert.equal(fill(locked, f).post.cut[1].place, undefined);
  // a fill cannot set a place
  const g = structuredClone(base);
  g.cut[0].place = { story: { x: 0 } };
  assert.ok(fill(locked, g).faults.some((x) => x.includes('"place" cannot change')));
});

test('a template of another house world fills a post of that world, and a cut template stays cut', () => {
  const doodle = {
    ...t,
    world: 'doodle',
    cut: [
      {
        scene: 'room',
        beats: 8,
        pic: 'sit',
        print: 'hand',
        head: 'Nails',
        accent: 'first.',
        line: 'แวะ',
      },
      { scene: 'sign', beats: 9, pic: 'sit' },
    ],
    choices: {},
  };
  const { post, faults } = fill(doodle, {
    ...base,
    cut: [{ head: 'Hands', accent: 'first.', line: 'มา' }, {}],
  });
  assert.equal(faults, undefined);
  assert.equal(post.world, 'doodle');
  assert.equal(post.cut[0].print, 'hand');
  assert.equal(fill(t, base).post.world, 'cut');
  // the sitter's place a lock keeps rides on the template like the cut's
  const locked = lockPlaces(doodle, { feed: [{ X: 0.3 }, { X: 0.3 }], story: [{ X: 0.35 }, null] });
  assert.deepEqual(locked.cut[0].place, { feed: { X: 0.3 }, story: { X: 0.35 } });
});

// one approved piece of each new house world, as the makers' samples of 19 Dec 2026 laid them out
const of = (world, cut, more = {}) => ({ ...t, name: world, world, cut, choices: {}, ...more });
const pieces = {
  swatch: of('swatch', [
    {
      scene: 'hook',
      beats: 8,
      pic: 'real-hand',
      head: 'Which one?',
      accent: 'hmm.',
      line: 'เลือกสีเล็บไม่ลง',
      swatches: [
        { name: 'Rose Base', at: [925, 205], where: 'cuticle' },
        { name: 'Pearl Tip', at: [785, 195], where: 'tip' },
      ],
    },
    {
      scene: 'offer',
      beats: 11,
      pic: 'real-hand',
      head: 'Any colour.',
      name: 'Sheer pink',
      what: 'สีเจลมือ',
      price: '750',
      unit: 'บาท',
      accent: 'flat.',
      line: 'สีเจลมือ 750 บาท',
    },
    { scene: 'close', beats: 8, pic: 'real-hand', at: [800, 300], line: 'รวม Care Gel' },
    { scene: 'sign', beats: 10 },
  ]),
  pinboard: of('pinboard', [
    {
      scene: 'drop',
      beats: 9,
      prints: [
        { pic: 'real-holiday3', note: 'all ten' },
        { pic: 'real-holiday', at: [1, 2] },
      ],
      head: '18 looks.',
      accent: 'Holiday.',
      line: 'Holiday มี 18 แบบ',
    },
    {
      scene: 'offer',
      beats: 14,
      pic: 'real-holiday3',
      head: 'Full set.',
      price: '2,000',
      unit: 'บาท',
      accent: 'this one.',
      line: 'ทั้งเซ็ต 2,000 บาท',
    },
    { scene: 'sign', beats: 12 },
  ]),
  chat: of('chat', [
    {
      scene: 'chat',
      beats: 10,
      lines: [
        { me: 'ล้างสีเก่าต้องจ่ายเพิ่มไหมคะ', at: 0.3 },
        { shop: 'typing' },
        { pic: 'real-hand', at: 1.2 },
        { shop: 'ไม่ต้องจ่ายเพิ่มเลยค่ะ', at: 3 },
      ],
      head: 'Extra\ncharge?',
      headAt: 1.6,
      accent: { text: 'None.', on: 3 },
    },
    { scene: 'sign', beats: 13 },
  ]),
  type: of('type', [
    {
      scene: 'mask',
      beats: 8,
      pic: 'real-cup',
      head: 'ANY',
      under: 'COLOUR.',
      accent: 'mix it.',
      line: 'ผสมสีได้',
      at: [800, 1060],
    },
    {
      scene: 'words',
      beats: 9,
      pic: 'real-shelf',
      ground: 'ink',
      over: 'ONE PRICE.',
      head: '750',
      line: '750 บาท',
    },
    { scene: 'sign', beats: 9 },
  ]),
  grid: of('grid', [
    {
      scene: 'page',
      beats: 9,
      line: 'ทั้งเซ็ต 2,000 บาท',
      cells: [
        {
          kind: 'number',
          cell: [0, 0, 1, 1],
          ground: 'ink',
          label: 'ทั้งเซ็ต',
          big: '2,000',
          unit: 'บาท',
        },
        { kind: 'word', cell: [1, 0, 1, 1], word: 'ALL/IN.', accent: 'set.' },
        { kind: 'cutout', cell: [0, 1, 1, 2], pic: 'real-holiday-right' },
        { kind: 'list', cell: [1, 1, 1, 2], items: ['ล้างสีเก่า', 'Care Gel'] },
      ],
    },
    { scene: 'sign', beats: 8, pic: 'hairbow' },
  ]),
  cover: of('cover', [
    {
      scene: 'cover',
      beats: 7,
      pic: 'mod',
      lines: [{ big: '18', head: 'Holiday looks' }],
      flash: { top: 'ทั้งเซ็ต', big: '2,000' },
      issue: ['Holiday', 'Bangkok'],
      accent: 'nails.',
      line: 'Holiday มี 18 แบบ',
    },
    {
      scene: 'spread',
      beats: 13,
      pic: 'real-holiday-right',
      head: 'Full set.',
      kicker: 'Holiday',
      big: '2,000',
      unit: 'บาท',
      body: 'Old gel off.',
      line: 'ทั้งเซ็ต 2,000 บาท',
    },
    { scene: 'back', beats: 8, pic: 'hairbow' },
  ]),
};

test("every house world's words are its slots: the approved piece's own words give it back unchanged", () => {
  for (const [world, tp] of Object.entries(pieces)) {
    const { post, faults } = fill(tp, ownWords(tp));
    assert.equal(faults, undefined, world);
    assert.equal(post.world, world);
    assert.deepEqual(post.cut, tp.cut, world);
  }
  assert.deepEqual(
    slots(pieces.chat.cut[0], 'chat').map((s) => s.at),
    ['head', 'accent.text', 'lines.0.me', 'lines.3.shop'],
  );
  assert.deepEqual(
    slots(pieces.grid.cut[0], 'grid').map((s) => s.at),
    [
      'line',
      'cells.1.word',
      'cells.1.accent',
      'cells.0.big',
      'cells.0.unit',
      'cells.0.label',
      'cells.3.items.0',
      'cells.3.items.1',
    ],
  );
  // layout values are never words: a ground, a kind, a typing bubble, the swatch points
  assert.deepEqual(
    slots(pieces.type.cut[1], 'type').map((s) => s.at),
    ['head', 'line', 'over'],
  );
  assert.deepEqual(
    slots(pieces.swatch.cut[0], 'swatch').map((s) => s.at),
    ['head', 'accent', 'line', 'swatches.0.name', 'swatches.1.name'],
  );
  // the cut's three stay its only words
  assert.deepEqual(
    slots({ head: 'a', accent: 'b', line: 'c', body: 'd', over: 'e' }).map((s) => s.at),
    ['head', 'accent', 'line'],
  );
});

test('a fill gives new words in the same shape as the place: chat lines, grid cells, swatch names, notes, prices', () => {
  const chat = fill(pieces.chat, {
    ...base,
    cut: [
      {
        head: 'Extra\nfee?',
        accent: { text: 'Nope.' },
        lines: [{ me: 'ต้องจ่ายเพิ่มไหมคะ' }, {}, {}, { shop: 'ไม่ต้องเลยค่ะ' }],
      },
      {},
    ],
  });
  assert.equal(chat.faults, undefined);
  const c = chat.post.cut[0];
  assert.deepEqual(c.lines, [
    { me: 'ต้องจ่ายเพิ่มไหมคะ', at: 0.3 },
    { shop: 'typing' },
    { pic: 'real-hand', at: 1.2 },
    { shop: 'ไม่ต้องเลยค่ะ', at: 3 },
  ]);
  assert.deepEqual(c.accent, { text: 'Nope.', on: 3 });
  // the template itself is never changed by a fill
  assert.equal(pieces.chat.cut[0].lines[0].me, 'ล้างสีเก่าต้องจ่ายเพิ่มไหมคะ');

  const own = ownWords(pieces.grid);
  own.cut[0].cells[0].big = '1,500';
  own.cut[0].cells[3].items[1] = 'เจลบำรุง';
  const grid = fill(pieces.grid, { ...base, cut: own.cut });
  assert.equal(grid.faults, undefined);
  assert.equal(grid.post.cut[0].cells[0].big, '1,500');
  assert.equal(grid.post.cut[0].cells[0].ground, 'ink');
  assert.deepEqual(grid.post.cut[0].cells[3].items, ['ล้างสีเก่า', 'เจลบำรุง']);

  const sw = ownWords(pieces.swatch);
  sw.cut[0].swatches[1].name = 'Pearl';
  sw.cut[1].price = '1,500';
  const deck = fill(pieces.swatch, { ...base, cut: sw.cut });
  assert.equal(deck.faults, undefined);
  assert.deepEqual(deck.post.cut[0].swatches[1], { name: 'Pearl', at: [785, 195], where: 'tip' });
  assert.equal(deck.post.cut[1].price, '1,500');

  const pb = ownWords(pieces.pinboard);
  assert.deepEqual(pb.cut[0].prints, [{ note: 'all ten' }]);
  pb.cut[0].prints[0].note = 'all nails';
  assert.equal(
    fill(pieces.pinboard, { ...base, cut: pb.cut }).post.cut[0].prints[0].note,
    'all nails',
  );

  const ty = ownWords(pieces.type);
  ty.cut[0].under = 'SHADE.';
  assert.equal(fill(pieces.type, { ...base, cut: ty.cut }).post.cut[0].under, 'SHADE.');

  const cv = ownWords(pieces.cover);
  cv.cut[0].lines[0].head = 'New looks';
  cv.cut[0].flash.big = '1,500';
  const cover = fill(pieces.cover, { ...base, cut: cv.cut }).post.cut[0];
  assert.deepEqual(cover.lines, [{ big: '18', head: 'New looks' }]);
  assert.deepEqual(cover.flash, { top: 'ทั้งเซ็ต', big: '1,500' });
});

test('inside a list only the words change: no new line, no layout value, every word given, each within its length', () => {
  const own = () => ownWords(pieces.chat).cut;
  const f = own();
  f[0].lines[1] = { shop: 'ไม่เลยค่ะ' }; // the typing bubble is no word
  f[0].lines.push({ me: 'ขอบคุณค่ะ' }); // a line the approved piece never had
  f[0].lines[0].at = 1; // a beat
  f[0].accent.on = 0;
  const faults = fill(pieces.chat, { ...base, cut: f }).faults;
  for (const bad of ['lines.1.shop', 'lines.4.me', 'lines.0.at', 'accent.on'])
    assert.ok(
      faults.some((x) => x.includes(`"${bad}" is no word`)),
      bad,
    );
  const g = own();
  delete g[0].lines[3];
  assert.ok(
    fill(pieces.chat, { ...base, cut: g }).faults.some((x) => x.includes('needs its lines.3.shop')),
  );
  const h = own();
  h[0].lines[3].shop = 'ไม่ต้องจ่ายเพิ่มเลยค่ะ ราคารวมทุกอย่างแล้ว';
  assert.ok(
    fill(pieces.chat, { ...base, cut: h }).faults.some(
      (x) => x.includes('lines.3.shop') && x.includes('at most'),
    ),
  );
  // a grid cell's kind and a type page's ground stay
  const k = ownWords(pieces.grid).cut;
  k[0].cells[0].kind = 'word';
  assert.ok(
    fill(pieces.grid, { ...base, cut: k }).faults.some((x) => x.includes('"cells.0.kind"')),
  );
  const gr = ownWords(pieces.type).cut;
  gr[1].ground = 'paper';
  assert.ok(
    fill(pieces.type, { ...base, cut: gr }).faults.some((x) =>
      x.includes('"ground" cannot change'),
    ),
  );
  // limits are kept per slot; an accent word, a unit and a chat accent get no room
  const lim = limits(pieces.swatch);
  assert.equal(lim[0]['swatches.0.name'], 'Rose Base'.length + 2);
  assert.equal(lim[1].unit, 'บาท'.length);
  assert.equal(limits(pieces.chat)[0]['accent.text'], 'None.'.length);
});

test('a picture inside a list is part of the approved piece; a swatch picture changes only with its own points', () => {
  const f = ownWords(pieces.pinboard);
  f.cut[0].pic = 'real-cup';
  assert.ok(
    fill(pieces.pinboard, { ...base, cut: f.cut }).faults.some((x) =>
      x.includes('cannot change here'),
    ),
  );
  const g = ownWords(pieces.chat);
  g.cut[0].lines[2].pic = 'real-cup';
  assert.ok(
    fill(pieces.chat, { ...base, cut: g.cut }).faults.some((x) => x.includes('"lines.2.pic"')),
  );
  // a deck's picture: a proven choice without points of its own is refused, one with them takes the whole run
  const deck = (choice) => ({ ...pieces.swatch, choices: { 0: [choice] } });
  const w = ownWords(pieces.swatch);
  w.cut[0].pic = 'real-cup';
  assert.ok(
    fill(deck({ pic: 'real-cup' }), { ...base, cut: w.cut }).faults.some((x) =>
      x.includes('its own points'),
    ),
  );
  const points = [
    { name: 'Milk', at: [500, 400], where: 'tip' },
    { name: 'Rose', at: [520, 420] },
  ];
  const { post, faults } = fill(
    deck({ pic: 'real-cup', swatches: points, close: { at: [510, 410] } }),
    {
      ...base,
      cut: w.cut,
    },
  );
  assert.equal(faults, undefined);
  // the points are the new picture's, the names the fill's
  assert.deepEqual(
    post.cut[0].swatches.map((s) => [s.name, s.at]),
    [
      ['Rose Base', [500, 400]],
      ['Pearl Tip', [520, 420]],
    ],
  );
  // the offer and the close show the same picture, as in the approved piece; the close's own point is dropped
  assert.deepEqual(
    post.cut.map((c) => c.pic),
    ['real-cup', 'real-cup', 'real-cup', undefined],
  );
  assert.deepEqual(post.cut[1].at, [510, 410]);
  assert.deepEqual(post.cut[2].at, [510, 410]);
});

test('a place is set along its path, making the lists and groups on the way, never through a prototype', () => {
  const o = {};
  setPath(o, ['lines', 1, 'head'], 'Nails');
  setPath(o, ['cells', 'a'], 'x');
  assert.equal(o.lines.length, 2);
  assert.deepEqual(o.lines[1], { head: 'Nails' });
  assert.deepEqual(o.cells, { a: 'x' });
  for (const path of [['__proto__', 'polluted'], ['constructor', 'prototype', 'polluted'], []])
    assert.throws(() => setPath({}, path, 1), /no place to set/);
  assert.equal({}.polluted, undefined);
});

const PIECE = '01a28d93-7465-7166-a770-8222500d81a4';
const keep = {
  piece: PIECE,
  name: 'price-worry',
  title: 'ถาม-ตอบราคา',
  use: 'ลูกค้ากังวลเรื่องราคา',
  group: 'hook',
};

test('a piece kept as a template keeps its pages, pictures, beats, song and look, and drops the order', () => {
  const post = {
    id: PIECE,
    job: 'ทัก LINE',
    group: 'hook',
    facts: ['gel-750'],
    caption: 'x',
    music: '983',
    format: 'A2 cut',
    world: 'cut',
    allow: ['a'],
    end: ['x'],
    look: { ground: '#89ddfa' },
    cut: [
      {
        scene: 'page',
        beats: 9,
        pic: 'arms',
        head: 'Extras?',
        line: 'ล้างสีเก่า',
        place: { feed: { x: 1 } },
      },
      { scene: 'sign', beats: 11 },
    ],
    refused: [],
  };
  const t = keepTemplate(post, { ...keep, title: ' ถาม-ตอบราคา ' }, '20 Dec 2026');
  assert.deepEqual(t, {
    name: 'price-worry',
    title: 'ถาม-ตอบราคา',
    piece: PIECE,
    approved: `founder, 20 Dec 2026 (piece ${PIECE}), kept by order`,
    use: 'ลูกค้ากังวลเรื่องราคา',
    group: 'hook',
    music: '983',
    format: 'A2 cut',
    look: { ground: '#89ddfa' },
    cut: [
      { scene: 'page', beats: 9, pic: 'arms', head: 'Extras?', line: 'ล้างสีเก่า' },
      { scene: 'sign', beats: 11 },
    ],
  });
  assert.equal(keepTemplate({ ...post, world: 'chat' }, keep, '20 Dec 2026').world, 'chat');
  // the kept template gives its own words back, as every approved one does
  const { faults } = fill(t, { ...ownWords(t), id: 'p2' });
  assert.equal(faults, undefined);
});

test('a keep is refused for a bad piece, name, title, use or group, and for a name taken on or off', () => {
  assert.deepEqual(keepFaults(keep), []);
  const fault = (k, taken) => keepFaults(k, taken).join(' | ');
  assert.match(fault({ ...keep, piece: 'x' }), /itemId/);
  for (const name of ['new', 'Price', 'ราคา', 'a--b', '-a', 'x'.repeat(41), undefined])
    assert.match(fault({ ...keep, name }), /lower-case/);
  assert.match(fault(keep, ['price-worry']), /template already/);
  assert.match(fault({ ...keep, title: ' ' }), /title/);
  assert.match(fault({ ...keep, use: 'x'.repeat(301) }), /use/);
  assert.match(fault({ ...keep, group: 'sales' }), /group/);
  assert.match(fault(null), /piece/);
});

test('keep refuses on the command line before anything is written', () => {
  const engine = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-'));
  fs.cpSync(engine, path.join(root, 'engine'), { recursive: true });
  fs.mkdirSync(path.join(root, 'templates-off'));
  fs.writeFileSync(path.join(root, 'templates-off', 'price-worry.json'), '{}');
  const run = (k) => {
    const file = path.join(root, 'keep.json');
    fs.writeFileSync(file, JSON.stringify(k));
    try {
      execFileSync(process.execPath, [path.join(root, 'engine', 'template.mjs'), 'keep', file], {
        encoding: 'utf8',
        stdio: 'pipe',
      });
      return 'ok';
    } catch (e) {
      return e.stderr;
    }
  };
  try {
    assert.match(run(keep), /template already/);
    assert.match(run({ ...keep, name: 'price-new' }), /posts\/.*is not in the workshop/);
    assert.equal(fs.existsSync(path.join(root, 'templates')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
