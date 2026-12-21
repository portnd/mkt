import type { TenantId } from '@agency-os/kernel';
import { describe, expect, it, vi } from 'vitest';
import {
  createContentInsightsActivities,
  INSIGHTS_TENANT_PAGE,
} from './content-insights-activities.js';

const TENANT = '00000000-0000-7000-8000-000000000001' as TenantId;
const OUTCOME = { read: 3, unread: 1, refused: 0 };

function setup(tenants: TenantId[] = [TENANT], runner = true) {
  const collect = vi.fn(() => Promise.resolve(OUTCOME));
  const withRecentPosts = vi.fn(() => Promise.resolve(tenants));
  const run = createContentInsightsActivities({
    runner: runner ? { collect } : undefined,
    tenants: { withRecentPosts },
  });
  return { collect, withRecentPosts, run };
}

describe('content insights activities', () => {
  it('lists tenants page by page', async () => {
    const { run, withRecentPosts } = setup();
    expect(await run.listInsightsTenants({})).toEqual({ tenantIds: [TENANT] });
    expect(withRecentPosts).toHaveBeenLastCalledWith({ limit: INSIGHTS_TENANT_PAGE });
    await run.listInsightsTenants({ after: TENANT });
    expect(withRecentPosts).toHaveBeenLastCalledWith({
      after: TENANT,
      limit: INSIGHTS_TENANT_PAGE,
    });
    const full = setup(Array.from({ length: INSIGHTS_TENANT_PAGE }, () => TENANT));
    expect(await full.run.listInsightsTenants({})).toMatchObject({ next: TENANT });
  });

  it("reads one tenant's posts", async () => {
    const { run, collect } = setup();
    expect(await run.collectTenantInsights({ tenantId: TENANT })).toEqual(OUTCOME);
    expect(collect).toHaveBeenCalledWith(TENANT);
  });

  it('refuses ids that are not ids', async () => {
    const { run, collect } = setup();
    const failure = { type: 'VALIDATION_FAILED', nonRetryable: true };
    await expect(run.collectTenantInsights({ tenantId: 'x' })).rejects.toMatchObject(failure);
    await expect(run.listInsightsTenants({ after: 'x' })).rejects.toMatchObject(failure);
    expect(collect).not.toHaveBeenCalled();
  });

  it('lists nothing where the worker cannot read, so nothing fails', async () => {
    const { run, withRecentPosts } = setup([TENANT], false);
    expect(await run.listInsightsTenants({})).toEqual({ tenantIds: [] });
    expect(withRecentPosts).not.toHaveBeenCalled();
    expect(await run.collectTenantInsights({ tenantId: TENANT })).toEqual({
      read: 0,
      unread: 0,
      refused: 0,
    });
  });
});
