/**
 * Memory model for sparse variations, in the style of FSRS-4.5 (difficulty, stability,
 * retrievability). It is used as a weight for "due-ness", not as a rigid timetable.
 */
import type { ExerciseSpec } from "../exercise/spec.ts";

export interface MemoryItem {
  /** Variation label plus scale, from `memoryKeys`. */
  key: string;
  difficulty: number;
  /** Days for retrievability to fall to 90%. */
  stability: number;
  lastPractised: number;
}

const W = [
  0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072,
  0.0793, 0.3246, 1.587, 0.2272, 2.8755,
] as const;
const DECAY = -0.5;
const FACTOR = 19 / 81;
const DAY_MS = 86_400_000;
const MIN_STABILITY = 0.1;

const clampDifficulty = (d: number) => Math.min(10, Math.max(1, d));

/** Probability of recall `days` after the last practice, for a given stability. */
export function retrievability(stability: number, days: number): number {
  return (1 + (FACTOR * days) / stability) ** DECAY;
}

export function currentRetrievability(item: MemoryItem | undefined, now: number): number {
  if (!item) return 0;
  return retrievability(item.stability, Math.max(0, (now - item.lastPractised) / DAY_MS));
}

/** How due an item is, from 0 (just practised) to 1 (never practised or forgotten). */
export function dueness(item: MemoryItem | undefined, now: number): number {
  return 1 - currentRetrievability(item, now);
}

/** Records a pass or fail. The grade follows FSRS: Good (3) on success, Again (1) on failure. */
export function review(
  item: MemoryItem | undefined,
  key: string,
  success: boolean,
  now: number,
): MemoryItem {
  const grade = success ? 3 : 1;
  if (!item) {
    return {
      key,
      difficulty: clampDifficulty(W[4] - (grade - 3) * W[5]),
      stability: Math.max(MIN_STABILITY, W[grade - 1]!),
      lastPractised: now,
    };
  }
  const days = Math.max(0, (now - item.lastPractised) / DAY_MS);
  const r = retrievability(item.stability, days);
  const difficulty = clampDifficulty(
    W[7] * W[4] + (1 - W[7]) * (item.difficulty - W[6] * (grade - 3)),
  );
  const s = item.stability;
  const stability = success
    ? s *
      (1 + Math.exp(W[8]) * (11 - item.difficulty) * s ** -W[9] * (Math.exp(W[10] * (1 - r)) - 1))
    : Math.min(
        s,
        W[11] * item.difficulty ** -W[12] * ((s + 1) ** W[13] - 1) * Math.exp(W[14] * (1 - r)),
      );
  return { key, difficulty, stability: Math.max(MIN_STABILITY, stability), lastPractised: now };
}

type ScaleOf = Pick<ExerciseSpec, "tonic" | "scaleType">;

export function scaleKey(spec: ScaleOf): string {
  return `${spec.tonic}:${spec.scaleType}`;
}

/**
 * Variation labels an exercise exercises, each remembered per scale. Plain practice
 * (one octave, right hand, legato, straight, mf) has none.
 */
export function variationsOf(spec: ExerciseSpec): string[] {
  const labels: string[] = [];
  if (spec.articulation === "staccato") labels.push("staccato");
  if (spec.rhythm === "swung") labels.push("swung");
  if (spec.dynamics !== "mf") labels.push(`dynamics:${spec.dynamics}`);
  if (spec.hands !== "right") labels.push(`hands:${spec.hands}`);
  if (spec.octaves > 1) labels.push(`range:${spec.octaves}`);
  return labels;
}

export function memoryKey(variation: string, spec: ScaleOf): string {
  return `${variation}@${scaleKey(spec)}`;
}

export type Memory = Map<string, MemoryItem>;

export function reviewAll(memory: Memory, spec: ExerciseSpec, success: boolean, now: number): void {
  for (const variation of variationsOf(spec)) {
    const key = memoryKey(variation, spec);
    memory.set(key, review(memory.get(key), key, success, now));
  }
}
