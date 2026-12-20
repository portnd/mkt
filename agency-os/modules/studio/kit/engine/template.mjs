// node engine/template.mjs list               The brand's templates: pieces the founder approved, kept as cut sheets.
// node engine/template.mjs fill <fill.json>   Writes posts/<id>.json from a template and your words, then run film.mjs.
// node engine/template.mjs lock <name>        The house only: keeps in the template where each cut-out stands in the
//                                             approved piece, so new words never move a picture.
// node engine/template.mjs keep <keep.json>   An order of kind template only: makes templates/<name>.json from the
//                                             approved piece posts/<piece>.json, then locks it (ADR 0068).
// A locked look is not drawn anew for every order. Pieces made from scratch failed review most of the day on
// 19 Dec 2026 (fix one fault, the next piece found another); the four the founder approved kept passing. So a
// piece starts from an approved one: its order of pages, beats, song and proven pictures stay, and only the
// words change, within the length that was proven, and a picture only for another one proven in that place.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

// the words a place of each house world sets, as paths into the place: `lines[].me` is the `me` of every line that
// has one, `items[]` every item. Everything else of a place (pictures, points, beats, cells, places) is proven and
// stays. A world not listed has the cut's three.
const TEXT = ['head', 'accent', 'line'];
export const WORDS = {
  cut: TEXT,
  doodle: TEXT,
  filmstrip: TEXT,
  cover: [
    ...TEXT,
    'mast',
    'issue[]',
    'lines[].big',
    'lines[].head',
    'lines[].body',
    'flash.top',
    'flash.big',
    'flash.bottom',
    'kicker',
    'big',
    'unit',
    'body',
  ],
  // the swatch names are words; their points (`at`, `where`) belong to the picture and come with it
  swatch: [...TEXT, 'name', 'what', 'price', 'unit', 'swatches[].name'],
  pinboard: [...TEXT, 'prints[].note', 'price', 'unit'],
  // `{ shop: "typing" }` is a bubble being typed, no words
  chat: ['head', 'accent.text', 'lines[].me', 'lines[].shop'],
  type: [...TEXT, 'over', 'under'],
  grid: [
    'line',
    'cells[].word',
    'cells[].accent',
    'cells[].big',
    'cells[].unit',
    'cells[].label',
    'cells[].title',
    'cells[].items[]',
  ],
};
// how much longer than the approved words new words may be: the place was proven for that length (an accent word,
// a unit and a chat accent not at all; any other words two letters)
const ROOM = { accent: 0, text: 0, unit: 0 };
const roomOf = (key) => ROOM[key] ?? 2;
const chars = (s) => [...String(s ?? '').normalize('NFC')].filter((c) => !/\p{M}/u.test(c)).length;
const worldOf = (t) => t.world ?? 'cut';

/** The word slots of a place: [{ at: 'lines.1.shop', path: ['lines', 1, 'shop'], key: 'shop', value }], in the
 * order its world lists them; only those the place has, holding words. */
export function slots(c, world = 'cut') {
  const out = [];
  const walk = (v, parts, path) => {
    if (!parts.length) {
      const key = [...path].reverse().find((x) => typeof x === 'string');
      if (typeof v === 'string' && !(key === 'shop' && v === 'typing'))
        out.push({ at: path.join('.'), path, key, value: v });
      return;
    }
    const [head, ...rest] = parts,
      list = head.endsWith('[]'),
      k = list ? head.slice(0, -2) : head,
      x = v?.[k];
    if (list) {
      if (Array.isArray(x)) x.forEach((y, i) => walk(y, rest, [...path, k, i]));
    } else if (x != null) walk(x, rest, [...path, k]);
  };
  for (const w of WORDS[world] ?? TEXT) walk(c, w.split('.'), []);
  return out;
}
const get = (o, path) => path.reduce((v, k) => (v == null ? undefined : v[k]), o);
// keys that would reach an object's prototype instead of a place of its own
const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
/** Sets `value` at `path` in `o`, making the lists and groups on the way; a path through a prototype is refused. */
export const setPath = (o, path, value) => {
  if (!path.length || path.some((k) => UNSAFE_KEYS.has(k)))
    throw new Error(`no place to set at ${JSON.stringify(path)}`);
  const last = path.length - 1,
    parent = path.slice(0, last).reduce((v, k, i) => {
      if (v[k] == null) v[k] = typeof path[i + 1] === 'number' ? [] : {};
      return v[k];
    }, o);
  parent[path[last]] = value;
};
// every value a fill gives for a place, as paths: what is not a word slot (or its `pic`) cannot change
const leaves = (v, path = []) =>
  v != null && typeof v === 'object'
    ? Object.entries(v).flatMap(([k, x]) => leaves(x, [...path, Array.isArray(v) ? +k : k]))
    : v == null
      ? []
      : [path];

/** The length each word slot of a template allows: the approved words' own, plus a little room. */
export function limits(t) {
  return t.cut.map((c, i) =>
    Object.fromEntries(
      slots(c, worldOf(t)).map((s) => [s.at, t.max?.[i]?.[s.at] ?? chars(s.value) + roomOf(s.key)]),
    ),
  );
}

/** The pictures a place may take: the approved one first, then those proven there since. */
export const choicesAt = (t, i) => [
  { pic: t.cut[i].pic },
  ...(t.choices?.[i] ?? []).map((o) => (typeof o === 'string' ? { pic: o } : o)),
];

/** The fill that gives back the approved piece's own words. */
export const ownWords = (t) => ({
  id: `lock-${t.name}`,
  job: 'lock',
  facts: ['place'],
  caption: 'lock',
  cut: t.cut.map((c) => {
    const w = {};
    for (const s of slots(c, worldOf(t))) setPath(w, s.path, s.value);
    // a line or cell without words is still a place in its list: {} keeps the others' places
    const holes = (v) => {
      if (Array.isArray(v))
        for (let i = 0; i < v.length; i++) v[i] = v[i] === undefined ? {} : holes(v[i]);
      else if (v && typeof v === 'object') for (const k of Object.keys(v)) v[k] = holes(v[k]);
      return v;
    };
    return holes(w);
  }),
});

/** The groups a template is for, as the console names them (modules/content TEMPLATE_GROUPS). */
export const TEMPLATE_GROUPS = ['hook', 'work', 'care'];
const TEMPLATE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Why a keep.json cannot be kept; an empty list when it can. `taken` are the names templates use already. */
export function keepFaults(keep, taken = []) {
  const faults = [];
  const text = (k, max) =>
    typeof keep?.[k] === 'string' && keep[k].trim() !== '' && chars(keep[k]) <= max;
  const piece = String(keep?.piece ?? '');
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- linear-time pattern, length checked first
  if (piece.length !== 36 || !/^[0-9a-f-]{36}$/.test(piece))
    faults.push("piece must be the order's itemId");
  const name = String(keep?.name ?? '');
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- linear-time pattern (dashes split the words), length capped first
  if (name.length > 40 || !TEMPLATE_NAME.test(name) || name === 'new')
    faults.push(
      'name: two or three lower-case English words joined by dashes, at most 40 letters, not "new"',
    );
  else if (taken.includes(keep.name))
    faults.push(
      `name "${keep.name}" is a template already (templates/ or templates-off/): choose another`,
    );
  if (!text('title', 60)) faults.push('title: as job.template.title gives it');
  if (!text('use', 300)) faults.push('use: as job.template.use gives it');
  if (!TEMPLATE_GROUPS.includes(keep?.group))
    faults.push(`group: one of ${TEMPLATE_GROUPS.join(', ')}`);
  return faults;
}

/**
 * The template an approved piece becomes: its pages, pictures, beats, song and look as they were approved,
 * with the team's name for it and when to use it. Nothing of the order (its id, job, facts, caption) stays:
 * those are what every new piece gives anew.
 */
export function keepTemplate(post, keep, today) {
  return {
    name: keep.name,
    title: keep.title.trim(),
    piece: keep.piece,
    approved: `founder, ${today} (piece ${keep.piece}), kept by order`,
    use: keep.use.trim(),
    group: keep.group,
    ...(post.music !== undefined && { music: post.music }),
    ...(post.format !== undefined && { format: post.format }),
    ...(post.world !== undefined && post.world !== 'cut' && { world: post.world }),
    ...(post.look !== undefined && { look: post.look }),
    cut: post.cut.map(({ place: _place, ...c }) => c),
  };
}

/** A template with the places film.mjs --places found for its own words: { feed: [...], story: [...] }. */
export function lockPlaces(t, found) {
  return {
    ...t,
    cut: t.cut.map((c, i) => {
      const { place, ...rest } = c,
        p = { feed: found.feed?.[i], story: found.story?.[i] };
      return p.feed || p.story ? { ...rest, place: p } : rest;
    }),
  };
}

// what a proven picture brings to its place, replacing the approved picture's own: where it stands, and in a
// swatch deck the points its strips' colours are read from (a new picture needs new points)
const PLACED = ['at', 'spot', 'k', 'flip', 'zoom', 'cut', 'place', 'swatches'];

/** A post from a template and a fill: { post } or { faults }. Nothing but words and proven pictures may change. */
export function fill(t, f) {
  const faults = [],
    world = worldOf(t),
    lim = limits(t),
    words = f.cut ?? [];
  if (words.length !== t.cut.length)
    faults.push(
      `the template "${t.name}" has ${t.cut.length} places (${t.cut.map((c) => c.scene).join(', ')}); the fill gives ${words.length}: keep every place, add none`,
    );
  for (const k of ['id', 'job', 'facts', 'caption'])
    if (f[k] == null || f[k] === '') faults.push(`the fill has no "${k}"`);
  const cut = t.cut.map((c) => structuredClone(c));
  // a picture is chosen on a place; the places after it that show the same picture follow it, as in the approved
  // piece: in the cut its closes, in the other worlds every place in a row that shows it (a swatch hook, its
  // offer and its close; a doodle room and its sign)
  for (let i = 0; i < t.cut.length; i++) {
    const want = words[i]?.pic;
    if (!want || want === t.cut[i].pic) continue;
    if (!t.cut[i].pic && !t.choices?.[i]?.length) {
      faults.push(
        `place ${i} (${t.cut[i].scene}): its pictures are part of the approved piece and cannot change here`,
      );
      continue;
    }
    const o = choicesAt(t, i).find((x) => x.pic === want);
    if (!o) {
      faults.push(
        `place ${i}: "${want}" was not proven there; choose one of ${choicesAt(t, i)
          .map((x) => x.pic)
          .join(', ')}`,
      );
      continue;
    }
    if (t.cut[i].swatches && o.swatches?.length !== t.cut[i].swatches.length) {
      faults.push(
        `place ${i}: "${want}" has no ${t.cut[i].swatches.length} swatch points of its own proven there: the strips' colours are read from the picture, so a new picture needs its own points`,
      );
      continue;
    }
    const was = t.cut[i].pic;
    for (
      let j = i;
      j < t.cut.length &&
      (j === i || (was && (world === 'cut' ? t.cut[j].scene === 'close' : t.cut[j].pic === was)));
      j++
    )
      if (t.cut[j].pic === was) {
        for (const k of PLACED) delete cut[j][k];
        Object.assign(cut[j], structuredClone(j === i ? o : { ...(o.close ?? {}) }), { pic: want });
        delete cut[j].close;
      }
  }
  t.cut.forEach((c, i) => {
    const w = words[i] ?? {},
      own = slots(c, world),
      top = (WORDS[world] ?? TEXT).filter((k) => !/[.[]/.test(k)),
      // the lists and groups that hold words (a chat's lines, a grid's cells): inside them only the words change
      roots = (WORDS[world] ?? TEXT).map((k) => k.split(/[.[]/)[0]),
      at = new Set(own.map((s) => s.at));
    for (const path of leaves(w)) {
      const name = path.join('.');
      // a headline where the approved piece had none is answered below
      if (name === 'pic' || at.has(name) || (path.length === 1 && top.includes(name))) continue;
      faults.push(
        roots.includes(path[0]) && path.length > 1
          ? `place ${i} (${c.scene}): "${name}" is no word of the approved piece: give only ${[...at].join(', ')}`
          : `place ${i} (${c.scene}): "${path[0]}" cannot change; only the words and a proven picture can`,
      );
    }
    for (const k of top)
      if (c[k] == null && w[k] != null)
        faults.push(`place ${i} (${c.scene}) has no ${k} in the approved piece: leave it out`);
    for (const s of own) {
      const v = get(w, s.path);
      if (v == null || !String(v).trim()) {
        faults.push(`place ${i} (${c.scene}) needs its ${s.at}: the approved piece has one there`);
        continue;
      }
      if (chars(v) > lim[i][s.at])
        faults.push(
          `place ${i} (${c.scene}): the ${s.at} "${v}" has ${chars(v)} letters; this place was proven for ${lim[i][s.at]} at most: say it shorter`,
        );
      setPath(cut[i], s.path, v);
    }
  });
  if (faults.length) return { faults: [...new Set(faults)] };
  const post = {
    id: f.id,
    job: f.job,
    group: f.group ?? t.group,
    facts: f.facts,
    caption: f.caption,
    music: t.music,
    format: t.format,
    // a template is a piece of one house world (`cut` unless it says)
    world,
    allow: [],
    template: t.name,
    look: t.look,
    cut,
  };
  if (f.end) post.end = f.end;
  return { post };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))),
    dir = path.join(root, 'templates'),
    all = (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))),
    [cmd, file] = process.argv.slice(2);
  if (cmd === 'list') {
    if (!all.length)
      console.log('no templates/ in this workshop: the look is cut from scratch (START step 4)');
    for (const t of all) {
      const lim = limits(t);
      console.log(`\n${t.name}  (${t.approved})\n  use: ${t.use}`);
      t.cut.forEach((c, i) =>
        console.log(
          `  ${i} ${c.scene.padEnd(5)} ${c.beats} beats` +
            (c.pic
              ? `  pic ${choicesAt(t, i)
                  .map((x) => x.pic)
                  .join(' | ')}`
              : '') +
            slots(c, t.world ?? 'cut')
              .map((x) => `  ${x.at} ≤${lim[i][x.at]} ("${x.value}")`)
              .join(''),
        ),
      );
    }
  } else if (cmd === 'fill' && file) {
    const f = JSON.parse(fs.readFileSync(file, 'utf8')),
      t = all.find((x) => x.name === f.template);
    if (!t) {
      console.error(
        `no template "${f.template}": choose one of ${all.map((x) => x.name).join(', ')}`,
      );
      process.exit(1);
    }
    const r = fill(t, f);
    if (r.faults) {
      console.error(`REFUSED\n${r.faults.map((x) => `   - ${x}`).join('\n')}`);
      process.exit(1);
    }
    fs.writeFileSync(
      path.join(root, 'posts', `${f.id}.json`),
      JSON.stringify(r.post, null, 2) + '\n',
    );
    console.log(`WROTE posts/${f.id}.json from ${t.name}: now node engine/film.mjs ${f.id}`);
  } else if (cmd === 'keep' && file) {
    const keep = JSON.parse(fs.readFileSync(file, 'utf8')),
      off = path.join(root, 'templates-off'),
      taken = [dir, off].flatMap((d) =>
        fs.existsSync(d)
          ? fs
              .readdirSync(d)
              .filter((f) => f.endsWith('.json'))
              .map((f) => f.slice(0, -5))
          : [],
      ),
      faults = keepFaults(keep, taken),
      source = path.join(root, 'posts', `${keep.piece}.json`);
    if (!faults.length && !fs.existsSync(source))
      faults.push(`posts/${keep.piece}.json is not in the workshop: report the order blocked`);
    if (faults.length) {
      console.error(`REFUSED\n${faults.map((x) => `   - ${x}`).join('\n')}`);
      process.exit(1);
    }
    const t = keepTemplate(
      JSON.parse(fs.readFileSync(source, 'utf8')),
      keep,
      // as every approved line says it, e.g. 19 Dec 2026, so the console reads the day
      new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
    );
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${t.name}.json`), JSON.stringify(t, null, 2) + '\n');
    console.log(`WROTE templates/${t.name}.json from posts/${keep.piece}.json`);
    lock(t);
  } else if (cmd === 'lock' && file) {
    const t = all.find((x) => x.name === file);
    if (!t) {
      console.error(`no template "${file}"`);
      process.exit(1);
    }
    lock(t);
  } else {
    console.error(
      'node engine/template.mjs list | fill <fill.json> | lock <name> | keep <keep.json>',
    );
    process.exit(1);
  }

  // Finds the places anew for the approved words, as the engine did for the approved piece, and keeps them.
  function lock(t) {
    // the engine finds the places anew for the approved words, as it did for the approved piece
    const bare = { ...t, cut: t.cut.map(({ place, ...c }) => c) },
      { post } = fill(bare, ownWords(bare)),
      at = path.join(root, 'posts', `${post.id}.json`);
    fs.writeFileSync(at, JSON.stringify(post, null, 2) + '\n');
    try {
      const out = execFileSync(
          process.execPath,
          [path.join(root, 'engine', 'film.mjs'), post.id, '--places'],
          {
            encoding: 'utf8',
          },
        ),
        found = JSON.parse(out.trim().split('\n').pop());
      fs.writeFileSync(
        path.join(dir, `${t.name}.json`),
        JSON.stringify(lockPlaces(t, found), null, 2) + '\n',
      );
      console.log(`LOCKED ${t.name}: feed and story places kept in templates/${t.name}.json`);
    } finally {
      fs.rmSync(at, { force: true });
    }
  }
}
