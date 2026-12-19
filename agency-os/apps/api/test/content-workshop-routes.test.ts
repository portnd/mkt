/** The brands' workshops over HTTP, and their adapter (ADR 0063). */
import { Secret } from '@agency-os/config';
import { createWorkshopTickets, type WorkshopService } from '@agency-os/content';
import { AppError, err, ok, type Result } from '@agency-os/kernel';
import { ManualClock } from '@agency-os/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContentWorkshopAdapter } from '../src/adapters/content-workshop.js';
import { ROLES, roleGrants, type Permission } from '../src/auth/permissions.js';
import type { TenantAccessScope } from '../src/ports.js';
import { SHA } from './content-production-fakes.js';
import { ALICE, BRAND_ID, createTestApi, TENANT_A, TENANT_B, type TestApi } from './fakes.js';

const WORKSHOP = `/v1/tenants/${TENANT_A}/brands/${BRAND_ID}/content/workshop`;
const SCOPE = { tenantId: TENANT_A, userId: ALICE };
const FILE = { path: 'pictures/hand.jpg', sha256: SHA };
const PUBLIC = `/v1/public/workshop/${'t'.repeat(150)}`;
const MOVE = { from: 'templates/a.json', to: 'templates-off/a.json', sha256: SHA };

interface RouteCase {
  readonly name: string;
  readonly method: 'GET' | 'POST' | 'DELETE';
  readonly url: string;
  readonly permission: Permission;
  readonly status: number;
  readonly payload?: Record<string, unknown>;
}
const ROUTES: readonly RouteCase[] = [
  {
    name: 'describe',
    method: 'GET',
    url: WORKSHOP,
    permission: 'content.draft.read',
    status: 200,
  },
  {
    name: 'download',
    method: 'POST',
    url: `${WORKSHOP}/downloads`,
    permission: 'content.write',
    status: 201,
  },
  {
    name: 'upload',
    method: 'POST',
    url: `${WORKSHOP}/uploads`,
    permission: 'content.write',
    status: 201,
    payload: FILE,
  },
  {
    name: 'read',
    method: 'GET',
    url: `${WORKSHOP}/file?path=STANDARD.md`,
    permission: 'content.draft.read',
    status: 200,
  },
  {
    name: 'see',
    method: 'GET',
    url: `${WORKSHOP}/file/bytes?path=raw/shop.mp4`,
    permission: 'content.draft.read',
    status: 200,
  },
  {
    name: 'remove',
    method: 'DELETE',
    url: `${WORKSHOP}/file?path=raw/a.jpg&sha256=${SHA}`,
    permission: 'content.write',
    status: 204,
  },
  {
    name: 'move',
    method: 'POST',
    url: `${WORKSHOP}/file/move`,
    permission: 'content.write',
    status: 200,
    payload: MOVE,
  },
];

describe('content workshop routes', () => {
  let api: TestApi;
  let token: string;
  beforeAll(async () => {
    api = await createTestApi();
    token = await api.tokenFor('idp|alice');
  });
  afterAll(async () => {
    await api.app.close();
  });
  beforeEach(() => {
    api.contentWorkshopPort.calls.length = 0;
    api.contentWorkshopPort.next = undefined;
    api.contentWorkshopPort.valid = true;
    api.contentWorkshopPort.lost = false;
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
  });
  const send = (route: Pick<RouteCase, 'method' | 'url' | 'payload'>, auth = true) =>
    api.app.inject({
      method: route.method,
      url: route.url,
      headers: auth ? { authorization: `Bearer ${token}` } : {},
      ...(route.payload !== undefined && { payload: route.payload }),
    });
  const calls = () => api.contentWorkshopPort.calls;

  it.each(ROUTES.flatMap((route) => ROLES.map((role) => [route.name, role, route] as const)))(
    '%s as %s follows its permission',
    async (_name, role, route) => {
      api.world.roles.set(`${ALICE}:${TENANT_A}`, role);
      const allowed = roleGrants(role, route.permission);
      expect((await send(route)).statusCode).toBe(allowed ? route.status : 403);
      expect(calls().length > 0).toBe(allowed);
    },
  );

  it.each(ROUTES)('$name: strangers reach nothing', async (route) => {
    expect((await send(route, false)).statusCode).toBe(401);
    const other = await send({ ...route, url: route.url.replace(TENANT_A, TENANT_B) });
    expect(other.statusCode).toBe(404);
    expect(calls()).toHaveLength(0);
  });

  it('asks for one file by its place and bytes, and for nothing else', async () => {
    const url = `${WORKSHOP}/uploads`;
    await send({ method: 'POST', url, payload: FILE });
    expect(calls()).toEqual([{ method: 'createUpload', args: [SCOPE, BRAND_ID, FILE] }]);
    calls().length = 0;
    for (const replaces of [SHA, 'new']) {
      await send({ method: 'POST', url, payload: { ...FILE, replaces } });
      expect(calls().at(-1)?.args[2]).toEqual({ ...FILE, replaces });
    }
    calls().length = 0;
    for (const bad of [
      { path: '' },
      { path: 'x'.repeat(101) },
      { sha256: 'abc' },
      { sha256: SHA.toUpperCase() },
      { replaces: 'old' },
      { extra: true },
    ]) {
      const payload = { ...FILE, ...bad };
      expect((await send({ method: 'POST', url, payload })).statusCode).toBe(400);
    }
    expect(calls()).toHaveLength(0);
  });

  it('plays a clip whole or in parts, and lets the browser keep it only by its SHA-256', async () => {
    const see = (query: string, headers: Record<string, string> = {}) =>
      api.app.inject({
        method: 'GET',
        url: `${WORKSHOP}/file/bytes?${query}`,
        headers: { authorization: `Bearer ${token}`, ...headers },
      });
    const whole = await see('path=raw/shop.mp4');
    expect(whole.statusCode).toBe(200);
    expect(whole.body).toBe('0123456789');
    expect(whole.headers).toMatchObject({
      'content-type': 'video/mp4',
      'content-length': '10',
      'accept-ranges': 'bytes',
      etag: `"${SHA}"`,
      'cache-control': 'private, no-cache',
    });
    expect(calls().at(-1)).toEqual({ method: 'media', args: [SCOPE, BRAND_ID, 'raw/shop.mp4'] });
    const kept = await see(`path=raw/shop.mp4&sha256=${SHA}`, { range: 'bytes=2-4' });
    expect(kept.statusCode).toBe(206);
    expect(kept.body).toBe('234');
    expect(kept.headers).toMatchObject({
      'content-range': 'bytes 2-4/10',
      'content-length': '3',
      'cache-control': 'private, max-age=86400, immutable',
    });
    expect((await see('path=raw/shop.mp4', { range: 'bytes=20-' })).statusCode).toBe(416);
    const same = await see('path=raw/shop.mp4', { 'if-none-match': `"${SHA}"` });
    expect(same.statusCode).toBe(304);
    expect(same.body).toBe('');
    const stale = await see(`path=raw/shop.mp4&sha256=${'b'.repeat(64)}`);
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ details: { reason: 'workshop_file_changed' } });
    expect(stale.headers['cache-control']).not.toContain('immutable');
    api.contentWorkshopPort.lost = true;
    const lost = await see(`path=raw/shop.mp4&sha256=${SHA}`);
    expect(lost.statusCode).toBe(500);
    expect(lost.headers['cache-control']).not.toContain('immutable');
    calls().length = 0;
    for (const bad of ['path=', `path=a.jpg&sha256=abc`, '']) {
      expect((await see(bad)).statusCode).toBe(400);
    }
    expect(calls()).toHaveLength(0);
  });

  it('takes out and moves only the file named, as it was seen', async () => {
    const remove = (query: string) => send({ method: 'DELETE', url: `${WORKSHOP}/file?${query}` });
    expect((await remove(`path=raw/a.jpg&sha256=${SHA}`)).body).toBe('');
    expect(calls()).toEqual([
      { method: 'remove', args: [SCOPE, BRAND_ID, { path: 'raw/a.jpg', sha256: SHA }] },
    ]);
    const move = (payload: Record<string, unknown>) =>
      send({ method: 'POST', url: `${WORKSHOP}/file/move`, payload });
    const moved = await move(MOVE);
    expect(moved.json()).toEqual({ path: 'templates-off/a.json', byteSize: 3, sha256: SHA });
    expect(calls().at(-1)).toEqual({ method: 'move', args: [SCOPE, BRAND_ID, MOVE] });
    calls().length = 0;
    for (const query of ['path=raw/a.jpg', `sha256=${SHA}`, `path=a.jpg&sha256=${SHA}&x=1`]) {
      expect((await remove(query)).statusCode).toBe(400);
    }
    for (const bad of [{ from: '' }, { sha256: 'abc' }, { to: undefined }, { extra: 1 }]) {
      expect((await move({ ...MOVE, ...bad })).statusCode).toBe(400);
    }
    expect(calls()).toHaveLength(0);
    api.contentWorkshopPort.next = err(
      new AppError('CONFLICT', 'Taken', { details: { reason: 'workshop_file_exists' } }),
    );
    const taken = await move(MOVE);
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toMatchObject({ details: { reason: 'workshop_file_exists' } });
  });

  it('gives the folder out at its address, without a sign-in, and to no cache', async () => {
    const answer = await send({ method: 'GET', url: PUBLIC }, false);
    expect(answer.statusCode).toBe(200);
    expect(answer.headers).toMatchObject({
      'content-type': 'application/zip',
      'content-length': '3',
      'cache-control': 'private, no-store',
    });
    expect(answer.body).toBe('zip');
  });

  it('leaves out of the folder what the worker already keeps, and takes nothing else', async () => {
    const have = [SHA, 'b'.repeat(64)];
    const post = (payload: unknown) =>
      api.app.inject({ method: 'POST', url: PUBLIC, payload: payload as Record<string, unknown> });
    const answer = await post({ have });
    expect(answer.statusCode).toBe(200);
    expect(answer.headers).toMatchObject({
      'content-type': 'application/zip',
      'cache-control': 'private, no-store',
    });
    expect(answer.body).toBe('zip');
    expect(api.contentWorkshopPort.calls.at(-1)).toEqual({
      method: 'open',
      args: ['t'.repeat(150), have],
    });
    const before = api.contentWorkshopPort.calls.length;
    for (const wrong of [{ have: ['x'] }, { have: [SHA], also: 1 }, {}]) {
      expect((await post(wrong)).statusCode).toBe(400);
    }
    expect((await post({ have: Array.from({ length: 2001 }, () => SHA) })).statusCode).toBe(400);
    expect(api.contentWorkshopPort.calls).toHaveLength(before);
    api.contentWorkshopPort.valid = false;
    expect((await post({ have })).statusCode).toBe(404);
  });

  it('takes a file at its address, and only as raw bytes', async () => {
    const put = (type: string) =>
      api.app.inject({
        method: 'PUT',
        url: PUBLIC,
        headers: { 'content-type': type },
        payload: 'abc',
      });
    expect((await put('application/json')).statusCode).toBe(415);
    const saved = await put('application/octet-stream');
    expect(saved.statusCode).toBe(201);
    expect(saved.json()).toEqual({ path: 'STANDARD.md', byteSize: 3, sha256: SHA });
    expect(api.contentWorkshopPort.received).toBe('abc');
    api.contentWorkshopPort.next = err(
      new AppError('CONFLICT', 'Full', { details: { reason: 'workshop_full' } }),
    );
    expect((await put('application/octet-stream')).json()).toMatchObject({
      details: { reason: 'workshop_full' },
    });
  });

  it('answers a forged or expired address like one that never was', async () => {
    api.contentWorkshopPort.valid = false;
    const put = { headers: { 'content-type': 'application/octet-stream' }, payload: 'abc' };
    for (const request of [{ method: 'GET' }, { method: 'PUT', ...put }] as const) {
      expect((await api.app.inject({ ...request, url: PUBLIC })).statusCode).toBe(404);
    }
    const short = await api.app.inject({ method: 'GET', url: '/v1/public/workshop/x' });
    expect(short.statusCode).toBe(400);
  });
});

describe('createContentWorkshopAdapter', () => {
  const scope = SCOPE as unknown as TenantAccessScope;
  const actor = { type: 'user', id: ALICE };
  const ref = { tenantId: TENANT_A, brandId: BRAND_ID };
  const described = { version: 'v1', byteSize: 9, files: [{ ...FILE, byteSize: 3 }] };
  const service = {
    describe: vi.fn(() => Promise.resolve(ok(described))),
    save: vi.fn(() => Promise.resolve(ok({ ...FILE, byteSize: 3, id: 'hidden' }))),
    checkReplaces: vi.fn((): Promise<Result<void, AppError>> => Promise.resolve(ok(undefined))),
    read: vi.fn(() => Promise.resolve(ok({ path: 'STANDARD.md', sha256: SHA, text: '#' }))),
    media: vi.fn(() => Promise.resolve(ok({ path: 'raw/a.mp4', sha256: SHA, byteSize: 3 }))),
    remove: vi.fn(() => Promise.resolve(ok(undefined))),
    move: vi.fn(() =>
      Promise.resolve(ok({ ...FILE, path: 'templates-off/a.json', byteSize: 3, id: 'hidden' })),
    ),
    open: vi.fn(() => Promise.resolve(ok({ version: 'v1', byteSize: 3, body: [] }))),
  };
  const clock = new ManualClock('2026-12-18T03:00:00.000Z');
  const port = createContentWorkshopAdapter({
    service: service as unknown as WorkshopService,
    tickets: createWorkshopTickets({
      key: new Secret(Buffer.alloc(32, 1).toString('base64')),
      clock,
    }),
    publicUrl: new URL('https://api.example.com'),
  });
  const ticketOf = (url: string) => new URL(url).pathname.split('/').at(-1) ?? '';

  it('hands out an address that opens the folder as the person who asked', async () => {
    expect(await port.describe(scope, BRAND_ID)).toEqual(ok(described));
    const made = await port.createDownload(scope, BRAND_ID);
    if (!made.ok) throw made.error;
    const { downloadUrl, ...rest } = made.value;
    expect(rest).toEqual({
      expiresAt: '2026-12-18T03:15:00.000Z',
      version: 'v1',
      byteSize: 9,
      files: 1,
    });
    expect(downloadUrl).toMatch(/^https:\/\/api\.example\.com\/v1\/public\/workshop\//);
    expect(await port.open(ticketOf(downloadUrl))).toMatchObject({ ok: true });
    expect(service.open).toHaveBeenCalledWith({ ...ref, actor });
    await port.open(ticketOf(downloadUrl), [SHA]);
    expect(service.open).toHaveBeenLastCalledWith({ ...ref, actor, have: new Set([SHA]) });
    expect(await port.open('x')).toBeUndefined();
  });

  it('hands out an address that takes one file for one place', async () => {
    const made = await port.createUpload(scope, BRAND_ID, FILE);
    if (!made.ok) throw made.error;
    const ticket = ticketOf(made.value.uploadUrl);
    const body = {} as AsyncIterable<Uint8Array>;
    expect(await port.acceptUpload(ticket, body)).toEqual(ok({ ...FILE, byteSize: 3 }));
    expect(service.save).toHaveBeenCalledWith({
      ...ref,
      actor,
      path: FILE.path,
      body,
      expectedSha256: SHA,
    });
    expect(await port.open(ticket)).toBeUndefined();
    expect(await port.acceptUpload('x', body)).toBeUndefined();
    // The file it replaces is checked when the address is made, and again when the bytes come.
    const newer = await port.createUpload(scope, BRAND_ID, { ...FILE, replaces: 'new' });
    if (!newer.ok) throw newer.error;
    expect(service.checkReplaces).toHaveBeenLastCalledWith({
      ...ref,
      path: FILE.path,
      replaces: null,
    });
    await port.acceptUpload(ticketOf(newer.value.uploadUrl), body);
    expect(service.save).toHaveBeenLastCalledWith(expect.objectContaining({ replaces: null }));
    service.checkReplaces.mockResolvedValueOnce(
      err(new AppError('CONFLICT', 'changed', { details: { reason: 'workshop_file_changed' } })),
    );
    expect(await port.createUpload(scope, BRAND_ID, { ...FILE, replaces: SHA })).toMatchObject({
      ok: false,
      error: { details: { reason: 'workshop_file_changed' } },
    });
    expect(await port.readText(scope, BRAND_ID, 'STANDARD.md')).toEqual(
      ok({ path: 'STANDARD.md', sha256: SHA, text: '#' }),
    );
    expect(
      await port.createUpload(scope, BRAND_ID, { ...FILE, path: 'engine/a.md' }),
    ).toMatchObject({ ok: false, error: { details: { reason: 'path_reserved' } } });
  });

  it('shows, takes out and moves files as the person who asked', async () => {
    expect(await port.media(scope, BRAND_ID, 'raw/a.mp4')).toMatchObject({ ok: true });
    expect(service.media).toHaveBeenCalledWith({ ...ref, path: 'raw/a.mp4' });
    expect(await port.remove(scope, BRAND_ID, FILE)).toEqual(ok(undefined));
    expect(service.remove).toHaveBeenCalledWith({ ...ref, actor, ...FILE });
    const move = { from: 'templates/a.json', to: 'templates-off/a.json', sha256: SHA };
    expect(await port.move(scope, BRAND_ID, move)).toEqual(
      ok({ path: 'templates-off/a.json', byteSize: 3, sha256: SHA }),
    );
    expect(service.move).toHaveBeenCalledWith({ ...ref, actor, ...move });
  });

  it('is closed where there is nowhere to keep files', async () => {
    const none = createContentWorkshopAdapter(undefined);
    const closed = { ok: false, error: { code: 'CONFIG_INVALID' } };
    expect(await none.describe(scope, BRAND_ID)).toMatchObject(closed);
    expect(await none.createDownload(scope, BRAND_ID)).toMatchObject(closed);
    expect(await none.createUpload(scope, BRAND_ID, FILE)).toMatchObject(closed);
    expect(await none.readText(scope, BRAND_ID, 'STANDARD.md')).toMatchObject(closed);
    expect(await none.media(scope, BRAND_ID, 'raw/a.mp4')).toMatchObject(closed);
    expect(await none.remove(scope, BRAND_ID, FILE)).toMatchObject(closed);
    expect(
      await none.move(scope, BRAND_ID, { from: 'a.json', to: 'b.json', sha256: SHA }),
    ).toMatchObject(closed);
    expect(await none.open('x')).toBeUndefined();
    expect(await none.acceptUpload('x', {} as AsyncIterable<Uint8Array>)).toBeUndefined();
  });
});
