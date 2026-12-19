/**
 * Placement: a short adaptive probe that finds the player's level on first use, or when
 * they ask to recalibrate. Attempts are saved as normal practice, so the model learns from
 * them like any other; this module only decides what to play next.
 *
 * 1. Core dimensions first (range, hands, tempo). Start at the floor. After a success,
 *    jump up two steps; after a failure, bisect between the last pass and the first fail.
 *    Stop when the edge is one step wide, or after two failures on that dimension.
 * 2. Other dimensions (articulation, rhythm, dynamics): one probe each at the core level.
 * 3. Keys last: a few keys from few accidentals to many, at the core level.
 */
import { TYPE_PRIOR, accidentals, floorSpec } from "../exercise/ladders.ts";
import type { ExerciseSpec, Hands } from "../exercise/spec.ts";
import { type ScaleRef, type Settings, scalePool } from "../settings.ts";
import { type Bounds, bpmChoices, validSpec, withBpm } from "./constraints.ts";

export type PlacementStage =
  "octaves" | "hands" | "tempo" | "articulation" | "rhythm" | "dynamics" | "keys";

const STAGES: readonly PlacementStage[] = [
  "octaves",
  "hands",
  "tempo",
  "articulation",
  "rhythm",
  "dynamics",
  "keys",
];

/** At most this many failures on one dimension before moving on. */
export const MAX_FAILS_PER_DIMENSION = 2;
/** Tempo is probed in steps of this many bpm. */
const TEMPO_STEP = 8;
const KEY_PROBES = 3;

export interface PlacementState {
  stage: PlacementStage;
  /** The level found so far on the core dimensions. */
  level: ExerciseSpec;
  /** Candidate exercises for a ladder stage, easiest first, or the probes of a one-off stage. */
  ladder: ExerciseSpec[];
  /** Highest ladder index passed (-1 if none yet), and lowest failed (ladder length if none). */
  lo: number;
  hi: number;
  fails: number;
  /** Ladder index being probed now. */
  index: number;
  attempts: number;
  done: boolean;
}

/** Short words shown while each stage is probed. */
export const STAGE_LABELS: Record<PlacementStage, string> = {
  octaves: "Range",
  hands: "Hands",
  tempo: "Tempo",
  articulation: "Touch",
  rhythm: "Rhythm",
  dynamics: "Dynamics",
  keys: "Keys",
};

const isLadder = (stage: PlacementStage) =>
  stage === "octaves" || stage === "hands" || stage === "tempo";

function floorFor(settings: Settings, bounds: Bounds): ExerciseSpec {
  const hand: Hands = settings.hands.includes("right")
    ? "right"
    : settings.hands.includes("left")
      ? "left"
      : (settings.hands[0] ?? "right");
  return {
    ...floorSpec(Math.ceil(bounds.minBpm / 4) * 4),
    octaves: settings.octaves.toSorted()[0] ?? 1,
    hands: hand,
    direction: settings.directions.includes("both") ? "both" : (settings.directions[0] ?? "both"),
    articulation: settings.articulations.includes("legato")
      ? "legato"
      : (settings.articulations[0] ?? "legato"),
    rhythm: settings.rhythms.includes("straight")
      ? "straight"
      : (settings.rhythms[0] ?? "straight"),
    dynamics: settings.dynamics.includes("mf") ? "mf" : (settings.dynamics[0] ?? "mf"),
  };
}

/** The exercises probed in one stage, starting from the current level. */
function ladderFor(
  stage: PlacementStage,
  level: ExerciseSpec,
  settings: Settings,
  bounds: Bounds,
): ExerciseSpec[] {
  const valid = (specs: ExerciseSpec[]) => specs.filter((s) => validSpec(s, settings));
  switch (stage) {
    case "octaves":
      return valid(settings.octaves.toSorted().map((octaves) => ({ ...level, octaves })));
    case "hands": {
      const order: Hands[] = [level.hands, "together", "contrary"];
      const hands = order.filter((h, i) => settings.hands.includes(h) && order.indexOf(h) === i);
      return valid(hands.map((h) => ({ ...level, hands: h })));
    }
    case "tempo": {
      const choices = bpmChoices(level, bounds);
      const stepped = choices.filter((bpm) => (bpm - choices[0]!) % TEMPO_STEP === 0);
      return valid(stepped.map((bpm) => withBpm(level, bpm)));
    }
    case "articulation":
      return settings.articulations.includes("staccato")
        ? valid([{ ...level, articulation: "staccato" }])
        : [];
    case "rhythm":
      return settings.rhythms.includes("swung") ? valid([{ ...level, rhythm: "swung" }]) : [];
    case "dynamics": {
      const wanted = (["crescendo", "p", "f", "decrescendo"] as const).find((d) =>
        settings.dynamics.includes(d),
      );
      return wanted ? valid([{ ...level, dynamics: wanted }]) : [];
    }
    case "keys":
      return keyProbes(level, settings);
  }
}

/** A few keys spread from few accidentals to many, excluding the one already probed. */
function keyProbes(level: ExerciseSpec, settings: Settings): ExerciseSpec[] {
  const effort = (s: ScaleRef) => accidentals(s.tonic, s.scaleType) + TYPE_PRIOR[s.scaleType];
  const pool = scalePool(settings)
    .filter((s) => !(s.tonic === level.tonic && s.scaleType === level.scaleType))
    .toSorted((a, b) => effort(a) - effort(b));
  if (pool.length === 0) return [];
  const picks = new Set<number>();
  for (let i = 1; i <= KEY_PROBES; i++) {
    picks.add(Math.min(pool.length - 1, Math.round((i / KEY_PROBES) * (pool.length - 1))));
  }
  return [...picks]
    .map((i) => ({ ...level, ...pool[i]! }))
    .map((spec) => fitDown(spec, settings))
    .filter((s): s is ExerciseSpec => s !== undefined);
}

/** Eases range until a moved exercise fits on the keyboard. */
function fitDown(spec: ExerciseSpec, settings: Settings): ExerciseSpec | undefined {
  let s = spec;
  while (!validSpec(s, settings) && s.octaves > 1) {
    s = { ...s, octaves: (s.octaves - 1) as ExerciseSpec["octaves"] };
  }
  return validSpec(s, settings) ? s : undefined;
}

/** Index to probe next on a ladder, or undefined when the edge is found. */
function nextIndex(st: PlacementState): number | undefined {
  const len = st.ladder.length;
  if (!isLadder(st.stage)) return st.index + 1 < len ? st.index + 1 : undefined;
  if (st.fails >= MAX_FAILS_PER_DIMENSION) return undefined;
  if (st.hi >= len) {
    // No failure yet: test the floor first, then jump up two steps at a time.
    if (st.lo < 0) return 0;
    if (st.lo >= len - 1) return undefined;
    return Math.min(len - 1, st.lo + 2);
  }
  if (st.hi - st.lo <= 1) return undefined;
  return Math.floor((st.lo + st.hi) / 2);
}

/** Moves to the next stage that has something to probe. Mutates and returns `st`. */
function enterStage(
  st: PlacementState,
  from: number,
  settings: Settings,
  bounds: Bounds,
): PlacementState {
  for (let i = from; i < STAGES.length; i++) {
    const stage = STAGES[i]!;
    const ladder = ladderFor(stage, st.level, settings, bounds);
    // The first rung of a later ladder is the level already passed.
    const assumed = isLadder(stage) && stage !== "octaves" ? 0 : -1;
    Object.assign(st, { stage, ladder, lo: assumed, hi: ladder.length, fails: 0, index: -1 });
    const index = nextIndex(st);
    if (index !== undefined) {
      st.index = index;
      return st;
    }
  }
  st.done = true;
  return st;
}

export function startPlacement(settings: Settings, bounds: Bounds): PlacementState {
  const level = floorFor(settings, bounds);
  const st: PlacementState = {
    stage: "octaves",
    level,
    ladder: [],
    lo: -1,
    hi: 0,
    fails: 0,
    index: -1,
    attempts: 0,
    done: false,
  };
  return enterStage(st, 0, settings, bounds);
}

/** The exercise to play now, or undefined once placement is over. */
export function currentProbe(st: PlacementState): ExerciseSpec | undefined {
  return st.done ? undefined : st.ladder[st.index];
}

/** Records a result for the current probe and chooses the next one. Returns a new state. */
export function recordProbe(
  prev: PlacementState,
  success: boolean,
  settings: Settings,
  bounds: Bounds,
): PlacementState {
  if (prev.done) return prev;
  const st: PlacementState = { ...prev, attempts: prev.attempts + 1 };
  if (isLadder(st.stage)) {
    if (success) st.lo = st.index;
    else {
      st.hi = Math.min(st.hi, st.index);
      st.fails++;
    }
    const index = nextIndex(st);
    if (index !== undefined) {
      st.index = index;
      return st;
    }
    if (st.lo < 0) {
      // Even the floor was too hard: there is nothing lower to find.
      st.done = true;
      return st;
    }
    st.level = st.ladder[st.lo]!;
  } else {
    const index = nextIndex(st);
    if (index !== undefined) {
      st.index = index;
      return st;
    }
  }
  return enterStage(st, STAGES.indexOf(st.stage) + 1, settings, bounds);
}

/** A rough count of probes still to come, for the progress display. */
export function remainingEstimate(st: PlacementState): number {
  if (st.done) return 0;
  const stage = STAGES.indexOf(st.stage);
  const later = STAGES.slice(stage + 1).reduce(
    (n, s) => n + (s === "keys" ? KEY_PROBES : isLadder(s) ? 3 : 1),
    0,
  );
  const here = isLadder(st.stage) ? Math.max(1, Math.ceil(Math.log2(st.hi - st.lo + 1))) : 1;
  return here + later;
}
