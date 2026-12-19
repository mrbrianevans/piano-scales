/** The running session: plans the deck up front, then resolves each slot as it is reached. */
import { signal } from "@preact/signals";
import { type Baseline, baselineOf } from "../scheduler/baseline.ts";
import { boundsOf } from "../scheduler/constraints.ts";
import { type PlanInput, estimateCount, planSession, runtimeFor } from "../scheduler/plan.ts";
import { resolveSlot } from "../scheduler/resolve.ts";
import {
  BAD_SESSION_STREAK,
  MAX_RETRIES,
  failureStreak,
  requeueIndex,
} from "../scheduler/retry.ts";
import {
  type PlacementState,
  currentProbe,
  recordProbe,
  startPlacement as firstProbe,
} from "../scheduler/placement.ts";
import type { Choice, SessionPlan } from "../scheduler/types.ts";
import type { ExerciseSpec } from "../exercise/spec.ts";
import { MIN_BPM } from "../exercise/tempo.ts";
import { predict } from "../model/ability.ts";
import { releaseMic } from "../input/mic.ts";
import type { SessionConfig, Settings } from "../settings.ts";
import type { Attempt, AttemptSource, PlayedNote, Scores } from "../storage/types.ts";
import { SCORER_VERSION } from "../scoring/version.ts";
import {
  addAttempt,
  attempts,
  derived,
  error,
  rebuild,
  saveSession,
  settings,
  updateSettings,
} from "./state.ts";

export interface Running {
  plan: SessionPlan;
  index: number;
  choice: Choice;
  baseline: Baseline;
  retries: number;
  results: { key: string; success: boolean }[];
  finished: boolean;
  /** When the current exercise was shown, used as the attempt's start time. */
  shownAt: number;
  /** Set while finding the player's level instead of practising. */
  placement?: PlacementState;
  /** The current placement probe's result, applied when moving on. */
  probeResult?: boolean;
}

export const running = signal<Running | undefined>(undefined);

function inputFor(config: SessionConfig, scored: boolean, id: string): PlanInput {
  return {
    settings: settings.value,
    config,
    model: derived.value.model,
    memory: derived.value.memory,
    history: attempts.value,
    now: Date.now(),
    rng: Math.random,
    scored,
    id,
  };
}

/** Rough number of scales a session with this config would hold. */
export function previewCount(config: SessionConfig): number {
  return estimateCount(inputFor(config, settings.value.listening !== "off", "preview"));
}

function resolveCurrent(run: Running): Running {
  const input = inputFor(run.plan.config, run.plan.scored, run.plan.id);
  const rt = runtimeFor(input);
  const baseline = baselineOf(rt.model, rt.settings, boundsOf(rt.settings, rt.config));
  const slot = run.plan.slots[run.index]!;
  return { ...run, baseline, choice: resolveSlot(slot, baseline, rt), shownAt: Date.now() };
}

/** Why scoring cannot start with the current listening setup, if it cannot. */
function listeningProblem(s: Settings): string | undefined {
  if (s.listening === "mic" && !s.micCalibration) {
    return "Calibrate the microphone first (under Listening), so the app knows your room.";
  }
  return undefined;
}

export async function startSession(config: SessionConfig): Promise<void> {
  try {
    const scored = settings.value.listening !== "off";
    const problem = scored ? listeningProblem(settings.value) : undefined;
    if (problem) throw new Error(problem);
    const input = inputFor(config, scored, crypto.randomUUID());
    const { plan, baseline } = planSession(input);
    if (plan.cursorEnd !== undefined && config.order !== "random") {
      // The cursor is a setting, so it moves on even when nothing is scored.
      const cursors = { ...settings.value.cursors, [config.order]: plan.cursorEnd };
      await updateSettings({ cursors, session: config });
    } else {
      await updateSettings({ session: config });
    }
    if (scored) {
      await saveSession({
        id: plan.id,
        startedAt: plan.startedAt,
        kind: "practice",
        config,
        cursorStart: plan.cursorStart,
        cursorEnd: plan.cursorEnd,
      });
    }
    const first: Running = {
      plan,
      index: 0,
      baseline,
      choice: { spec: baseline.spec, reason: "maintenance" },
      retries: 0,
      results: [],
      finished: false,
      shownAt: Date.now(),
    };
    running.value = resolveCurrent(first);
    error.value = undefined;
  } catch (e) {
    error.value = (e as Error).message;
  }
}

const placementBounds = (s: Settings) => ({ minBpm: Math.max(MIN_BPM, s.minTempo) });

function probeChoice(spec: ExerciseSpec): Choice {
  return { spec, reason: "placement", predicted: predict(derived.value.model, spec).p };
}

/** Starts the short adaptive probe that finds the player's level. Needs listening. */
export async function startPlacement(): Promise<void> {
  try {
    const s = settings.value;
    if (s.listening === "off") throw new Error("Finding your level needs listening turned on.");
    const problem = listeningProblem(s);
    if (problem) throw new Error(problem);
    const state = firstProbe(s, placementBounds(s));
    const spec = currentProbe(state);
    if (!spec) throw new Error("These settings leave nothing to probe.");
    const id = crypto.randomUUID();
    const now = Date.now();
    await saveSession({ id, startedAt: now, kind: "placement", config: s.session });
    await updateSettings({ placement: { status: "running", sessionId: id } });
    running.value = {
      plan: { id, startedAt: now, config: s.session, scored: true, slots: [] },
      index: 0,
      baseline: { spec, predicted: 1 },
      choice: probeChoice(spec),
      retries: 0,
      results: [],
      finished: false,
      shownAt: now,
      placement: state,
    };
    error.value = undefined;
  } catch (e) {
    error.value = (e as Error).message;
  }
}

function nextProbe(run: Running): void {
  if (run.probeResult === undefined) {
    // No usable result (not heard well): offer the same probe again.
    running.value = { ...run, shownAt: Date.now() };
    return;
  }
  const s = settings.value;
  const state = recordProbe(run.placement!, run.probeResult, s, placementBounds(s));
  const spec = currentProbe(state);
  if (!spec) {
    running.value = { ...run, placement: state, probeResult: undefined, finished: true };
    void finishPlacement(run.plan.id);
    return;
  }
  running.value = {
    ...run,
    index: run.index + 1,
    placement: state,
    choice: probeChoice(spec),
    probeResult: undefined,
    shownAt: Date.now(),
  };
}

async function finishPlacement(sessionId: string): Promise<void> {
  await updateSettings({ placement: { status: "done", sessionId } });
  await rebuild();
}

/** Moves to the next slot, or finishes the session. */
export function next(): void {
  const run = running.value;
  if (!run) return;
  if (run.placement) return nextProbe(run);
  const index = run.index + 1;
  if (index >= run.plan.slots.length) {
    running.value = { ...run, index, finished: true };
  } else {
    running.value = resolveCurrent({ ...run, index });
  }
}

/**
 * Skips the current exercise without saving anything. While finding the player's level,
 * a skip means "too hard for now", so the probe counts as not passed.
 */
export function skip(): void {
  const run = running.value;
  if (!run) return;
  if (run.placement) return nextProbe({ ...run, probeResult: run.probeResult ?? false });
  next();
}

export function endSession(): void {
  const run = running.value;
  running.value = undefined;
  releaseMic();
  // An unfinished placement is offered again next time.
  if (run?.placement && settings.value.placement.status === "running") {
    void updateSettings({ placement: { status: "pending" } });
  }
}

/** The player declares their own level instead of being probed; the model corrects it. */
export async function declareLevel(spec: ExerciseSpec): Promise<void> {
  await updateSettings({ placement: { status: "skipped", declared: spec } });
  await rebuild();
}

/** Forgets any declared level and offers placement again. History is kept. */
export async function recalibrate(): Promise<void> {
  await updateSettings({ placement: { status: "pending" } });
  await rebuild();
}

/** Whether three unrelated failures in a row suggest stopping or checking the setup. */
export function isSuspect(run: Running): boolean {
  return failureStreak(run.results) >= BAD_SESSION_STREAK;
}

/** Saves a scored attempt for the current slot and re-queues it if it failed. */
export async function recordScored(
  source: AttemptSource,
  notes: PlayedNote[],
  scores: Scores,
): Promise<Attempt> {
  const run = running.value;
  if (!run) throw new Error("No session is running");
  const { choice } = run;
  const attempt: Attempt = {
    id: crypto.randomUUID(),
    sessionId: run.plan.id,
    startedAt: run.shownAt,
    spec: choice.spec,
    source,
    notes,
    scores,
    scorerVersion: SCORER_VERSION,
    reason: choice.reason,
    variation: choice.variation,
    keyboardSize: settings.value.keyboardSize,
  };
  await addAttempt(attempt);

  const result = {
    key: `${choice.spec.tonic}:${choice.spec.scaleType}`,
    success: scores.success,
  };
  if (run.placement) {
    running.value = { ...run, probeResult: scores.success, results: [...run.results, result] };
    return attempt;
  }

  const slots = [...run.plan.slots];
  let retries = run.retries;
  if (!scores.success && retries < MAX_RETRIES) {
    const at = requeueIndex(run.index + 1, slots.length, Math.random);
    slots.splice(at, 0, { scale: slots[run.index]!.scale, role: "retry", failed: choice.spec });
    retries++;
  }
  running.value = {
    ...run,
    retries,
    plan: { ...run.plan, slots },
    results: [...run.results, result],
  };
  return attempt;
}
