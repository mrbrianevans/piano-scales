import type { ExerciseSpec } from "../exercise/spec.ts";
import type { Settings } from "../settings.ts";

export type AttemptSource = "midi" | "mic" | "self";

/** A MIDI-like record of one played note. Times are relative to the attempt start. */
export interface PlayedNote {
  pitch: number;
  onMs: number;
  offMs: number;
  velocity: number;
}

/** Per-dimension scores in [0, 1]. Missing entries were not measured. */
export interface Scores {
  overall: number;
  pitch?: number;
  timing?: number;
  evenness?: number;
  articulation?: number;
  dynamics?: number;
  sync?: number;
  /** Self-rating, 1-4, when the player rated the attempt themselves. */
  selfRating?: number;
}

/** Why the scheduler chose an exercise. Recorded for history, not used to derive state. */
export type Reason = "stretch" | "review" | "variety" | "ease" | "climb" | "random";

/** Raw attempts are the source of truth; scores are recomputed when scorerVersion changes. */
export interface Attempt {
  id: string;
  startedAt: number;
  spec: ExerciseSpec;
  source: AttemptSource;
  notes: PlayedNote[];
  scores: Scores;
  scorerVersion: number;
  reason?: Reason;
  /** Keyboard size in use, so the expected notes can be rebuilt when rescoring. */
  keyboardSize: Settings["keyboardSize"];
}

/** Cached per-component skill estimate. Rebuildable from attempts at any time. */
export interface Skill {
  key: string;
  estimate: number;
  attempts: number;
  lastPractised: number;
}

/** The interface the rest of the app uses, so the storage engine can change later. */
export interface Repository {
  saveAttempt(attempt: Attempt): Promise<void>;
  saveAttempts(attempts: Attempt[]): Promise<void>;
  getAttempts(since?: number): Promise<Attempt[]>;
  deleteAttempt(id: string): Promise<void>;
  clearAttempts(): Promise<void>;
  getSkills(): Promise<Skill[]>;
  replaceSkills(skills: Skill[]): Promise<void>;
  getSettings(): Promise<Partial<Settings> | undefined>;
  saveSettings(settings: Settings): Promise<void>;
}
