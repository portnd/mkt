// Temporal workflow code: runs in a deterministic sandbox. Import only from
// '@temporalio/workflow', '@temporalio/common' and types.
import { ActivityFailure } from '@temporalio/common';
import { proxyActivities, sleep } from '@temporalio/workflow';
import type {
  InstagramPostActivities,
  InstagramPostInput,
} from '../activities/instagram-post-activities.js';

const { readInstagramPost } = proxyActivities<InstagramPostActivities>({
  // Up to ten short calls to Meta. Somebody waits for the answer, so it is tried twice at most.
  startToCloseTimeout: '3 minutes',
  retry: { initialInterval: '2 seconds', maximumAttempts: 2 },
});

const { forgetInstagramPost } = proxyActivities<InstagramPostActivities>({
  // A stranger's post must not stay: this one keeps trying.
  startToCloseTimeout: '30 seconds',
  retry: { initialInterval: '10 seconds', maximumInterval: '1 hour' },
});

/** Started for every post asked for (ADR 0084): reads it, then empties it an hour later. */
export async function instagramPostRead(
  input: InstagramPostInput,
  /** How long Claude has to pick up what was read. */
  keptForMs = 3_600_000,
): Promise<string> {
  let status: string;
  try {
    status = await readInstagramPost(input);
  } catch (error) {
    if (!(error instanceof ActivityFailure)) throw error;
    status = 'unfinished';
  }
  await sleep(keptForMs);
  await forgetInstagramPost(input);
  return status;
}
