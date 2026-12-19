import { layout } from "./layout.ts";
import {
  type Direction,
  type Dynamics,
  type ExerciseSpec,
  type KeyboardSize,
  notesPerBeat,
} from "./spec.ts";

/** Target MIDI velocities for fixed dynamic levels. */
export const DYNAMIC_VELOCITY = { pp: 30, p: 45, mp: 60, mf: 75, f: 92, ff: 110 } as const;

/** One moment in the exercise: the pitches struck together and when. */
export interface ExpectedStep {
  /** Time from the first note, in beats (crotchets). */
  beat: number;
  /** Pitches struck at this step, ascending; two when both hands play. */
  pitches: number[];
  /** Target velocity for this step. */
  velocity: number;
  /** Time until the next step, in beats; used to judge articulation. */
  durationBeats: number;
}

/** Beat position of note `i`. Swing lengthens the first of each pair to 2/3 of the pair. */
export function beatOf(i: number, spec: ExerciseSpec): number {
  const perBeat = notesPerBeat(spec.tempo.subdivision);
  if (spec.rhythm === "straight") return i / perBeat;
  const pair = 2 / perBeat;
  return Math.floor(i / 2) * pair + (i % 2) * pair * (2 / 3);
}

/**
 * Target velocity for step `i` of `n`. Crescendo and decrescendo run across the whole
 * exercise; when it goes up and back down, they peak (or dip) at the top.
 */
export function velocityAt(dynamics: Dynamics, direction: Direction, i: number, n: number): number {
  if (dynamics !== "crescendo" && dynamics !== "decrescendo") return DYNAMIC_VELOCITY[dynamics];
  const last = Math.max(1, n - 1);
  const phase = direction === "both" ? 1 - Math.abs(i - last / 2) / (last / 2) : i / last;
  const [from, to] =
    dynamics === "crescendo"
      ? [DYNAMIC_VELOCITY.p, DYNAMIC_VELOCITY.f]
      : [DYNAMIC_VELOCITY.f, DYNAMIC_VELOCITY.p];
  return Math.round(from + (to - from) * phase);
}

/** The sequence of steps a perfect performance would contain. */
export function expectedSteps(spec: ExerciseSpec, keyboard: KeyboardSize): ExpectedStep[] {
  const parts = layout(spec, keyboard);
  if (!parts) throw new Error("Exercise does not fit on the keyboard");
  const n = parts[0]!.pitches.length;
  const steps: ExpectedStep[] = [];
  for (let i = 0; i < n; i++) {
    const beat = beatOf(i, spec);
    const next = i + 1 < n ? beatOf(i + 1, spec) : beat + 1 / notesPerBeat(spec.tempo.subdivision);
    steps.push({
      beat,
      pitches: parts.map((p) => p.pitches[i]!).sort((a, b) => a - b),
      velocity: velocityAt(spec.dynamics, spec.direction, i, n),
      durationBeats: next - beat,
    });
  }
  return steps;
}

/** Milliseconds from the first note to the end of the last, at the target tempo. */
export function expectedDurationMs(spec: ExerciseSpec, keyboard: KeyboardSize): number {
  const last = expectedSteps(spec, keyboard).at(-1)!;
  return ((last.beat + last.durationBeats) * 60000) / spec.tempo.bpm;
}
