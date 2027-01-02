import type {
  InstagramPostReadId,
  InstagramPostRunner,
  InstagramReadStatus,
} from '@agency-os/content';
import { parseId, type TenantId } from '@agency-os/kernel';
import { ApplicationFailure } from '@temporalio/common';

export interface InstagramPostInput {
  readonly tenantId: string;
  readonly readId: string;
}

export interface InstagramPostActivities {
  readInstagramPost(input: InstagramPostInput): Promise<InstagramReadStatus | 'missing'>;
  forgetInstagramPost(input: InstagramPostInput): Promise<void>;
}

function idsOf(input: InstagramPostInput): readonly [TenantId, InstagramPostReadId] {
  const tenantId = parseId('TenantId', input.tenantId);
  const readId = parseId('InstagramPostReadId', input.readId);
  if (!tenantId.ok || !readId.ok) {
    throw ApplicationFailure.nonRetryable('Invalid Instagram post input', 'VALIDATION_FAILED');
  }
  return [tenantId.value, readId.value];
}

/** Reading one public Instagram post a chat asked to see, and emptying it again (ADR 0084). */
export function createInstagramPostActivities(deps: {
  readonly runner: InstagramPostRunner;
}): InstagramPostActivities {
  return {
    readInstagramPost: async (input) => deps.runner.read(...idsOf(input)),
    forgetInstagramPost: async (input) => deps.runner.forget(...idsOf(input)),
  };
}
