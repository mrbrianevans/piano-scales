/** Pitch classes 0-11, where 0 is C. */
export type PitchClass = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export const PITCH_CLASSES: readonly PitchClass[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"] as const;
export type Letter = (typeof LETTERS)[number];

/** Pitch class of each natural letter. */
const LETTER_PC: Record<Letter, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function pitchClassOf(midi: number): PitchClass {
  return (((midi % 12) + 12) % 12) as PitchClass;
}

/** Scientific octave number, where middle C (MIDI 60) is C4. */
export function octaveOf(midi: number): number {
  return Math.floor(midi / 12) - 1;
}

export function midiOf(pc: PitchClass, octave: number): number {
  return (octave + 1) * 12 + pc;
}

export function accidental(alter: number): string {
  switch (alter) {
    case -2:
      return "𝄫";
    case -1:
      return "♭";
    case 0:
      return "";
    case 1:
      return "♯";
    case 2:
      return "𝄪";
    default:
      throw new Error(`Unsupported alteration ${alter}`);
  }
}

/** A spelled note: a letter plus an alteration in semitones. */
export interface SpelledNote {
  letter: Letter;
  alter: number;
}

export function spelledName(note: SpelledNote): string {
  return note.letter + accidental(note.alter);
}

/** Parses a name such as "F#", "Bb" or "C" into a spelled note. */
export function parseNote(name: string): SpelledNote {
  const letter = name[0]?.toUpperCase() as Letter;
  if (!LETTERS.includes(letter)) throw new Error(`Bad note name: ${name}`);
  let alter = 0;
  for (const ch of name.slice(1)) {
    if (ch === "#" || ch === "♯") alter++;
    else if (ch === "b" || ch === "♭") alter--;
    else throw new Error(`Bad note name: ${name}`);
  }
  return { letter, alter };
}

export function pitchClassOfSpelled(note: SpelledNote): PitchClass {
  return pitchClassOf(LETTER_PC[note.letter] + note.alter);
}

/**
 * Spells the pitch class `pc` using the letter `steps` letters above `from`.
 * Used to spell diatonic scales so every letter appears once.
 */
export function spellFromLetter(from: Letter, steps: number, pc: PitchClass): SpelledNote {
  const letter = LETTERS[(LETTERS.indexOf(from) + steps) % 7]!;
  let alter = pc - LETTER_PC[letter];
  if (alter > 6) alter -= 12;
  if (alter < -6) alter += 12;
  return { letter, alter };
}

export const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/** Plain name for a MIDI number with sharps, e.g. 61 → "C#4". */
export function midiName(midi: number): string {
  return SHARP_NAMES[pitchClassOf(midi)]! + octaveOf(midi);
}
