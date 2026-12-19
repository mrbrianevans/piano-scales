/** Failure handling: retries come back after a few other items, eased by one thing. */
import { HANDS_LADDER } from "../exercise/ladders.ts";
import type { ExerciseSpec } from "../exercise/spec.ts";
import { type Random, randomInt } from "../random.ts";
import type { Settings } from "../settings.ts";
import { type Bounds, bpmChoices, validSpec } from "./constraints.ts";

export const MAX_RETRIES = 2;
const MIN_GAP = 3;
const MAX_GAP = 5;
const TEMPO_EASE = 0.88;

/** Where to re-insert a failed item: after 3-5 other items, or at the end if fewer remain. */
export function requeueIndex(next: number, length: number, rng: Random): number {
  return Math.min(length, next + randomInt(MIN_GAP, MAX_GAP, rng));
}

/**
 * Eases exactly one thing, in this order: tempo, then hands, then range. The player builds
 * back up over the following days, because the model and the ratchet raise things again.
 */
export function easeOnce(
  spec: ExerciseSpec,
  settings: Settings,
  bounds: Bounds,
): { spec: ExerciseSpec; what: string } {
  const lowest = bpmChoices(spec, bounds)[0] ?? bounds.minBpm;
  const slower = Math.max(lowest, Math.round((spec.tempo.bpm * TEMPO_EASE) / 4) * 4);
  if (slower < spec.tempo.bpm) {
    return { spec: { ...spec, tempo: { ...spec.tempo, bpm: slower } }, what: "A little slower" };
  }
  const i = HANDS_LADDER.indexOf(spec.hands);
  if (i > 0) {
    const hands = HANDS_LADDER[i - 1]!;
    const easier = { ...spec, hands };
    if (validSpec(easier, settings)) return { spec: easier, what: "Easier hands" };
  }
  if (spec.octaves > 1) {
    return {
      spec: { ...spec, octaves: (spec.octaves - 1) as ExerciseSpec["octaves"] },
      what: "A shorter range",
    };
  }
  return { spec, what: "Same again" };
}

/** Consecutive failures on unrelated items in a session, counted from the end. */
export function failureStreak(results: { key: string; success: boolean }[]): number {
  const keys = new Set<string>();
  let n = 0;
  for (let i = results.length - 1; i >= 0; i--) {
    const r = results[i]!;
    if (r.success) break;
    if (keys.has(r.key)) continue;
    keys.add(r.key);
    n++;
  }
  return n;
}

/** Three unrelated failures in a row suggest fatigue or a bad microphone setup. */
export const BAD_SESSION_STREAK = 3;
