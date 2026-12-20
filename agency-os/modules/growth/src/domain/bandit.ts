import { firstNonZero } from './compare.js';
import { sampleBeta, type Random } from './random.js';

/**
 * What to test next (ADR 0041 §2, ADR 0043): a discounted Thompson-sampling bandit over hook
 * types and over formats. Each published item is one trial of its arm, a success when it brought
 * at least one attributed lead. Trials are weighted by recency (the brand half-life), so old
 * wins fade. The bandit only suggests: the plan stays the chat's, the approval a person's.
 *
 * - Posterior per arm: Beta(1 + Σ w·won, 1 + Σ w·(1 − won)), w = 0.5^(age / half-life).
 * - An item counts once it is {@link BANDIT_RULE.maturityDays} days old, or earlier if it already
 *   brought a lead: a two-day-old post without a lead has not failed yet.
 * - An arm has little data below {@link BANDIT_RULE.lowDataTrials} effective trials (Σ w).
 * - At least {@link BANDIT_RULE.explorationShare} of the slots (rounded up) are exploration
 *   slots, drawn among the arms with little data (or, when none has little data, among the
 *   least-tried fifth). The other slots take the arm with the highest Thompson draw.
 * - Fatigued arms (ADR 0040 §4) are not suggested while any other arm is eligible.
 * - With no trials at all in a family, every slot is exploration and picks uniformly.
 * - Below {@link BANDIT_RULE.minTrials} trials in total the result says "not enough data yet".
 */
export const BANDIT_RULE = {
  priorAlpha: 1,
  priorBeta: 1,
  explorationShare: 0.2,
  lowDataTrials: 3,
  minTrials: 10,
  maturityDays: 7,
  /** Monte Carlo draws for each arm's probability of being the best. */
  probabilityDraws: 2_000,
  minSlots: 1,
  maxSlots: 20,
  defaultSlots: 5,
} as const;

export const BANDIT_FAMILIES = ['format', 'hookType'] as const;
export type BanditFamily = (typeof BANDIT_FAMILIES)[number];

/** One published item as a trial of one arm. */
export interface Trial {
  readonly arm: string;
  /** Recency weight in (0, 1]. */
  readonly weight: number;
  readonly won: boolean;
}

export interface ArmPosterior {
  readonly value: string;
  /** Published items counted (raw). */
  readonly items: number;
  /** Of those, items that brought at least one lead. */
  readonly leadItems: number;
  /** Σ recency weights: how much evidence the arm has now. */
  readonly effectiveTrials: number;
  readonly alpha: number;
  readonly beta: number;
  /** alpha / (alpha + beta): the expected chance a new item of this arm brings a lead. */
  readonly posteriorMean: number;
  readonly lowData: boolean;
  readonly fatigued: boolean;
  /** Share of draws in which this arm was the best eligible arm. */
  readonly probabilityBest: number;
}

export type SlotMode = 'exploit' | 'explore';

export interface SlotPick {
  readonly value: string;
  readonly mode: SlotMode;
}

export interface FamilyRecommendation {
  readonly family: BanditFamily;
  readonly trials: number;
  readonly effectiveTrials: number;
  readonly arms: readonly ArmPosterior[];
  /** One pick per slot, in slot order; exploration slots come last. */
  readonly picks: readonly SlotPick[];
}

const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

/** The number of exploration slots among `slots`: at least the share, rounded up. */
export function explorationSlots(slots: number): number {
  return Math.ceil(slots * BANDIT_RULE.explorationShare - 1e-9);
}

/** Posterior parameters of each arm from its trials (unknown arms in trials are ignored). */
export function posteriors(
  arms: readonly string[],
  trials: readonly Trial[],
  fatigued: ReadonlySet<string>,
): Omit<ArmPosterior, 'probabilityBest'>[] {
  return arms.map((value) => {
    const own = trials.filter((trial) => trial.arm === value);
    const wins = own.reduce((sum, trial) => sum + (trial.won ? trial.weight : 0), 0);
    const losses = own.reduce((sum, trial) => sum + (trial.won ? 0 : trial.weight), 0);
    const alpha = BANDIT_RULE.priorAlpha + wins;
    const beta = BANDIT_RULE.priorBeta + losses;
    return {
      value,
      items: own.length,
      leadItems: own.filter((trial) => trial.won).length,
      effectiveTrials: round4(wins + losses),
      alpha: round4(alpha),
      beta: round4(beta),
      posteriorMean: round4(alpha / (alpha + beta)),
      // The same rounded number the arm shows: 2.9999999999999996 trials is 3, not "little data".
      lowData: round4(wins + losses) < BANDIT_RULE.lowDataTrials,
      fatigued: fatigued.has(value),
    };
  });
}

type Posterior = Omit<ArmPosterior, 'probabilityBest'>;

/** The arm with the highest Thompson draw; ties go to the earlier arm. */
function thompson(pool: readonly Posterior[], random: Random): Posterior {
  let best: Posterior | undefined;
  let bestDraw = -1;
  for (const arm of pool) {
    const draw = sampleBeta(arm.alpha, arm.beta, random);
    if (draw > bestDraw) {
      best = arm;
      bestDraw = draw;
    }
  }
  /* v8 ignore next -- pools are never empty: callers fall back to every arm */
  if (best === undefined) throw new Error('Thompson sampling needs at least one arm');
  return best;
}

const uniform = <T>(pool: readonly T[], random: Random): T => {
  const pick = pool[Math.floor(random.next() * pool.length)] ?? pool[0];
  /* v8 ignore next -- pools are never empty */
  if (pick === undefined) throw new Error('A uniform pick needs at least one arm');
  return pick;
};

/** The arms exploration draws from: little data, else the least-tried fifth (at least one). */
function explorationPool(eligible: readonly Posterior[]): readonly Posterior[] {
  const low = eligible.filter((arm) => arm.lowData);
  if (low.length > 0) return low;
  const size = Math.max(1, Math.ceil(eligible.length * BANDIT_RULE.explorationShare));
  return [...eligible]
    .sort((a, b) =>
      firstNonZero(a.effectiveTrials - b.effectiveTrials, a.value.localeCompare(b.value)),
    )
    .slice(0, size);
}

/** Each eligible arm's probability of being the best, by Monte Carlo; 1/k with no data. */
function probabilities(
  arms: readonly Posterior[],
  eligible: readonly Posterior[],
  noData: boolean,
  random: Random,
): Map<string, number> {
  const share = new Map<string, number>(arms.map((arm) => [arm.value, 0]));
  if (noData) {
    for (const arm of eligible) share.set(arm.value, round4(1 / eligible.length));
    return share;
  }
  const wins = new Map<string, number>();
  for (let draw = 0; draw < BANDIT_RULE.probabilityDraws; draw += 1) {
    const winner = thompson(eligible, random).value;
    wins.set(winner, (wins.get(winner) ?? 0) + 1);
  }
  for (const [value, count] of wins) {
    share.set(value, round4(count / BANDIT_RULE.probabilityDraws));
  }
  return share;
}

/**
 * Picks an arm of one family for each of `slots` slots. Deterministic for a given `random`
 * state, so a seeded generator reproduces the same suggestion.
 */
export function recommendFamily(input: {
  readonly family: BanditFamily;
  readonly arms: readonly string[];
  readonly trials: readonly Trial[];
  readonly fatigued: ReadonlySet<string>;
  readonly slots: number;
  readonly random: Random;
}): FamilyRecommendation {
  if (input.arms.length === 0) throw new RangeError('A bandit needs at least one arm');
  if (
    !Number.isInteger(input.slots) ||
    input.slots < BANDIT_RULE.minSlots ||
    input.slots > BANDIT_RULE.maxSlots
  ) {
    throw new RangeError('Invalid number of slots');
  }
  const arms = posteriors(input.arms, input.trials, input.fatigued);
  const fresh = arms.filter((arm) => !arm.fatigued);
  const eligible = fresh.length > 0 ? fresh : arms;
  const counted = input.trials.filter((trial) => input.arms.includes(trial.arm));
  const noData = counted.length === 0;

  const explore = noData ? input.slots : explorationSlots(input.slots);
  const pool = explorationPool(eligible);
  const picks: SlotPick[] = [];
  for (let slot = 0; slot < input.slots; slot += 1) {
    const exploring = slot >= input.slots - explore;
    if (!exploring) {
      picks.push({ value: thompson(eligible, input.random).value, mode: 'exploit' });
    } else if (noData) {
      picks.push({ value: uniform(eligible, input.random).value, mode: 'explore' });
    } else {
      picks.push({ value: thompson(pool, input.random).value, mode: 'explore' });
    }
  }
  const share = probabilities(arms, eligible, noData, input.random);
  return {
    family: input.family,
    trials: counted.length,
    effectiveTrials: round4(counted.reduce((sum, trial) => sum + trial.weight, 0)),
    arms: arms
      .map((arm) => ({ ...arm, probabilityBest: share.get(arm.value) ?? 0 }))
      .sort((a, b) =>
        firstNonZero(
          b.probabilityBest - a.probabilityBest,
          b.posteriorMean - a.posteriorMean,
          a.value.localeCompare(b.value),
        ),
      ),
    picks,
  };
}
