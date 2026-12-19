import { expectedSteps } from "../exercise/expected.ts";
import type { ExerciseSpec } from "../exercise/spec.ts";
import { notesPerSecond } from "../exercise/tempo.ts";
import type { Settings } from "../settings.ts";

/** How many retries a slot may use. */
export const RETRY_ALLOWANCE = 2;

/** Notes one hand plays: 14 x octaves + 1 up and down, 7 x octaves + 1 one way. */
export function noteCount(spec: ExerciseSpec, settings: Settings): number {
  return expectedSteps(spec, settings.keyboardSize).length;
}

/**
 * Seconds for one attempt: notes / notes-per-second + count-in + overhead, stretched by the
 * expected number of retries (failure rate x retry allowance).
 */
export function estimateSeconds(
  spec: ExerciseSpec,
  settings: Settings,
  options: { overheadSeconds?: number; failureRate?: number } = {},
): number {
  const { overheadSeconds = settings.overheadSeconds, failureRate = 0.1 } = options;
  const playing = noteCount(spec, settings) / notesPerSecond(spec);
  const countIn = (settings.countInBeats * 60) / spec.tempo.bpm;
  return (playing + countIn + overheadSeconds) * (1 + failureRate * RETRY_ALLOWANCE);
}
