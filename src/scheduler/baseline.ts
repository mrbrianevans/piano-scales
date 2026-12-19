import { TYPE_PRIOR, accidentals, demand, floorSpec } from "../exercise/ladders.ts";
import type { ExerciseSpec } from "../exercise/spec.ts";
import { type Model, predict } from "../model/ability.ts";
import { type Settings, scalePool } from "../settings.ts";
import { type Bounds, validSpec } from "./constraints.ts";
import { tuneTempo } from "./tune.ts";

export interface Baseline {
  spec: ExerciseSpec;
  predicted: number;
}

/** The success rate the baseline is defined by. */
export const BASELINE_SUCCESS = 0.9;

/**
 * The most demanding exercise the player is predicted to manage about 90% of the time,
 * searched over the core dimensions only (range, hands, tempo); the rest stay at their
 * reference values. Derived from the model, never configured. For a new player it is
 * the floor or close to it.
 */
export function baselineOf(model: Model, settings: Settings, bounds: Bounds): Baseline {
  const pool = scalePool(settings);
  const easiness = (s: { tonic: ExerciseSpec["tonic"]; scaleType: ExerciseSpec["scaleType"] }) =>
    accidentals(s.tonic, s.scaleType) + TYPE_PRIOR[s.scaleType];
  const reference = pool.toSorted((a, b) => easiness(a) - easiness(b))[0] ?? {
    tonic: 0 as const,
    scaleType: "major" as const,
  };
  const floor: ExerciseSpec = {
    ...floorSpec(bounds.minBpm),
    ...reference,
    direction: settings.directions.includes("both") ? "both" : settings.directions[0]!,
    articulation: settings.articulations.includes("legato") ? "legato" : settings.articulations[0]!,
    rhythm: settings.rhythms.includes("straight") ? "straight" : settings.rhythms[0]!,
    dynamics: settings.dynamics.includes("mf") ? "mf" : settings.dynamics[0]!,
  };

  let best: (Baseline & { demand: number }) | undefined;
  for (const octaves of settings.octaves) {
    for (const hands of settings.hands) {
      const shape: ExerciseSpec = { ...floor, octaves, hands };
      const tuned = tuneTempo(
        shape,
        model,
        BASELINE_SUCCESS,
        settings,
        bounds,
        settings.subdivisions,
      );
      if (!validSpec(tuned.spec, settings) || tuned.p < BASELINE_SUCCESS - 0.03) continue;
      const d = demand(tuned.spec);
      if (!best || d > best.demand) best = { spec: tuned.spec, predicted: tuned.p, demand: d };
    }
  }
  if (best) return { spec: best.spec, predicted: best.predicted };
  // Nothing reaches 90%: use the easiest allowed shape at the slowest tempo.
  const easiest = tuneTempo(floor, model, 1, settings, bounds, settings.subdivisions);
  return { spec: easiest.spec, predicted: predict(model, easiest.spec).p };
}
