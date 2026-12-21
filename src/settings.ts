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
  type ExerciseSpec,
} from "./exercise/spec.ts";
import { PITCH_CLASSES, type PitchClass } from "./music/notes.ts";
import { SCALE_TYPES, type ScaleType } from "./music/scales.ts";

/** A scale is a starting note plus a scale type. */
export interface ScaleRef {
  tonic: PitchClass;
  scaleType: ScaleType;
}

/**
 * Where a session's scales come from: the chosen scale types in every enabled key, or a
 * hand-picked list of scales.
 */
export const POOLS = ["types", "curated"] as const;
export type Pool = (typeof POOLS)[number];

export const POOL_LABELS: Record<Pool, string> = {
  types: "Chosen scale types, in every enabled key",
  curated: "Curated list",
};

export type MinorForm = Extract<ScaleType, "naturalMinor" | "harmonicMinor" | "melodicMinor">;
export const MINOR_FORMS: readonly MinorForm[] = ["naturalMinor", "harmonicMinor", "melodicMinor"];

/** How the app listens: not at all (unmarked practice), a MIDI keyboard, or the microphone. */
export type Listening = "off" | "midi" | "mic";

/** Maps microphone amplitude to MIDI-like velocity for one room and microphone. */
export interface MicCalibration {
  /** Input level (RMS) of the quiet room. */
  noiseRms: number;
  /** Transcription amplitudes measured for a soft and a loud note. */
  softAmplitude: number;
  loudAmplitude: number;
  /** Peak input levels for the soft and loud notes. */
  softRms: number;
  loudRms: number;
  calibratedAt: number;
}

/** A named set of session options the player can reload. */
export interface Preset {
  name: string;
  config: SessionConfig;
}

export const ORDERS = ["random", "fifths", "fourths"] as const;
export type Order = (typeof ORDERS)[number];

export const KEY_SELECTIONS = ["all", "naturals", "custom"] as const;
export type KeySelection = (typeof KEY_SELECTIONS)[number];

/** Hard filters on what a session may contain. */
export interface Limits {
  noStaccato: boolean;
  noSwing: boolean;
  maxOctaves?: Octaves;
  hands?: Hands;
  tempoCap?: number;
  dynamics?: Dynamics;
}

export interface SessionConfig {
  /** Scale types to practise, chosen per session; ignored with a curated list. */
  scaleTypes: ScaleType[];
  length: { mode: "minutes" | "scales"; value: number };
  order: Order;
  /** Start of a circle order; when absent, the saved cursor is used. */
  startKey?: PitchClass;
  keys: KeySelection;
  customKeys: PitchClass[];
  limits: Limits;
  /** 0 (maintain) to 1 (stretch): how many slots carry a variation. */
  challenge: number;
}

export const DEFAULT_SESSION: SessionConfig = {
  scaleTypes: ["major", "naturalMinor"],
  length: { mode: "minutes", value: 10 },
  order: "random",
  keys: "all",
  customKeys: [],
  limits: { noStaccato: false, noSwing: false },
  challenge: 0.5,
};

export type PlacementStatus = "pending" | "running" | "done" | "skipped";

export interface Settings {
  keyboardSize: KeyboardSize;
  pool: Pool;
  /** Tonics allowed when practising by scale type. */
  enabledKeys: PitchClass[];
  curated: ScaleRef[];
  octaves: Octaves[];
  directions: Direction[];
  articulations: Articulation[];
  rhythms: Rhythm[];
  hands: Hands[];
  dynamics: Dynamics[];
  subdivisions: Subdivision[];
  /** Lowest tempo ever asked for, crotchet = this. */
  minTempo: number;
  /** Seconds between attempts, used for time estimates in unmarked mode. */
  overheadSeconds: number;
  /** Relative minors share the major's key signature; parallel minors share its tonic. */
  minorMode: "relative" | "parallel";
  session: SessionConfig;
  /** Next position on the circle of fifths and of fourths. */
  cursors: { fifths: number; fourths: number };
  listening: Listening;
  audibleClick: boolean;
  countInBeats: number;
  placement: { status: PlacementStatus; sessionId?: string; declared?: ExerciseSpec };
  micCalibration?: MicCalibration;
  midiInputId?: string;
  /** Saved session options. */
  presets: Preset[];
  /** How many recent microphone recordings to keep for rescoring; 0 keeps none. */
  keepRecordings: number;
}

export const DEFAULT_SETTINGS: Settings = {
  keyboardSize: 88,
  pool: "types",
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
  minTempo: 50,
  overheadSeconds: 12,
  minorMode: "relative",
  session: DEFAULT_SESSION,
  cursors: { fifths: 0, fourths: 0 },
  listening: "off",
  audibleClick: false,
  countInBeats: 4,
  placement: { status: "pending" },
  presets: [],
  keepRecordings: 0,
};

/** Fills in any fields missing from stored settings, e.g. after an upgrade. */
export function withDefaults(stored: Partial<Settings> | undefined): Settings {
  const merged = { ...DEFAULT_SETTINGS, ...stored };
  return {
    ...merged,
    // Older versions had majors, minors and mixed pools; scale types are now per session.
    pool: POOLS.includes(merged.pool) ? merged.pool : "types",
    session: withSessionDefaults(stored?.session),
    cursors: { ...DEFAULT_SETTINGS.cursors, ...stored?.cursors },
    placement: { ...DEFAULT_SETTINGS.placement, ...stored?.placement },
    presets: (stored?.presets ?? []).map((p) => ({ ...p, config: withSessionDefaults(p.config) })),
  };
}

/** Fills in session options added since a session config or preset was saved. */
export function withSessionDefaults(config: Partial<SessionConfig> | undefined): SessionConfig {
  const merged = {
    ...DEFAULT_SESSION,
    ...config,
    limits: { ...DEFAULT_SESSION.limits, ...config?.limits },
  };
  if (!merged.scaleTypes.length) merged.scaleTypes = DEFAULT_SESSION.scaleTypes;
  return merged;
}

/** The scales the player has chosen to practise from. */
export function scalePool(settings: Settings): ScaleRef[] {
  if (settings.pool === "curated") return settings.curated;
  const types = SCALE_TYPES.filter((t) => settings.session.scaleTypes.includes(t));
  return types.flatMap((scaleType) => settings.enabledKeys.map((tonic) => ({ tonic, scaleType })));
}
