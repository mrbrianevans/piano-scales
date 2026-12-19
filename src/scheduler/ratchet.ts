/**
 * The ratchet: a parameter is raised only after several clean results on different days,
 * so one lucky attempt does not move the goalposts.
 */
import type { ExerciseSpec } from "../exercise/spec.ts";
import type { Attempt } from "../storage/types.ts";

const CLEAN_RESULTS = 3;
const DISTINCT_DAYS = 2;
const STEP_BPM = 4;
const DAY_MS = 86_400_000;

/** Tempo is compared only against attempts of the same shape (everything but key and tempo). */
export function shapeKey(spec: ExerciseSpec): string {
  const { octaves, hands, articulation, rhythm, tempo } = spec;
  return [octaves, hands, articulation, rhythm, tempo.subdivision].join("|");
}

function isProven(successes: Attempt[]): boolean {
  const days = new Set(successes.map((a) => Math.floor(a.startedAt / DAY_MS)));
  return successes.length >= CLEAN_RESULTS && days.size >= DISTINCT_DAYS;
}

/**
 * Highest tempo allowed for this shape: one small step above the fastest tempo proven by
 * clean results on different days. With results but no proof, tempo is held where it is.
 * With no results at all, the model alone decides.
 */
export function tempoCap(history: Attempt[], spec: ExerciseSpec): number {
  const key = shapeKey(spec);
  const successes = history.filter((a) => a.scores.success && shapeKey(a.spec) === key);
  if (successes.length === 0) return Infinity;
  const levels = [...new Set(successes.map((a) => a.spec.tempo.bpm))].sort((a, b) => b - a);
  for (const bpm of levels) {
    if (isProven(successes.filter((a) => a.spec.tempo.bpm >= bpm))) return bpm + STEP_BPM;
  }
  return levels[0]!;
}

/** Clean results at one rung of the range or hands ladder, ignoring everything else. */
export function rungProven(history: Attempt[], match: (spec: ExerciseSpec) => boolean): boolean {
  return isProven(history.filter((a) => a.scores.success && match(a.spec)));
}

export function rungAttempted(history: Attempt[], match: (spec: ExerciseSpec) => boolean) {
  return history.some((a) => match(a.spec));
}
