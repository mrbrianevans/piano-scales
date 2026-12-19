import { type Random, pick, randomInt } from "../random.ts";
import { type ScaleRef, type Settings, scalePool } from "../settings.ts";
import { evaluateRules } from "./rules.ts";
import type { ExerciseSpec } from "./spec.ts";
import { MIN_BPM, maxBpm, roundBpm } from "./tempo.ts";

export type SpecShape = Omit<ExerciseSpec, "tempo"> & {
  tempo: Pick<ExerciseSpec["tempo"], "subdivision">;
};

/** Picks every dimension except the tempo, uniformly from what the settings allow. */
export function randomShape(settings: Settings, rng: Random, scale?: ScaleRef): SpecShape {
  const { tonic, scaleType } = scale ?? pick(scalePool(settings), rng);
  return {
    tonic,
    scaleType,
    octaves: pick(settings.octaves, rng),
    direction: pick(settings.directions, rng),
    articulation: pick(settings.articulations, rng),
    rhythm: pick(settings.rhythms, rng),
    hands: pick(settings.hands, rng),
    dynamics: pick(settings.dynamics, rng),
    tempo: { subdivision: pick(settings.subdivisions, rng) },
  };
}

export function tempoRange(shape: SpecShape): { min: number; max: number } {
  return { min: MIN_BPM, max: maxBpm(shape, shape.tempo.subdivision) };
}

export function withTempo(shape: SpecShape, bpm: number): ExerciseSpec {
  const { min, max } = tempoRange(shape);
  return { ...shape, tempo: { ...shape.tempo, bpm: Math.min(max, Math.max(min, roundBpm(bpm))) } };
}

/**
 * Draws a shape that passes every rule. Soft rules are applied as acceptance
 * probabilities, so unusual combinations still appear, just rarely.
 */
export function validShape(
  settings: Settings,
  rng: Random,
  scale?: ScaleRef,
  maxTries = 200,
): SpecShape | undefined {
  const ctx = { keyboardSize: settings.keyboardSize };
  for (let i = 0; i < maxTries; i++) {
    const shape = randomShape(settings, rng, scale);
    // Check at the slowest tempo: the shape is valid if any tempo works.
    const result = evaluateRules(withTempo(shape, MIN_BPM), ctx);
    if (result.valid && rng() < result.weight) return shape;
  }
  return undefined;
}

/** A complete random exercise with a tempo somewhere in its allowed range. */
export function randomExercise(settings: Settings, rng: Random): ExerciseSpec {
  const shape = validShape(settings, rng);
  if (!shape) throw new Error("No valid exercise for these settings");
  const { min, max } = tempoRange(shape);
  return withTempo(shape, randomInt(min, max, rng));
}
