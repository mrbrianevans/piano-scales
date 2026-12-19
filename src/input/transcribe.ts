/**
 * Pure helpers for the microphone pipeline: turning transcribed note events into played
 * notes, deciding when an attempt starts and ends from input levels, and building a
 * per-room calibration. Kept free of browser APIs so they can be tested.
 */
import type { MicCalibration } from "../settings.ts";
import type { PlayedNote, VelocityBin } from "../storage/types.ts";

/** A note as the transcription model reports it. */
export interface NoteEvent {
  startTimeSeconds: number;
  durationSeconds: number;
  pitchMidi: number;
  /** Mean model activation over the note, 0 to 1. */
  amplitude: number;
}

const PIANO_LOW = 21;
const PIANO_HIGH = 108;
/** Notes shorter than this are usually onset artefacts. */
const SHORT_MS = 40;
/** Notes quieter than this fraction of the median amplitude are dropped. */
const RELATIVE_FLOOR = 0.45;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = xs.toSorted((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Loudness bin from model amplitude, relative to the room's soft and loud references. */
export function amplitudeBin(amplitude: number, cal?: MicCalibration): VelocityBin {
  const soft = cal?.softAmplitude ?? 0.35;
  const loud = cal?.loudAmplitude ?? 0.65;
  const t = loud > soft ? (amplitude - soft) / (loud - soft) : 0.5;
  return t < 0.33 ? 0 : t < 0.67 ? 1 : 2;
}

/**
 * Converts model output to played notes, timed from the first note. Confidence comes from
 * the model's activation, lowered for very short notes and for a poor signal-to-noise ratio.
 */
export function notesFromEvents(
  events: NoteEvent[],
  options: { calibration?: MicCalibration; snr?: number } = {},
): PlayedNote[] {
  const merged = mergeContinuations(
    events.filter((e) => e.pitchMidi >= PIANO_LOW && e.pitchMidi <= PIANO_HIGH),
  );
  // Far quieter than the attempt as a whole is room noise or a faint harmonic.
  const floor = RELATIVE_FLOOR * median(merged.map((e) => e.amplitude));
  const inRange = merged.filter((e) => e.amplitude >= floor);
  if (inRange.length === 0) return [];
  const t0 = Math.min(...inRange.map((e) => e.startTimeSeconds));
  const snrFactor = options.snr === undefined ? 1 : clamp01((options.snr - 2) / 6);
  return inRange
    .map((e) => {
      const onMs = (e.startTimeSeconds - t0) * 1000;
      const lengthMs = e.durationSeconds * 1000;
      let confidence = clamp01(e.amplitude * 1.6) * (0.5 + 0.5 * snrFactor);
      if (lengthMs < SHORT_MS) confidence *= 0.5;
      return {
        pitch: Math.round(e.pitchMidi),
        onMs,
        offMs: onMs + Math.max(0, lengthMs),
        velocityBin: amplitudeBin(e.amplitude, options.calibration),
        confidence: Number(confidence.toFixed(3)),
      };
    })
    .sort((a, b) => a.onMs - b.onMs || a.pitch - b.pitch);
}

/** A same-pitch note starting within this long of the last one ending is the same note. */
const CONTINUATION_S = 0.03;

/**
 * A ringing note is often reported again, more quietly, when the next note starts. A
 * real repeat needs the key released first, which leaves a gap, so a quieter note that
 * continues straight on from one of the same pitch is folded back into it.
 */
export function mergeContinuations(events: NoteEvent[]): NoteEvent[] {
  const sorted = events.toSorted((a, b) => a.startTimeSeconds - b.startTimeSeconds);
  const last = new Map<number, NoteEvent>();
  const out: NoteEvent[] = [];
  for (const e of sorted) {
    const pitch = Math.round(e.pitchMidi);
    const prev = last.get(pitch);
    const prevEnd = prev ? prev.startTimeSeconds + prev.durationSeconds : -Infinity;
    if (prev && e.startTimeSeconds - prevEnd <= CONTINUATION_S && e.amplitude <= prev.amplitude) {
      const end = Math.max(prevEnd, e.startTimeSeconds + e.durationSeconds);
      prev.durationSeconds = end - prev.startTimeSeconds;
      continue;
    }
    const copy = { ...e };
    last.set(pitch, copy);
    out.push(copy);
  }
  return out;
}

/**
 * Decides from input levels when an attempt has started and finished. Piano notes decay
 * slowly, so silence is judged against both the noise floor and the loudest level heard.
 */
export class LevelGate {
  started = false;
  startedAt = 0;
  lastLoudAt = 0;
  peak = 0;

  constructor(
    private noise: number,
    private idleMs = 2500,
    private maxMs = 120_000,
  ) {}

  get startThreshold(): number {
    return Math.max(this.noise * 4, 0.01);
  }

  private quietThreshold(): number {
    return Math.max(this.noise * 2.5, this.peak * 0.06, 0.006);
  }

  /** Feeds one level reading (RMS) at time `at`, in ms. Returns true once the attempt is over. */
  push(rms: number, at: number): boolean {
    if (!this.started) {
      if (rms < this.startThreshold) return false;
      this.started = true;
      this.startedAt = at;
    }
    this.peak = Math.max(this.peak, rms);
    if (rms >= this.quietThreshold()) this.lastLoudAt = at;
    return at - this.lastLoudAt >= this.idleMs || at - this.startedAt >= this.maxMs;
  }

  /** Signal-to-noise ratio of what was heard. */
  get snr(): number {
    return this.peak / Math.max(this.noise, 1e-4);
  }
}

/** Below this the room is too noisy, or the microphone too far, to score reliably. */
export const MIN_CALIBRATION_SNR = 4;

export type CalibrationResult = { calibration: MicCalibration } | { problem: string };

/**
 * Builds a calibration from a quiet reading and two short recordings of the same note,
 * played softly and loudly.
 */
export function buildCalibration(
  noiseRms: number,
  soft: { peakRms: number; amplitudes: number[] },
  loud: { peakRms: number; amplitudes: number[] },
  now: number,
): CalibrationResult {
  if (soft.amplitudes.length === 0 || loud.amplitudes.length === 0) {
    return { problem: "No notes were heard. Move the device closer to the piano and try again." };
  }
  const snr = loud.peakRms / Math.max(noiseRms, 1e-4);
  if (snr < MIN_CALIBRATION_SNR) {
    return {
      problem:
        "The room is too noisy for the piano to be heard clearly. Move closer or reduce noise.",
    };
  }
  const softAmplitude = median(soft.amplitudes);
  const loudAmplitude = median(loud.amplitudes);
  if (loudAmplitude <= softAmplitude + 0.02) {
    return {
      problem: "The soft and loud notes sounded the same. Try a bigger difference.",
    };
  }
  return {
    calibration: {
      noiseRms,
      softAmplitude,
      loudAmplitude,
      softRms: soft.peakRms,
      loudRms: loud.peakRms,
      calibratedAt: now,
    },
  };
}
