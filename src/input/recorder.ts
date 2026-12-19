import { type PlayedNote, type VelocityBin } from "../storage/types.ts";
import { velocityBin } from "../scoring/score.ts";

/** Collects note-on and note-off events into played notes, timed from the first note. */
export class NoteRecorder {
  private open = new Map<number, { onMs: number; velocity: number }>();
  private notes: PlayedNote[] = [];
  private t0?: number;
  /** Clock time of the most recent note-on, for idle detection. */
  lastOnAt = 0;
  noteOns = 0;

  get started(): boolean {
    return this.t0 !== undefined;
  }

  noteOn(pitch: number, velocity: number, at: number): void {
    this.t0 ??= at;
    this.lastOnAt = at;
    this.noteOns++;
    // A repeated note-on without a note-off closes the earlier one.
    this.close(pitch, at);
    this.open.set(pitch, { onMs: at - this.t0, velocity });
  }

  noteOff(pitch: number, at: number): void {
    this.close(pitch, at);
  }

  private close(pitch: number, at: number): void {
    const note = this.open.get(pitch);
    if (!note || this.t0 === undefined) return;
    this.open.delete(pitch);
    this.notes.push({
      pitch,
      onMs: note.onMs,
      offMs: Math.max(note.onMs, at - this.t0),
      velocityBin: velocityBin(note.velocity) as VelocityBin,
      confidence: 1,
    });
  }

  /** Closes any held notes at `at` and returns everything played. */
  finish(at: number): PlayedNote[] {
    for (const pitch of [...this.open.keys()]) this.close(pitch, at);
    return this.notes.toSorted((a, b) => a.onMs - b.onMs);
  }
}

const SETTLE_MS = 700;
const IDLE_MS = 3500;

/**
 * An attempt is over once as many notes as expected have been played (plus a moment for the
 * last to be released), or the player stops for a few seconds.
 */
export function isComplete(rec: NoteRecorder, expectedNotes: number, now: number): boolean {
  if (!rec.started) return false;
  const quiet = now - rec.lastOnAt;
  return (rec.noteOns >= expectedNotes && quiet >= SETTLE_MS) || quiet >= IDLE_MS;
}
