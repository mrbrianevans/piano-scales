import { randomExercise } from "../exercise/generator.ts";
import type { ExerciseSpec } from "../exercise/spec.ts";
import type { Random } from "../random.ts";
import type { Settings } from "../settings.ts";
import type { Attempt, Reason } from "../storage/types.ts";

export interface Choice {
  spec: ExerciseSpec;
  reason: Reason;
  /** Estimated probability of success, when the scheduler has one. */
  predicted?: number;
}

/** Picks the next exercise. For now this is uniformly random within the settings. */
export function chooseNext(settings: Settings, _attempts: Attempt[], rng: Random): Choice {
  return { spec: randomExercise(settings, rng), reason: "random" };
}
