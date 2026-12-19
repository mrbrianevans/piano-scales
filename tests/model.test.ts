import { describe, expect, test } from "bun:test";
import { floorSpec, accidentals, demand } from "../src/exercise/ladders.ts";
import type { ExerciseSpec } from "../src/exercise/spec.ts";
import { emptyModel, modelForDeclared, observe, predict, replay } from "../src/model/ability.ts";
import {
  currentRetrievability,
  dueness,
  review,
  reviewAll,
  retrievability,
  variationsOf,
} from "../src/model/memory.ts";

const floor = floorSpec(50);
const hard: ExerciseSpec = {
  ...floor,
  octaves: 3,
  hands: "contrary",
  articulation: "staccato",
  tempo: { bpm: 100, subdivision: "semiquaver" },
};
const DAY = 86_400_000;

describe("ladders", () => {
  test("key signatures", () => {
    expect(accidentals(0, "major")).toBe(0);
    expect(accidentals(7, "major")).toBe(1);
    expect(accidentals(9, "naturalMinor")).toBe(0); // A minor
    expect(accidentals(6, "major")).toBe(6);
  });

  test("demand increases with every ladder step", () => {
    expect(demand({ ...floor, octaves: 2 })).toBeGreaterThan(demand(floor));
    expect(demand({ ...floor, hands: "together" })).toBeGreaterThan(demand(floor));
    expect(demand({ ...floor, hands: "contrary" })).toBeGreaterThan(
      demand({ ...floor, hands: "together" }),
    );
    expect(demand({ ...floor, tempo: { bpm: 100, subdivision: "quaver" } })).toBeGreaterThan(
      demand(floor),
    );
    expect(demand({ ...floor, dynamics: "pp" })).toBeGreaterThan(
      demand({ ...floor, dynamics: "p" }),
    );
  });
});

describe("ability model", () => {
  test("a new player is assumed able to do the floor, and not the hard exercise", () => {
    const model = emptyModel();
    expect(predict(model, floor).p).toBeGreaterThan(0.7);
    expect(predict(model, hard).p).toBeLessThan(0.1);
  });

  test("uncertainty starts at 1 and falls with evidence", () => {
    const model = emptyModel();
    expect(predict(model, floor).uncertainty).toBeCloseTo(1, 5);
    for (let i = 0; i < 20; i++) observe(model, { spec: floor, success: true, weight: 1, at: i });
    expect(predict(model, floor).uncertainty).toBeLessThan(0.7);
  });

  test("failures lower the prediction, successes raise it", () => {
    const spec = { ...floor, octaves: 2 as const };
    const up = emptyModel();
    const down = emptyModel();
    observe(up, { spec, success: true, weight: 1, at: 0 });
    observe(down, { spec, success: false, weight: 1, at: 0 });
    const before = predict(emptyModel(), spec).p;
    expect(predict(up, spec).p).toBeGreaterThan(before);
    expect(predict(down, spec).p).toBeLessThan(before);
  });

  test("learns that staccato is harder than the prior says", () => {
    const staccato = { ...floor, articulation: "staccato" as const };
    const model = emptyModel();
    const before = predict(model, staccato).p;
    for (let i = 0; i < 10; i++) {
      observe(model, { spec: staccato, success: false, weight: 1, at: i });
      observe(model, { spec: floor, success: true, weight: 1, at: i });
    }
    expect(predict(model, staccato).p).toBeLessThan(before - 0.3);
    expect(predict(model, floor).p).toBeGreaterThan(0.7);
  });

  test("zero-weight observations change nothing", () => {
    const model = emptyModel();
    observe(model, { spec: hard, success: false, weight: 0, at: 0 });
    expect(model).toEqual(emptyModel());
  });

  test("replaying observations is deterministic", () => {
    const obs = Array.from({ length: 12 }, (_, i) => ({
      spec: i % 2 ? hard : floor,
      success: i % 3 !== 0,
      weight: 1,
      at: i * DAY,
    }));
    expect(replay(obs)).toEqual(replay(obs));
  });

  test("a declared level starts at about 90% for that exercise", () => {
    const declared = { ...floor, octaves: 2 as const, hands: "together" as const };
    expect(predict(modelForDeclared(declared), declared).p).toBeCloseTo(0.9, 2);
  });
});

describe("memory model", () => {
  test("retrievability is 90% after one stability period and decays", () => {
    expect(retrievability(5, 5)).toBeCloseTo(0.9, 5);
    expect(retrievability(5, 10)).toBeLessThan(retrievability(5, 5));
  });

  test("stability grows on repeated success and is cut by failure", () => {
    let item = review(undefined, "k", true, 0);
    let now = 0;
    const stabilities = [item.stability];
    for (let i = 0; i < 4; i++) {
      now += item.stability * DAY;
      item = review(item, "k", true, now);
      stabilities.push(item.stability);
    }
    for (let i = 1; i < stabilities.length; i++) {
      expect(stabilities[i]!).toBeGreaterThan(stabilities[i - 1]!);
    }
    const failed = review(item, "k", false, now + DAY);
    expect(failed.stability).toBeLessThan(item.stability);
  });

  test("never-practised items are fully due; just-practised ones are not", () => {
    expect(dueness(undefined, 0)).toBe(1);
    const item = review(undefined, "k", true, 1000);
    expect(currentRetrievability(item, 1000)).toBeCloseTo(1, 5);
    expect(dueness(item, 1000 + 30 * DAY)).toBeGreaterThan(dueness(item, 1000 + DAY));
  });

  test("variations are labelled per scale, plain practice has none", () => {
    expect(variationsOf(floor)).toEqual([]);
    expect(variationsOf(hard).sort()).toEqual(["hands:contrary", "range:3", "staccato"].sort());
    const memory = new Map();
    reviewAll(memory, hard, true, 0);
    expect([...memory.keys()]).toContain("staccato@0:major");
  });
});
