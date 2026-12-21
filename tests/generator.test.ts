import { describe, expect, test } from "bun:test";
import { randomExercise, validShape } from "../src/exercise/generator.ts";
import { evaluateRules } from "../src/exercise/rules.ts";
import { seeded } from "../src/random.ts";
import type { ScaleType } from "../src/music/scales.ts";
import { effectiveSettings } from "../src/scheduler/constraints.ts";
import {
  DEFAULT_SESSION,
  DEFAULT_SETTINGS,
  type Settings,
  scalePool,
  withDefaults,
} from "../src/settings.ts";

describe("scale pools", () => {
  const withTypes = (scaleTypes: ScaleType[], extra: Partial<Settings> = {}): Settings => ({
    ...DEFAULT_SETTINGS,
    ...extra,
    session: { ...DEFAULT_SESSION, scaleTypes },
  });

  test("defaults to majors and natural minors in every key", () => {
    const pool = scalePool(DEFAULT_SETTINGS);
    expect(pool).toHaveLength(24);
    expect(new Set(pool.map((s) => s.scaleType))).toEqual(new Set(["major", "naturalMinor"]));
  });

  test("uses the session's chosen scale types", () => {
    const pool = scalePool(withTypes(["harmonicMinor", "melodicMinor"]));
    expect(new Set(pool.map((s) => s.scaleType))).toEqual(
      new Set(["harmonicMinor", "melodicMinor"]),
    );
  });

  test("respects enabled keys", () => {
    const pool = scalePool(withTypes(["major", "chromatic"], { enabledKeys: [0, 7] }));
    expect(pool).toHaveLength(4);
    expect(pool.every((s) => s.tonic === 0 || s.tonic === 7)).toBe(true);
  });

  test("a session's limits apply its own scale types", () => {
    const config = { ...DEFAULT_SESSION, scaleTypes: ["melodicMinor" as const] };
    const pool = scalePool(effectiveSettings(DEFAULT_SETTINGS, config));
    expect(pool.every((s) => s.scaleType === "melodicMinor")).toBe(true);
  });

  test("old settings and presets get the new defaults", () => {
    const old = withDefaults({
      pool: "mixed",
      session: { length: { mode: "scales", value: 5 } },
      presets: [{ name: "x", config: { order: "fifths" } }],
    } as unknown as Partial<Settings>);
    expect(old.pool).toBe("types");
    expect(old.session.scaleTypes).toEqual(["major", "naturalMinor"]);
    expect(old.session.length.value).toBe(5);
    expect(old.presets[0]!.config.scaleTypes).toEqual(["major", "naturalMinor"]);
  });

  test("curated pool is used as given", () => {
    const curated = [{ tonic: 2, scaleType: "melodicMinor" }] as Settings["curated"];
    expect(scalePool({ ...DEFAULT_SETTINGS, pool: "curated", curated })).toEqual(curated);
  });
});

describe("generator", () => {
  test("every generated exercise passes the rules", () => {
    const rng = seeded(1);
    for (const keyboardSize of [61, 76, 88] as const) {
      const settings = { ...DEFAULT_SETTINGS, keyboardSize };
      for (let i = 0; i < 300; i++) {
        const spec = randomExercise(settings, rng);
        expect(evaluateRules(spec, { keyboardSize }).violations).toEqual([]);
      }
    }
  });

  test("respects enabled dimensions", () => {
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      hands: ["left"],
      octaves: [3],
      dynamics: ["pp"],
    };
    const rng = seeded(2);
    for (let i = 0; i < 50; i++) {
      const s = randomExercise(settings, rng);
      expect([s.hands, s.octaves, s.dynamics]).toEqual(["left", 3, "pp"]);
    }
  });

  test("staccato swung appears, but rarely", () => {
    const rng = seeded(3);
    let count = 0;
    for (let i = 0; i < 2000; i++) {
      const s = randomExercise(DEFAULT_SETTINGS, rng);
      if (s.articulation === "staccato" && s.rhythm === "swung") count++;
    }
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(2000 * 0.1);
  });

  test("gives up on impossible settings", () => {
    const settings: Settings = { ...DEFAULT_SETTINGS, hands: ["contrary"], octaves: [4] };
    expect(validShape(settings, seeded(4))).toBeUndefined();
  });
});
