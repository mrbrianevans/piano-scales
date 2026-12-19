import {
  ARTICULATIONS,
  type Articulation,
  DIRECTIONS,
  type Direction,
  DYNAMICS,
  type Dynamics,
  HANDS,
  type Hands,
  type KeyboardSize,
  OCTAVES,
  type Octaves,
  RHYTHMS,
  type Rhythm,
  type Subdivision,
} from "./exercise/spec.ts";
import { PITCH_CLASSES, type PitchClass } from "./music/notes.ts";
import type { ScaleType } from "./music/scales.ts";

/** A scale is a starting note plus a scale type. */
export interface ScaleRef {
  tonic: PitchClass;
  scaleType: ScaleType;
}

/** Selection pools are what the player chooses from, not scale types themselves. */
export const POOLS = ["majors", "minors", "mixed", "curated"] as const;
export type Pool = (typeof POOLS)[number];

export const POOL_LABELS: Record<Pool, string> = {
  majors: "All majors",
  minors: "All minors",
  mixed: "Mixed",
  curated: "Curated list",
};

export type MinorForm = Extract<ScaleType, "naturalMinor" | "harmonicMinor" | "melodicMinor">;
export const MINOR_FORMS: readonly MinorForm[] = ["naturalMinor", "harmonicMinor", "melodicMinor"];

export type InputMethod = "self" | "midi" | "mic";

/** Maps microphone amplitude to MIDI-like velocity for one room and microphone. */
export interface MicCalibration {
  /** Amplitudes measured for a soft and a loud note. */
  softAmplitude: number;
  loudAmplitude: number;
  calibratedAt: number;
}

export interface Weights {
  stretch: number;
  review: number;
  variety: number;
}

export interface Settings {
  keyboardSize: KeyboardSize;
  pool: Pool;
  minorForms: MinorForm[];
  includeChromatic: boolean;
  /** Tonics allowed in the majors, minors and mixed pools. */
  enabledKeys: PitchClass[];
  curated: ScaleRef[];
  octaves: Octaves[];
  directions: Direction[];
  articulations: Articulation[];
  rhythms: Rhythm[];
  hands: Hands[];
  dynamics: Dynamics[];
  subdivisions: Subdivision[];
  weights: Weights;
  /** Success probability the scheduler aims for. */
  targetSuccess: number;
  inputMethod: InputMethod;
  audibleClick: boolean;
  countInBeats: number;
  micCalibration?: MicCalibration;
  midiInputId?: string;
}

export const DEFAULT_SETTINGS: Settings = {
  keyboardSize: 88,
  pool: "mixed",
  minorForms: ["harmonicMinor", "melodicMinor"],
  includeChromatic: true,
  enabledKeys: [...PITCH_CLASSES],
  curated: [
    { tonic: 0, scaleType: "major" },
    { tonic: 7, scaleType: "major" },
    { tonic: 9, scaleType: "harmonicMinor" },
  ],
  octaves: [...OCTAVES],
  directions: [...DIRECTIONS],
  articulations: [...ARTICULATIONS],
  rhythms: [...RHYTHMS],
  hands: [...HANDS],
  dynamics: [...DYNAMICS],
  subdivisions: ["quaver", "semiquaver"],
  weights: { stretch: 0.6, review: 0.3, variety: 0.1 },
  targetSuccess: 0.82,
  inputMethod: "self",
  audibleClick: false,
  countInBeats: 4,
};

/** Fills in any fields missing from stored settings, e.g. after an upgrade. */
export function withDefaults(stored: Partial<Settings> | undefined): Settings {
  return { ...DEFAULT_SETTINGS, ...stored };
}

/** The scales the player has chosen to practise from. */
export function scalePool(settings: Settings): ScaleRef[] {
  if (settings.pool === "curated") return settings.curated;
  const types: ScaleType[] = [];
  if (settings.pool !== "minors") types.push("major");
  if (settings.pool !== "majors") types.push(...settings.minorForms);
  if (settings.pool === "mixed" && settings.includeChromatic) types.push("chromatic");
  return types.flatMap((scaleType) => settings.enabledKeys.map((tonic) => ({ tonic, scaleType })));
}
