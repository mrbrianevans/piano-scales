import { describe, expect, test } from "bun:test";
import { randomExercise, validShape } from "../src/exercise/generator.ts";
import { evaluateRules } from "../src/exercise/rules.ts";
import { seeded } from "../src/random.ts";
import { DEFAULT_SETTINGS, type Settings, scalePool } from "../src/settings.ts";

describe("scale pools", () => {
  test("majors pool has twelve majors", () => {
    const pool = scalePool({ ...DEFAULT_SETTINGS, pool: "majors" });
    expect(pool).toHaveLength(12);
    expect(pool.every((s) => s.scaleType === "major")).toBe(true);
  });

  test("minors pool uses the chosen minor forms", () => {
    const pool = scalePool({ ...DEFAULT_SETTINGS, pool: "minors", minorForms: ["harmonicMinor"] });
    expect(new Set(pool.map((s) => s.scaleType))).toEqual(new Set(["harmonicMinor"]));
  });

  test("mixed pool respects enabled keys and chromatic", () => {
    const pool = scalePool({ ...DEFAULT_SETTINGS, enabledKeys: [0, 7], includeChromatic: false });
    expect(pool.every((s) => s.tonic === 0 || s.tonic === 7)).toBe(true);
    expect(pool.some((s) => s.scaleType === "chromatic")).toBe(false);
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
