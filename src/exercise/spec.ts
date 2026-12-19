import type { PitchClass } from "../music/notes.ts";
import type { ScaleType } from "../music/scales.ts";

export const OCTAVES = [1, 2, 3, 4] as const;
export type Octaves = (typeof OCTAVES)[number];

export const DIRECTIONS = ["ascending", "descending", "both"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const ARTICULATIONS = ["legato", "staccato"] as const;
export type Articulation = (typeof ARTICULATIONS)[number];

export const RHYTHMS = ["straight", "swung"] as const;
export type Rhythm = (typeof RHYTHMS)[number];

/** Hand motion. Contrary motion always uses both hands, so it cannot be single-handed. */
export const HANDS = ["right", "left", "together", "contrary"] as const;
export type Hands = (typeof HANDS)[number];

export const DYNAMICS = ["pp", "p", "mp", "mf", "f", "ff", "crescendo", "decrescendo"] as const;
export type Dynamics = (typeof DYNAMICS)[number];

/** The note value played against a crotchet beat. */
export const SUBDIVISIONS = ["quaver", "triplet", "semiquaver"] as const;
export type Subdivision = (typeof SUBDIVISIONS)[number];

export const KEYBOARD_SIZES = [61, 76, 88] as const;
export type KeyboardSize = (typeof KEYBOARD_SIZES)[number];

/** "crotchet = bpm, playing <subdivision>s". The beat is always a crotchet. */
export interface Tempo {
  bpm: number;
  subdivision: Subdivision;
}

/** One concrete exercise: a point in the space of practice dimensions. */
export interface ExerciseSpec {
  tonic: PitchClass;
  scaleType: ScaleType;
  octaves: Octaves;
  direction: Direction;
  articulation: Articulation;
  rhythm: Rhythm;
  hands: Hands;
  dynamics: Dynamics;
  tempo: Tempo;
}

export function notesPerBeat(subdivision: Subdivision): number {
  return { quaver: 2, triplet: 3, semiquaver: 4 }[subdivision];
}

/** Stable identifier for a spec, used for equality and grouping. */
export function specId(spec: ExerciseSpec): string {
  return [
    spec.tonic,
    spec.scaleType,
    spec.octaves,
    spec.direction,
    spec.articulation,
    spec.rhythm,
    spec.hands,
    spec.dynamics,
    spec.tempo.bpm,
    spec.tempo.subdivision,
  ].join("|");
}

export function sameSpec(a: ExerciseSpec, b: ExerciseSpec): boolean {
  return specId(a) === specId(b);
}

export function isTwoHanded(hands: Hands): boolean {
  return hands === "together" || hands === "contrary";
}
