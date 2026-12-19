import { scaleName } from "../music/scales.ts";
import type {
  Articulation,
  Direction,
  Dynamics,
  ExerciseSpec,
  Hands,
  Rhythm,
  Subdivision,
  Tempo,
} from "./spec.ts";

export const HANDS_LABELS: Record<Hands, string> = {
  together: "hands together",
  right: "right hand",
  left: "left hand",
  contrary: "contrary motion",
};

export const DIRECTION_LABELS: Record<Direction, string> = {
  ascending: "ascending",
  descending: "descending",
  both: "up and down",
};

export const ARTICULATION_LABELS: Record<Articulation, string> = {
  legato: "legato",
  staccato: "staccato",
};

export const RHYTHM_LABELS: Record<Rhythm, string> = { straight: "straight", swung: "swung" };

export const DYNAMICS_LABELS: Record<Dynamics, string> = {
  pp: "pp",
  p: "p",
  mp: "mp",
  mf: "mf",
  f: "f",
  ff: "ff",
  crescendo: "crescendo",
  decrescendo: "decrescendo",
};

export const SUBDIVISION_LABELS: Record<Subdivision, string> = {
  quaver: "quavers",
  triplet: "quaver triplets",
  semiquaver: "semiquavers",
};

export function describeTempo(tempo: Tempo): string {
  return `crotchet = ${tempo.bpm}, playing ${SUBDIVISION_LABELS[tempo.subdivision]}`;
}

export function octavesLabel(octaves: number): string {
  return octaves === 1 ? "1 octave" : `${octaves} octaves`;
}

/** The scale on its own, e.g. "D♭ major". */
export function describeScale(spec: Pick<ExerciseSpec, "tonic" | "scaleType">): string {
  return scaleName(spec.tonic, spec.scaleType);
}

/** One-line summary of every dimension. */
export function describeSpec(spec: ExerciseSpec): string {
  return [
    describeScale(spec),
    octavesLabel(spec.octaves),
    DIRECTION_LABELS[spec.direction],
    HANDS_LABELS[spec.hands],
    ARTICULATION_LABELS[spec.articulation],
    RHYTHM_LABELS[spec.rhythm],
    DYNAMICS_LABELS[spec.dynamics],
    describeTempo(spec.tempo),
  ].join(" · ");
}
