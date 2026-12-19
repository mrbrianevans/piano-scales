import type { ExerciseSpec } from "../exercise/spec.ts";
import type { Memory } from "../model/memory.ts";
import type { Model } from "../model/ability.ts";
import type { Random } from "../random.ts";
import type { ScaleRef, SessionConfig, Settings } from "../settings.ts";
import type { Attempt, Reason, VariationKind } from "../storage/types.ts";

export type SlotRole = "warmup" | "maintenance" | "variation" | "retry";

/** A place in the session. The key is fixed up front; the exercise is chosen when it is reached. */
export interface Slot {
  scale: ScaleRef;
  role: SlotRole;
  variation?: VariationKind;
  /** For a retry: the exercise that failed, to be eased by one step. */
  failed?: ExerciseSpec;
}

export interface Choice {
  spec: ExerciseSpec;
  reason: Reason;
  variation?: VariationKind;
  /** Estimated probability of success under the current model. */
  predicted?: number;
  /** A short human explanation, shown on the card. */
  note?: string;
}

export interface SessionPlan {
  id: string;
  startedAt: number;
  config: SessionConfig;
  /** Whether attempts will be scored and saved. */
  scored: boolean;
  slots: Slot[];
  /** Circle position the session started at and where the next one should continue. */
  cursorStart?: number;
  cursorEnd?: number;
}

/** Everything the scheduler reads. The model and memory are never written to here. */
export interface Runtime {
  /** Settings with the session's limits already applied. */
  settings: Settings;
  config: SessionConfig;
  model: Model;
  memory: Memory;
  history: Attempt[];
  now: number;
  rng: Random;
}
