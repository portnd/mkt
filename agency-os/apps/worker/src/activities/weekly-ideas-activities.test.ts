import type { TenantId } from '@agency-os/kernel';
import { describe, expect, it, vi } from 'vitest';
import {
  createWeeklyIdeasActivities,
  WEEKLY_IDEAS_TENANT_PAGE,
} from './weekly-ideas-activities.js';

const TENANT = '00000000-0000-7000-8000-000000000001' as TenantId;
const OUTCOME = { enabled: 2, ordered: 1, skipped: 1, failed: 0 };

function setup(tenants: TenantId[] = [TENANT]) {
  const order = vi.fn(() => Promise.resolve(OUTCOME));
  const withWeeklyIdeas = vi.fn(() => Promise.resolve(tenants));
  const run = createWeeklyIdeasActivities({ runner: { order }, tenants: { withWeeklyIdeas } });
  return { order, withWeeklyIdeas, run };
}

describe('weekly ideas activities', () => {
  it('lists tenants page by page', async () => {
    const { run, withWeeklyIdeas } = setup();
    expect(await run.listWeeklyIdeasTenants({})).toEqual({ tenantIds: [TENANT] });
    expect(withWeeklyIdeas).toHaveBeenLastCalledWith({ limit: WEEKLY_IDEAS_TENANT_PAGE });
    await run.listWeeklyIdeasTenants({ after: TENANT });
    expect(withWeeklyIdeas).toHaveBeenLastCalledWith({
      after: TENANT,
      limit: WEEKLY_IDEAS_TENANT_PAGE,
    });
    const full = setup(Array.from({ length: WEEKLY_IDEAS_TENANT_PAGE }, () => TENANT));
    expect(await full.run.listWeeklyIdeasTenants({})).toMatchObject({ next: TENANT });
  });

  it("orders one tenant's brands", async () => {
    const { run, order } = setup();
    expect(await run.orderTenantWeeklyIdeas({ tenantId: TENANT })).toEqual(OUTCOME);
    expect(order).toHaveBeenCalledWith(TENANT);
  });

  it('asks for a retry while a brand has no order, since the next run is a week away', async () => {
    const { run, order } = setup();
    order.mockResolvedValueOnce({ ...OUTCOME, skipped: 0, failed: 1 });
    await expect(run.orderTenantWeeklyIdeas({ tenantId: TENANT })).rejects.toMatchObject({
      type: 'WEEKLY_IDEAS_INCOMPLETE',
      nonRetryable: false,
    });
  });

  it('refuses ids that are not ids', async () => {
    const { run, order } = setup();
    const failure = { type: 'VALIDATION_FAILED', nonRetryable: true };
    await expect(run.orderTenantWeeklyIdeas({ tenantId: 'x' })).rejects.toMatchObject(failure);
    await expect(run.listWeeklyIdeasTenants({ after: 'x' })).rejects.toMatchObject(failure);
    expect(order).not.toHaveBeenCalled();
  });
});
