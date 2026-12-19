/**
 * Everything the scheduler learns is derived from raw attempts, so it can be rebuilt at
 * any time. The abilities and memory tables are only a cache of this.
 */
import { BAD_SESSION_STREAK } from "../scheduler/retry.ts";
import type { ExerciseSpec } from "../exercise/spec.ts";
import type { AbilityRow, Attempt, CacheMeta } from "../storage/types.ts";
import { type Model, type Observation, emptyModel, modelForDeclared, observe } from "./ability.ts";
import { type Memory, type MemoryItem, reviewAll } from "./memory.ts";

/** Bump when the model's maths changes, so stale caches are rebuilt. */
export const MODEL_VERSION = 1;

/** The weight given to results after three unrelated failures in a row. */
const SUSPECT_WEIGHT = 0.25;
/** Below this the result is mostly noise; memory is not updated from it. */
const MIN_MEMORY_WEIGHT = 0.5;

export interface Derived {
  model: Model;
  memory: Memory;
}

/**
 * Turns attempts into observations, in time order. After three unrelated failures in a row
 * within a session, further failures are down-weighted: fatigue or a bad microphone
 * setup is a likelier cause than a sudden loss of skill.
 */
export function observationsOf(attempts: Attempt[]): Observation[] {
  const streaks = new Map<string, Set<string>>();
  return attempts.map((a) => {
    const keys = streaks.get(a.sessionId) ?? new Set<string>();
    let weight = a.scores.confidence;
    if (a.scores.success) {
      keys.clear();
    } else {
      keys.add(`${a.spec.tonic}:${a.spec.scaleType}`);
      if (keys.size >= BAD_SESSION_STREAK) weight *= SUSPECT_WEIGHT;
    }
    streaks.set(a.sessionId, keys);
    return { spec: a.spec, success: a.scores.success, weight, at: a.startedAt };
  });
}

export function derive(attempts: Attempt[], declared?: ExerciseSpec): Derived {
  const model = emptyModel();
  Object.assign(model, modelForDeclared(declared));
  const memory: Memory = new Map();
  for (const obs of observationsOf(attempts)) {
    observe(model, obs);
    if (obs.weight >= MIN_MEMORY_WEIGHT) reviewAll(memory, obs.spec, obs.success, obs.at);
  }
  return { model, memory };
}

const ABILITY = "ability";

export function toRows(derived: Derived): { abilities: AbilityRow[]; memory: MemoryItem[] } {
  const { model } = derived;
  const abilities: AbilityRow[] = [
    {
      component: ABILITY,
      value: model.ability,
      uncertainty: model.abilityVariance,
      attempts: model.attempts,
      lastUpdated: 0,
    },
    ...Object.entries(model.offsets).map(([component, s]) => ({
      component,
      value: s.offset,
      uncertainty: s.variance,
      attempts: s.attempts,
      lastUpdated: s.lastUpdated,
    })),
  ];
  return { abilities, memory: [...derived.memory.values()] };
}

export function fromRows(abilities: AbilityRow[], memory: MemoryItem[]): Derived {
  const model = emptyModel();
  for (const row of abilities) {
    if (row.component === ABILITY) {
      model.ability = row.value;
      model.abilityVariance = row.uncertainty;
      model.attempts = row.attempts;
    } else {
      model.offsets[row.component] = {
        offset: row.value,
        variance: row.uncertainty,
        attempts: row.attempts,
        lastUpdated: row.lastUpdated,
      };
    }
  }
  return { model, memory: new Map(memory.map((m) => [m.key, m])) };
}

export function metaFor(attempts: Attempt[]): CacheMeta {
  return {
    modelVersion: MODEL_VERSION,
    attempts: attempts.length,
    lastAttemptId: attempts.at(-1)?.id,
  };
}

/** Whether a stored cache was built from exactly these attempts by this version of the model. */
export function cacheMatches(meta: CacheMeta | undefined, attempts: Attempt[]): boolean {
  const now = metaFor(attempts);
  return (
    meta?.modelVersion === now.modelVersion &&
    meta.attempts === now.attempts &&
    meta.lastAttemptId === now.lastAttemptId
  );
}
