import { describe, expect, test } from "bun:test";
import { describeSpec } from "../src/exercise/describe.ts";
import { expectedDurationMs, expectedSteps, velocityAt } from "../src/exercise/expected.ts";
import { KEYBOARD_RANGE, layout, spanSemitones } from "../src/exercise/layout.ts";
import { evaluateRules } from "../src/exercise/rules.ts";
import type { ExerciseSpec } from "../src/exercise/spec.ts";
import { MAX_BPM, maxBpm } from "../src/exercise/tempo.ts";

const base: ExerciseSpec = {
  tonic: 0,
  scaleType: "major",
  octaves: 2,
  direction: "both",
  articulation: "legato",
  rhythm: "straight",
  hands: "together",
  dynamics: "mf",
  tempo: { bpm: 80, subdivision: "quaver" },
};
const spec = (over: Partial<ExerciseSpec>): ExerciseSpec => ({ ...base, ...over });

describe("layout", () => {
  test("hands together sit an octave apart around middle C", () => {
    const parts = layout(base, 88)!;
    expect(parts.map((p) => p.pitches[0])).toEqual([48, 60]);
  });

  test("contrary motion spans twice the range", () => {
    const parts = layout(spec({ hands: "contrary", direction: "ascending", octaves: 2 }), 88)!;
    expect(spanSemitones(parts)).toBe(48);
    const [left, right] = parts;
    expect(left!.pitches[0]).toBe(right!.pitches[0]!);
    expect(left!.pitches.at(-1)).toBe(36);
    expect(right!.pitches.at(-1)).toBe(84);
  });

  test("contrary motion inward ends on the shared tonic", () => {
    const [left, right] = layout(spec({ hands: "contrary", direction: "descending" }), 88)!;
    expect(left!.pitches.at(-1)).toBe(right!.pitches.at(-1)!);
  });

  test("shifts down to fit a smaller keyboard", () => {
    const parts = layout(spec({ hands: "right", octaves: 4, direction: "ascending" }), 61)!;
    const { high } = KEYBOARD_RANGE[61];
    expect(Math.max(...parts[0]!.pitches)).toBeLessThanOrEqual(high);
  });

  test("returns undefined when nothing fits", () => {
    expect(layout(spec({ hands: "contrary", octaves: 4 }), 88)).toBeUndefined();
  });
});

describe("rules", () => {
  const ctx88 = { keyboardSize: 88 as const };
  const ctx61 = { keyboardSize: 61 as const };

  test("a typical exercise is valid", () => {
    expect(evaluateRules(base, ctx88)).toEqual({ valid: true, violations: [], weight: 1 });
  });

  test("caps contrary motion at 3 octaves, 2 on 61 keys", () => {
    const c3 = spec({ hands: "contrary", octaves: 3 });
    expect(evaluateRules(c3, ctx88).valid).toBe(true);
    expect(evaluateRules(c3, ctx61).violations).toContain("contrary-range");
    expect(evaluateRules(spec({ hands: "contrary", octaves: 4 }), ctx88).violations).toContain(
      "contrary-range",
    );
  });

  test("four octaves hands together does not fit every key on 61 keys", () => {
    const f4 = spec({ tonic: 5, octaves: 4 });
    expect(evaluateRules(f4, ctx61).violations).toContain("fits-keyboard");
  });

  test("staccato swung is allowed with low weight", () => {
    const r = evaluateRules(spec({ articulation: "staccato", rhythm: "swung" }), ctx88);
    expect(r.valid).toBe(true);
    expect(r.weight).toBeLessThan(0.5);
  });

  test("no swung triplets", () => {
    const s = spec({ rhythm: "swung", tempo: { bpm: 60, subdivision: "triplet" } });
    expect(evaluateRules(s, ctx88).violations).toContain("swing-needs-pairs");
  });

  test("metronome marking never exceeds the metronome", () => {
    expect(maxBpm(spec({ hands: "right", octaves: 1 }), "quaver")).toBe(MAX_BPM);
  });

  test("tempo ceiling drops with range and hands", () => {
    const easy = maxBpm(spec({ hands: "right", octaves: 1 }), "semiquaver");
    const hard = maxBpm(spec({ hands: "together", octaves: 4 }), "semiquaver");
    expect(hard).toBeLessThan(easy);
    const tooFast = spec({ tempo: { bpm: easy + 40, subdivision: "semiquaver" } });
    expect(evaluateRules(tooFast, ctx88).violations).toContain("tempo-ceiling");
    const tooSlow = spec({ tempo: { bpm: 20, subdivision: "quaver" } });
    expect(evaluateRules(tooSlow, ctx88).violations).toContain("tempo-ceiling");
  });
});

describe("expected steps", () => {
  test("one step per note with both hands' pitches", () => {
    const steps = expectedSteps(base, 88);
    expect(steps).toHaveLength(29);
    expect(steps[0]!.pitches).toEqual([48, 60]);
    expect(steps[1]!.beat).toBe(0.5);
  });

  test("swing makes the first of each pair longer", () => {
    const steps = expectedSteps(spec({ rhythm: "swung" }), 88);
    expect(steps[1]!.beat).toBeCloseTo(2 / 3);
    expect(steps[2]!.beat).toBeCloseTo(1);
  });

  test("crescendo peaks at the top when going up and down", () => {
    expect(velocityAt("crescendo", "both", 0, 15)).toBeLessThan(
      velocityAt("crescendo", "both", 7, 15),
    );
    expect(velocityAt("crescendo", "both", 14, 15)).toBe(velocityAt("crescendo", "both", 0, 15));
    expect(velocityAt("decrescendo", "ascending", 14, 15)).toBeLessThan(
      velocityAt("decrescendo", "ascending", 0, 15),
    );
  });

  test("duration follows tempo", () => {
    const s = spec({
      hands: "right",
      octaves: 1,
      direction: "ascending",
      tempo: { bpm: 60, subdivision: "quaver" },
    });
    // 8 quavers at crotchet = 60 last 4 seconds.
    expect(expectedDurationMs(s, 88)).toBe(4000);
  });
});

test("describes a spec", () => {
  expect(describeSpec(base)).toBe(
    "C major · 2 octaves · up and down · hands together · legato · straight · mf · crotchet = 80, playing quavers",
  );
});
