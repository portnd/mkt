import { describe, expect, it } from 'vitest';
import { BRAND, ITEM, TENANT } from '../../../test/content-media-fixtures';
import { account, channelResults } from '../../../test/content-publishing-fixtures';
import { createApiClient } from './client';

const C = `/v1/tenants/${TENANT}/brands/${BRAND}/content`;

function fakeApi(body: unknown, status = 200) {
  const calls: string[] = [];
  const api = createApiClient({
    baseUrl: new URL('http://api.internal:8080/'),
    accessToken: 'token-123',
    fetch: async (request: Request) => {
      const { pathname, search } = new URL(request.url);
      calls.push(`${request.method} ${pathname}${search} ${await request.text()}`.trim());
      return Response.json(body, { status });
    },
  });
  return { api: api.contentPublishing, calls };
}

describe('content publishing client', () => {
  it('reads the channels and an item', async () => {
    const { api, calls } = fakeApi({ accounts: [account()], problems: [] });
    expect((await api.channels(TENANT, BRAND)).accounts).toEqual([account()]);
    await api.item(TENANT, BRAND, ITEM);
    expect(calls).toEqual([`GET ${C}/channels`, `GET ${C}/items/${ITEM}/publishing`]);
  });

  it('reads what the accounts did', async () => {
    const { api, calls } = fakeApi(channelResults());
    expect(await api.results(TENANT, BRAND, undefined)).toEqual(channelResults());
    await api.results(TENANT, BRAND, '2026-12-21');
    const path = `GET /v1/tenants/${TENANT}/brands/${BRAND}/reports/channels`;
    expect(calls).toEqual([path, `${path}?weekStart=2026-12-21`]);
  });

  it('connects with and without a chosen Page, switches and settles', async () => {
    const { api, calls } = fakeApi({ outcome: 'connected', accounts: [] });
    await api.connect(TENANT, BRAND, 'secret-token', undefined);
    await api.connect(TENANT, BRAND, 'secret-token', '100');
    await api.setAutoPost(TENANT, BRAND, 'instagram', true);
    await api.markNotPosted(TENANT, BRAND, ITEM);
    expect(calls).toEqual([
      `POST ${C}/channels {"token":"secret-token"}`,
      `POST ${C}/channels {"token":"secret-token","pageId":"100"}`,
      `PATCH ${C}/channels/instagram {"autoPost":true}`,
      `POST ${C}/items/${ITEM}/publishing/not-posted`,
    ]);
  });

  it('turns a refusal into a problem with its reason', async () => {
    const { api } = fakeApi(
      { status: 409, code: 'CONFLICT', details: { reason: 'token_refused' } },
      409,
    );
    await expect(api.channels(TENANT, BRAND)).rejects.toMatchObject({ reason: 'token_refused' });
  });
});
