import { type ExerciseSpec, type Hands, notesPerBeat } from "./spec.ts";

export const MIN_BPM = 40;
/** Top of a standard metronome; faster passages use a smaller note value instead. */
export const MAX_BPM = 208;

/** Fastest note rate (notes per second) for the easiest configuration. */
const BASE_MAX_NPS = 12;

const OCTAVE_FACTOR = { 1: 1, 2: 0.95, 3: 0.9, 4: 0.85 } as const;
const HANDS_FACTOR: Record<Hands, number> = {
  right: 1,
  left: 0.95,
  together: 0.85,
  contrary: 0.85,
};

/** Ceiling on note rate: scales down with octave range and harder hand configurations. */
export function maxNotesPerSecond(spec: Omit<ExerciseSpec, "tempo">): number {
  let nps = BASE_MAX_NPS * OCTAVE_FACTOR[spec.octaves] * HANDS_FACTOR[spec.hands];
  if (spec.articulation === "staccato") nps *= 0.85;
  if (spec.scaleType === "chromatic") nps *= 0.95;
  return nps;
}

export function maxBpm(
  spec: Omit<ExerciseSpec, "tempo">,
  subdivision: ExerciseSpec["tempo"]["subdivision"],
): number {
  return Math.min(MAX_BPM, Math.floor((maxNotesPerSecond(spec) * 60) / notesPerBeat(subdivision)));
}

export function notesPerSecond(spec: ExerciseSpec): number {
  return (spec.tempo.bpm * notesPerBeat(spec.tempo.subdivision)) / 60;
}

/** Tempos are offered in metronome-friendly steps of 4 bpm. */
export function roundBpm(bpm: number): number {
  return Math.round(bpm / 4) * 4;
}
