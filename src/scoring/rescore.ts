import type { Attempt } from "../storage/types.ts";
import { SCORER_VERSION, scoreAttempt } from "./score.ts";

/**
 * Raw notes are the source of truth, so when the scorer improves, old attempts are scored
 * again. Returns only the attempts that changed. An attempt the new scorer cannot judge
 * keeps its old scores but is not rescored again.
 */
export function rescoreStale(attempts: Attempt[]): Attempt[] {
  const changed: Attempt[] = [];
  for (const a of attempts) {
    if (a.scorerVersion >= SCORER_VERSION) continue;
    const result = scoreAttempt(a.spec, a.keyboardSize, a.notes, a.source);
    changed.push({
      ...a,
      scorerVersion: SCORER_VERSION,
      scores: "scores" in result ? result.scores : a.scores,
    });
  }
  return changed;
}
