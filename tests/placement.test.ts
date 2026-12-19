import { describe, expect, test } from "bun:test";
import type { ExerciseSpec } from "../src/exercise/spec.ts";
import {
  type PlacementState,
  currentProbe,
  recordProbe,
  remainingEstimate,
  startPlacement,
} from "../src/scheduler/placement.ts";
import { DEFAULT_SETTINGS, type Settings } from "../src/settings.ts";

const bounds = { minBpm: 50 };

/** Runs placement against a simulated player who passes whatever `can` accepts. */
function run(can: (spec: ExerciseSpec) => boolean, settings: Settings = DEFAULT_SETTINGS) {
  let st: PlacementState = startPlacement(settings, bounds);
  const probes: ExerciseSpec[] = [];
  for (let i = 0; i < 50 && !st.done; i++) {
    const probe = currentProbe(st)!;
    probes.push(probe);
    st = recordProbe(st, can(probe), settings, bounds);
  }
  return { st, probes };
}

describe("placement", () => {
  test("starts at the floor", () => {
    const st = startPlacement(DEFAULT_SETTINGS, bounds);
    expect(currentProbe(st)).toMatchObject({
      tonic: 0,
      scaleType: "major",
      octaves: 1,
      hands: "right",
      articulation: "legato",
      rhythm: "straight",
      dynamics: "mf",
      tempo: { bpm: 52 },
    });
  });

  test("stops at once when even the floor fails", () => {
    const { st, probes } = run(() => false);
    expect(st.done).toBe(true);
    expect(probes).toHaveLength(1);
    expect(st.level.octaves).toBe(1);
  });

  test("finds a two-octave, hands-together, moderate-tempo player in about 10-15 attempts", () => {
    const { st, probes } = run(
      (s) =>
        s.octaves <= 2 &&
        s.hands !== "contrary" &&
        s.tempo.bpm <= 84 &&
        s.articulation === "legato" &&
        s.rhythm === "straight",
    );
    expect(st.done).toBe(true);
    expect(st.level.octaves).toBe(2);
    expect(st.level.hands).toBe("together");
    expect(st.level.tempo.bpm).toBeGreaterThanOrEqual(76);
    expect(st.level.tempo.bpm).toBeLessThanOrEqual(84);
    expect(probes.length).toBeGreaterThanOrEqual(8);
    expect(probes.length).toBeLessThanOrEqual(18);
    // One probe each for the other dimensions, and keys come last.
    expect(probes.filter((p) => p.articulation === "staccato")).toHaveLength(1);
    expect(probes.filter((p) => p.rhythm === "swung")).toHaveLength(1);
    expect(probes.at(-1)!.tonic !== 0 || probes.at(-1)!.scaleType !== "major").toBe(true);
  });

  test("allows at most two failures per dimension", () => {
    const { probes } = run((s) => s.octaves === 1 && s.hands === "right" && s.tempo.bpm <= 52);
    const rangeFails = probes.filter((p) => p.octaves > 1).length;
    expect(rangeFails).toBeLessThanOrEqual(2);
  });

  test("respects the player's settings", () => {
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      octaves: [1, 2],
      hands: ["right", "left"],
      articulations: ["legato"],
      rhythms: ["straight"],
    };
    const { probes } = run(() => true, settings);
    for (const p of probes) {
      expect(p.octaves).toBeLessThanOrEqual(2);
      expect(["right", "left"]).toContain(p.hands);
      expect(p.articulation).toBe("legato");
      expect(p.rhythm).toBe("straight");
    }
  });

  test("estimates what is left", () => {
    const st = startPlacement(DEFAULT_SETTINGS, bounds);
    expect(remainingEstimate(st)).toBeGreaterThan(5);
    const { st: end } = run(() => true);
    expect(remainingEstimate(end)).toBe(0);
  });
});
