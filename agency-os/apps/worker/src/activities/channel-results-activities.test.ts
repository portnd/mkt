import type { TenantId } from '@agency-os/kernel';
import { describe, expect, it, vi } from 'vitest';
import {
  createChannelResultsActivities,
  CHANNEL_TENANT_PAGE,
} from './channel-results-activities.js';

const TENANT = '00000000-0000-7000-8000-000000000001' as TenantId;
const OUTCOME = { accounts: 2, stopped: 1, weeks: 3, posts: 9 };

function setup(tenants: TenantId[] = [TENANT], runner = true) {
  const collect = vi.fn(() => Promise.resolve(OUTCOME));
  const withAccounts = vi.fn(() => Promise.resolve(tenants));
  const run = createChannelResultsActivities({
    runner: runner ? { collect } : undefined,
    tenants: { withAccounts },
  });
  return { collect, withAccounts, run };
}

describe('channel results activities', () => {
  it('lists tenants page by page', async () => {
    const { run, withAccounts } = setup();
    expect(await run.listChannelTenants({})).toEqual({ tenantIds: [TENANT] });
    expect(withAccounts).toHaveBeenLastCalledWith({ limit: CHANNEL_TENANT_PAGE });
    await run.listChannelTenants({ after: TENANT });
    expect(withAccounts).toHaveBeenLastCalledWith({
      after: TENANT,
      limit: CHANNEL_TENANT_PAGE,
    });
    const full = setup(Array.from({ length: CHANNEL_TENANT_PAGE }, () => TENANT));
    expect(await full.run.listChannelTenants({})).toMatchObject({ next: TENANT });
  });

  it("reads one tenant's accounts", async () => {
    const { run, collect } = setup();
    expect(await run.collectTenantChannels({ tenantId: TENANT })).toEqual(OUTCOME);
    expect(collect).toHaveBeenCalledWith(TENANT);
  });

  it('refuses ids that are not ids', async () => {
    const { run, collect } = setup();
    const failure = { type: 'VALIDATION_FAILED', nonRetryable: true };
    await expect(run.collectTenantChannels({ tenantId: 'x' })).rejects.toMatchObject(failure);
    await expect(run.listChannelTenants({ after: 'x' })).rejects.toMatchObject(failure);
    expect(collect).not.toHaveBeenCalled();
  });

  it('lists nothing where the worker cannot read, so nothing fails', async () => {
    const { run, withAccounts } = setup([TENANT], false);
    expect(await run.listChannelTenants({})).toEqual({ tenantIds: [] });
    expect(withAccounts).not.toHaveBeenCalled();
    expect(await run.collectTenantChannels({ tenantId: TENANT })).toEqual({
      accounts: 0,
      stopped: 0,
      weeks: 0,
      posts: 0,
    });
  });
});
