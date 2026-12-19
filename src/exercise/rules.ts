/**
 * Compatibility rules. Every candidate exercise is checked against all of these.
 * Add new rules to RULES so they are easy to find and test.
 *
 * A hard rule rejects a spec outright. A soft rule allows it but with a reduced
 * probability (its weight), for combinations that are playable but unusual.
 *
 * Single-hand contrary motion needs no rule: contrary motion is its own hand
 * configuration, so it can never be combined with one hand.
 */
import { layout } from "./layout.ts";
import type { ExerciseSpec, KeyboardSize } from "./spec.ts";
import { MIN_BPM, maxBpm } from "./tempo.ts";

export interface RuleContext {
  keyboardSize: KeyboardSize;
}

export interface Rule {
  id: string;
  description: string;
  /** Hard rules return false to reject. Soft rules return a weight in (0, 1]. */
  kind: "hard" | "soft";
  check(spec: ExerciseSpec, ctx: RuleContext): boolean | number;
}

/** Highest contrary-motion range for a keyboard, since it uses twice the span. */
export function maxContraryOctaves(keyboardSize: KeyboardSize): number {
  return keyboardSize === 61 ? 2 : 3;
}

export const RULES: readonly Rule[] = [
  {
    id: "contrary-range",
    description:
      "Contrary motion from a shared note uses twice the range: at most 3 octaves (2 on a 61-key keyboard).",
    kind: "hard",
    check: (spec, ctx) =>
      spec.hands !== "contrary" || spec.octaves <= maxContraryOctaves(ctx.keyboardSize),
  },
  {
    id: "fits-keyboard",
    description: "Every note of the exercise must fit on the keyboard.",
    kind: "hard",
    check: (spec, ctx) => layout(spec, ctx.keyboardSize) !== undefined,
  },
  {
    id: "swing-needs-pairs",
    description: "Swing is applied to pairs of notes, so it does not apply to triplets.",
    kind: "hard",
    check: (spec) => spec.rhythm !== "swung" || spec.tempo.subdivision !== "triplet",
  },
  {
    id: "tempo-ceiling",
    description:
      "Tempo must lie between the minimum and a ceiling that drops with range and hands.",
    kind: "hard",
    check: (spec) =>
      spec.tempo.bpm >= MIN_BPM && spec.tempo.bpm <= maxBpm(spec, spec.tempo.subdivision),
  },
  {
    id: "staccato-swung",
    description: "Staccato and swung together is playable but unusual, so it is rarely chosen.",
    kind: "soft",
    check: (spec) => (spec.articulation === "staccato" && spec.rhythm === "swung" ? 0.15 : 1),
  },
];

export interface RuleResult {
  valid: boolean;
  /** Ids of hard rules the spec breaks. */
  violations: string[];
  /** Product of soft-rule weights, used as an acceptance probability. */
  weight: number;
}

export function evaluateRules(
  spec: ExerciseSpec,
  ctx: RuleContext,
  rules: readonly Rule[] = RULES,
): RuleResult {
  const violations: string[] = [];
  let weight = 1;
  for (const rule of rules) {
    const result = rule.check(spec, ctx);
    if (rule.kind === "hard") {
      if (result === false) violations.push(rule.id);
    } else {
      weight *= typeof result === "number" ? result : result ? 1 : 0;
    }
  }
  return { valid: violations.length === 0, violations, weight };
}

export function isValid(spec: ExerciseSpec, ctx: RuleContext): boolean {
  return evaluateRules(spec, ctx).valid;
}
