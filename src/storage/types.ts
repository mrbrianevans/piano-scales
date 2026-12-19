import type { ExerciseSpec } from "../exercise/spec.ts";
import type { MemoryItem } from "../model/memory.ts";
import type { SessionConfig, Settings } from "../settings.ts";

/** Only attempts the app listened to are saved, so there is no manual source. */
export type AttemptSource = "midi" | "mic";

/** Velocity is kept in coarse bins, to avoid claiming precision the microphone cannot give. */
export type VelocityBin = 0 | 1 | 2;

/** A MIDI-like record of one played note. Times are relative to the attempt start. */
export interface PlayedNote {
  pitch: number;
  onMs: number;
  offMs: number;
  velocityBin: VelocityBin;
  /** How sure the input is that this note was played; 1 for MIDI. */
  confidence: number;
}

/** Per-dimension scores in [0, 1]. Missing entries were not measured. */
export interface Scores {
  overall: number;
  /** Met the quality bar on the dimensions the input can measure reliably. */
  success: boolean;
  /** How far the scorer trusts this result, in (0, 1]; weights what the model learns. */
  confidence: number;
  pitch: number;
  tempo: number;
  evenness?: number;
  articulation?: number;
  dynamics?: number;
  /** Tempo actually played, as crotchets per minute. */
  playedBpm?: number;
}

/** Why the scheduler chose an exercise. Recorded for history, not used to derive state. */
export type Reason = "warmup" | "maintenance" | "stretch" | "variation" | "retry" | "placement";

/** The single dimension a variation slot changed. */
export type VariationKind = "tempo" | "articulation" | "handsRange" | "dynamics" | "rhythm";

/** Raw attempts are the source of truth; scores are recomputed when scorerVersion changes. */
export interface Attempt {
  id: string;
  sessionId: string;
  startedAt: number;
  spec: ExerciseSpec;
  source: AttemptSource;
  notes: PlayedNote[];
  scores: Scores;
  scorerVersion: number;
  reason?: Reason;
  variation?: VariationKind;
  /** Keyboard size in use, so the expected notes can be rebuilt when rescoring. */
  keyboardSize: Settings["keyboardSize"];
}

export interface SessionRecord {
  id: string;
  startedAt: number;
  kind: "practice" | "placement";
  config: SessionConfig;
  /** Position on the circle at the start and end, for circle orders. */
  cursorStart?: number;
  cursorEnd?: number;
}

/** Compressed audio of a microphone attempt, kept (opt-in) so it can be transcribed again. */
export interface RecordingRow {
  attemptId: string;
  createdAt: number;
  blob: Blob;
}

/**
 * One row of the abilities cache: the global ability (component "ability") or one
 * component's personal offset. Rebuildable from attempts at any time.
 */
export interface AbilityRow {
  component: string;
  /** Ability for the global row; difficulty offset for the others. */
  value: number;
  uncertainty: number;
  attempts: number;
  lastUpdated: number;
}

/** Identifies the attempts a derived cache was built from, so a stale cache is noticed. */
export interface CacheMeta {
  modelVersion: number;
  attempts: number;
  lastAttemptId?: string;
}

/** The interface the rest of the app uses, so the storage engine can change later. */
export interface Repository {
  saveAttempt(attempt: Attempt): Promise<void>;
  saveAttempts(attempts: Attempt[]): Promise<void>;
  getAttempts(since?: number): Promise<Attempt[]>;
  deleteAttempt(id: string): Promise<void>;
  clearAttempts(): Promise<void>;
  saveSession(session: SessionRecord): Promise<void>;
  getSessions(): Promise<SessionRecord[]>;
  getAbilities(): Promise<AbilityRow[]>;
  getMemory(): Promise<MemoryItem[]>;
  getCacheMeta(): Promise<CacheMeta | undefined>;
  /** Replaces the abilities and memory caches together with their meta. */
  replaceCache(abilities: AbilityRow[], memory: MemoryItem[], meta: CacheMeta): Promise<void>;
  saveRecording(recording: RecordingRow): Promise<void>;
  getRecording(attemptId: string): Promise<RecordingRow | undefined>;
  /** Attempt ids with a kept recording, oldest first. */
  recordingIds(): Promise<string[]>;
  deleteRecordings(attemptIds: string[]): Promise<void>;
  getSettings(): Promise<Partial<Settings> | undefined>;
  saveSettings(settings: Settings): Promise<void>;
}
