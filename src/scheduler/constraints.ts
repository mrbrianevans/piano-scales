import { randomShape, validShape } from "../exercise/generator.ts";
import { isValid } from "../exercise/rules.ts";
import type { ExerciseSpec } from "../exercise/spec.ts";
import { MAX_BPM, MIN_BPM, maxBpm } from "../exercise/tempo.ts";
import type { PitchClass } from "../music/notes.ts";
import { seeded } from "../random.ts";
import { type SessionConfig, type Settings, scalePool } from "../settings.ts";

const NATURALS: readonly PitchClass[] = [0, 2, 4, 5, 7, 9, 11];

/** Settings narrowed by a session's keys and limits. Limits are hard filters. */
export function effectiveSettings(settings: Settings, config: SessionConfig): Settings {
  const { limits } = config;
  let keys = settings.enabledKeys;
  if (config.keys === "naturals") keys = keys.filter((k) => NATURALS.includes(k));
  if (config.keys === "custom" && config.customKeys.length) {
    keys = keys.filter((k) => config.customKeys.includes(k));
  }
  return {
    ...settings,
    // The session's own choices, such as its scale types, decide the pool.
    session: config,
    enabledKeys: keys,
    articulations: settings.articulations.filter((a) => !(limits.noStaccato && a === "staccato")),
    rhythms: settings.rhythms.filter((r) => !(limits.noSwing && r === "swung")),
    octaves: settings.octaves.filter((o) => !limits.maxOctaves || o <= limits.maxOctaves),
    hands: settings.hands.filter((h) => !limits.hands || h === limits.hands),
    dynamics: settings.dynamics.filter((d) => !limits.dynamics || d === limits.dynamics),
  };
}

/** True when the filters leave at least one valid exercise. */
export function hasValidExercise(settings: Settings): boolean {
  if (scalePool(settings).length === 0) return false;
  return validShape(settings, seeded(1), undefined, 400) !== undefined;
}

export interface Bounds {
  minBpm: number;
  tempoCap?: number;
}

export function boundsOf(settings: Settings, config: SessionConfig): Bounds {
  return { minBpm: Math.max(MIN_BPM, settings.minTempo), tempoCap: config.limits.tempoCap };
}

/** The tempos allowed for an exercise shape, in steps of 4. */
export function bpmChoices(spec: ExerciseSpec, bounds: Bounds): number[] {
  const ceiling = Math.min(maxBpm(spec, spec.tempo.subdivision), bounds.tempoCap ?? MAX_BPM);
  const start = Math.ceil(bounds.minBpm / 4) * 4;
  const out: number[] = [];
  for (let bpm = start; bpm <= ceiling; bpm += 4) out.push(bpm);
  if (out.length === 0) out.push(Math.min(bounds.minBpm, ceiling));
  return out;
}

export function withBpm(spec: ExerciseSpec, bpm: number): ExerciseSpec {
  return { ...spec, tempo: { ...spec.tempo, bpm } };
}

export function validSpec(spec: ExerciseSpec, settings: Settings): boolean {
  return isValid(spec, { keyboardSize: settings.keyboardSize });
}

export { randomShape };
