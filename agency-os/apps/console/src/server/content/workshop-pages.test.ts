import { describe, expect, it } from 'vitest';
import { B, fakeWorkshop, T } from '../../../test/workshop-fake';
import { ApiProblem } from '../api/problem';
import { loadLibrary, loadTemplate, loadTemplates, loadTemplateSources } from './workshop-pages';

describe('loadLibrary', () => {
  it('reads the pictures, raw material and songs with what is said about them', async () => {
    const { api, client } = fakeWorkshop(
      {
        'pictures/library.json': JSON.stringify({ mod: { kind: 'stock', licence: 'Unsplash' } }),
        'raw/notes.json': JSON.stringify({ 'shop.mp4': { from: 'ours', addedAt: 'today' } }),
        'music/songs.json': JSON.stringify({ '371': { title: 'A Special Feeling' } }),
      },
      ['pictures/mod.jpg', 'pictures/mod-cut.png', 'raw/shop.mp4', 'music/371.mp3'],
    );
    const data = await loadLibrary(api, T, B);
    expect(data?.pictures.map(({ id, source, entry }) => [id, source, entry?.licence])).toEqual([
      ['mod', 'stock', 'Unsplash'],
    ]);
    expect(data?.raw.map(({ name, note }) => [name, note?.from])).toEqual([['shop.mp4', 'ours']]);
    expect(data?.songs.map(({ title }) => title)).toEqual(['A Special Feeling']);
    expect(data?.paths).toContain('raw/shop.mp4');
    // music/notes.json is not there, so it is not asked for.
    expect(client.readText).toHaveBeenCalledTimes(3);
  });

  it('is empty where the workspace keeps no workshops, and fails otherwise', async () => {
    const { api, client } = fakeWorkshop();
    client.describe.mockRejectedValueOnce(new ApiProblem(500, 'CONFIG_INVALID', undefined));
    expect(await loadLibrary(api, T, B)).toBeNull();
    client.describe.mockRejectedValueOnce(new ApiProblem(500, 'CONFIG_INVALID', undefined));
    expect(await loadTemplates(api, T, B)).toBeNull();
    client.describe.mockRejectedValueOnce(new ApiProblem(403, 'FORBIDDEN', undefined));
    await expect(loadLibrary(api, T, B)).rejects.toBeInstanceOf(ApiProblem);
  });
});

describe('loadTemplates', () => {
  it('reads every template, on or off, by name, with its first picture and the pieces made from it', async () => {
    const { api } = fakeWorkshop(
      {
        'templates/every-nail.json': JSON.stringify({
          use: 'art on every nail',
          cut: [{ scene: 'page', pic: 'hand' }],
        }),
        'templates-off/a-old.json': JSON.stringify({ use: 'old' }),
        'posts/1.json': JSON.stringify({ template: 'every-nail' }),
        'posts/2.json': JSON.stringify({ template: 'every-nail' }),
        'posts/3.json': '{}',
      },
      ['pictures/hand.jpg'],
    );
    const data = await loadTemplates(api, T, B);
    expect(data?.cards.map(({ name, on, use }) => [name, on, use])).toEqual([
      ['a-old', false, 'old'],
      ['every-nail', true, 'art on every nail'],
    ]);
    expect(data?.covers.get('every-nail')?.path).toBe('pictures/hand.jpg');
    expect(data?.covers.has('a-old')).toBe(false);
    expect(data?.made.get('every-nail')).toEqual(['1', '2']);
  });

  it('reads the made pieces six at a time', async () => {
    const texts = Object.fromEntries(
      Array.from({ length: 13 }, (_, i) => [`posts/${String(i)}.json`, '{}']),
    );
    const { api, client } = fakeWorkshop(texts);
    let open = 0;
    let most = 0;
    const read = client.readText.getMockImplementation();
    client.readText.mockImplementation(async (...args) => {
      open += 1;
      most = Math.max(most, open);
      await Promise.resolve();
      open -= 1;
      return read?.(...args) ?? null;
    });
    await loadTemplates(api, T, B);
    expect(client.readText).toHaveBeenCalledTimes(13);
    expect(most).toBeLessThanOrEqual(6);
  });
});

describe('loadTemplate', () => {
  const texts = {
    'templates-off/rest-day.json': JSON.stringify({
      title: 'วันพักมือ',
      cut: [{ scene: 'page', pic: 'spa' }, { scene: 'close', pic: 'gone' }, { scene: 'sign' }],
    }),
    'posts/9.json': JSON.stringify({ template: 'rest-day' }),
  };

  it('finds a template switched off, with the pictures it has and the pieces made from it', async () => {
    const { api } = fakeWorkshop(texts, ['pictures/spa-cut.png']);
    const data = await loadTemplate(api, T, B, 'rest-day');
    expect(data.status).toBe('found');
    if (data.status !== 'found') return;
    expect(data.card).toMatchObject({ name: 'rest-day', title: 'วันพักมือ', on: false });
    expect([...data.pictures].map(([id, file]) => [id, file.path])).toEqual([
      ['spa', 'pictures/spa-cut.png'],
    ]);
    expect(data.made).toEqual(['9']);
  });

  it('is missing for a name it does not hold or one outside the path rules, without asking', async () => {
    const { api, client } = fakeWorkshop(texts);
    expect(await loadTemplate(api, T, B, 'every-nail')).toEqual({ status: 'missing' });
    expect(await loadTemplate(api, T, B, '../rest-day')).toEqual({ status: 'missing' });
    expect(client.describe).toHaveBeenCalledTimes(1);
  });

  it('says when the workspace keeps no workshops', async () => {
    const { api, client } = fakeWorkshop();
    client.describe.mockRejectedValueOnce(new ApiProblem(500, 'CONFIG_INVALID', undefined));
    expect(await loadTemplate(api, T, B, 'rest-day')).toEqual({ status: 'no-workshop' });
  });
});

describe('loadTemplateSources', () => {
  const P1 = '01938f3e-0000-7000-8000-0000000000a1';
  it('reads the templates and which pieces have a sheet, without reading any sheet', async () => {
    const { api, client } = fakeWorkshop({
      'templates/every-nail.json': JSON.stringify({ piece: P1 }),
      'templates-off/rest-day.json': JSON.stringify({ approved: 'founder (piece 01a28d93-7465)' }),
      [`posts/${P1}.json`]: '{}',
      'posts/p2.json': '{}',
      'posts/notes.txt': 'x',
    });
    const data = await loadTemplateSources(api, T, B);
    expect(data?.cards.map(({ name, piece, pieceHint }) => [name, piece ?? pieceHint])).toEqual(
      expect.arrayContaining([
        ['every-nail', P1],
        ['rest-day', '01a28d93-7465'],
      ]),
    );
    expect([...(data?.sheets ?? [])]).toEqual([P1, 'p2']);
    expect(client.readText).toHaveBeenCalledTimes(2);
  });

  it('is null when the workspace keeps no workshops', async () => {
    const { api, client } = fakeWorkshop();
    client.describe.mockRejectedValueOnce(new ApiProblem(500, 'CONFIG_INVALID', undefined));
    expect(await loadTemplateSources(api, T, B)).toBeNull();
  });
});
