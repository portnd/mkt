import { describe, expect, it } from 'vitest';
import { B, fakeWorkshop, SHA, T } from '../../../test/workshop-fake';
import { ApiProblem } from '../api/problem';
import {
  findUses,
  libraryPath,
  recordAdded,
  removeFiles,
  switchTemplate,
  templatesPath,
} from './content-workshop-handlers';
import { UNREACHABLE } from './form-state';

const LIBRARY = `/t/${T}/brands/${B}/content/library`;
const TEMPLATES = `/t/${T}/brands/${B}/content/templates`;
const json = (value: unknown) => JSON.stringify(value);

describe('findUses', () => {
  it('reads the pieces and templates and says which name the picture', async () => {
    const posts = Object.fromEntries(
      Array.from({ length: 8 }, (_, index) => [
        `posts/${String(index)}.json`,
        json({ cut: [{ pic: index < 3 ? 'mod' : 'gaze' }] }),
      ]),
    );
    const { api, client } = fakeWorkshop({
      ...posts,
      'templates/every-nail.json': json({ cut: [{ pic: 'mod' }] }),
      'templates-off/old.json': json({ cut: [{ pic: 'gaze' }] }),
      'STANDARD.md': 'mod',
    });
    expect(await findUses(api, T, B, 'pictures/mod.jpg')).toEqual({
      status: 'found',
      posts: 3,
      templates: ['every-nail'],
    });
    // Only pieces and templates are read, never the rest of the folder.
    expect(client.readText.mock.calls.map(([, , path]) => path)).not.toContain('STANDARD.md');
    expect(await findUses(api, T, B, 'raw/clip.mp4')).toEqual({
      status: 'found',
      posts: 0,
      templates: [],
    });
  });

  it('refuses a strange file and says when it cannot look', async () => {
    const { api, client } = fakeWorkshop();
    for (const raw of [
      ['x', B, 'pictures/a.jpg'],
      [T, B, 'STANDARD.md'],
      [T, B, 'engine/a.png'],
      [T, B, '../a.jpg'],
    ]) {
      expect(await findUses(api, ...raw)).toEqual({
        status: 'error',
        message: 'กรุณารีเฟรชหน้าแล้วลองใหม่',
      });
    }
    client.describe.mockRejectedValueOnce(new ApiProblem(403, 'FORBIDDEN', undefined));
    expect(await findUses(api, T, B, 'pictures/a.jpg')).toEqual({
      status: 'error',
      message: 'คุณไม่มีสิทธิ์ทำรายการนี้',
    });
    client.describe.mockRejectedValueOnce(new Error('down'));
    expect(await findUses(api, T, B, 'pictures/a.jpg')).toEqual({
      status: 'error',
      message: UNREACHABLE,
    });
  });
});

describe('removeFiles', () => {
  const library = json({ mod: { kind: 'stock' }, gaze: { kind: 'stock' } });

  it('takes a picture out with its cut-out and its line in library.json', async () => {
    const { api, client, held, text } = fakeWorkshop({ 'pictures/library.json': library }, [
      'pictures/mod.jpg',
      'pictures/mod-cut.png',
    ]);
    const files = [
      { path: 'pictures/mod.jpg', sha256: SHA },
      { path: 'pictures/mod-cut.png', sha256: SHA },
    ];
    expect(await removeFiles(api, T, B, files)).toEqual({
      state: { status: 'success', message: 'ลบ mod.jpg แล้ว' },
      revalidate: LIBRARY,
    });
    expect(client.remove.mock.calls.map(([, , file]) => file.path)).toEqual([
      'pictures/mod.jpg',
      'pictures/mod-cut.png',
    ]);
    expect(held.has('pictures/mod.jpg')).toBe(false);
    expect(JSON.parse(text('pictures/library.json') ?? '')).toEqual({ gaze: { kind: 'stock' } });
  });

  it('reads library.json again when a worker saved it in between', async () => {
    const { api, client, meddle, text } = fakeWorkshop({ 'pictures/library.json': library }, [
      'pictures/mod.jpg',
    ]);
    meddle.set('pictures/library.json', json({ mod: {}, gaze: {}, fresh: { kind: 'work' } }));
    const done = await removeFiles(api, T, B, [{ path: 'pictures/mod.jpg', sha256: SHA }]);
    expect(done.state.status).toBe('success');
    expect(client.saveText).toHaveBeenCalledTimes(2);
    expect(JSON.parse(text('pictures/library.json') ?? '')).toEqual({
      gaze: {},
      fresh: { kind: 'work' },
    });
  });

  it('takes a raw file out with its note, and leaves the notes alone when it has none', async () => {
    const notes = json({ 'clip.mp4': { from: 'ours' }, 'a.jpg': { from: 'ours' } });
    const { api, client, text } = fakeWorkshop({ 'raw/notes.json': notes }, [
      'raw/clip.mp4',
      'raw/b.jpg',
      'music/371.mp3',
    ]);
    await removeFiles(api, T, B, [{ path: 'raw/clip.mp4', sha256: SHA }]);
    expect(JSON.parse(text('raw/notes.json') ?? '')).toEqual({ 'a.jpg': { from: 'ours' } });
    client.saveText.mockClear();
    await removeFiles(api, T, B, [{ path: 'raw/b.jpg', sha256: SHA }]);
    expect((await removeFiles(api, T, B, [{ path: 'music/371.mp3', sha256: SHA }])).state).toEqual({
      status: 'success',
      message: 'ลบ 371.mp3 แล้ว',
    });
    expect(client.saveText).not.toHaveBeenCalled();
  });

  it('removes nothing that changed or is not what the page offers', async () => {
    const { api, client } = fakeWorkshop({}, ['pictures/mod.jpg', 'pictures/gaze-cut.png']);
    for (const files of [
      [],
      [{ path: 'STANDARD.md', sha256: SHA }],
      [{ path: 'pictures/mod.jpg', sha256: 'abc' }],
      // a cut-out goes only with its own picture
      [
        { path: 'pictures/mod.jpg', sha256: SHA },
        { path: 'pictures/gaze-cut.png', sha256: SHA },
      ],
      [
        { path: 'raw/mod.jpg', sha256: SHA },
        { path: 'raw/mod-cut.png', sha256: SHA },
      ],
    ]) {
      expect((await removeFiles(api, T, B, files)).state.status).toBe('error');
    }
    expect(await removeFiles(api, 'x', B, [{ path: 'pictures/mod.jpg', sha256: SHA }])).toEqual({
      state: { status: 'error', message: 'กรุณารีเฟรชหน้าแล้วลองใหม่' },
    });
    expect(client.remove).not.toHaveBeenCalled();
    const changed = await removeFiles(api, T, B, [
      { path: 'pictures/mod.jpg', sha256: 'b'.repeat(64) },
    ]);
    expect(changed.state).toEqual({
      status: 'error',
      message: 'ไฟล์นี้เปลี่ยนไปแล้ว กรุณารีเฟรชหน้าแล้วลองใหม่',
    });
    const gone = await removeFiles(api, T, B, [{ path: 'pictures/gone.jpg', sha256: SHA }]);
    expect(gone.state).toEqual({ status: 'error', message: 'ไฟล์นี้ถูกลบไปแล้ว' });
  });

  it('says so when the file went but its line did not', async () => {
    const { api, client } = fakeWorkshop({ 'pictures/library.json': library }, [
      'pictures/mod.jpg',
    ]);
    client.saveText.mockRejectedValue(new ApiProblem(409, 'CONFLICT', undefined, 'workshop_full'));
    expect(
      (await removeFiles(api, T, B, [{ path: 'pictures/mod.jpg', sha256: SHA }])).state,
    ).toEqual({
      status: 'error',
      message: 'ลบไฟล์แล้ว แต่ลบข้อมูลของไฟล์ในรายการไม่สำเร็จ ให้ Claude ช่วยเก็บให้',
    });
  });
});

describe('recordAdded', () => {
  it('notes where new files came from, next to them', async () => {
    const before = json({ 'old.jpg': { from: 'ours', addedAt: '2026-12-01T00:00:00.000Z' } });
    const { api, text } = fakeWorkshop({ 'raw/notes.json': before });
    const source = {
      from: 'stock',
      page: 'https://unsplash.com/photos/x',
      licence: 'Unsplash License',
      shows: '',
    };
    expect(
      await recordAdded(api, T, B, { folder: 'raw', names: ['a.jpg', 'b.mp4'], source }),
    ).toEqual({
      state: { status: 'success', message: 'เพิ่ม 2 ไฟล์แล้ว' },
      revalidate: LIBRARY,
    });
    const notes = JSON.parse(text('raw/notes.json') ?? '') as Record<
      string,
      Record<string, string>
    >;
    expect(Object.keys(notes)).toEqual(['old.jpg', 'a.jpg', 'b.mp4']);
    const { addedAt, ...said } = notes['a.jpg'] ?? {};
    expect(said).toEqual({
      from: 'stock',
      page: 'https://unsplash.com/photos/x',
      licence: 'Unsplash License',
    });
    expect(addedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    await recordAdded(api, T, B, {
      folder: 'music',
      names: ['tune.mp3'],
      source: { from: 'ours', shows: 'เพลงร้าน' },
    });
    expect(JSON.parse(text('music/notes.json') ?? '')).toMatchObject({
      'tune.mp3': { from: 'ours', shows: 'เพลงร้าน' },
    });
  });

  it('refuses a found file without its terms, and strange names', async () => {
    const { api, client } = fakeWorkshop();
    for (const added of [
      { folder: 'raw', names: ['a.jpg'], source: { from: 'stock' } },
      { folder: 'raw', names: ['../a.jpg'], source: { from: 'ours' } },
      { folder: 'raw', names: [], source: { from: 'ours' } },
      { folder: 'pictures', names: ['a.jpg'], source: { from: 'ours' } },
    ]) {
      expect((await recordAdded(api, T, B, added)).state.status).toBe('error');
    }
    expect(client.saveText).not.toHaveBeenCalled();
  });

  it('says the files arrived when only the note failed', async () => {
    const { api, client } = fakeWorkshop();
    client.saveText.mockRejectedValue(new Error('down'));
    const { state } = await recordAdded(api, T, B, {
      folder: 'raw',
      names: ['a.jpg'],
      source: { from: 'ours' },
    });
    expect(state).toEqual({
      status: 'error',
      message: `เพิ่มไฟล์แล้ว แต่บันทึกที่มาไม่สำเร็จ: ${UNREACHABLE}`,
    });
  });
});

describe('switchTemplate', () => {
  it('switches a template off and back on without deleting it', async () => {
    const { api, client, held } = fakeWorkshop({}, ['templates/every-nail.json']);
    expect(await switchTemplate(api, T, B, 'every-nail', SHA, false)).toEqual({
      state: { status: 'success', message: 'ปิดแม่แบบนี้แล้ว Claude จะไม่ใช้อีก' },
      revalidate: TEMPLATES,
    });
    expect(client.move).toHaveBeenLastCalledWith(T, B, {
      from: 'templates/every-nail.json',
      to: 'templates-off/every-nail.json',
      sha256: SHA,
    });
    expect([...held.keys()]).toEqual(['templates-off/every-nail.json']);
    expect((await switchTemplate(api, T, B, 'every-nail', SHA, true)).state).toEqual({
      status: 'success',
      message: 'เอากลับมาใช้แล้ว',
    });
    expect([...held.keys()]).toEqual(['templates/every-nail.json']);
  });

  it('says what stopped it', async () => {
    const { api, client } = fakeWorkshop({}, ['templates/a.json', 'templates-off/a.json']);
    expect((await switchTemplate(api, T, B, 'a', SHA, false)).state).toEqual({
      status: 'error',
      message: 'มีแม่แบบชื่อนี้อยู่ทั้งสองฝั่ง ให้ Claude ช่วยดูว่าจะเก็บอันไหน',
    });
    expect((await switchTemplate(api, T, B, 'gone', SHA, false)).state).toEqual({
      status: 'error',
      message: 'ไม่พบแม่แบบนี้แล้ว',
    });
    for (const raw of [
      [T, B, '../a', SHA, false],
      [T, B, 'a', 'abc', false],
      [T, B, 'a', SHA, 'yes'],
    ]) {
      expect((await switchTemplate(api, ...raw)).state.status).toBe('error');
    }
    expect(client.move).toHaveBeenCalledTimes(2);
  });

  it('names its pages', () => {
    expect([libraryPath(T, B), templatesPath(T, B)]).toEqual([LIBRARY, TEMPLATES]);
  });
});
