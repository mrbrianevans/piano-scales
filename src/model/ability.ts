/**
 * Skill model: P(success) = logistic(ability - difficulty), summed over components
 * (key, range, hands, articulation, rhythm, dynamics, log-tempo), in the style of Elo
 * or a Rasch model.
 *
 * Difficulty of a component = its prior from the ladders + a personal offset. Offsets are
 * learned by an online Gaussian (Laplace) update, so each has a mean and an uncertainty.
 * Uncertainty grows slowly with time, so recent attempts count for more than old ones.
 */
import { componentsOf } from "../exercise/ladders.ts";
import type { ExerciseSpec } from "../exercise/spec.ts";

/** What the model learns from: a scored attempt reduced to its essentials. */
export interface Observation {
  spec: ExerciseSpec;
  success: boolean;
  /** Scorer confidence in [0, 1]; also lowered for suspect attempts. */
  weight: number;
  at: number;
}

export interface OffsetState {
  /** Personal offset added to the prior difficulty, in logits. */
  offset: number;
  variance: number;
  attempts: number;
  lastUpdated: number;
}

export interface Model {
  /** Global ability, in logits. */
  ability: number;
  abilityVariance: number;
  offsets: Record<string, OffsetState>;
  attempts: number;
}

/** A beginner is assumed able to do the floor exercise about 95% of the time. */
export const PRIOR_ABILITY = 3;
const ABILITY_SPREAD = 1.5;
/** Variance regained per day, so old evidence fades. */
const DRIFT_PER_DAY = 0.01;
const DAY_MS = 86_400_000;

export function logistic(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

export function emptyModel(ability = PRIOR_ABILITY): Model {
  return { ability, abilityVariance: ABILITY_SPREAD, offsets: {}, attempts: 0 };
}

/**
 * A model for a player who declared their own level: the ability is set so that
 * the declared exercise is predicted at about 90%, and the data corrects it from there.
 */
export function modelForDeclared(declared: ExerciseSpec | undefined): Model {
  if (!declared) return emptyModel();
  const base = emptyModel(0);
  return emptyModel(Math.log(9) - predict(base, declared).logit);
}

export interface Prediction {
  p: number;
  logit: number;
  /** Fraction of the prior uncertainty still left across the exercise's components, 0 to 1. */
  uncertainty: number;
}

export function predict(model: Model, spec: ExerciseSpec): Prediction {
  let z = model.ability;
  let variance = model.abilityVariance;
  let prior = ABILITY_SPREAD;
  for (const c of componentsOf(spec)) {
    const state = model.offsets[c.id];
    z -= (c.prior + (state?.offset ?? 0)) * c.x;
    variance += c.x * c.x * (state?.variance ?? c.spread);
    prior += c.x * c.x * c.spread;
  }
  return { p: logistic(z), logit: z, uncertainty: Math.min(1, variance / prior) };
}

/** Folds one observation into the model. Mutates `model`. */
export function observe(model: Model, obs: Observation): void {
  if (obs.weight <= 0) return;
  const parts = componentsOf(obs.spec);
  for (const c of parts) {
    const state = (model.offsets[c.id] ??= {
      offset: 0,
      variance: c.spread,
      attempts: 0,
      lastUpdated: obs.at,
    });
    const days = Math.max(0, (obs.at - state.lastUpdated) / DAY_MS);
    state.variance = Math.min(c.spread, state.variance + DRIFT_PER_DAY * days);
  }
  const { p } = predict(model, obs.spec);
  const info = obs.weight * p * (1 - p);
  const error = obs.weight * ((obs.success ? 1 : 0) - p);

  const abilityVariance = 1 / (1 / model.abilityVariance + info);
  model.ability += abilityVariance * error;
  model.abilityVariance = abilityVariance;

  for (const c of parts) {
    const state = model.offsets[c.id]!;
    const variance = 1 / (1 / state.variance + info * c.x * c.x);
    state.offset -= variance * c.x * error;
    state.variance = variance;
    state.attempts++;
    state.lastUpdated = obs.at;
  }
  model.attempts++;
}

/** Rebuilds a model from raw observations in time order. */
export function replay(observations: Iterable<Observation>, start: Model = emptyModel()): Model {
  const model = structuredClone(start);
  for (const obs of observations) observe(model, obs);
  return model;
}
