import { describe, expect, it } from 'vitest';
import { needsListening } from './listening';

const REVIEWS = ['not_needed', 'missing', 'outdated', 'needs_work', 'awaiting_listener', 'passed'];

describe('needsListening', () => {
  it.each(['missing', 'outdated', 'needs_work', 'awaiting_listener'])(
    'asks when the clip has sound and the review is %s',
    (review) => {
      expect(needsListening({ stage: 'team', hasSound: true, review })).toBe(true);
    },
  );

  it.each(['passed', 'not_needed'])('does not ask when the review is already %s', (review) => {
    expect(needsListening({ stage: 'team', hasSound: true, review })).toBe(false);
  });

  it('does not ask for files with no sound, whatever the review says', () => {
    for (const review of REVIEWS) {
      expect(needsListening({ stage: 'team', hasSound: false, review })).toBe(false);
    }
  });

  it('does not ask when it is not known whether there is sound or what stage it is', () => {
    expect(needsListening({ stage: 'team', hasSound: undefined, review: 'missing' })).toBe(false);
    expect(needsListening({ stage: undefined, hasSound: true, review: 'missing' })).toBe(false);
  });

  it('asks only the team, never at another stage', () => {
    for (const stage of ['client', 'ready', 'making', 'idea']) {
      expect(needsListening({ stage, hasSound: true, review: 'missing' })).toBe(false);
    }
  });
});
