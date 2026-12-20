import { describe, expect, it } from 'vitest';
import {
  byUrgency,
  countStages,
  hasUse,
  inStage,
  neighboursOf,
  parseFileUse,
  parseStage,
} from './stages';

const items = [
  { status: 'idea' },
  { status: 'draft' },
  { status: 'in_review' },
  { status: 'client_review' },
  { status: 'changes_requested' },
  { status: 'scheduled' },
  { status: 'published' },
  { status: 'archived' },
] as const;

describe('content stages', () => {
  it('counts every item once and leaves the archive out', () => {
    expect(countStages(items)).toEqual({ making: 2, team: 1, client: 1, fix: 1, ready: 2 });
    expect(inStage(items, 'ready')).toEqual([{ status: 'scheduled' }, { status: 'published' }]);
  });

  it('puts what waits for the team first, and leaves out what is finished', () => {
    expect(byUrgency(items).map(({ status }) => status)).toEqual([
      'in_review',
      'changes_requested',
      'client_review',
      'idea',
      'draft',
    ]);
  });

  it('reads the step and the file kind from the address, and ignores anything else', () => {
    expect([
      parseStage('team'),
      parseStage('ready'),
      parseStage(['team']),
      parseStage('x'),
    ]).toEqual(['team', undefined, undefined, undefined]);
    expect([parseFileUse('story'), parseFileUse('gif'), parseFileUse(undefined)]).toEqual([
      'story',
      undefined,
      undefined,
    ]);
  });

  it('knows which files a set has', () => {
    const media = { clips: 0, feed: 2, stories: 0, bytes: 1 };
    expect([hasUse({ media }, 'feed'), hasUse({ media }, 'clip'), hasUse({}, 'feed')]).toEqual([
      true,
      false,
      false,
    ]);
  });
});

describe('neighboursOf', () => {
  type Status = 'draft' | 'in_review' | 'client_review' | 'approved' | 'archived';
  const at = (id: string, status: Status) => ({ id, status });
  const items = [
    at('a', 'in_review'),
    at('b', 'draft'),
    at('c', 'in_review'),
    at('d', 'client_review'),
    at('e', 'in_review'),
    at('z', 'archived'),
  ];
  const href = (id: string) => `/content/${id}`;

  it('gives the piece before and after it among those at the same step, in list order', () => {
    expect(neighboursOf(items, at('c', 'in_review'), href)).toEqual({
      position: 2,
      total: 3,
      previous: '/content/a',
      next: '/content/e',
    });
  });

  it('has no previous at the first and no next at the last', () => {
    const first = neighboursOf(items, at('a', 'in_review'), href);
    expect(first).toMatchObject({ position: 1, next: '/content/c' });
    expect(first).not.toHaveProperty('previous');
    expect(neighboursOf(items, at('e', 'in_review'), href)).not.toHaveProperty('next');
  });

  it('never steps to a piece at another step', () => {
    expect(neighboursOf(items, at('d', 'client_review'), href)).toEqual({ position: 1, total: 1 });
  });

  it('gives nothing to an archived piece, or one the list does not hold', () => {
    expect(neighboursOf(items, at('z', 'archived'), href)).toBeUndefined();
    expect(neighboursOf(items, at('x', 'in_review'), href)).toBeUndefined();
  });
});
