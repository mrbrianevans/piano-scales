/**
 * Difficulty ladders. Each dimension has an ordered ladder, expressed as prior
 * difficulties in logits. These are only priors: the player's own data adjusts them.
 */
import type { PitchClass } from "../music/notes.ts";
import { isMinor, type ScaleType } from "../music/scales.ts";
import type {
  Articulation,
  Direction,
  Dynamics,
  ExerciseSpec,
  Hands,
  Octaves,
  Rhythm,
} from "./spec.ts";
import { notesPerSecond } from "./tempo.ts";

export const RANGE_PRIOR: Record<Octaves, number> = { 1: 0, 2: 0.8, 3: 1.5, 4: 2.1 };

/** Single hand, then together, then contrary. Right and left are tracked separately. */
export const HANDS_LADDER: readonly Hands[] = ["right", "left", "together", "contrary"];
export const HANDS_PRIOR: Record<Hands, number> = {
  right: 0,
  left: 0.3,
  together: 1.2,
  contrary: 2,
};

/** mf, then p and f, then pp and ff, then crescendo and decrescendo. */
export const DYNAMICS_LADDER: readonly Dynamics[] = [
  "mf",
  "mp",
  "p",
  "f",
  "pp",
  "ff",
  "crescendo",
  "decrescendo",
];
export const DYNAMICS_PRIOR: Record<Dynamics, number> = {
  mf: 0,
  mp: 0.15,
  p: 0.3,
  f: 0.3,
  pp: 0.7,
  ff: 0.7,
  crescendo: 1,
  decrescendo: 1,
};

export const ARTICULATION_PRIOR: Record<Articulation, number> = { legato: 0, staccato: 0.7 };
export const RHYTHM_PRIOR: Record<Rhythm, number> = { straight: 0, swung: 0.6 };
export const DIRECTION_PRIOR: Record<Direction, number> = {
  both: 0,
  ascending: 0,
  descending: 0.15,
};
export const TYPE_PRIOR: Record<ScaleType, number> = {
  major: 0,
  naturalMinor: 0.4,
  harmonicMinor: 0.7,
  melodicMinor: 0.9,
  chromatic: 0.6,
};

/** Sharps or flats in the key signature, whichever is fewer, indexed by major tonic. */
const MAJOR_ACCIDENTALS = [0, 5, 2, 3, 4, 1, 6, 1, 4, 3, 2, 5] as const;

/** Key signature size for a scale; a minor scale uses its relative major's signature. */
export function accidentals(tonic: PitchClass, type: ScaleType): number {
  const major = isMinor(type) ? (tonic + 3) % 12 : tonic;
  return MAJOR_ACCIDENTALS[major]!;
}

export const KEY_PRIOR_PER_ACCIDENTAL = 0.15;

/** Tempo difficulty is per doubling of note rate relative to the minimum tempo. */
export const TEMPO_PRIOR_SLOPE = 2.5;
const REFERENCE_NPS = (50 * 2) / 60;

/** log2 of the note rate against crotchet = 50 playing quavers. */
export function tempoFeature(spec: ExerciseSpec): number {
  return Math.log2(notesPerSecond(spec) / REFERENCE_NPS);
}

export interface Component {
  id: string;
  /** How strongly the exercise exercises this component (1, or the tempo feature). */
  x: number;
  /** Prior difficulty per unit of x, in logits. */
  prior: number;
  /** Prior variance of the personal offset. */
  spread: number;
}

const OFFSET_SPREAD = 0.6;
const SLOPE_SPREAD = 0.25;

/**
 * The components an exercise exercises. Reference values (one octave, right hand,
 * legato, straight, mf, major) add nothing, so they are absorbed by the global ability.
 */
export function componentsOf(spec: ExerciseSpec): Component[] {
  const parts: Component[] = [];
  const add = (id: string, prior: number, x = 1, spread = OFFSET_SPREAD) => {
    parts.push({ id, x, prior, spread });
  };
  if (spec.octaves > 1) add(`range:${spec.octaves}`, RANGE_PRIOR[spec.octaves]);
  if (spec.hands !== "right") add(`hands:${spec.hands}`, HANDS_PRIOR[spec.hands]);
  if (spec.articulation === "staccato") add("articulation:staccato", ARTICULATION_PRIOR.staccato);
  if (spec.rhythm === "swung") add("rhythm:swung", RHYTHM_PRIOR.swung);
  if (spec.dynamics !== "mf") add(`dynamics:${spec.dynamics}`, DYNAMICS_PRIOR[spec.dynamics]);
  if (spec.direction === "descending") add("direction:descending", DIRECTION_PRIOR.descending);
  if (spec.scaleType !== "major") add(`type:${spec.scaleType}`, TYPE_PRIOR[spec.scaleType]);
  const n = spec.scaleType === "chromatic" ? 0 : accidentals(spec.tonic, spec.scaleType);
  if (n > 0) {
    const minor = isMinor(spec.scaleType) ? "m" : "";
    add(`key:${spec.tonic}${minor}`, n * KEY_PRIOR_PER_ACCIDENTAL);
  }
  const x = tempoFeature(spec);
  add("tempo", TEMPO_PRIOR_SLOPE, x, SLOPE_SPREAD);
  if (spec.articulation === "staccato") add("tempo:staccato", 0.6, x, SLOPE_SPREAD);
  if (spec.hands === "together" || spec.hands === "contrary") {
    add("tempo:two-hands", 0.5, x, SLOPE_SPREAD);
  }
  return parts;
}

/** Total prior demand of an exercise, in logits. Used to order exercises by difficulty. */
export function demand(spec: ExerciseSpec): number {
  return componentsOf(spec).reduce((sum, c) => sum + c.prior * c.x, 0);
}

/** The easiest exercise: C major, one octave, one hand, legato, straight, mf, minimum tempo. */
export function floorSpec(minBpm: number): ExerciseSpec {
  return {
    tonic: 0,
    scaleType: "major",
    octaves: 1,
    direction: "both",
    articulation: "legato",
    rhythm: "straight",
    hands: "right",
    dynamics: "mf",
    tempo: { bpm: minBpm, subdivision: "quaver" },
  };
}
