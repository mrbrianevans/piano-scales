/**
 * A session is a deck, not a series of independent draws: each key in the pool appears
 * once in a full session. Random order picks keys by neglect; circle orders follow a
 * fixed key order from a saved cursor.
 */
import type { PitchClass } from "../music/notes.ts";
import { type Random, pickWeighted } from "../random.ts";
import {
  MINOR_FORMS,
  type MinorForm,
  type Order,
  type ScaleRef,
  type Settings,
  scalePool,
} from "../settings.ts";
import type { Attempt } from "../storage/types.ts";

export const CIRCLE_OF_FIFTHS: readonly PitchClass[] = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
export const CIRCLE_OF_FOURTHS: readonly PitchClass[] = [0, 5, 10, 3, 8, 1, 6, 11, 4, 9, 2, 7];

const DAY_MS = 86_400_000;
const NEVER_PLAYED_DAYS = 365;

export const refKey = (s: Pick<ScaleRef, "tonic" | "scaleType">) => `${s.tonic}:${s.scaleType}`;

/** Days since each scale was last played, from scored attempts, for neglect weighting. */
export function daysSince(history: Attempt[], now: number): Map<string, number> {
  const last = new Map<string, number>();
  for (const a of history) {
    const key = refKey(a.spec);
    last.set(key, Math.max(last.get(key) ?? 0, a.startedAt));
  }
  const days = new Map<string, number>();
  for (const [key, at] of last) days.set(key, Math.max(0, (now - at) / DAY_MS));
  return days;
}

export function shuffle<T>(items: readonly T[], rng: Random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const neglectWeight = (days: number | undefined) =>
  Math.exp(Math.min(days ?? NEVER_PLAYED_DAYS, 60) / 15);

/**
 * Orders the pool by neglect: a weighted draw without replacement, where the longer a
 * scale has gone unplayed the likelier it is to come early. When more scales are wanted
 * than the pool holds, further rounds follow.
 */
export function neglectOrder(
  pool: ScaleRef[],
  history: Attempt[],
  now: number,
  rng: Random,
  count: number,
): ScaleRef[] {
  if (pool.length === 0) return [];
  const days = daysSince(history, now);
  const out: ScaleRef[] = [];
  while (out.length < count) {
    let remaining = [...pool];
    while (remaining.length && out.length < count) {
      const next = pickWeighted(remaining, (s) => neglectWeight(days.get(refKey(s))), rng);
      out.push(next);
      remaining = remaining.filter((s) => s !== next);
    }
  }
  return out;
}

export interface Deck {
  scales: ScaleRef[];
  /** Offset from the start position on the circle of each scale, so the cursor can move on. */
  offsets: number[];
}

/**
 * Scales for a circle order starting at position `start`. Each position yields the major
 * (if the pool has majors) and one minor (if it has minors): the relative or parallel
 * minor of that position, with the form chosen by neglect.
 */
export function circleDeck(
  settings: Settings,
  order: Exclude<Order, "random">,
  start: number,
  count: number,
  history: Attempt[],
  now: number,
  rng: Random,
): Deck {
  const circle = order === "fifths" ? CIRCLE_OF_FIFTHS : CIRCLE_OF_FOURTHS;
  const pool = scalePool(settings);
  const has = (tonic: number, scaleType: string) =>
    pool.some((p) => p.tonic === tonic && p.scaleType === scaleType);
  const days = daysSince(history, now);
  const scales: ScaleRef[] = [];
  const offsets: number[] = [];
  for (let i = 0; i < circle.length && scales.length < count; i++) {
    const major = circle[(start + i) % circle.length]!;
    if (has(major, "major")) scales.push({ tonic: major, scaleType: "major" });
    const minor = (settings.minorMode === "relative" ? (major + 9) % 12 : major) as PitchClass;
    const forms = MINOR_FORMS.filter((f: MinorForm) => has(minor, f));
    if (forms.length) {
      const form = pickWeighted(forms, (f) => neglectWeight(days.get(`${minor}:${f}`)), rng);
      scales.push({ tonic: minor, scaleType: form });
    }
    const chromaticOnly = pool.length > 0 && pool.every((p) => p.scaleType === "chromatic");
    if (chromaticOnly && has(major, "chromatic"))
      scales.push({ tonic: major, scaleType: "chromatic" });
    while (offsets.length < scales.length) offsets.push(i);
  }
  return { scales: scales.slice(0, count), offsets: offsets.slice(0, count) };
}
