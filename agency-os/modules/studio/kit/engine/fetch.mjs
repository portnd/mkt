// node fetch.mjs '<downloadUrl>' <folder>   Lays out a brand's workshop in <folder>, downloading only the files this
// computer does not keep yet. A workshop was half a gigabyte, downloaded whole by every order (19 Dec 2026).
// node engine/fetch.mjs --keep <folder>       Keeps a folder's files for the next order (setup.mjs does this).
// The copies are kept by their SHA-256 in WORKSHOP_CACHE, or ~/.cache/agency-workshop, and checked when used.
import { createHash } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

export const LIST = '.workshop.json';
/** The most files one request may say it keeps; the API refuses more. */
export const MAX_HAVE = 2000;
/** Below this much free disk no order is laid out (19 Dec 2026: render runs nearly filled the disk). */
export const MIN_FREE_GB = 15;

/** Free space, in GB, on the disk that holds `folder`. */
export const freeGb = (folder) => {
  const s = fs.statfsSync(folder);
  return (s.bavail * s.bsize) / 1024 ** 3;
};

/** Refuses to start an order on a disk that is nearly full. */
export function roomFor(folder, min = MIN_FREE_GB, free = freeGb) {
  const left = free(folder);
  if (left < min)
    throw new Error(
      `the disk has ${left.toFixed(1)} GB free, under ${min} GB: report the order blocked (ดิสก์ใกล้เต็ม) and make nothing`,
    );
}
const SHA = /^[0-9a-f]{64}$/;

export const cacheDir = (env = process.env) =>
  env.WORKSHOP_CACHE || path.join(os.homedir(), '.cache', 'agency-workshop');

export const shaOf = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** A path of the list that stays inside the folder; anything else is refused. */
export function safe(p) {
  return (
    typeof p === 'string' &&
    p.length > 0 &&
    !path.isAbsolute(p) &&
    !p.includes('\\') &&
    !p.split('/').some((part) => part === '' || part === '.' || part === '..')
  );
}

/** The SHA-256 the cache holds, most recently used first, at most MAX_HAVE. */
export function kept(cache) {
  const dir = path.join(cache, 'files');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => SHA.test(f))
    .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(0, MAX_HAVE)
    .map(({ f }) => f);
}

/** Puts a file in the cache under its SHA-256, when it is that file. */
export function keep(cache, file, sha) {
  const dir = path.join(cache, 'files'),
    to = path.join(dir, sha);
  if (fs.existsSync(to)) return fs.utimesSync(to, new Date(), new Date());
  fs.mkdirSync(dir, { recursive: true });
  const part = `${to}.${process.pid}`;
  fs.copyFileSync(file, part, fs.constants.COPYFILE_FICLONE);
  if (shaOf(part) !== sha) return fs.rmSync(part);
  fs.renameSync(part, to);
}

/**
 * Lays out every file of the list that the ZIP left out, from the cache. Returns the paths it
 * could not: their copy is gone or damaged.
 */
export function fill(cache, folder, list) {
  const lost = [];
  for (const { path: p, sha256 } of list.files) {
    if (!safe(p) || !SHA.test(sha256)) throw new Error(`the list names a bad file: ${p}`);
    const to = path.join(folder, p);
    if (fs.existsSync(to)) {
      keep(cache, to, sha256);
      continue;
    }
    const from = path.join(cache, 'files', sha256);
    if (!fs.existsSync(from)) {
      lost.push(p);
      continue;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE);
    if (shaOf(to) !== sha256) {
      fs.rmSync(to);
      fs.rmSync(from);
      lost.push(p);
    } else fs.utimesSync(from, new Date(), new Date());
  }
  return lost;
}

/** Copies kept in the cache that no order used for `days`, removed. */
export function prune(cache, days = 30, now = Date.now()) {
  const dir = path.join(cache, 'files');
  if (!fs.existsSync(dir)) return 0;
  let gone = 0;
  for (const f of fs.readdirSync(dir)) {
    const at = path.join(dir, f);
    if (now - fs.statSync(at).mtimeMs > days * 864e5) {
      fs.rmSync(at);
      gone++;
    }
  }
  return gone;
}

/** Asks the workshop address for its ZIP; the answer's HTTP status. curl writes the archive to `zip`. */
async function ask(url, zip, have) {
  const post = have
    ? [
        '-X',
        'POST',
        '-H',
        'content-type: application/json',
        '--data-binary',
        JSON.stringify({ have }),
      ]
    : [];
  const { stdout } = await run(
    'curl',
    ['-sS', '--proto', '=https,http', '-o', zip, '-w', '%{http_code}', ...post, '--url', url],
    { maxBuffer: 1 << 16 },
  );
  return Number(stdout.trim());
}

async function download(url, have, zip) {
  // POST names what this computer keeps; an API without it answers the whole folder to GET
  let status = await ask(url, zip, have);
  if (status === 404 && have.length) status = await ask(url, zip, null);
  if (status < 200 || status > 299) {
    fs.rmSync(zip, { force: true });
    throw new Error(`the workshop answered ${status}: ask for a new address`);
  }
}

const unzip = (zip, folder) => {
  execFileSync('unzip', ['-q', '-o', zip, '-d', folder], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  fs.rmSync(zip);
};

export async function lay(url, folder, cache = cacheDir()) {
  fs.mkdirSync(folder, { recursive: true });
  roomFor(folder);
  const zip = path.join(folder, '.workshop.zip'),
    have = kept(cache);
  await download(url, have, zip);
  const got = fs.statSync(zip).size;
  unzip(zip, folder);
  const listed = path.join(folder, LIST);
  if (!fs.existsSync(listed)) return { got };
  const list = JSON.parse(fs.readFileSync(listed, 'utf8'));
  let lost = fill(cache, folder, list);
  if (lost.length) {
    // a copy went missing here: the whole folder once more
    await download(url, [], zip);
    unzip(zip, folder);
    lost = fill(cache, folder, list);
    if (lost.length)
      throw new Error(`files missing from the workshop: ${lost.slice(0, 5).join(', ')}`);
  }
  prune(cache);
  return { got };
}

/** Every file under a folder, as paths inside it; out/, review/ and dot-files left out. */
export function walk(folder, at = '') {
  return fs.readdirSync(path.join(folder, at), { withFileTypes: true }).flatMap((e) => {
    const p = at ? `${at}/${e.name}` : e.name;
    if (e.name.startsWith('.') || (!at && ['out', 'review', 'node_modules'].includes(e.name)))
      return [];
    if (e.isDirectory()) return e.name === 'bin' ? [] : walk(folder, p);
    return e.isFile() ? [p] : [];
  });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [a, b] = process.argv.slice(2),
    cache = cacheDir();
  if (a === '--keep' && b) {
    for (const p of walk(b)) {
      const f = path.join(b, p);
      keep(cache, f, shaOf(f));
    }
    // this file, where the next order finds it before it has a workshop
    fs.mkdirSync(cache, { recursive: true });
    fs.copyFileSync(fileURLToPath(import.meta.url), path.join(cache, 'fetch.mjs'));
    console.log(`kept ${walk(b).length} files for the next order`);
  } else if (a && b) {
    const started = Date.now(),
      r = await lay(a, b, cache);
    console.log(
      `workshop laid out in ${Math.round((Date.now() - started) / 1000)} s, ${(r.got / 1e6).toFixed(1)} MB downloaded`,
    );
  } else {
    console.error(
      "node fetch.mjs '<downloadUrl>' <folder>  |  node engine/fetch.mjs --keep <folder>",
    );
    process.exit(2);
  }
}
