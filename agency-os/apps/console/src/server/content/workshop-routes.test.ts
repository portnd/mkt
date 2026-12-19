import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../api/client';
import type { ContentWorkshopClient } from '../api/content-workshop-client';
import { ApiProblem } from '../api/problem';
import { receiveWorkshopFile, serveWorkshopFile } from './workshop-routes';

const T = '01938f3e-0000-7000-8000-000000000001';
const B = '01938f3e-0000-7000-8000-000000000002';
const SHA = 'a'.repeat(64);
const APP = 'https://app.example.test';
const ids = { tenantId: T, brandId: B };
const apiWith = (contentWorkshop: Partial<ContentWorkshopClient>) =>
  ({ contentWorkshop }) as unknown as ApiClient;
const at = (query: string) => new URL(`${APP}/content-media/${T}/${B}/workshop?${query}`);

describe('serveWorkshopFile', () => {
  const serving = (response: Response) => {
    const open = vi.fn<ContentWorkshopClient['open']>().mockResolvedValue(response);
    return { open, api: apiWith({ open }) };
  };

  it('passes a range through, kept by the browser only as the API says', async () => {
    const { open, api } = serving(
      new Response('234', {
        status: 206,
        headers: {
          'content-type': 'video/mp4',
          'content-length': '3',
          'content-range': 'bytes 2-4/10',
          'accept-ranges': 'bytes',
          etag: `"${SHA}"`,
          'cache-control': 'private, max-age=86400, immutable',
          'set-cookie': 'a=b',
        },
      }),
    );
    const headers = new Headers({ range: 'bytes=2-4', 'if-none-match': '"x"' });
    const response = await serveWorkshopFile(api, ids, at(`path=raw/shop.mp4&v=${SHA}`), headers);
    expect(open).toHaveBeenCalledWith(
      T,
      B,
      { path: 'raw/shop.mp4', sha256: SHA },
      { range: 'bytes=2-4', ifNoneMatch: '"x"' },
    );
    expect([response.status, await response.text()]).toEqual([206, '234']);
    expect(Object.fromEntries(response.headers)).toEqual({
      'accept-ranges': 'bytes',
      'cache-control': 'private, max-age=86400, immutable',
      'content-length': '3',
      'content-range': 'bytes 2-4/10',
      'content-security-policy': "default-src 'none'; sandbox",
      'content-type': 'video/mp4',
      etag: `"${SHA}"`,
      'x-content-type-options': 'nosniff',
    });
  });

  it('answers what the browser already keeps without a body', async () => {
    const { api } = serving(new Response(null, { status: 304, headers: { etag: `"${SHA}"` } }));
    const response = await serveWorkshopFile(api, ids, at('path=pictures/mod.jpg'), new Headers());
    expect(response.status).toBe(304);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('opens nothing for a stranger, a strange path or a refused one', async () => {
    const { open, api } = serving(new Response('x'));
    expect(
      (await serveWorkshopFile(undefined, ids, at('path=raw/a.jpg'), new Headers())).status,
    ).toBe(401);
    for (const [where, query] of [
      [ids, 'path=STANDARD.md'],
      [ids, 'path=../a.jpg'],
      [ids, 'path=engine/a.png'],
      [ids, `path=raw/a.jpg&v=nope`],
      [ids, ''],
      [{ tenantId: 'x', brandId: B }, 'path=raw/a.jpg'],
    ] as const) {
      expect((await serveWorkshopFile(api, where, at(query), new Headers())).status).toBe(404);
    }
    expect(open).not.toHaveBeenCalled();
    for (const [status, passed] of [
      [403, 403],
      [404, 404],
      [409, 409],
      [500, 502],
    ] as const) {
      const refused = serving(new Response('no', { status }));
      const response = await serveWorkshopFile(
        refused.api,
        ids,
        at('path=raw/a.jpg'),
        new Headers(),
      );
      expect(response.status).toBe(passed);
    }
  });
});

describe('receiveWorkshopFile', () => {
  const post = (query: string, init: { origin?: string; length?: string; body?: string } = {}) =>
    new Request(`${APP}/content-media/${T}/${B}/workshop?${query}`, {
      method: 'POST',
      headers: {
        origin: init.origin ?? APP,
        'content-type': 'application/octet-stream',
        ...(init.length !== undefined && { 'content-length': init.length }),
      },
      body: init.body ?? 'abc',
    });
  const receiving = (answer: () => Promise<unknown>) => {
    const upload = vi
      .fn<ContentWorkshopClient['upload']>()
      .mockImplementation(answer as ContentWorkshopClient['upload']);
    return { upload, api: apiWith({ upload }) };
  };
  const entry = { path: 'raw/shop.jpg', byteSize: 3, sha256: SHA };

  it('streams a file from our own page into raw/ or music/', async () => {
    const { upload, api } = receiving(() => Promise.resolve(entry));
    const response = await receiveWorkshopFile(
      api,
      ids,
      post(`path=raw/shop.jpg&sha256=${SHA}`),
      APP,
    );
    expect([response.status, await response.json()]).toEqual([201, entry]);
    expect(upload).toHaveBeenCalledWith(
      T,
      B,
      { path: 'raw/shop.jpg', sha256: SHA },
      expect.anything(),
    );
    const song = await receiveWorkshopFile(api, ids, post(`path=music/a.mp3&sha256=${SHA}`), APP);
    expect(song.status).toBe(201);
  });

  it('refuses another origin, a stranger, a place the page would not choose, and a big file', async () => {
    const { upload, api } = receiving(() => Promise.resolve(entry));
    const answer = async (request: Request) => {
      const response = await receiveWorkshopFile(api, ids, request, APP);
      return [response.status, ((await response.json()) as { message: string }).message];
    };
    expect(
      await answer(post(`path=raw/a.jpg&sha256=${SHA}`, { origin: 'https://evil.test' })),
    ).toEqual([403, 'คำขอไม่ได้มาจากหน้านี้']);
    const stranger = await receiveWorkshopFile(
      undefined,
      ids,
      post(`path=raw/a.jpg&sha256=${SHA}`),
      APP,
    );
    expect(stranger.status).toBe(401);
    for (const query of [
      `path=music/a.jpg&sha256=${SHA}`,
      `path=pictures/a.jpg&sha256=${SHA}`,
      `path=raw/a b.jpg&sha256=${SHA}`,
      `path=raw/a.json&sha256=${SHA}`,
      'path=raw/a.jpg&sha256=abc',
      `sha256=${SHA}`,
    ]) {
      expect((await answer(post(query)))[0]).toBe(400);
    }
    expect(
      await answer(post(`path=raw/a.jpg&sha256=${SHA}`, { length: String(51 * 1024 * 1024) })),
    ).toEqual([413, 'ไฟล์ใหญ่เกิน 50 MB']);
    expect(upload).not.toHaveBeenCalled();
  });

  it('says in Thai why the API refused', async () => {
    const said = async (error: Error) => {
      const { api } = receiving(() => Promise.reject(error));
      const response = await receiveWorkshopFile(
        api,
        ids,
        post(`path=raw/a.jpg&sha256=${SHA}`),
        APP,
      );
      return [response.status, ((await response.json()) as { message: string }).message];
    };
    expect(await said(new ApiProblem(409, 'CONFLICT', undefined, 'workshop_file_changed'))).toEqual(
      [409, 'มีไฟล์ชื่อนี้อยู่แล้ว เปลี่ยนชื่อไฟล์แล้วลองใหม่'],
    );
    expect((await said(new ApiProblem(409, 'CONFLICT', undefined, 'workshop_full')))[1]).toContain(
      'เต็มแล้ว',
    );
    expect((await said(new ApiProblem(400, 'VALIDATION_FAILED', undefined)))[1]).toContain('50 MB');
    expect(await said(new ApiProblem(403, 'FORBIDDEN', undefined))).toEqual([
      403,
      'คุณไม่มีสิทธิ์ทำรายการนี้',
    ]);
    expect((await said(new ApiProblem(503, 'DEPENDENCY_UNAVAILABLE', undefined)))[0]).toBe(502);
    expect(await said(new TypeError('fetch failed'))).toEqual([
      502,
      'ส่งไฟล์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง',
    ]);
  });
});
