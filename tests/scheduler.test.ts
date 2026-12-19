import { describe, expect, test } from "bun:test";
import { floorSpec } from "../src/exercise/ladders.ts";
import type { ExerciseSpec } from "../src/exercise/spec.ts";
import { derive } from "../src/model/build.ts";
import { seeded } from "../src/random.ts";
import { baselineOf } from "../src/scheduler/baseline.ts";
import { boundsOf, effectiveSettings } from "../src/scheduler/constraints.ts";
import { CIRCLE_OF_FIFTHS, circleDeck, neglectOrder } from "../src/scheduler/deck.ts";
import { type PlanInput, planSession } from "../src/scheduler/plan.ts";
import { resolveSlot } from "../src/scheduler/resolve.ts";
import { easeOnce, failureStreak, requeueIndex } from "../src/scheduler/retry.ts";
import { shapeKey, tempoCap } from "../src/scheduler/ratchet.ts";
import { dealKind, recentCounts, SHARES, VARIATION_KINDS } from "../src/scheduler/variations.ts";
import { runtimeFor } from "../src/scheduler/plan.ts";
import { DEFAULT_SESSION, DEFAULT_SETTINGS, scalePool } from "../src/settings.ts";
import type { Attempt } from "../src/storage/types.ts";

const DAY = 86_400_000;
const NOW = 1_700_000_000_000;

const attempt = (spec: ExerciseSpec, success: boolean, at: number, extra = {}): Attempt => ({
  id: `${at}-${Math.random()}`,
  sessionId: "s",
  startedAt: at,
  spec,
  source: "midi",
  notes: [],
  scores: { overall: success ? 0.9 : 0.3, success, confidence: 1, pitch: 1, tempo: 1 },
  scorerVersion: 1,
  keyboardSize: 88,
  ...extra,
});

function input(overrides: Partial<PlanInput> = {}, history: Attempt[] = []): PlanInput {
  const { model, memory } = derive(history);
  return {
    settings: DEFAULT_SETTINGS,
    config: { ...DEFAULT_SESSION, length: { mode: "scales", value: 24 } },
    model,
    memory,
    history,
    now: NOW,
    rng: seeded(3),
    scored: true,
    id: "plan",
    ...overrides,
  };
}

describe("baseline", () => {
  test("a new player starts at or near the floor", () => {
    const rt = runtimeFor(input());
    const b = baselineOf(rt.model, rt.settings, boundsOf(rt.settings, rt.config));
    expect(b.spec.octaves).toBeLessThanOrEqual(2);
    expect(b.predicted).toBeGreaterThan(0.75);
    expect(b.spec.articulation).toBe("legato");
    expect(b.spec.dynamics).toBe("mf");
  });

  test("moves up as the player succeeds at harder things", () => {
    const hard: ExerciseSpec = {
      ...floorSpec(50),
      octaves: 2,
      hands: "together",
      tempo: { bpm: 80, subdivision: "quaver" },
    };
    const history = Array.from({ length: 25 }, (_, i) =>
      attempt(hard, true, NOW - (25 - i) * 3600_000),
    );
    const before = runtimeFor(input());
    const after = runtimeFor(input({}, history));
    const bounds = boundsOf(before.settings, before.config);
    const a = baselineOf(before.model, before.settings, bounds);
    const b = baselineOf(after.model, after.settings, bounds);
    expect(b.spec.hands === "together" || b.spec.hands === "contrary").toBe(true);
    expect(b.spec.octaves).toBeGreaterThanOrEqual(a.spec.octaves);
  });
});

describe("deck", () => {
  test("a full session plays every key in the pool once", () => {
    const pool = scalePool(DEFAULT_SETTINGS);
    const { plan } = planSession(
      input({ config: { ...DEFAULT_SESSION, length: { mode: "scales", value: pool.length } } }),
    );
    expect(new Set(plan.slots.map((s) => `${s.scale.tonic}:${s.scale.scaleType}`)).size).toBe(
      pool.length,
    );
  });

  test("short sessions favour neglected keys", () => {
    const pool = scalePool(DEFAULT_SETTINGS);
    const recent = pool
      .slice(0, 40)
      .map((s, i) => attempt({ ...floorSpec(50), ...s }, true, NOW - 3600_000 - i));
    const picked = neglectOrder(pool, recent, NOW, seeded(1), 10);
    const neglected = picked.filter((s) => !pool.slice(0, 40).includes(s)).length;
    expect(neglected).toBeGreaterThanOrEqual(8);
  });

  test("circle of fifths follows the circle from the cursor", () => {
    const settings = { ...DEFAULT_SETTINGS, pool: "majors" as const };
    const deck = circleDeck(settings, "fifths", 2, 5, [], NOW, seeded(1));
    expect(deck.scales.map((s) => s.tonic)).toEqual(CIRCLE_OF_FIFTHS.slice(2, 7));
    expect(deck.offsets).toEqual([0, 1, 2, 3, 4]);
  });

  test("circle decks pair each major with its relative minor", () => {
    const deck = circleDeck(DEFAULT_SETTINGS, "fifths", 0, 4, [], NOW, seeded(1));
    expect(deck.scales[0]).toMatchObject({ tonic: 0, scaleType: "major" });
    expect(deck.scales[1]?.tonic).toBe(9); // A minor
    expect(deck.scales[2]).toMatchObject({ tonic: 7, scaleType: "major" });
    const parallel = circleDeck(
      { ...DEFAULT_SETTINGS, minorMode: "parallel" },
      "fifths",
      0,
      2,
      [],
      NOW,
      seeded(1),
    );
    expect(parallel.scales[1]?.tonic).toBe(0);
  });

  test("the cursor advances by the circle positions used", () => {
    const { plan } = planSession(
      input({
        config: { ...DEFAULT_SESSION, order: "fifths", length: { mode: "scales", value: 6 } },
        settings: { ...DEFAULT_SETTINGS, cursors: { fifths: 10, fourths: 0 } },
      }),
    );
    expect(plan.cursorStart).toBe(10);
    expect(plan.cursorEnd).toBe((10 + 3) % 12);
  });
});

describe("session plan", () => {
  test("time budget sets the length: more minutes, more scales", () => {
    const count = (minutes: number) =>
      planSession(
        input({ config: { ...DEFAULT_SESSION, length: { mode: "minutes", value: minutes } } }),
      ).plan.slots.length;
    expect(count(5)).toBeLessThan(count(20));
    expect(count(5)).toBeGreaterThan(2);
  });

  test("warm-ups come first and variations come after them", () => {
    const { plan } = planSession(input());
    expect(plan.slots[0]!.role).toBe("warmup");
    const variations = plan.slots.filter((s) => s.role === "variation");
    expect(variations.length).toBeGreaterThanOrEqual(1);
    expect(variations.length).toBeLessThan(plan.slots.length / 2);
    expect(plan.slots.findIndex((s) => s.role === "variation")).toBeGreaterThanOrEqual(2);
  });

  test("more challenge means more variations", () => {
    const n = (challenge: number) =>
      planSession(
        input({ config: { ...DEFAULT_SESSION, challenge, length: { mode: "scales", value: 40 } } }),
      ).plan.slots.filter((s) => s.role === "variation").length;
    expect(n(1)).toBeGreaterThan(n(0));
  });

  test("limits are hard filters on every exercise", () => {
    const config = {
      ...DEFAULT_SESSION,
      length: { mode: "scales" as const, value: 30 },
      limits: {
        noStaccato: true,
        noSwing: true,
        maxOctaves: 2 as const,
        hands: "right" as const,
        tempoCap: 80,
      },
    };
    const { plan, baseline, runtime } = planSession(input({ config }));
    for (const slot of plan.slots) {
      const { spec } = resolveSlot(slot, baseline, runtime);
      expect(spec.articulation).toBe("legato");
      expect(spec.rhythm).toBe("straight");
      expect(spec.octaves).toBeLessThanOrEqual(2);
      expect(spec.hands).toBe("right");
      expect(spec.tempo.bpm).toBeLessThanOrEqual(80);
    }
  });

  test("impossible limits are reported instead of looping", () => {
    const config = {
      ...DEFAULT_SESSION,
      keys: "custom" as const,
      customKeys: [1 as const],
      limits: { ...DEFAULT_SESSION.limits },
    };
    const settings = {
      ...DEFAULT_SETTINGS,
      pool: "curated" as const,
      curated: [{ tonic: 0 as const, scaleType: "major" as const }],
    };
    expect(() => planSession(input({ config, settings }))).not.toThrow();
    const none = { ...DEFAULT_SETTINGS, enabledKeys: [] };
    expect(() => planSession(input({ settings: none }))).toThrow("nothing to practise");
  });

  test("maintenance slots are comfortable and variations are a stretch", () => {
    const { plan, baseline, runtime } = planSession(
      input({ config: { ...DEFAULT_SESSION, length: { mode: "scales", value: 40 } } }),
    );
    for (const slot of plan.slots) {
      const choice = resolveSlot(slot, baseline, runtime);
      if (slot.role === "warmup") expect(choice.predicted).toBeGreaterThan(0.75);
      if (slot.role === "maintenance") expect(choice.predicted).toBeGreaterThan(0.8);
      if (slot.role === "variation") expect(choice.variation).toBe(slot.variation);
    }
  });

  test("a variation changes only one dimension of the baseline tempo-tuned exercise", () => {
    const { plan, baseline, runtime } = planSession(
      input({ config: { ...DEFAULT_SESSION, length: { mode: "scales", value: 40 } } }),
    );
    const dims = ["octaves", "hands", "articulation", "rhythm", "dynamics"] as const;
    for (const slot of plan.slots.filter((s) => s.role === "variation")) {
      if (slot.variation === "tempo") continue;
      const choice = resolveSlot(slot, baseline, runtime);
      const changed = dims.filter((d) => choice.spec[d] !== baseline.spec[d]);
      expect(changed.length).toBeLessThanOrEqual(1);
    }
  });
});

describe("quota", () => {
  test("dealing holds the target shares over many draws", () => {
    const rng = seeded(11);
    const counts = Object.fromEntries(VARIATION_KINDS.map((k) => [k, 0])) as ReturnType<
      typeof recentCounts
    >;
    for (let i = 0; i < 400; i++) counts[dealKind(VARIATION_KINDS, counts, rng)!]++;
    for (const kind of VARIATION_KINDS) {
      expect(counts[kind] / 400).toBeGreaterThan(SHARES[kind] - 0.08);
      expect(counts[kind] / 400).toBeLessThan(SHARES[kind] + 0.08);
    }
  });

  test("excluded kinds are never dealt and do not build up a debt", () => {
    const rng = seeded(5);
    const eligible = VARIATION_KINDS.filter((k) => k !== "articulation");
    const counts = Object.fromEntries(VARIATION_KINDS.map((k) => [k, 0])) as ReturnType<
      typeof recentCounts
    >;
    for (let i = 0; i < 100; i++) counts[dealKind(eligible, counts, rng)!]++;
    expect(counts.articulation).toBe(0);
    expect(dealKind([], counts, rng)).toBeUndefined();
  });
});

describe("ratchet", () => {
  const spec: ExerciseSpec = { ...floorSpec(50), tempo: { bpm: 80, subdivision: "quaver" } };

  test("no history leaves the model in charge", () => {
    expect(tempoCap([], spec)).toBe(Infinity);
  });

  test("one success does not raise the tempo; several on different days do", () => {
    const one = [attempt(spec, true, NOW)];
    expect(tempoCap(one, spec)).toBe(80);
    const sameDay = [
      attempt(spec, true, NOW),
      attempt(spec, true, NOW + 1),
      attempt(spec, true, NOW + 2),
    ];
    expect(tempoCap(sameDay, spec)).toBe(80);
    const spread = [
      attempt(spec, true, NOW),
      attempt(spec, true, NOW + DAY),
      attempt(spec, true, NOW + 2 * DAY),
    ];
    expect(tempoCap(spread, spec)).toBe(84);
  });

  test("failures do not count as clean results", () => {
    expect(tempoCap([attempt(spec, false, NOW)], spec)).toBe(Infinity);
    expect(shapeKey(spec)).toBe(shapeKey({ ...spec, tonic: 7 }));
  });
});

describe("failure handling", () => {
  const spec: ExerciseSpec = {
    ...floorSpec(50),
    octaves: 2,
    hands: "contrary",
    tempo: { bpm: 100, subdivision: "quaver" },
  };
  const rt = runtimeFor(input());
  const bounds = boundsOf(rt.settings, rt.config);

  test("eases tempo first, then hands, then range", () => {
    const first = easeOnce(spec, rt.settings, bounds);
    expect(first.spec.tempo.bpm).toBeLessThan(100);
    expect(first.spec.hands).toBe("contrary");

    const atMin = { ...spec, tempo: { ...spec.tempo, bpm: bounds.minBpm } };
    const second = easeOnce(atMin, rt.settings, bounds);
    expect(second.spec.hands).toBe("together");
    expect(second.spec.octaves).toBe(2);

    const right = { ...atMin, hands: "right" as const };
    expect(easeOnce(right, rt.settings, bounds).spec.octaves).toBe(1);
  });

  test("eases exactly one thing", () => {
    const eased = easeOnce(spec, rt.settings, bounds).spec;
    const changes = (["octaves", "hands"] as const).filter((k) => eased[k] !== spec[k]);
    expect(changes).toEqual([]);
  });

  test("retries return after 3 to 5 other items, or at the end", () => {
    for (let i = 0; i < 50; i++) {
      const at = requeueIndex(4, 30, seeded(i));
      expect(at).toBeGreaterThanOrEqual(7);
      expect(at).toBeLessThanOrEqual(9);
    }
    expect(requeueIndex(4, 5, seeded(1))).toBe(5);
  });

  test("three unrelated failures in a row are suspicious, retries of one key are not", () => {
    const f = (key: string) => ({ key, success: false });
    expect(failureStreak([f("a"), f("b")])).toBe(2);
    expect(failureStreak([f("a"), f("a"), f("a")])).toBe(1);
    expect(failureStreak([f("a"), f("b"), f("c")])).toBe(3);
    expect(failureStreak([f("a"), f("b"), { key: "c", success: true }, f("d")])).toBe(1);
  });

  test("failures in a bad streak count for less in the model", () => {
    const keys = [0, 2, 4, 5, 7] as const;
    const fails = keys.map((tonic, i) => attempt({ ...spec, tonic }, false, NOW + i * 60_000));
    const calm = derive(fails.slice(0, 2));
    const streak = derive(fails);
    // Without down-weighting, five failures would push ability down much further.
    expect(streak.model.ability).toBeGreaterThan(calm.model.ability - 1.5);
  });
});

describe("unmarked practice", () => {
  test("a brand-new model plans from the ladder priors, comfortably within reach", () => {
    const { plan, baseline, runtime } = planSession(input({ scored: false }));
    expect(plan.scored).toBe(false);
    for (const slot of plan.slots.slice(0, 5)) {
      const choice = resolveSlot(slot, baseline, runtime);
      expect(choice.spec.hands === "contrary").toBe(false);
      expect(choice.predicted).toBeGreaterThan(0.5);
    }
  });

  test("effective settings honour key selection", () => {
    const eff = effectiveSettings(DEFAULT_SETTINGS, { ...DEFAULT_SESSION, keys: "naturals" });
    expect(eff.enabledKeys).toEqual([0, 2, 4, 5, 7, 9, 11]);
  });
});
