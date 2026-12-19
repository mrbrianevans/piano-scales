import { describe, expect, test } from "bun:test";
import {
  midiName,
  parseNote,
  pitchClassOf,
  pitchClassOfSpelled,
  spelledName,
} from "../src/music/notes.ts";
import { scaleName, scalePitches, spelledScale } from "../src/music/scales.ts";
import type { PitchClass } from "../src/music/notes.ts";

const names = (pc: number, type: Parameters<typeof spelledScale>[1]) =>
  spelledScale(pc as PitchClass, type)
    .map(spelledName)
    .join(" ");

describe("notes", () => {
  test("pitch classes wrap", () => {
    expect(pitchClassOf(60)).toBe(0);
    expect(pitchClassOf(-1)).toBe(11);
  });

  test("midi names", () => {
    expect(midiName(60)).toBe("C4");
    expect(midiName(21)).toBe("A0");
    expect(midiName(108)).toBe("C8");
  });

  test("parses accidentals", () => {
    expect(pitchClassOfSpelled(parseNote("F#"))).toBe(6);
    expect(pitchClassOfSpelled(parseNote("Bb"))).toBe(10);
    expect(pitchClassOfSpelled(parseNote("Cb"))).toBe(11);
  });
});

describe("scales", () => {
  test("spells majors with one of each letter", () => {
    expect(names(0, "major")).toBe("C D E F G A B");
    expect(names(6, "major")).toBe("F♯ G♯ A♯ B C♯ D♯ E♯");
    expect(names(1, "major")).toBe("D♭ E♭ F G♭ A♭ B♭ C");
  });

  test("spells minors", () => {
    expect(names(9, "naturalMinor")).toBe("A B C D E F G");
    expect(names(8, "harmonicMinor")).toBe("G♯ A♯ B C♯ D♯ E F𝄪");
    expect(names(0, "melodicMinor")).toBe("C D E♭ F G A B");
  });

  test("chromatic has twelve notes", () => {
    expect(spelledScale(0, "chromatic")).toHaveLength(12);
    expect(names(3, "chromatic").startsWith("E♭ E F G♭")).toBe(true);
    expect(names(2, "chromatic").startsWith("D D♯ E F")).toBe(true);
  });

  test("names keys conventionally", () => {
    expect(scaleName(1, "major")).toBe("D♭ major");
    expect(scaleName(1, "harmonicMinor")).toBe("C♯ harmonic minor");
  });

  test("pitches for one octave ascending", () => {
    expect(scalePitches(60, "major", 1, "ascending")).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
  });

  test("two octaves both ways shares the top note", () => {
    const p = scalePitches(60, "major", 2, "both");
    expect(p).toHaveLength(29);
    expect(p[14]).toBe(84);
    expect(p.at(-1)).toBe(60);
  });

  test("melodic minor descends in natural form", () => {
    expect(scalePitches(57, "melodicMinor", 1, "both")).toEqual([
      57, 59, 60, 62, 64, 66, 68, 69, 67, 65, 64, 62, 60, 59, 57,
    ]);
  });

  test("descending starts at the top", () => {
    expect(scalePitches(60, "chromatic", 1, "descending")).toEqual([
      72, 71, 70, 69, 68, 67, 66, 65, 64, 63, 62, 61, 60,
    ]);
  });
});
