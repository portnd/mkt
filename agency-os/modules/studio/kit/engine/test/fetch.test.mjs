import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  fill,
  freeGb,
  keep,
  kept,
  lay,
  LIST,
  MAX_HAVE,
  prune,
  roomFor,
  safe,
  walk,
} from '../fetch.mjs';

const sha = (text) => createHash('sha256').update(text).digest('hex');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-'));
const put = (root, p, text) => {
  fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
  fs.writeFileSync(path.join(root, p), text);
};

test('a path of the list stays inside the folder', () => {
  for (const p of ['pictures/hand.jpg', 'STANDARD.md', 'engine/film.mjs']) assert.ok(safe(p), p);
  for (const p of ['', '/etc/passwd', '../x', 'a/../../x', 'a//b', './a', 'a\\b', null])
    assert.ok(!safe(p), String(p));
});

test('the cache keeps a file only under its own SHA-256, and names the latest used first', () => {
  const cache = temp(),
    from = temp();
  put(from, 'a.txt', 'one');
  put(from, 'b.txt', 'two');
  keep(cache, path.join(from, 'a.txt'), sha('one'));
  keep(cache, path.join(from, 'b.txt'), sha('not two'));
  assert.deepEqual(kept(cache), [sha('one')]);
  fs.utimesSync(path.join(cache, 'files', sha('one')), new Date(0), new Date(0));
  keep(cache, path.join(from, 'b.txt'), sha('two'));
  assert.deepEqual(kept(cache), [sha('two'), sha('one')]);
  assert.ok(MAX_HAVE >= 1000);
  // a month unused, it goes
  assert.equal(prune(cache), 1);
  assert.deepEqual(kept(cache), [sha('two')]);
});

test('what the ZIP left out comes from the cache, checked, and a damaged copy is reported lost', () => {
  const cache = temp(),
    folder = temp(),
    from = temp();
  put(from, 'x', 'the standard');
  keep(cache, path.join(from, 'x'), sha('the standard'));
  put(folder, 'pictures/new.jpg', 'new picture');
  const list = {
    files: [
      { path: 'STANDARD.md', sha256: sha('the standard') },
      { path: 'pictures/new.jpg', sha256: sha('new picture') },
      { path: 'music/song.mp3', sha256: sha('a song') },
    ],
  };
  assert.deepEqual(fill(cache, folder, list), ['music/song.mp3']);
  assert.equal(fs.readFileSync(path.join(folder, 'STANDARD.md'), 'utf8'), 'the standard');
  // what came in the ZIP is kept for the next order
  assert.ok(kept(cache).includes(sha('new picture')));
  fs.writeFileSync(path.join(cache, 'files', sha('the standard')), 'changed on disk');
  fs.rmSync(path.join(folder, 'STANDARD.md'));
  assert.deepEqual(fill(cache, folder, { files: [list.files[0]] }), ['STANDARD.md']);
  assert.ok(!fs.existsSync(path.join(folder, 'STANDARD.md')));
  assert.throws(() => fill(cache, folder, { files: [{ path: '../x', sha256: sha('x') }] }));
});

test('a folder is walked without what an order makes', () => {
  const root = temp();
  for (const p of [
    'STANDARD.md',
    'engine/film.mjs',
    'engine/bin/enc',
    'out/1/a.jpg',
    'review/1/k',
    '.workshop.json',
  ])
    put(root, p, p);
  assert.deepEqual(walk(root).sort(), ['STANDARD.md', 'engine/film.mjs']);
});

test('a second order downloads only what changed, and the folder is the same', async () => {
  const cache = temp(),
    house = temp(),
    files = {
      'STANDARD.md': 'the standard',
      'pictures/hand.jpg': 'a hand',
      'engine/film.mjs': 'film',
    };
  for (const [p, text] of Object.entries(files)) put(house, p, text);
  const list = {
    version: 'v',
    files: Object.entries(files).map(([p, t]) => ({ path: p, sha256: sha(t) })),
  };
  put(house, LIST, JSON.stringify(list));
  const asked = [];
  // the API: leaves out what the worker says it keeps
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const have = req.method === 'POST' ? JSON.parse(body).have : [];
      asked.push(have.length);
      const send = [LIST, ...list.files.filter((f) => !have.includes(f.sha256)).map((f) => f.path)],
        zip = path.join(temp(), 'w.zip');
      execFileSync('zip', ['-q', zip, ...send], { cwd: house });
      res.writeHead(200, { 'content-type': 'application/zip' }).end(fs.readFileSync(zip));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/v1/public/workshop/t`;
  try {
    const first = temp(),
      one = await lay(url, first, cache);
    const second = temp(),
      two = await lay(url, second, cache);
    assert.deepEqual(asked, [0, 3]);
    assert.ok(two.got < one.got);
    for (const [p, text] of Object.entries(files))
      assert.equal(fs.readFileSync(path.join(second, p), 'utf8'), text, p);
    assert.ok(!fs.existsSync(path.join(second, '.workshop.zip')));
    // a copy gone from the cache is simply sent; a damaged one is found only after: the whole folder once more
    fs.rmSync(path.join(cache, 'files', sha('film')));
    fs.writeFileSync(path.join(cache, 'files', sha('a hand')), 'damaged');
    const third = temp();
    await lay(url, third, cache);
    for (const [p, text] of Object.entries(files))
      assert.equal(fs.readFileSync(path.join(third, p), 'utf8'), text, p);
    assert.deepEqual(asked.slice(2), [2, 0]);
  } finally {
    server.close();
  }
});

test('no order is laid out on a nearly full disk', () => {
  const here = os.tmpdir();
  assert.ok(freeGb(here) > 0);
  assert.throws(() => roomFor(here, 15, () => 9.5), /9\.5 GB free, under 15 GB.*ดิสก์ใกล้เต็ม/);
  assert.doesNotThrow(() => roomFor(here, 15, () => 40));
});

test('an address the workshop refuses is an error, an old API without POST is asked by GET, and no ZIP is left', async () => {
  const methods = [];
  const server = http.createServer((req, res) => {
    methods.push(req.method);
    req.resume();
    req.on('end', () => res.writeHead(req.url.endsWith('/gone') ? 410 : 404).end('no'));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${server.address().port}/v1/public/workshop`;
  try {
    const cache = temp(),
      folder = temp();
    await assert.rejects(lay(`${at}/gone`, folder, cache), /answered 410: ask for a new address/);
    assert.ok(!fs.existsSync(path.join(folder, '.workshop.zip')));
    fs.mkdirSync(path.join(cache, 'files'), { recursive: true });
    fs.writeFileSync(path.join(cache, 'files', sha('kept')), 'kept');
    methods.length = 0;
    await assert.rejects(lay(`${at}/old`, temp(), cache), /answered 404/);
    assert.deepEqual(methods, ['POST', 'GET']);
    await assert.rejects(lay('file:///etc/hosts', temp(), cache), /./);
  } finally {
    server.close();
  }
});
