import { describe, expect, it } from 'vitest';
import { B, fakeWorkshop, T } from '../../../test/workshop-fake';
import { ApiProblem } from '../api/problem';
import { loadLibrary, loadTemplates } from './workshop-pages';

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
  it('reads every template, on or off, by name', async () => {
    const { api } = fakeWorkshop({
      'templates/every-nail.json': JSON.stringify({ use: 'art on every nail' }),
      'templates-off/a-old.json': JSON.stringify({ use: 'old' }),
      'posts/1.json': '{}',
    });
    expect((await loadTemplates(api, T, B))?.map(({ name, on, use }) => [name, on, use])).toEqual([
      ['a-old', false, 'old'],
      ['every-nail', true, 'art on every nail'],
    ]);
  });
});
