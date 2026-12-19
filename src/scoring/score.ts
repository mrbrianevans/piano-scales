/**
 * Scoring by alignment. The app knows which notes are expected, so scoring is mostly
 * aligning what was played against that sequence, not open-ended transcription. MIDI and
 * microphone attempts go through the same pipeline; the microphone is scored more
 * leniently and on fewer dimensions, because audio cannot measure everything reliably.
 */
import { expectedSteps } from "../exercise/expected.ts";
import type { ExerciseSpec, KeyboardSize } from "../exercise/spec.ts";
import { notesPerBeat } from "../exercise/spec.ts";
import type { AttemptSource, PlayedNote, Scores, VelocityBin } from "../storage/types.ts";
import { SCORER_VERSION } from "./version.ts";

export { SCORER_VERSION };

/** Representative velocities for the stored bins: soft, medium, loud. */
export const BIN_VELOCITY = [35, 70, 100] as const;

export function velocityBin(velocity: number): VelocityBin {
  return velocity < 50 ? 0 : velocity < 85 ? 1 : 2;
}

/** Notes within this time are one chord (two hands, played together). */
const CHORD_MS = { midi: 45, mic: 70 } as const;
/** Alignment cost of skipping a step or a played chord; a full mismatch costs 1. */
const GAP_COST = 0.7;
/** Within this tempo error a result counts as on tempo; it falls to zero by the outer bound. */
const TEMPO_TOLERANCE = 0.08;
const TEMPO_OUTER = 0.35;
/** Timing error, relative to one note, at which evenness reaches zero. */
const EVENNESS_SPREAD = 0.3;
const MIN_MIC_CONFIDENCE = 0.35;
const MIN_MIC_NOTES = 3;
const MIN_PAIRS_FOR_TIMING = 4;

export type ScoreResult = { scores: Scores } | { unreliable: string };

interface Chord {
  pitches: number[];
  onMs: number;
  offMs: number;
  velocity: number;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Groups notes that start together into chords, in time order. */
function toChords(notes: PlayedNote[], windowMs: number): Chord[] {
  const sorted = [...notes].sort((a, b) => a.onMs - b.onMs || a.pitch - b.pitch);
  const groups: PlayedNote[][] = [];
  for (const note of sorted) {
    const last = groups.at(-1);
    if (last && note.onMs - last[0]!.onMs <= windowMs) last.push(note);
    else groups.push([note]);
  }
  return groups.map((g) => ({
    pitches: g.map((n) => n.pitch).sort((a, b) => a - b),
    onMs: mean(g.map((n) => n.onMs)),
    offMs: mean(g.map((n) => n.offMs)),
    velocity: mean(g.map((n) => BIN_VELOCITY[n.velocityBin])),
  }));
}

/**
 * Microphone transcription tends to add octave doublings (harmonics, sympathetic strings).
 * An extra note an octave from an expected one is folded into it instead of being a wrong note.
 */
function foldOctaves(pitches: number[], expected: number[]): number[] {
  const folded = pitches.map((p) =>
    expected.includes(p) ? p : (expected.find((e) => Math.abs(e - p) === 12) ?? p),
  );
  return [...new Set(folded)];
}

function jaccard(a: number[], b: number[]): number {
  const shared = a.filter((p) => b.includes(p)).length;
  return shared === 0 ? 0 : shared / (a.length + b.length - shared);
}

interface Pair {
  step: number;
  chord: number;
  /** The chord's pitches after any octave folding. */
  pitches: number[];
}

/** Needleman-Wunsch over steps and chords, so missed and extra notes do not shift everything. */
function align(
  steps: { pitches: number[] }[],
  chords: Chord[],
  lenient: boolean,
): { pairs: Pair[]; playedTotal: number } {
  const n = steps.length;
  const m = chords.length;
  const view = (s: number, c: number) =>
    lenient ? foldOctaves(chords[c]!.pitches, steps[s]!.pitches) : chords[c]!.pitches;
  const cost = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) cost[i]![0] = i * GAP_COST;
  for (let j = 1; j <= m; j++) cost[0]![j] = j * GAP_COST;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sub = 1 - jaccard(view(i - 1, j - 1), steps[i - 1]!.pitches);
      cost[i]![j] = Math.min(
        cost[i - 1]![j - 1]! + sub,
        cost[i - 1]![j]! + GAP_COST,
        cost[i]![j - 1]! + GAP_COST,
      );
    }
  }
  const pairs: Pair[] = [];
  let playedTotal = 0;
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const sub = i > 0 && j > 0 ? 1 - jaccard(view(i - 1, j - 1), steps[i - 1]!.pitches) : Infinity;
    if (i > 0 && j > 0 && cost[i]![j]! === cost[i - 1]![j - 1]! + sub) {
      const pitches = view(i - 1, j - 1);
      playedTotal += pitches.length;
      if (sub < 1) pairs.push({ step: i - 1, chord: j - 1, pitches });
      i--;
      j--;
    } else if (i > 0 && cost[i]![j]! === cost[i - 1]![j]! + GAP_COST) {
      i--;
    } else {
      playedTotal += view(0, j - 1).length;
      j--;
    }
  }
  return { pairs: pairs.reverse(), playedTotal };
}

/** Least-squares line of onset time against expected beat: ms per beat and residuals. */
function fitTiming(points: { beat: number; ms: number }[]) {
  const bx = mean(points.map((p) => p.beat));
  const by = mean(points.map((p) => p.ms));
  let sxy = 0;
  let sxx = 0;
  for (const p of points) {
    sxy += (p.beat - bx) * (p.ms - by);
    sxx += (p.beat - bx) ** 2;
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const intercept = by - slope * bx;
  const residuals = points.map((p) => p.ms - (intercept + slope * p.beat));
  return { msPerBeat: slope, rms: Math.sqrt(mean(residuals.map((r) => r * r))) };
}

function pearson(xs: number[], ys: number[]): number | undefined {
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    syy += (ys[i]! - my) ** 2;
  }
  return sxx === 0 || syy === 0 ? undefined : sxy / Math.sqrt(sxx * syy);
}

/**
 * Scores an attempt. Returns `unreliable` when the input could not hear well enough to
 * judge, in which case the attempt is treated as unmarked rather than given a guessed score.
 */
export function scoreAttempt(
  spec: ExerciseSpec,
  keyboard: KeyboardSize,
  allNotes: PlayedNote[],
  source: AttemptSource,
): ScoreResult {
  const mic = source === "mic";
  const notes = mic ? allNotes.filter((n) => n.confidence >= 0.3) : allNotes;
  if (notes.length === 0) return { unreliable: mic ? "No notes were heard." : "No notes played." };
  const confidence = mic ? mean(notes.map((n) => n.confidence)) : 1;
  if (mic && (notes.length < MIN_MIC_NOTES || confidence < MIN_MIC_CONFIDENCE)) {
    return { unreliable: "Couldn't hear well. Move closer to the piano and try again." };
  }

  const steps = expectedSteps(spec, keyboard);
  const chords = toChords(notes, CHORD_MS[source]);
  const { pairs, playedTotal } = align(steps, chords, mic);

  const expectedTotal = steps.reduce((s, st) => s + st.pitches.length, 0);
  const matched = pairs.reduce(
    (s, p) => s + p.pitches.filter((x) => steps[p.step]!.pitches.includes(x)).length,
    0,
  );
  const pitch =
    playedTotal + expectedTotal === 0 ? 0 : (2 * matched) / (playedTotal + expectedTotal);

  let tempo = 0;
  let evenness = 0;
  let playedBpm: number | undefined;
  if (pairs.length >= MIN_PAIRS_FOR_TIMING) {
    const fit = fitTiming(
      pairs.map((p) => ({ beat: steps[p.step]!.beat, ms: chords[p.chord]!.onMs })),
    );
    if (fit.msPerBeat > 0) {
      playedBpm = 60000 / fit.msPerBeat;
      const off = Math.abs(Math.log(playedBpm / spec.tempo.bpm));
      const inner = Math.log(1 + TEMPO_TOLERANCE);
      const outer = Math.log(1 + TEMPO_OUTER);
      tempo = clamp01(1 - (off - inner) / (outer - inner));
      const noteMs = fit.msPerBeat / notesPerBeat(spec.tempo.subdivision);
      evenness = clamp01(1 - fit.rms / (EVENNESS_SPREAD * noteMs));
    }
  }

  let articulation: number | undefined;
  if (pairs.length >= MIN_PAIRS_FOR_TIMING && playedBpm) {
    const msPerBeat = 60000 / playedBpm;
    const ok = pairs.filter((p) => {
      const step = steps[p.step]!;
      const chord = chords[p.chord]!;
      const duty = (chord.offMs - chord.onMs) / (step.durationBeats * msPerBeat);
      return spec.articulation === "legato" ? duty >= 0.9 : duty <= 0.55;
    });
    articulation = ok.length / pairs.length;
  }

  let dynamics: number | undefined;
  if (pairs.length >= MIN_PAIRS_FOR_TIMING) {
    const velocities = pairs.map((p) => chords[p.chord]!.velocity);
    const trend = spec.dynamics === "crescendo" || spec.dynamics === "decrescendo";
    if (trend) {
      const r = pearson(
        pairs.map((p) => steps[p.step]!.velocity),
        velocities,
      );
      dynamics = r === undefined ? 0.3 : clamp01((r + 0.1) / 0.7);
    } else if (!mic) {
      // Absolute loudness is only meaningful from a MIDI keyboard.
      dynamics = clamp01(1 - Math.abs(mean(velocities) - steps[0]!.velocity) / 45);
    }
  }

  // Only dimensions the input can measure reliably decide success.
  const success =
    pitch >= (mic ? 0.85 : 0.95) &&
    tempo >= 0.5 &&
    evenness >= 0.5 &&
    (mic || articulation === undefined || articulation >= 0.6) &&
    (mic || dynamics === undefined || dynamics >= 0.4);

  const weighted: [number | undefined, number][] = [
    [pitch, 0.4],
    [tempo, 0.15],
    [evenness, 0.25],
    [mic ? undefined : articulation, 0.1],
    [dynamics, 0.1],
  ];
  const present = weighted.filter((w): w is [number, number] => w[0] !== undefined);
  const overall =
    present.reduce((s, [v, w]) => s + v * w, 0) / present.reduce((s, [, w]) => s + w, 0);

  return {
    scores: {
      overall,
      success,
      confidence: mic ? clamp01(confidence) : 1,
      pitch,
      tempo,
      evenness,
      articulation,
      dynamics,
      playedBpm,
    },
  };
}
