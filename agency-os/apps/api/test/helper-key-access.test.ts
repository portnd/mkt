import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '../src/auth/permissions.js';
import { access, HELPER, HELPER_READS, helperMayCall } from '../src/http/access.js';
import { HELPER_1, HELPER_KEY, productionJobDto } from './content-production-fakes.js';
import { ALICE, BRAND_1, createTestApi, TENANT_A, TENANT_B, type TestApi } from './fakes.js';

/**
 * Claude on a connected computer signs in with the computer's key (ADR 0069): its own workspace,
 * on behalf of whoever connected it, only the reads and writes an order needs.
 */
describe('helperMayCall', () => {
  it('opens a tenant route marked for helpers, whatever the method', () => {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(helperMayCall(access.tenant('content.write', HELPER), method)).toBe(true);
    }
  });

  it('opens only reads of what HELPER_READS lists, and nothing else unmarked', () => {
    for (const permission of PERMISSIONS) {
      const route = access.tenant(permission);
      expect(helperMayCall(route, 'GET')).toBe(HELPER_READS.has(permission));
      expect(helperMayCall(route, 'HEAD')).toBe(HELPER_READS.has(permission));
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        expect(helperMayCall(route, method)).toBe(false);
      }
    }
  });

  it('never reads people: customers, the pipeline, members, budgets, approvals or audits', () => {
    for (const permission of HELPER_READS) {
      expect(permission.endsWith('.read')).toBe(true);
      expect(/^(booking|pipeline|member|budget|approval|audit)\./.test(permission)).toBe(false);
    }
  });

  it('opens no route outside a tenant', () => {
    for (const route of [access.public(), access.authenticated(), access.platform()]) {
      expect(helperMayCall(route, 'GET')).toBe(false);
    }
  });

  it('marks a route for helpers only when asked', () => {
    expect(access.tenant('content.write')).toEqual({ kind: 'tenant', permission: 'content.write' });
    expect(access.tenant('content.write', HELPER)).toEqual({
      kind: 'tenant',
      permission: 'content.write',
      helper: true,
    });
  });
});

describe('a helper key on the API', () => {
  let api: TestApi;
  const TAKE = `/v1/tenants/${TENANT_A}/content/production/take`;
  const ITEMS = `/v1/tenants/${TENANT_A}/brands/${BRAND_1}/content/items`;
  const BOOKINGS = `/v1/tenants/${TENANT_A}/brands/${BRAND_1}/booking/bookings?from=2026-12-06T17:00:00Z&to=2026-12-13T17:00:00Z`;
  const ITEM = `${ITEMS}/00000000-0000-7000-8000-0000000000c1`;

  beforeAll(async () => {
    api = await createTestApi();
  });
  afterAll(async () => {
    await api.app.close();
  });
  beforeEach(() => {
    api.contentProductionHelpersPort.caller = {
      helperId: HELPER_1,
      tenantId: TENANT_A,
      connectedBy: ALICE,
    };
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'agency_owner');
    api.world.roles.set(`${ALICE}:${TENANT_B}`, 'agency_owner');
    api.contentProductionPort.calls.length = 0;
    api.contentProductionPort.job = productionJobDto();
  });
  const send = (
    method: 'GET' | 'POST',
    url: string,
    authorization = `Helper ${HELPER_KEY}`,
    payload?: Record<string, unknown>,
  ) =>
    api.app.inject({
      method,
      url,
      headers: { authorization },
      ...(payload !== undefined && { payload }),
    });

  it('takes an order on behalf of whoever connected the computer', async () => {
    const taken = await send('POST', TAKE, undefined, { kinds: ['make'] });
    expect(taken.statusCode).toBe(200);
    expect(taken.json()).toEqual({ job: productionJobDto() });
    expect(api.contentProductionPort.calls.at(-1)?.args[0]).toEqual({
      tenantId: TENANT_A,
      userId: ALICE,
    });
  });

  it('reads the brand’s work', async () => {
    expect((await send('GET', ITEMS)).statusCode).toBe(200);
  });

  it('refuses a write no order needs, before the service hears of it', async () => {
    const before = api.contentPort.calls.length;
    for (const action of ['archive', 'revise', 'unschedule']) {
      expect((await send('POST', `${ITEM}/${action}`)).statusCode).toBe(403);
    }
    expect(api.contentPort.calls.length).toBe(before);
  });

  it('refuses reads of customers’ personal data', async () => {
    const before = api.bookingPort.calls.length;
    expect((await send('GET', BOOKINGS)).statusCode).toBe(403);
    expect(api.bookingPort.calls.length).toBe(before);
  });

  it('opens nothing outside a tenant', async () => {
    expect((await send('GET', '/v1/me')).statusCode).toBe(403);
  });

  it('stays in its own workspace, even where the person is a member', async () => {
    const other = await send('POST', TAKE.replace(TENANT_A, TENANT_B), undefined, {
      kinds: ['make'],
    });
    expect(other.statusCode).toBe(404);
    expect(api.contentProductionPort.calls).toHaveLength(0);
  });

  it('never goes past the role of whoever connected it', async () => {
    api.world.roles.set(`${ALICE}:${TENANT_A}`, 'client_viewer');
    expect((await send('POST', TAKE, undefined, { kinds: ['make'] })).statusCode).toBe(403);
    api.world.roles.delete(`${ALICE}:${TENANT_A}`);
    expect((await send('POST', TAKE, undefined, { kinds: ['make'] })).statusCode).toBe(404);
    expect(api.contentProductionPort.calls).toHaveLength(0);
  });

  it('refuses an unknown, revoked or malformed key like a bad login', async () => {
    for (const authorization of [
      `Helper ${'x'.repeat(43)}`,
      `Helper ${HELPER_KEY.slice(1)}`,
      `Helper ${HELPER_KEY}=`,
      `helper ${HELPER_KEY}`,
      HELPER_KEY,
    ]) {
      expect((await send('POST', TAKE, authorization, { kinds: ['make'] })).statusCode).toBe(401);
    }
    expect(api.contentProductionPort.calls).toHaveLength(0);
  });
});
