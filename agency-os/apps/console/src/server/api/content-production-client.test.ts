import { describe, expect, it } from 'vitest';
import { BRAND, ITEM, TENANT } from '../../../test/content-media-fixtures';
import { createApiClient } from './client';

const C = `/v1/tenants/${TENANT}/brands/${BRAND}/content`;

function fakeApi(body: unknown, status = 200) {
  const calls: string[] = [];
  const api = createApiClient({
    baseUrl: new URL('http://api.internal:8080/'),
    accessToken: 'token-123',
    fetch: async (request: Request) => {
      const { pathname } = new URL(request.url);
      calls.push(`${request.method} ${pathname} ${await request.text()}`.trim());
      return Response.json(body, { status });
    },
  });
  return { api: api.contentProduction, calls };
}

describe('content production client', () => {
  it('reads the queue, one order and the ideas', async () => {
    const { api, calls } = fakeApi({ jobs: [{ id: 'j' }], job: null, batch: null });
    expect(await api.queue(TENANT, BRAND)).toEqual([{ id: 'j' }]);
    expect(await api.job(TENANT, BRAND, ITEM)).toBeNull();
    expect(await api.ideas(TENANT, BRAND)).toMatchObject({ batch: null });
    expect(calls).toEqual([
      `GET ${C}/production`,
      `GET ${C}/items/${ITEM}/production`,
      `GET ${C}/ideas`,
    ]);
  });

  it('orders and takes orders back', async () => {
    const { api, calls } = fakeApi({});
    await api.order(TENANT, BRAND, ITEM);
    await api.cancel(TENANT, BRAND, ITEM);
    await api.askForIdeas(TENANT, BRAND);
    await api.cancelIdeas(TENANT, BRAND);
    await api.orderIdeas(TENANT, BRAND, [ITEM]);
    await api.orderIdeas(TENANT, BRAND, [ITEM], 'cutout-poster');
    await api.orderIdeas(TENANT, BRAND, [ITEM], 'cutout-poster', 'new');
    await api.orderIdeas(TENANT, BRAND, [ITEM], undefined, 'template');
    expect(calls).toEqual([
      `PUT ${C}/items/${ITEM}/production {}`,
      `POST ${C}/items/${ITEM}/production/cancel`,
      `PUT ${C}/ideas/research`,
      `POST ${C}/ideas/research/cancel`,
      `POST ${C}/ideas/order {"ideaIds":["${ITEM}"]}`,
      `POST ${C}/ideas/order {"ideaIds":["${ITEM}"],"style":"cutout-poster"}`,
      `POST ${C}/ideas/order {"ideaIds":["${ITEM}"],"style":"cutout-poster","basis":"new"}`,
      `POST ${C}/ideas/order {"ideaIds":["${ITEM}"],"basis":"template"}`,
    ]);
  });

  it('sends what the team told Claude with the order, and nothing when they said nothing (ADR 0073)', async () => {
    const { api, calls } = fakeApi({});
    await api.order(TENANT, BRAND, ITEM, undefined, 'ลองหาจาก Pixabay ด้วย');
    await api.order(TENANT, BRAND, ITEM, { style: 'film-strip', basis: 'new' }, 'ใช้มือผิวอื่นได้');
    await api.order(TENANT, BRAND, ITEM, undefined, undefined);
    expect(calls).toEqual([
      `PUT ${C}/items/${ITEM}/production {"instruction":"ลองหาจาก Pixabay ด้วย"}`,
      `PUT ${C}/items/${ITEM}/production {"style":"film-strip","basis":"new","instruction":"ใช้มือผิวอื่นได้"}`,
      `PUT ${C}/items/${ITEM}/production {}`,
    ]);
  });

  it('orders a piece in a style, and keeps an approved one as a template (ADR 0068)', async () => {
    const { api, calls } = fakeApi({ id: 'job' });
    await api.order(TENANT, BRAND, ITEM, { style: 'film-strip', basis: 'new' });
    const keep = { title: 'ถาม-ตอบราคา', use: 'ลูกค้าถามราคา', group: 'care' } as const;
    expect(await api.keepAsTemplate(TENANT, BRAND, ITEM, keep)).toEqual({ id: 'job' });
    expect(calls).toEqual([
      `PUT ${C}/items/${ITEM}/production {"style":"film-strip","basis":"new"}`,
      `PUT ${C}/items/${ITEM}/production/template ${JSON.stringify(keep)}`,
    ]);
    const refused = fakeApi({ title: 'not approved', code: 'CONFLICT' }, 409);
    await expect(refused.api.keepAsTemplate(TENANT, BRAND, ITEM, keep)).rejects.toThrow();
  });

  it('reads, connects and disconnects the computers that start Claude', async () => {
    const P = `/v1/tenants/${TENANT}/content/production`;
    const presence = { online: false, waitingJobIds: [] };
    const { api, calls } = fakeApi({ ...presence, helpers: [{ id: 'h' }], id: 'h', token: 'k' });
    expect(await api.presence(TENANT)).toMatchObject(presence);
    expect(await api.helpers(TENANT)).toEqual([{ id: 'h' }]);
    expect(await api.connectHelper(TENANT, 'Mac')).toMatchObject({ id: 'h', token: 'k' });
    expect(calls).toEqual([
      `GET ${P}/helper`,
      `GET ${P}/helpers`,
      `POST ${P}/helpers {"name":"Mac"}`,
    ]);
  });

  it('disconnects a computer, and says when it could not', async () => {
    const helper = '00000000-0000-7000-8000-0000000000f7';
    const gone = createApiClient({
      baseUrl: new URL('http://api.internal:8080/'),
      accessToken: 'token-123',
      fetch: (request: Request) =>
        Promise.resolve(
          request.url.endsWith(helper)
            ? new Response(null, { status: 204 })
            : Response.json({ status: 404, code: 'NOT_FOUND' }, { status: 404 }),
        ),
    }).contentProduction;
    await expect(gone.disconnectHelper(TENANT, helper)).resolves.toBeUndefined();
    await expect(gone.disconnectHelper(TENANT, ITEM)).rejects.toMatchObject({ status: 404 });
  });

  it('turns a refusal into a problem with its reason', async () => {
    const { api } = fakeApi(
      { status: 409, code: 'CONFLICT', details: { reason: 'not_queued' } },
      409,
    );
    await expect(api.cancel(TENANT, BRAND, ITEM)).rejects.toMatchObject({ reason: 'not_queued' });
  });
});
