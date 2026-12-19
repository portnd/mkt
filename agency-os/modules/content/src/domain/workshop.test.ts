import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  checkWorkshopPath,
  MAX_WORKSHOP_PATH_CHARS,
  workshopExtension,
  workshopMediaType,
} from './workshop.js';

const reason = (path: string) => {
  const allowed = checkWorkshopPath(path);
  return allowed.ok ? 'ok' : allowed.error.details?.['reason'];
};

describe('checkWorkshopPath', () => {
  it.each([
    'STANDARD.md',
    'brand.json',
    'pictures/library.json',
    'pictures/hand-cut.png',
    'music/cat-walk.mp3',
    'worlds/receipt.js',
    'rules/address-in-sign.mjs',
    'a/b/c/d/e/f.jpg',
  ])('takes %s', (path) => {
    expect(reason(path)).toBe('ok');
  });

  it.each([
    '',
    '/etc/passwd.txt',
    '../brand.json',
    'pictures/../../x.json',
    'pictures//a.jpg',
    'pictures/.hidden.jpg',
    'pictures\\a.jpg',
    'รูป.jpg',
    'a b.jpg',
    'a/b/c/d/e/f/g.jpg',
    `${'a'.repeat(MAX_WORKSHOP_PATH_CHARS)}.md`,
  ])('refuses %j, which is no plain path inside the folder', (path) => {
    expect(reason(path)).toBe('path_invalid');
  });

  it.each(['engine/film.mjs', 'guide/START.md', 'Engine/notes.md', 'GUIDE/a.md'])(
    'keeps %s for the house',
    (path) => {
      expect(reason(path)).toBe('path_reserved');
    },
  );

  it.each([
    'run.sh',
    'worlds/a.mjs',
    'worlds/deep/a.js',
    'rules/a.js',
    'rules/deep/a.mjs',
    'pictures/a.js',
    'page.html',
    'noext',
  ])('takes no code or unknown type: %s', (path) => {
    expect(reason(path)).toBe('type_not_allowed');
  });

  it('never lets a path leave the folder', () => {
    fc.assert(
      fc.property(fc.string(), (path) => {
        if (!checkWorkshopPath(path).ok) return;
        expect(path.split('/').every((part) => part !== '' && !part.startsWith('.'))).toBe(true);
      }),
    );
  });
});

describe('workshopMediaType', () => {
  it.each([
    ['pictures/hand.jpg', 'image/jpeg'],
    ['raw/a.jpeg', 'image/jpeg'],
    ['pictures/hand-cut.png', 'image/png'],
    ['raw/shop.mp4', 'video/mp4'],
    ['raw/shop.mov', 'video/quicktime'],
    ['music/371.mp3', 'audio/mpeg'],
    ['music/a.m4a', 'audio/mp4'],
  ])('serves %s as %s', (path, type) => {
    expect(workshopMediaType(path)).toBe(type);
  });

  it.each(['STANDARD.md', 'pictures/library.json', 'worlds/a.js', 'fonts/a.woff2', 'a.JPG', 'jpg'])(
    'serves %s as no picture, clip or song',
    (path) => {
      expect(workshopMediaType(path)).toBeUndefined();
    },
  );
});

describe('workshopExtension', () => {
  it.each([
    ['templates/a.json', '.json'],
    ['templates-off/every-nail.json', '.json'],
    ['a.b/c', ''],
    ['noext', ''],
  ])('reads %s as %j', (path, extension) => {
    expect(workshopExtension(path)).toBe(extension);
  });
});
