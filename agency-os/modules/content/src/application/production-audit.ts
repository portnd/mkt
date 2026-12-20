import type { RecordedAuditEvent } from '@agency-os/audit';
import type { AppError, Result } from '@agency-os/kernel';
import type { Actor } from '../domain/content-item.js';
import type { ProductionJob } from '../domain/production.js';
import type { ContentTransaction } from './ports.js';

/** The record names the job and the item (or the brand, for ideas); notes stay on the job. */
export function auditJob(
  tx: ContentTransaction,
  job: ProductionJob,
  step: 'requested' | 'taken' | 'blocked' | 'done' | 'cancelled',
  actor: Actor,
  now: Date,
): Promise<Result<RecordedAuditEvent, AppError>> {
  return tx.effects.audit({
    occurredAt: now,
    actor,
    action: `content.production_${step}`,
    target:
      job.itemId === null
        ? { type: 'brand', id: job.brandId }
        : { type: 'content_item', id: job.itemId },
    metadata: {
      ...(job.itemId !== null && { itemId: job.itemId }),
      brandId: job.brandId,
      jobId: job.id,
      kind: job.kind,
      ...(job.style !== null && { style: job.style }),
      ...(job.basis !== null && { basis: job.basis }),
      // That words were given, never what they were: they are the team's, and may name people.
      ...(job.instruction !== null && { withInstruction: true }),
      ...(job.template?.name !== undefined && { template: job.template.name }),
      attempts: job.attempts,
    },
  });
}
