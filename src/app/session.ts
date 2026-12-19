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
import type { Choice, SessionPlan } from "../scheduler/types.ts";
import type { SessionConfig } from "../settings.ts";
import type { Attempt, AttemptSource, PlayedNote, Scores } from "../storage/types.ts";
import { SCORER_VERSION } from "../scoring/version.ts";
import {
  addAttempt,
  attempts,
  derived,
  error,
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

export async function startSession(config: SessionConfig): Promise<void> {
  try {
    const scored = settings.value.listening !== "off";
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

/** Moves to the next slot, or finishes the session. */
export function next(): void {
  const run = running.value;
  if (!run) return;
  const index = run.index + 1;
  if (index >= run.plan.slots.length) {
    running.value = { ...run, index, finished: true };
  } else {
    running.value = resolveCurrent({ ...run, index });
  }
}

export function endSession(): void {
  running.value = undefined;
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
    results: [
      ...run.results,
      { key: `${choice.spec.tonic}:${choice.spec.scaleType}`, success: scores.success },
    ],
  };
  return attempt;
}
