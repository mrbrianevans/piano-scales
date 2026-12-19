import type { Model } from "../model/ability.ts";
import type { Memory } from "../model/memory.ts";
import type { Random } from "../random.ts";
import { type ScaleRef, type SessionConfig, type Settings, scalePool } from "../settings.ts";
import type { Attempt } from "../storage/types.ts";
import { TYPE_PRIOR, accidentals } from "../exercise/ladders.ts";
import { type Baseline, baselineOf } from "./baseline.ts";
import { estimateSeconds } from "./budget.ts";
import { boundsOf, effectiveSettings, hasValidExercise } from "./constraints.ts";
import { CIRCLE_OF_FIFTHS, CIRCLE_OF_FOURTHS, circleDeck, neglectOrder, shuffle } from "./deck.ts";
import { baseFor, MAINTENANCE_SUCCESS } from "./resolve.ts";
import { tuneTempo } from "./tune.ts";
import type { Runtime, SessionPlan, Slot } from "./types.ts";
import { dealKind, dueFor, eligibleKinds, recentCounts } from "./variations.ts";

/** Most scales a time-limited session can hold. */
const MAX_SLOTS = 60;

export interface PlanInput {
  settings: Settings;
  config: SessionConfig;
  model: Model;
  memory: Memory;
  history: Attempt[];
  now: number;
  rng: Random;
  scored: boolean;
  id: string;
}

export interface Planned {
  plan: SessionPlan;
  baseline: Baseline;
  runtime: Runtime;
}

export function runtimeFor(input: PlanInput): Runtime {
  return {
    settings: effectiveSettings(input.settings, input.config),
    config: input.config,
    model: input.model,
    memory: input.memory,
    history: input.history,
    now: input.now,
    rng: input.rng,
  };
}

/** Throws when the limits leave nothing to practise. */
function assertPlayable(rt: Runtime): void {
  if (scalePool(rt.settings).length === 0 || !hasValidExercise(rt.settings)) {
    throw new Error("These keys and limits leave nothing to practise. Relax one of them.");
  }
}

/** Where a circle order starts: the chosen key, or the saved cursor. */
function circleStart(input: PlanInput): number {
  const { config, settings } = input;
  if (config.order === "random") return 0;
  if (config.startKey !== undefined) {
    const order = config.order === "fifths" ? CIRCLE_OF_FIFTHS : CIRCLE_OF_FOURTHS;
    const i = order.indexOf(config.startKey);
    return i < 0 ? 0 : i;
  }
  return settings.cursors[config.order];
}

/** How many scales fit the budget, and their order. */
function chooseScales(input: PlanInput, rt: Runtime, baseline: Baseline) {
  const { config, history, now, rng } = input;
  const timed = config.length.mode === "minutes";
  const wanted = timed ? MAX_SLOTS : config.length.value;
  const start = circleStart(input);
  let scales: ScaleRef[];
  let offsets: number[] = [];
  if (config.order === "random") {
    scales = neglectOrder(scalePool(rt.settings), history, now, rng, wanted);
  } else {
    const deck = circleDeck(rt.settings, config.order, start, wanted, history, now, rng);
    scales = deck.scales;
    offsets = deck.offsets;
  }
  let count = scales.length;
  if (timed) {
    const budget = config.length.value * 60;
    let used = 0;
    count = 0;
    for (const scale of scales) {
      const slot: Slot = { scale, role: "maintenance" };
      const base = baseFor(slot, baseline, rt);
      const spec = tuneTempo(
        base,
        rt.model,
        MAINTENANCE_SUCCESS,
        rt.settings,
        boundsOf(rt.settings, config),
        [base.tempo.subdivision],
      ).spec;
      used += estimateSeconds(spec, rt.settings, { overheadSeconds: rt.settings.overheadSeconds });
      count++;
      if (used >= budget) break;
    }
  }
  scales = scales.slice(0, count);
  if (config.order === "random") scales = shuffle(scales, rng);
  const positions = offsets.length ? offsets[count - 1]! + 1 : 0;
  return { scales, start, positions };
}

/** How hard a key is on its own, from the ladders. */
const keyEffort = (s: ScaleRef) => accidentals(s.tonic, s.scaleType) + TYPE_PRIOR[s.scaleType];

/**
 * Warm up first: in a random order, the easiest keys of the deck move to the front.
 * Circle orders keep their fixed positions.
 */
function comfortableFirst(scales: ScaleRef[]): void {
  const warmups = scales.length >= 8 ? 2 : scales.length >= 3 ? 1 : 0;
  for (let i = 0; i < warmups; i++) {
    let easiest = i;
    for (let j = i + 1; j < scales.length; j++) {
      if (keyEffort(scales[j]!) < keyEffort(scales[easiest]!)) easiest = j;
    }
    [scales[i], scales[easiest]] = [scales[easiest]!, scales[i]!];
  }
}

/** Marks some slots as variations, dealing kinds from the quota and keys by how overdue they are. */
function assignVariations(slots: Slot[], baseline: Baseline, rt: Runtime, rng: Random): void {
  const n = slots.length;
  const warmups = n >= 8 ? 2 : n >= 3 ? 1 : 0;
  const rate = 0.1 + 0.25 * rt.config.challenge;
  const wanted = n < 3 ? 0 : Math.min(n - warmups, Math.max(1, Math.round(rate * (n - warmups))));
  for (let i = 0; i < warmups; i++) slots[i]!.role = "warmup";
  const eligible = eligibleKinds(baseline.spec, rt);
  const counts = recentCounts(rt.history);
  const free = shuffle(
    Array.from({ length: n - warmups }, (_, i) => i + warmups),
    rng,
  );
  for (let v = 0; v < wanted; v++) {
    const kind = dealKind(eligible, counts, rng);
    if (!kind) return;
    counts[kind]++;
    // Prefer the slot whose key is most overdue for this variation, away from other variations.
    let best = -1;
    let bestScore = -Infinity;
    for (const i of free) {
      const slot = slots[i]!;
      if (slot.role === "variation") continue;
      const next = slots[i + 1]?.role === "variation" || slots[i - 1]?.role === "variation";
      const spec = baseFor(slot, baseline, rt);
      const score = dueFor(kind, spec, rt) + rng() * 0.05 - (next ? 0.3 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best >= 0) Object.assign(slots[best]!, { role: "variation", variation: kind });
  }
}

/** Plans the keys and roles of a session. Exercises are chosen later, as each slot is reached. */
export function planSession(input: PlanInput): Planned {
  const rt = runtimeFor(input);
  assertPlayable(rt);
  const baseline = baselineOf(rt.model, rt.settings, boundsOf(rt.settings, rt.config));
  const { scales, start, positions } = chooseScales(input, rt, baseline);
  if (input.config.order === "random") comfortableFirst(scales);
  const slots: Slot[] = scales.map((scale) => ({ scale, role: "maintenance" }));
  assignVariations(slots, baseline, rt, input.rng);
  const circular = input.config.order !== "random";
  return {
    baseline,
    runtime: rt,
    plan: {
      id: input.id,
      startedAt: input.now,
      config: input.config,
      scored: input.scored,
      slots,
      cursorStart: circular ? start : undefined,
      cursorEnd: circular ? (start + positions) % 12 : undefined,
    },
  };
}

/** A rough scale count for the start screen, before the actual exercises are chosen. */
export function estimateCount(input: PlanInput): number {
  const rt = runtimeFor(input);
  try {
    assertPlayable(rt);
  } catch {
    return 0;
  }
  const baseline = baselineOf(rt.model, rt.settings, boundsOf(rt.settings, rt.config));
  return chooseScales({ ...input, rng: () => 0.5 }, rt, baseline).scales.length;
}
