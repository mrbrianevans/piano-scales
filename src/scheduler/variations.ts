/**
 * Variation slots change exactly one dimension of the baseline, so a bad result points to
 * one cause. How often each dimension is varied is governed by target shares dealt from a
 * quota, so the shares hold over weeks without coin-flip streaks.
 */
import { HANDS_LADDER } from "../exercise/ladders.ts";
import type { ExerciseSpec } from "../exercise/spec.ts";
import { notesPerSecond } from "../exercise/tempo.ts";
import { dueness, memoryKey } from "../model/memory.ts";
import { type Random, pickWeighted } from "../random.ts";
import type { Attempt, VariationKind } from "../storage/types.ts";
import { bpmChoices, validSpec, withBpm } from "./constraints.ts";
import { rungAttempted, rungProven, tempoCap } from "./ratchet.ts";
import type { Runtime } from "./types.ts";

export const VARIATION_KINDS: readonly VariationKind[] = [
  "tempo",
  "articulation",
  "handsRange",
  "dynamics",
  "rhythm",
];

/** Illustrative target shares for variation slots. */
export const SHARES: Record<VariationKind, number> = {
  tempo: 0.35,
  articulation: 0.2,
  handsRange: 0.2,
  dynamics: 0.15,
  rhythm: 0.1,
};

/** How many recent variation attempts count towards the quota. */
const QUOTA_WINDOW = 40;

/** Variations dealt so far among the most recent scored variation attempts. */
export function recentCounts(history: Attempt[]): Record<VariationKind, number> {
  const counts = Object.fromEntries(VARIATION_KINDS.map((k) => [k, 0])) as Record<
    VariationKind,
    number
  >;
  const recent = history.filter((a) => a.variation).slice(-QUOTA_WINDOW);
  for (const a of recent) counts[a.variation!]++;
  return counts;
}

/**
 * Deals the next variation kind. Each kind's weight is how far it is behind its share
 * of the quota; kinds the limits exclude are left out of the accounting entirely, so no
 * catch-up builds up for them.
 */
export function dealKind(
  eligible: readonly VariationKind[],
  counts: Record<VariationKind, number>,
  rng: Random,
): VariationKind | undefined {
  if (eligible.length === 0) return undefined;
  const shareTotal = eligible.reduce((s, k) => s + SHARES[k], 0);
  const total = eligible.reduce((s, k) => s + counts[k], 0);
  return pickWeighted(
    eligible,
    (k) => Math.max(0.02, (SHARES[k] / shareTotal) * (total + 1) - counts[k] + 0.5),
    rng,
  );
}

function aboveOn<T>(ladder: readonly T[], allowed: readonly T[], current: T): T[] {
  const i = ladder.indexOf(current);
  return allowed.filter((v) => ladder.indexOf(v) > i);
}

/** Single-dimension changes of `base` of one kind, all valid under the rules and limits. */
export function candidatesFor(
  kind: VariationKind,
  base: ExerciseSpec,
  rt: Runtime,
): ExerciseSpec[] {
  const { settings, history } = rt;
  const bounds = { minBpm: Math.max(settings.minTempo, 40), tempoCap: rt.config.limits.tempoCap };
  let out: ExerciseSpec[] = [];
  switch (kind) {
    case "tempo": {
      const nps = notesPerSecond(base);
      for (const subdivision of settings.subdivisions) {
        const shape = { ...base, tempo: { ...base.tempo, subdivision } };
        const cap = tempoCap(history, shape);
        for (const bpm of bpmChoices(shape, bounds)) {
          const spec = withBpm(shape, bpm);
          if (bpm <= cap && notesPerSecond(spec) > nps * 1.01) out.push(spec);
        }
      }
      break;
    }
    case "articulation":
      if (settings.articulations.includes("staccato") && base.articulation !== "staccato") {
        out.push({ ...base, articulation: "staccato" });
      }
      break;
    case "rhythm":
      if (settings.rhythms.includes("swung") && base.rhythm !== "swung") {
        out.push({ ...base, rhythm: "swung" });
      }
      break;
    case "dynamics":
      out = settings.dynamics
        .filter((d) => d !== base.dynamics)
        .map((d) => ({ ...base, dynamics: d }));
      break;
    case "handsRange": {
      // Raising a rung needs clean results at the current one, unless it was tried before.
      const handsOk = rungProven(history, (s) => s.hands === base.hands);
      for (const hands of aboveOn(HANDS_LADDER, settings.hands, base.hands)) {
        if (handsOk || rungAttempted(history, (s) => s.hands === hands))
          out.push({ ...base, hands });
      }
      const rangeOk = rungProven(history, (s) => s.octaves === base.octaves);
      for (const octaves of settings.octaves.filter((o) => o > base.octaves)) {
        if (rangeOk || rungAttempted(history, (s) => s.octaves === octaves)) {
          out.push({ ...base, octaves });
        }
      }
      break;
    }
  }
  return out.filter((s) => validSpec(s, settings));
}

/** Variation kinds that have at least one candidate for this baseline. */
export function eligibleKinds(base: ExerciseSpec, rt: Runtime): VariationKind[] {
  return VARIATION_KINDS.filter((k) => candidatesFor(k, base, rt).length > 0);
}

/** How overdue a variation is for a scale, from 0 to 1. Tempo has no memory, so it is neutral. */
export function dueFor(kind: VariationKind, scale: ExerciseSpec, rt: Runtime): number {
  const labels: string[] = {
    tempo: [],
    articulation: ["staccato"],
    rhythm: ["swung"],
    dynamics: rt.settings.dynamics.map((d) => `dynamics:${d}`),
    handsRange: [
      ...rt.settings.hands.map((h) => `hands:${h}`),
      ...rt.settings.octaves.map((o) => `range:${o}`),
    ],
  }[kind];
  if (labels.length === 0) return 0.5;
  const values = labels.map((l) => dueness(rt.memory.get(memoryKey(l, scale)), rt.now));
  return Math.max(...values);
}
