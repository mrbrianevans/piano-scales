import { describe, expect, test } from "bun:test";
import {
  LevelGate,
  amplitudeBin,
  buildCalibration,
  median,
  notesFromEvents,
} from "../src/input/transcribe.ts";
import { floorSpec } from "../src/exercise/ladders.ts";
import { expectedSteps } from "../src/exercise/expected.ts";
import { scoreAttempt } from "../src/scoring/score.ts";

describe("notesFromEvents", () => {
  test("times notes from the first, drops out-of-range pitches and sorts", () => {
    const notes = notesFromEvents([
      { startTimeSeconds: 1.5, durationSeconds: 0.2, pitchMidi: 62, amplitude: 0.5 },
      { startTimeSeconds: 1.0, durationSeconds: 0.2, pitchMidi: 60, amplitude: 0.5 },
      { startTimeSeconds: 0.2, durationSeconds: 0.2, pitchMidi: 10, amplitude: 0.9 },
    ]);
    expect(notes.map((n) => [n.pitch, n.onMs])).toEqual([
      [60, 0],
      [62, 500],
    ]);
    expect(notes[0]!.offMs).toBeCloseTo(200);
  });

  test("drops notes far quieter than the rest", () => {
    const e = { durationSeconds: 0.3, amplitude: 0.7 };
    const notes = notesFromEvents([
      { ...e, startTimeSeconds: 0, pitchMidi: 60 },
      { ...e, startTimeSeconds: 0.5, pitchMidi: 62 },
      { ...e, startTimeSeconds: 1, pitchMidi: 64 },
      { ...e, startTimeSeconds: 3, pitchMidi: 30, amplitude: 0.25 },
    ]);
    expect(notes.map((n) => n.pitch)).toEqual([60, 62, 64]);
  });

  test("lowers confidence for short notes and a poor signal", () => {
    const e = { startTimeSeconds: 0, pitchMidi: 60, amplitude: 0.5 };
    const [long] = notesFromEvents([{ ...e, durationSeconds: 0.3 }]);
    const [short] = notesFromEvents([{ ...e, durationSeconds: 0.01 }]);
    const [noisy] = notesFromEvents([{ ...e, durationSeconds: 0.3 }], { snr: 2 });
    expect(short!.confidence).toBeLessThan(long!.confidence);
    expect(noisy!.confidence).toBeLessThan(long!.confidence);
  });

  test("folds a quieter re-onset of a ringing note back into it", () => {
    const notes = notesFromEvents([
      { startTimeSeconds: 0, durationSeconds: 0.38, pitchMidi: 60, amplitude: 0.8 },
      { startTimeSeconds: 0.375, durationSeconds: 0.38, pitchMidi: 62, amplitude: 0.8 },
      { startTimeSeconds: 0.38, durationSeconds: 0.36, pitchMidi: 60, amplitude: 0.5 },
      // A real repeat, after a gap, is kept.
      { startTimeSeconds: 1.2, durationSeconds: 0.3, pitchMidi: 60, amplitude: 0.8 },
    ]);
    expect(notes.map((n) => [n.pitch, Math.round(n.onMs), Math.round(n.offMs)])).toEqual([
      [60, 0, 740],
      [62, 375, 755],
      [60, 1200, 1500],
    ]);
  });

  test("a clean transcription of the exercise scores as a success", () => {
    const spec = floorSpec(80);
    const events = expectedSteps(spec, 88).map((s) => ({
      startTimeSeconds: 0.3 + (s.beat * 60) / 80,
      durationSeconds: 0.3,
      pitchMidi: s.pitches[0]!,
      amplitude: 0.55,
    }));
    const result = scoreAttempt(spec, 88, notesFromEvents(events, { snr: 20 }), "mic");
    expect("scores" in result && result.scores.success).toBe(true);
  });
});

describe("amplitudeBin", () => {
  test("bins relative to the calibration", () => {
    const cal = {
      noiseRms: 0.001,
      softAmplitude: 0.3,
      loudAmplitude: 0.7,
      softRms: 0.02,
      loudRms: 0.2,
      calibratedAt: 0,
    };
    expect(amplitudeBin(0.3, cal)).toBe(0);
    expect(amplitudeBin(0.5, cal)).toBe(1);
    expect(amplitudeBin(0.7, cal)).toBe(2);
  });
});

describe("LevelGate", () => {
  test("starts on sound and ends after a quiet spell", () => {
    const gate = new LevelGate(0.002, 1000);
    expect(gate.push(0.001, 0)).toBe(false);
    expect(gate.started).toBe(false);
    expect(gate.push(0.1, 100)).toBe(false);
    expect(gate.started).toBe(true);
    expect(gate.push(0.05, 600)).toBe(false);
    // The decaying tail is still above 6% of the peak.
    expect(gate.push(0.01, 1400)).toBe(false);
    expect(gate.push(0.001, 2000)).toBe(false);
    expect(gate.push(0.001, 2500)).toBe(true);
    expect(gate.snr).toBeCloseTo(50);
  });

  test("stops at the maximum length", () => {
    const gate = new LevelGate(0.002, 1000, 3000);
    gate.push(0.1, 0);
    expect(gate.push(0.1, 2900)).toBe(false);
    expect(gate.push(0.1, 3000)).toBe(true);
  });
});

describe("buildCalibration", () => {
  test("uses the median amplitudes", () => {
    const r = buildCalibration(
      0.002,
      { peakRms: 0.03, amplitudes: [0.3, 0.32, 0.9] },
      { peakRms: 0.2, amplitudes: [0.7, 0.72, 0.1] },
      5,
    );
    expect("calibration" in r && r.calibration).toMatchObject({
      softAmplitude: 0.32,
      loudAmplitude: 0.7,
      calibratedAt: 5,
    });
  });

  test("reports problems instead of a bad calibration", () => {
    expect(
      buildCalibration(
        0.1,
        { peakRms: 0.2, amplitudes: [0.3] },
        { peakRms: 0.2, amplitudes: [0.6] },
        0,
      ),
    ).toHaveProperty("problem");
    expect(
      buildCalibration(
        0.001,
        { peakRms: 0.2, amplitudes: [] },
        { peakRms: 0.2, amplitudes: [0.6] },
        0,
      ),
    ).toHaveProperty("problem");
    expect(
      buildCalibration(
        0.001,
        { peakRms: 0.2, amplitudes: [0.5] },
        { peakRms: 0.3, amplitudes: [0.5] },
        0,
      ),
    ).toHaveProperty("problem");
  });

  test("median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});
