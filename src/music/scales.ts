import {
  type PitchClass,
  type SpelledNote,
  FLAT_NAMES,
  SHARP_NAMES,
  parseNote,
  pitchClassOf,
  spellFromLetter,
  spelledName,
} from "./notes.ts";

export const SCALE_TYPES = [
  "major",
  "naturalMinor",
  "harmonicMinor",
  "melodicMinor",
  "chromatic",
] as const;
export type ScaleType = (typeof SCALE_TYPES)[number];

export const SCALE_TYPE_LABELS: Record<ScaleType, string> = {
  major: "major",
  naturalMinor: "natural minor",
  harmonicMinor: "harmonic minor",
  melodicMinor: "melodic minor",
  chromatic: "chromatic",
};

export function isMinor(type: ScaleType): boolean {
  return type === "naturalMinor" || type === "harmonicMinor" || type === "melodicMinor";
}

/** Semitone offsets within one octave, ascending, excluding the octave itself. */
const ASCENDING: Record<ScaleType, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  naturalMinor: [0, 2, 3, 5, 7, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  melodicMinor: [0, 2, 3, 5, 7, 9, 11],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

/** Offsets used when descending. Melodic minor descends in its natural form. */
const DESCENDING: Record<ScaleType, readonly number[]> = {
  ...ASCENDING,
  melodicMinor: ASCENDING.naturalMinor,
};

export function degreesPerOctave(type: ScaleType): number {
  return ASCENDING[type].length;
}

/** Conventional tonic spellings: majors and minors as they appear in key signatures. */
const MAJOR_TONICS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const MINOR_TONICS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];

export function tonicSpelling(pc: PitchClass, type: ScaleType): SpelledNote {
  return parseNote((isMinor(type) ? MINOR_TONICS : MAJOR_TONICS)[pc]!);
}

export function scaleName(pc: PitchClass, type: ScaleType): string {
  return `${spelledName(tonicSpelling(pc, type))} ${SCALE_TYPE_LABELS[type]}`;
}

/**
 * MIDI pitches for one hand playing `octaves` octaves from `startMidi`.
 * Ascending goes up from the tonic, descending starts at the top tonic and comes down,
 * and "both" goes up then down, sharing the top note.
 */
export function scalePitches(
  startMidi: number,
  type: ScaleType,
  octaves: number,
  direction: "ascending" | "descending" | "both",
): number[] {
  const up = runUp(startMidi, ASCENDING[type], octaves);
  const down = runUp(startMidi, DESCENDING[type], octaves).reverse();
  switch (direction) {
    case "ascending":
      return up;
    case "descending":
      return down;
    case "both":
      return [...up, ...down.slice(1)];
  }
}

function runUp(start: number, offsets: readonly number[], octaves: number): number[] {
  const out: number[] = [];
  for (let o = 0; o < octaves; o++) for (const off of offsets) out.push(start + 12 * o + off);
  out.push(start + 12 * octaves);
  return out;
}

/** Spelled note names of one octave of the scale, ascending (melodic minor uses its ascending form). */
export function spelledScale(pc: PitchClass, type: ScaleType): SpelledNote[] {
  const tonic = tonicSpelling(pc, type);
  const offsets = ASCENDING[type];
  if (type === "chromatic") {
    // Follow the tonic: flats from a flat tonic, sharps otherwise.
    const names = tonic.alter < 0 ? FLAT_NAMES : SHARP_NAMES;
    return offsets.map((off) => parseNote(names[pitchClassOf(pc + off)]!));
  }
  return offsets.map((off, i) => spellFromLetter(tonic.letter, i, pitchClassOf(pc + off)));
}
