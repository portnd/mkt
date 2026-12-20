import type {
  BrandId,
  ProductionHelper,
  ProductionHelperId,
  ProductionHelperService,
  ProductionJob,
  ProductionJobId,
} from '@agency-os/content';
import { map } from '@agency-os/kernel';
import type {
  ContentProductionHelperPort,
  HelperCaller,
  ProductionHelperDto,
  WaitingJobDto,
} from '../ports.js';

const toWaitingJob = (job: ProductionJob): WaitingJobDto => ({
  id: job.id,
  kind: job.kind,
  brandId: job.brandId,
  ...(job.itemId !== null && { itemId: job.itemId }),
  attempt: job.attempts + 1,
});

const toHelperDto = (helper: ProductionHelper, online: boolean): ProductionHelperDto => ({
  id: helper.id,
  name: helper.name,
  createdAt: helper.createdAt.toISOString(),
  ...(helper.lastSeenAt !== null && { lastSeenAt: helper.lastSeenAt.toISOString() }),
  online,
});

const identity = (caller: HelperCaller) => ({
  id: caller.helperId as ProductionHelperId,
  tenantId: caller.tenantId,
});

/** The computers that start Claude (ADR 0062) in the composition root. */
export function createContentProductionHelperAdapter(
  service: ProductionHelperService,
): ContentProductionHelperPort {
  return {
    connect: async (scope, name) =>
      map(
        await service.connect({ tenantId: scope.tenantId, name, by: scope.userId }),
        ({ helper, token }) => ({ id: helper.id, name: helper.name, token }),
      ),
    revoke: (scope, helperId) =>
      service.revoke({
        tenantId: scope.tenantId,
        helperId: helperId as ProductionHelperId,
        by: scope.userId,
      }),
    list: async (scope) =>
      map(await service.connected(scope.tenantId), (helpers) =>
        helpers.map(({ helper, online }) => toHelperDto(helper, online)),
      ),
    presence: async (scope) =>
      map(await service.presence(scope.tenantId), ({ presence, waiting }) => ({
        online: presence.online,
        ...(presence.seen !== null && {
          lastSeenAt: presence.seen.at.toISOString(),
          diskFreeGb: presence.seen.diskFreeGb,
          running: presence.seen.running,
        }),
        waitingJobIds: waiting.map((job) => job.id),
      })),
    authenticate: async (token) =>
      map(await service.authenticate(token), (helper) => ({
        helperId: helper.id,
        tenantId: helper.tenantId,
        connectedBy: helper.connectedBy,
      })),
    wait: async (caller, heartbeat, options) =>
      map(
        await service.wait({
          helper: identity(caller),
          heartbeat,
          signal: options.signal,
          holdMs: options.holdMs,
          intervalMs: options.intervalMs,
        }),
        (jobs) => jobs.map(toWaitingJob),
      ),
    progress: (caller, job) =>
      service.progress({
        helper: identity(caller),
        brandId: job.brandId as BrandId,
        jobId: job.jobId as ProductionJobId,
        attempt: job.attempt,
      }),
  };
}
