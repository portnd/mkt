import { describe, expect, it, vi } from 'vitest';
import { createInstagramPostActivities } from './instagram-post-activities.js';

const INPUT = {
  tenantId: '00000000-0000-7000-8000-000000000001',
  readId: '00000000-0000-7000-8000-000000000002',
};

function setup() {
  const read = vi.fn(() => Promise.resolve('found' as const));
  const forget = vi.fn(() => Promise.resolve());
  return { read, forget, run: createInstagramPostActivities({ runner: { read, forget } }) };
}

describe('Instagram post activities', () => {
  it('reads and empties the request it is given', async () => {
    const { run, read, forget } = setup();
    expect(await run.readInstagramPost(INPUT)).toBe('found');
    expect(read).toHaveBeenCalledWith(INPUT.tenantId, INPUT.readId);
    await run.forgetInstagramPost(INPUT);
    expect(forget).toHaveBeenCalledWith(INPUT.tenantId, INPUT.readId);
  });

  it('refuses ids that are not ids', async () => {
    const { run, read, forget } = setup();
    const failure = { type: 'VALIDATION_FAILED', nonRetryable: true };
    await expect(run.readInstagramPost({ ...INPUT, readId: 'x' })).rejects.toMatchObject(failure);
    await expect(run.forgetInstagramPost({ ...INPUT, tenantId: 'x' })).rejects.toMatchObject(
      failure,
    );
    expect(read).not.toHaveBeenCalled();
    expect(forget).not.toHaveBeenCalled();
  });
});
