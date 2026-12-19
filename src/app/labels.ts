import { type PitchClass, spelledName } from "../music/notes.ts";
import { tonicSpelling } from "../music/scales.ts";

/** Name of a major key by its tonic, e.g. "E♭". */
export function keyName(pc: PitchClass): string {
  return spelledName(tonicSpelling(pc, "major"));
}
