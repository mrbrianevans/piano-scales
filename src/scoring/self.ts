import type { Scores } from "../storage/types.ts";

export interface SelfRating {
  value: 1 | 2 | 3 | 4;
  label: string;
  hint: string;
  score: number;
}

/** A quick self-rating, so the scheduler always has a signal even without listening. */
export const SELF_RATINGS: readonly SelfRating[] = [
  { value: 1, label: "Fell apart", hint: "Stopped or lost my place", score: 0.2 },
  { value: 2, label: "Shaky", hint: "Got through with slips", score: 0.55 },
  { value: 3, label: "Solid", hint: "A few small blemishes", score: 0.85 },
  { value: 4, label: "Easy", hint: "Clean and comfortable", score: 1 },
];

export function selfScores(value: SelfRating["value"]): Scores {
  const rating = SELF_RATINGS.find((r) => r.value === value)!;
  return { overall: rating.score, selfRating: value };
}
