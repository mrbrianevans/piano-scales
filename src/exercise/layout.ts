import { midiOf } from "../music/notes.ts";
import { scalePitches } from "../music/scales.ts";
import type { ExerciseSpec, KeyboardSize } from "./spec.ts";

/** Lowest and highest MIDI notes for each keyboard size. */
export const KEYBOARD_RANGE: Record<KeyboardSize, { low: number; high: number }> = {
  88: { low: 21, high: 108 }, // A0-C8
  76: { low: 28, high: 103 }, // E1-G7
  61: { low: 36, high: 96 }, // C2-C7
};

export interface HandPart {
  hand: "left" | "right";
  pitches: number[];
}

type Shape = Omit<ExerciseSpec, "tempo" | "articulation" | "rhythm" | "dynamics">;

/** Pitches for each hand when the right hand (or shared) tonic is `start`. */
function partsFrom(spec: Shape, start: number): HandPart[] {
  const { scaleType: type, octaves: n, direction } = spec;
  switch (spec.hands) {
    case "right":
      return [{ hand: "right", pitches: scalePitches(start, type, n, direction) }];
    case "left":
      return [{ hand: "left", pitches: scalePitches(start - 12, type, n, direction) }];
    case "together":
      return [
        { hand: "left", pitches: scalePitches(start - 12, type, n, direction) },
        { hand: "right", pitches: scalePitches(start, type, n, direction) },
      ];
    case "contrary":
      return [
        { hand: "left", pitches: mirroredLeft(spec, start) },
        { hand: "right", pitches: scalePitches(start, type, n, direction) },
      ];
  }
}

/** Left hand in contrary motion moves in the opposite direction to the right. */
function mirroredLeft(spec: Shape, start: number): number[] {
  const n = spec.octaves;
  const low = start - 12 * n;
  const down = scalePitches(low, spec.scaleType, n, "descending");
  const up = scalePitches(low, spec.scaleType, n, "ascending");
  switch (spec.direction) {
    case "ascending":
      return down; // tonic down to the bottom
    case "descending":
      return up; // bottom up to the shared tonic
    case "both":
      return [...down, ...up.slice(1)];
  }
}

/**
 * Places the exercise on the keyboard, preferring the right-hand (or, in contrary
 * motion, the shared) tonic nearest middle C. Returns undefined if it cannot fit.
 */
export function layout(spec: Shape, keyboard: KeyboardSize): HandPart[] | undefined {
  const { low, high } = KEYBOARD_RANGE[keyboard];
  const candidates: { parts: HandPart[]; distance: number }[] = [];
  for (let octave = 0; octave <= 8; octave++) {
    const start = midiOf(spec.tonic, octave);
    const parts = partsFrom(spec, start);
    const all = parts.flatMap((p) => p.pitches);
    if (Math.min(...all) < low || Math.max(...all) > high) continue;
    candidates.push({ parts, distance: Math.abs(start - 60) });
  }
  candidates.sort((a, b) => a.distance - b.distance);
  return candidates[0]?.parts;
}

/** Number of semitones the exercise spans across both hands. */
export function spanSemitones(parts: HandPart[]): number {
  const all = parts.flatMap((p) => p.pitches);
  return Math.max(...all) - Math.min(...all);
}
