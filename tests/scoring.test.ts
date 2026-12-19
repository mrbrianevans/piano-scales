import { describe, expect, test } from "bun:test";
import { expectedSteps } from "../src/exercise/expected.ts";
import { floorSpec } from "../src/exercise/ladders.ts";
import type { ExerciseSpec } from "../src/exercise/spec.ts";
import { scoreAttempt, velocityBin } from "../src/scoring/score.ts";
import type { PlayedNote } from "../src/storage/types.ts";

const spec: ExerciseSpec = { ...floorSpec(80), tempo: { bpm: 80, subdivision: "quaver" } };

interface Options {
  bpmFactor?: number;
  jitterMs?: number;
  velocity?: (i: number, n: number) => number;
  /** Fraction of the note interval each note is held. */
  hold?: number;
  transform?: (pitches: number[], i: number) => number[] | undefined;
  confidence?: number;
}

/** A synthetic performance of the exercise, with controlled flaws. */
function perform(s: ExerciseSpec, o: Options = {}): PlayedNote[] {
  const steps = expectedSteps(s, 88);
  const msPerBeat = 60000 / (s.tempo.bpm * (o.bpmFactor ?? 1));
  const notes: PlayedNote[] = [];
  steps.forEach((step, i) => {
    const pitches = o.transform ? o.transform(step.pitches, i) : step.pitches;
    for (const pitch of pitches ?? []) {
      const jitter = o.jitterMs ? Math.sin(i * 12.9898) * o.jitterMs : 0;
      const onMs = 1000 + step.beat * msPerBeat + jitter;
      const velocity = o.velocity ? o.velocity(i, steps.length) : 70;
      notes.push({
        pitch,
        onMs,
        offMs: onMs + step.durationBeats * msPerBeat * (o.hold ?? 1),
        velocityBin: velocityBin(velocity),
        confidence: o.confidence ?? 1,
      });
    }
  });
  return notes;
}

const score = (s: ExerciseSpec, notes: PlayedNote[], source: "midi" | "mic" = "midi") => {
  const result = scoreAttempt(s, 88, notes, source);
  if ("unreliable" in result) throw new Error(result.unreliable);
  return result.scores;
};

describe("scoring by alignment", () => {
  test("a clean performance succeeds", () => {
    const scores = score(spec, perform(spec, { jitterMs: 6 }));
    expect(scores.success).toBe(true);
    expect(scores.pitch).toBeCloseTo(1, 2);
    expect(scores.playedBpm).toBeCloseTo(80, 0);
  });

  test("a wrong note and a missed note are both found without shifting the rest", () => {
    const notes = perform(spec);
    const wrong = notes.map((n, i) => (i === 3 ? { ...n, pitch: n.pitch + 1 } : n));
    const missed = notes.filter((_, i) => i !== 6);
    expect(score(spec, wrong).pitch).toBeLessThan(0.95);
    expect(score(spec, missed).pitch).toBeLessThan(0.99);
    expect(score(spec, wrong).pitch).toBeGreaterThan(0.8);
    expect(score(spec, missed).pitch).toBeGreaterThan(0.8);
    expect(score(spec, wrong).success).toBe(false);
  });

  test("playing too slowly fails on tempo, not on notes", () => {
    const scores = score(spec, perform(spec, { bpmFactor: 0.6 }));
    expect(scores.pitch).toBeCloseTo(1, 2);
    expect(scores.tempo).toBe(0);
    expect(scores.success).toBe(false);
    expect(scores.playedBpm).toBeCloseTo(48, 0);
  });

  test("uneven timing lowers evenness", () => {
    const steady = score(spec, perform(spec, { jitterMs: 5 })).evenness!;
    const rough = score(spec, perform(spec, { jitterMs: 150 })).evenness!;
    expect(steady).toBeGreaterThan(0.8);
    expect(rough).toBeLessThan(0.5);
  });

  test("swing is judged against the swung pattern, not a straight one", () => {
    const swung: ExerciseSpec = { ...spec, rhythm: "swung" };
    expect(score(swung, perform(swung)).evenness).toBeGreaterThan(0.9);
    const straight = perform(spec);
    expect(score(swung, straight).evenness!).toBeLessThan(score(swung, perform(swung)).evenness!);
  });

  test("articulation: held notes are legato, short notes are staccato", () => {
    const staccato: ExerciseSpec = { ...spec, articulation: "staccato" };
    expect(score(spec, perform(spec, { hold: 1.05 })).articulation).toBe(1);
    expect(score(spec, perform(spec, { hold: 0.3 })).articulation).toBe(0);
    expect(score(staccato, perform(staccato, { hold: 0.3 })).articulation).toBe(1);
  });

  test("crescendo needs a rising velocity; a flat one scores low", () => {
    const cresc: ExerciseSpec = { ...spec, dynamics: "crescendo", direction: "ascending" };
    const rising = score(
      cresc,
      perform(cresc, { velocity: (i, n) => 30 + (90 * i) / n }),
    ).dynamics!;
    const flat = score(cresc, perform(cresc, { velocity: () => 70 })).dynamics!;
    expect(rising).toBeGreaterThan(0.7);
    expect(flat).toBeLessThan(0.4);
  });

  test("two hands: chords align, and a missing hand is a pitch error", () => {
    const together: ExerciseSpec = {
      ...spec,
      hands: "together",
      tempo: { bpm: 60, subdivision: "quaver" },
    };
    expect(score(together, perform(together, { jitterMs: 10 })).success).toBe(true);
    const rightOnly = perform(together, { transform: (p) => [p[1]!] });
    expect(score(together, rightOnly).pitch).toBeLessThan(0.75);
  });
});

describe("microphone scoring", () => {
  test("octave doublings from the transcriber are not wrong notes", () => {
    const doubled = perform(spec, { transform: (p) => [p[0]!, p[0]! + 12], confidence: 0.8 });
    expect(score(spec, doubled, "mic").pitch).toBeGreaterThan(0.95);
  });

  test("poor signal is reported as unreliable instead of given a low score", () => {
    const faint = perform(spec, { confidence: 0.2 });
    expect("unreliable" in scoreAttempt(spec, 88, faint, "mic")).toBe(true);
    expect("unreliable" in scoreAttempt(spec, 88, [], "mic")).toBe(true);
  });

  test("absolute dynamics and touch do not decide success", () => {
    const loud = perform(spec, { velocity: () => 110, hold: 0.3, confidence: 0.9 });
    const scores = score({ ...spec, dynamics: "pp" }, loud, "mic");
    expect(scores.dynamics).toBeUndefined();
    expect(scores.success).toBe(true);
  });
});
