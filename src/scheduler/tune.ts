import type { ExerciseSpec, Subdivision } from "../exercise/spec.ts";
import { notesPerSecond } from "../exercise/tempo.ts";
import { type Model, predict } from "../model/ability.ts";
import type { Settings } from "../settings.ts";
import { type Bounds, bpmChoices, validSpec, withBpm } from "./constraints.ts";

export interface Tuned {
  spec: ExerciseSpec;
  p: number;
}

/**
 * Picks the tempo (and, if allowed, the note value) whose predicted success is nearest
 * `target`. Ties go to the slower note rate, so the easier option wins.
 */
export function tuneTempo(
  spec: ExerciseSpec,
  model: Model,
  target: number,
  settings: Settings,
  bounds: Bounds,
  subdivisions: readonly Subdivision[] = [spec.tempo.subdivision],
  maxBpmFor?: (spec: ExerciseSpec) => number,
): Tuned {
  let best: (Tuned & { error: number; nps: number }) | undefined;
  for (const subdivision of subdivisions) {
    const shape = { ...spec, tempo: { ...spec.tempo, subdivision } };
    const cap = maxBpmFor?.(shape) ?? Infinity;
    for (const bpm of bpmChoices(shape, bounds)) {
      if (bpm > cap && bpm !== bpmChoices(shape, bounds)[0]) continue;
      const candidate = withBpm(shape, bpm);
      if (!validSpec(candidate, settings)) continue;
      const p = predict(model, candidate).p;
      const error = Math.abs(p - target);
      const nps = notesPerSecond(candidate);
      if (
        !best ||
        error < best.error - 1e-9 ||
        (Math.abs(error - best.error) < 1e-9 && nps < best.nps)
      ) {
        best = { spec: candidate, p, error, nps };
      }
    }
  }
  if (!best) return { spec, p: predict(model, spec).p };
  return { spec: best.spec, p: best.p };
}
