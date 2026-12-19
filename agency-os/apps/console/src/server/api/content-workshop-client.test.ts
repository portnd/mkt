import { describe, expect, it } from 'vitest';
import { ApiProblem } from './problem';
import { createApiClient } from './client';

const T = '01938f3e-0000-7000-8000-000000000001';
const B = '01938f3e-0000-7000-8000-000000000002';
const W = `/v1/tenants/${T}/brands/${B}/content/workshop`;
const SHA = 'a'.repeat(64);
const TICKET = `/v1/public/workshop/${'t'.repeat(150)}`;
const ENTRY = { path: 'raw/shop.jpg', byteSize: 3, sha256: SHA };

type Answer = (request: Request) => Response;

function fakeApi(...answers: Answer[]) {
  const calls: { where: string; body: string; headers: Record<string, string> }[] = [];
  const api = createApiClient({
    baseUrl: new URL('http://api.internal:8080/'),
    accessToken: 'token-123',
    fetch: async (request: Request) => {
      const url = new URL(request.url);
      calls.push({
        where: `${request.method} ${url.origin}${url.pathname}${url.search}`,
        body: await request.text(),
        headers: Object.fromEntries(request.headers),
      });
      const answer = answers.shift() ?? (() => Response.json({}));
      return answer(request);
    },
  });
  return { api: api.contentWorkshop, calls };
}

const uploadUrl =
  (path = TICKET) =>
  () =>
    Response.json(
      { uploadUrl: `https://api.example.com${path}`, expiresAt: '2026-12-20T03:15:00.000Z' },
      { status: 201 },
    );
const saved = () => Response.json(ENTRY, { status: 201 });
const problem = (status: number, code: string, reason?: string) => () =>
  Response.json({ status, code, ...(reason !== undefined && { details: { reason } }) }, { status });

describe('content workshop client', () => {
  it('lists the workshop and reads a text file, or none', async () => {
    const listing = { version: 'v1', byteSize: 3, files: [ENTRY] };
    const text = { path: 'pictures/library.json', sha256: SHA, text: '{}' };
    const { api, calls } = fakeApi(
      () => Response.json(listing),
      () => Response.json(text),
      problem(404, 'NOT_FOUND'),
      problem(400, 'VALIDATION_FAILED', 'not_text'),
    );
    expect(await api.describe(T, B)).toEqual(listing);
    expect(await api.readText(T, B, 'pictures/library.json')).toEqual(text);
    expect(await api.readText(T, B, 'raw/notes.json')).toBeNull();
    await expect(api.readText(T, B, 'raw/a.jpg')).rejects.toMatchObject({ reason: 'not_text' });
    expect(calls.map(({ where }) => where)).toEqual([
      `GET http://api.internal:8080${W}`,
      `GET http://api.internal:8080${W}/file?path=pictures%2Flibrary.json`,
      `GET http://api.internal:8080${W}/file?path=raw%2Fnotes.json`,
      `GET http://api.internal:8080${W}/file?path=raw%2Fa.jpg`,
    ]);
  });

  it('sends a new file to its signed address on this API, without the person’s token', async () => {
    const { api, calls } = fakeApi(uploadUrl(), saved);
    const body = new Blob(['abc']).stream();
    expect(await api.upload(T, B, { path: 'raw/shop.jpg', sha256: SHA }, body)).toEqual(ENTRY);
    expect(calls[0]).toMatchObject({
      where: `POST http://api.internal:8080${W}/uploads`,
      body: JSON.stringify({ path: 'raw/shop.jpg', sha256: SHA, replaces: 'new' }),
    });
    expect(calls[1]).toMatchObject({
      where: `PUT http://api.internal:8080${TICKET}`,
      body: 'abc',
      headers: { 'content-type': 'application/octet-stream' },
    });
    expect(calls[1]?.headers['authorization']).toBeUndefined();
  });

  it('saves a text file over the one read, by the SHA-256 of its words', async () => {
    const { api, calls } = fakeApi(uploadUrl(), saved, uploadUrl(), saved);
    await api.saveText(T, B, 'raw/notes.json', 'abc', SHA);
    await api.saveText(T, B, 'raw/notes.json', 'abc', null);
    const sha = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    expect(
      calls.filter((_, index) => index % 2 === 0).map(({ body }): unknown => JSON.parse(body)),
    ).toEqual([
      { path: 'raw/notes.json', sha256: sha, replaces: SHA },
      { path: 'raw/notes.json', sha256: sha, replaces: 'new' },
    ]);
    expect(calls[1]?.body).toBe('abc');
  });

  it('refuses an address that is not the API’s, and passes a refused upload on', async () => {
    const strange = fakeApi(uploadUrl('/somewhere/else'));
    await expect(strange.api.upload(T, B, ENTRY, new Uint8Array([1]))).rejects.toBeInstanceOf(
      ApiProblem,
    );
    expect(strange.calls).toHaveLength(1);
    const taken = fakeApi(problem(409, 'CONFLICT', 'workshop_file_changed'));
    await expect(taken.api.upload(T, B, ENTRY, new Uint8Array([1]))).rejects.toMatchObject({
      status: 409,
      reason: 'workshop_file_changed',
    });
    const full = fakeApi(uploadUrl(), problem(409, 'CONFLICT', 'workshop_full'));
    await expect(full.api.upload(T, B, ENTRY, new Uint8Array([1]))).rejects.toMatchObject({
      reason: 'workshop_full',
    });
    const broken = fakeApi(uploadUrl(), () => new Response('oops', { status: 502 }));
    await expect(broken.api.upload(T, B, ENTRY, new Uint8Array([1]))).rejects.toMatchObject({
      status: 502,
    });
  });

  it('takes a file out and moves one', async () => {
    const moved = { ...ENTRY, path: 'templates-off/a.json' };
    const { api, calls } = fakeApi(
      () => new Response(null, { status: 204 }),
      () => Response.json(moved),
      problem(409, 'CONFLICT', 'workshop_file_changed'),
    );
    await api.remove(T, B, { path: 'raw/shop.jpg', sha256: SHA });
    const move = { from: 'templates/a.json', to: 'templates-off/a.json', sha256: SHA };
    expect(await api.move(T, B, move)).toEqual(moved);
    await expect(api.remove(T, B, { path: 'raw/shop.jpg', sha256: SHA })).rejects.toMatchObject({
      reason: 'workshop_file_changed',
    });
    expect(calls.map(({ where, body }) => [where, body])).toEqual([
      [`DELETE http://api.internal:8080${W}/file?path=raw%2Fshop.jpg&sha256=${SHA}`, ''],
      [`POST http://api.internal:8080${W}/file/move`, JSON.stringify(move)],
      [`DELETE http://api.internal:8080${W}/file?path=raw%2Fshop.jpg&sha256=${SHA}`, ''],
    ]);
  });

  it('opens a picture or clip with the person’s token, a range and what the browser keeps', async () => {
    const { api, calls } = fakeApi(
      () => new Response('234', { status: 206 }),
      () => new Response('x'),
    );
    const part = await api.open(
      T,
      B,
      { path: 'raw/shop.mp4', sha256: SHA },
      { range: 'bytes=2-4', ifNoneMatch: `"${SHA}"` },
    );
    expect([part.status, await part.text()]).toEqual([206, '234']);
    await api.open(T, B, { path: 'raw/shop.mp4' }, {});
    expect(calls[0]).toMatchObject({
      where: `GET http://api.internal:8080${W}/file/bytes?path=raw%2Fshop.mp4&sha256=${SHA}`,
      headers: {
        authorization: 'Bearer token-123',
        range: 'bytes=2-4',
        'if-none-match': `"${SHA}"`,
      },
    });
    expect(calls[1]?.where).toBe(`GET http://api.internal:8080${W}/file/bytes?path=raw%2Fshop.mp4`);
    expect(calls[1]?.headers['range']).toBeUndefined();
  });
});
