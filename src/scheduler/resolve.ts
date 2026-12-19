import { HANDS_LADDER } from "../exercise/ladders.ts";
import type { ExerciseSpec } from "../exercise/spec.ts";
import { predict } from "../model/ability.ts";
import { pick, pickWeighted } from "../random.ts";
import type { Baseline } from "./baseline.ts";
import { boundsOf, validSpec } from "./constraints.ts";
import { easeOnce } from "./retry.ts";
import { candidatesFor, dueFor } from "./variations.ts";
import type { Choice, Runtime, Slot } from "./types.ts";
import { tuneTempo } from "./tune.ts";

/** Predicted success for slots meant to be comfortable. */
export const WARMUP_SUCCESS = 0.96;
export const MAINTENANCE_SUCCESS = 0.925;

/** Stretch and variation target: 85% at most, lower with more challenge and less certainty. */
export function variationTarget(challenge: number, uncertainty: number): number {
  return Math.max(0.55, 0.85 - 0.05 * challenge - 0.25 * uncertainty);
}

/** Keeps an exercise playable after a key change by easing range, then hands, until it fits. */
export function fitToKeyboard(spec: ExerciseSpec, rt: Runtime): ExerciseSpec {
  let s = spec;
  while (!validSpec(s, rt.settings)) {
    if (s.octaves > 1) s = { ...s, octaves: (s.octaves - 1) as ExerciseSpec["octaves"] };
    else if (s.hands !== "right")
      s = { ...s, hands: HANDS_LADDER[HANDS_LADDER.indexOf(s.hands) - 1]! };
    else break;
  }
  return s;
}

/** The baseline moved to this slot's key, in a randomly chosen direction. */
export function baseFor(slot: Slot, baseline: Baseline, rt: Runtime): ExerciseSpec {
  const direction = pick(rt.settings.directions, rt.rng);
  return fitToKeyboard({ ...baseline.spec, ...slot.scale, direction }, rt);
}

/** Chooses the exercise for a slot, using the latest model and history. */
export function resolveSlot(slot: Slot, baseline: Baseline, rt: Runtime): Choice {
  const { model, settings } = rt;
  const bounds = boundsOf(settings, rt.config);
  const sub = [baseline.spec.tempo.subdivision];

  if (slot.role === "retry" && slot.failed) {
    const eased = easeOnce(slot.failed, settings, bounds);
    return {
      spec: eased.spec,
      reason: "retry",
      predicted: predict(model, eased.spec).p,
      note: eased.what,
    };
  }

  const base = baseFor(slot, baseline, rt);
  const target = slot.role === "warmup" ? WARMUP_SUCCESS : MAINTENANCE_SUCCESS;
  let tuned = tuneTempo(base, model, target, settings, bounds, sub);
  // A hard key can be out of reach even at the slowest tempo: ease hands, then range.
  for (let i = 0; i < 4 && tuned.p < 0.85; i++) {
    const eased = easeOnce(
      { ...tuned.spec, tempo: { ...tuned.spec.tempo, bpm: 0 } },
      settings,
      bounds,
    );
    if (eased.spec.hands === tuned.spec.hands && eased.spec.octaves === tuned.spec.octaves) break;
    tuned = tuneTempo(eased.spec, model, target, settings, bounds, sub);
  }

  if (slot.role !== "variation" || !slot.variation) {
    return {
      spec: tuned.spec,
      reason: slot.role === "warmup" ? "warmup" : "maintenance",
      predicted: tuned.p,
    };
  }

  const candidates = candidatesFor(slot.variation, tuned.spec, rt);
  if (candidates.length === 0) {
    return { spec: tuned.spec, reason: "maintenance", predicted: tuned.p };
  }
  const scored = candidates.map((spec) => {
    const prediction = predict(model, spec);
    const wanted = variationTarget(rt.config.challenge, prediction.uncertainty);
    const due = slot.variation === "tempo" ? 0 : dueFor(slot.variation!, spec, rt);
    return { spec, p: prediction.p, utility: -Math.abs(prediction.p - wanted) / 0.05 + due };
  });
  const best = pickWeighted(scored, (c) => Math.exp(c.utility), rt.rng);
  let { spec, p } = best;
  let note: string | undefined;
  if (p < 0.55) {
    // Too hard as it stands: also ease the tempo so the new dimension is a fair test.
    const easier = tuneTempo(spec, model, 0.8, settings, bounds, sub);
    spec = easier.spec;
    p = easier.p;
    note = "Slower than usual while this is new";
  }
  return {
    spec,
    reason: slot.variation === "tempo" || slot.variation === "handsRange" ? "stretch" : "variation",
    variation: slot.variation,
    predicted: p,
    note,
  };
}
