import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BANDIT_RULE,
  explorationSlots,
  posteriors,
  recommendFamily,
  type Trial,
} from './bandit.js';
import { sampleBeta, seededRandom, seedFrom } from './random.js';

const ARMS = ['question', 'number', 'story', 'myth', 'how_to'] as const;

const trialArb = fc.record({
  arm: fc.constantFrom(...ARMS, 'unknown_arm'),
  weight: fc.double({ min: 0.001, max: 1, noNaN: true }),
  won: fc.boolean(),
});

const recommend = (
  trials: readonly Trial[],
  slots: number,
  seed: number,
  fatigued: ReadonlySet<string> = new Set(),
) =>
  recommendFamily({
    family: 'hookType',
    arms: ARMS,
    trials,
    fatigued,
    slots,
    random: seededRandom(seed),
  });

describe('random', () => {
  it('reproduces the same stream from the same seed and stays in [0, 1)', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const first = Array.from({ length: 50 }, () => a.next());
    expect(Array.from({ length: 50 }, () => b.next())).toEqual(first);
    expect(first.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(seededRandom(43).next()).not.toBe(first[0]);
  });

  it('derives stable 32-bit seeds from text', () => {
    expect(seedFrom('brand:2026-11-30')).toBe(seedFrom('brand:2026-11-30'));
    expect(seedFrom('brand:2026-11-30')).not.toBe(seedFrom('brand:2026-12-07'));
    expect(seedFrom('')).toBe(0x811c9dc5);
    fc.assert(
      fc.property(fc.string(), (text) => {
        const seed = seedFrom(text);
        expect(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32).toBe(true);
      }),
    );
  });

  it('draws Beta samples in [0, 1] whose mean matches alpha / (alpha + beta)', () => {
    const random = seededRandom(7);
    const draws = Array.from({ length: 4_000 }, () => sampleBeta(3, 7, random));
    expect(draws.every((draw) => draw >= 0 && draw <= 1)).toBe(true);
    const mean = draws.reduce((sum, draw) => sum + draw, 0) / draws.length;
    expect(mean).toBeCloseTo(0.3, 1);
    expect(() => sampleBeta(0.5, 1, random)).toThrow(RangeError);
    expect(() => sampleBeta(1, Number.NaN, random)).toThrow(RangeError);
  });
});

describe('posteriors', () => {
  it('adds recency-weighted wins and losses to a Beta(1, 1) prior', () => {
    const [question, number] = posteriors(
      ['question', 'number'],
      [
        { arm: 'question', weight: 1, won: true },
        { arm: 'question', weight: 0.5, won: false },
        { arm: 'question', weight: 0.25, won: true },
        { arm: 'elsewhere', weight: 1, won: true },
      ],
      new Set(['number']),
    );
    expect(question).toEqual({
      value: 'question',
      items: 3,
      leadItems: 2,
      effectiveTrials: 1.75,
      alpha: 2.25,
      beta: 1.5,
      posteriorMean: 0.6,
      lowData: true,
      fatigued: false,
    });
    expect(number).toMatchObject({
      items: 0,
      alpha: 1,
      beta: 1,
      posteriorMean: 0.5,
      fatigued: true,
    });
  });

  it.each([
    // Weights that add up to 3 only up to floating-point noise are 3 trials, not "little data"
    // (found by the property below on 20 Dec 2026: 3.0000000000000004 against 3).
    [[0.9990000000000017, 0.9999999999999996, 0.001000000000000001, 0.9999999999999983], false],
    [[1, 1, 1], false],
    [[1, 1, 0.9999], true],
    [[0.5, 0.5], true],
  ] as const)('reads weights %j as lowData=%s at the boundary', (weights, low) => {
    const trials = weights.map((weight, index) => ({
      arm: 'number',
      weight,
      won: index % 2 === 0,
    }));
    const [arm] = posteriors(['number'], trials, new Set());
    expect(arm?.lowData).toBe(low);
  });

  it('keeps every posterior within bounds (property)', () => {
    fc.assert(
      fc.property(fc.array(trialArb, { maxLength: 80 }), (trials) => {
        for (const arm of posteriors(ARMS, trials, new Set())) {
          expect(arm.alpha).toBeGreaterThanOrEqual(1);
          expect(arm.beta).toBeGreaterThanOrEqual(1);
          expect(arm.posteriorMean).toBeGreaterThan(0);
          expect(arm.posteriorMean).toBeLessThan(1);
          expect(arm.leadItems).toBeLessThanOrEqual(arm.items);
          expect(arm.effectiveTrials).toBeLessThanOrEqual(arm.items + 1e-9);
          expect(arm.alpha + arm.beta - 2).toBeCloseTo(arm.effectiveTrials, 3);
          expect(arm.lowData).toBe(arm.effectiveTrials < BANDIT_RULE.lowDataTrials);
        }
      }),
    );
  });
});

describe('recommendFamily', () => {
  it('reserves at least 20% of slots for exploration, whatever the data (property)', () => {
    fc.assert(
      fc.property(
        fc.array(trialArb, { maxLength: 120 }),
        fc.integer({ min: BANDIT_RULE.minSlots, max: BANDIT_RULE.maxSlots }),
        fc.nat(),
        (trials, slots, seed) => {
          const result = recommend(trials, slots, seed);
          const explore = result.picks.filter((pick) => pick.mode === 'explore');
          expect(result.picks).toHaveLength(slots);
          expect(explore.length).toBeGreaterThanOrEqual(slots * BANDIT_RULE.explorationShare);
          expect(explore.length).toBeGreaterThanOrEqual(explorationSlots(slots));
          // Exploration slots go to arms with little data whenever such arms exist.
          const low = new Set(result.arms.filter((arm) => arm.lowData).map((arm) => arm.value));
          expect(explore.every((pick) => low.size === 0 || low.has(pick.value))).toBe(true);
          const share = result.arms.reduce((sum, arm) => sum + arm.probabilityBest, 0);
          expect(share).toBeCloseTo(1, 2);
          for (const arm of result.arms) {
            expect(arm.probabilityBest).toBeGreaterThanOrEqual(0);
            expect(arm.probabilityBest).toBeLessThanOrEqual(1);
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it('with no data recommends uniformly and labels every slot exploration (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20 }), fc.nat(), (slots, seed) => {
        const result = recommend([], slots, seed);
        expect(result.trials).toBe(0);
        expect(result.picks.every((pick) => pick.mode === 'explore')).toBe(true);
        for (const arm of result.arms) expect(arm.probabilityBest).toBe(0.2);
      }),
    );
    // Over many seeds each arm is picked about equally often.
    const counts = new Map<string, number>();
    for (let seed = 0; seed < 2_000; seed += 1) {
      for (const pick of recommend([], 5, seed).picks) {
        counts.set(pick.value, (counts.get(pick.value) ?? 0) + 1);
      }
    }
    expect([...counts.keys()].sort()).toEqual([...ARMS].sort());
    for (const count of counts.values()) expect(count / 10_000).toBeCloseTo(0.2, 1);
  });

  it('exploits the arm that brings leads and explores the arms without data', () => {
    const trials: Trial[] = [
      ...Array.from({ length: 12 }, () => ({ arm: 'question', weight: 1, won: true })),
      ...Array.from({ length: 12 }, () => ({ arm: 'number', weight: 1, won: false })),
    ];
    const result = recommend(trials, 5, 1);
    expect(result.picks.slice(0, 4)).toEqual(
      Array.from({ length: 4 }, () => ({ value: 'question', mode: 'exploit' })),
    );
    expect(result.picks[4]?.mode).toBe('explore');
    expect(['story', 'myth', 'how_to']).toContain(result.picks[4]?.value);
    expect(result.arms[0]).toMatchObject({ value: 'question', lowData: false });
    expect(result.arms[0]?.probabilityBest).toBeGreaterThan(0.7);
    expect(result.trials).toBe(24);
    expect(result.effectiveTrials).toBe(24);
  });

  it('discounts old wins: a recent winner beats an old one', () => {
    const trials: Trial[] = [
      ...Array.from({ length: 10 }, () => ({ arm: 'question', weight: 0.05, won: true })),
      ...Array.from({ length: 10 }, () => ({ arm: 'number', weight: 1, won: true })),
      ...Array.from({ length: 10 }, () => ({ arm: 'story', weight: 1, won: false })),
      ...Array.from({ length: 10 }, () => ({ arm: 'myth', weight: 1, won: false })),
      ...Array.from({ length: 10 }, () => ({ arm: 'how_to', weight: 1, won: false })),
    ];
    const result = recommend(trials, 5, 3);
    expect(result.arms[0]?.value).toBe('number');
    // Every arm has data except the faded one, which exploration picks up.
    expect(result.picks[4]).toEqual({ value: 'question', mode: 'explore' });
  });

  it('explores the least-tried arms when every arm has enough data', () => {
    const trials: Trial[] = ARMS.flatMap((arm, index) =>
      Array.from({ length: 5 + index }, () => ({ arm, weight: 1, won: index % 2 === 0 })),
    );
    const result = recommend(trials, 10, 9);
    const explored = result.picks.filter((pick) => pick.mode === 'explore');
    expect(explored).toHaveLength(2);
    // The least-tried fifth of five arms is the one with the fewest trials.
    for (const pick of explored) expect(pick.value).toBe('question');
  });

  it('does not suggest fatigued arms unless every arm is fatigued', () => {
    const trials: Trial[] = Array.from({ length: 20 }, () => ({
      arm: 'question',
      weight: 1,
      won: true,
    }));
    const result = recommend(trials, 10, 5, new Set(['question']));
    expect(result.picks.some((pick) => pick.value === 'question')).toBe(false);
    expect(result.arms.find((arm) => arm.value === 'question')).toMatchObject({
      fatigued: true,
      probabilityBest: 0,
    });
    const all = recommend(trials, 3, 5, new Set(ARMS));
    expect(all.picks).toHaveLength(3);
  });

  it('is reproducible from a seed', () => {
    const trials: Trial[] = [
      { arm: 'question', weight: 1, won: true },
      { arm: 'story', weight: 0.5, won: false },
    ];
    expect(recommend(trials, 7, 11)).toEqual(recommend(trials, 7, 11));
  });

  it('refuses empty arm lists and out-of-range slots', () => {
    expect(() =>
      recommendFamily({
        family: 'format',
        arms: [],
        trials: [],
        fatigued: new Set(),
        slots: 1,
        random: seededRandom(1),
      }),
    ).toThrow(RangeError);
    for (const slots of [0, 21, 2.5]) {
      expect(() => recommend([], slots, 1)).toThrow(RangeError);
    }
  });

  it('rounds the exploration share up', () => {
    expect([1, 4, 5, 6, 10, 11, 20].map(explorationSlots)).toEqual([1, 1, 1, 2, 2, 3, 4]);
  });
});
