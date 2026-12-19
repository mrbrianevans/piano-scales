/**
 * Microphone input. Audio is captured on the device with the browser's processing turned
 * off, and transcribed after the attempt by Spotify's Basic Pitch model, which is loaded
 * lazily (it is large) and cached by the service worker for offline use.
 */
import type { MicCalibration } from "../settings.ts";
import type { PlayedNote } from "../storage/types.ts";
import { LevelGate, type NoteEvent, notesFromEvents } from "./transcribe.ts";

export const micSupported = (): boolean =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

const MODEL_RATE = 22050;

/** Opens the microphone with auto gain, noise suppression and echo cancellation off. */
export async function openMic(): Promise<MediaStream> {
  if (!micSupported()) throw new Error("This browser cannot use the microphone.");
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        autoGainControl: false,
        noiseSuppression: false,
        echoCancellation: false,
        channelCount: 1,
      },
    });
  } catch (e) {
    const name = (e as DOMException).name;
    throw new Error(
      name === "NotAllowedError"
        ? "Microphone access was refused. Allow it in the browser settings to be scored."
        : "No microphone could be opened.",
    );
  }
}

let shared: MediaStream | undefined;

/** The microphone stream, opened once and kept for the rest of the session. */
export async function sharedMic(): Promise<MediaStream> {
  if (shared?.active) return shared;
  shared = await openMic();
  return shared;
}

/** Closes the microphone, so the browser stops showing it as in use. */
export function releaseMic(): void {
  for (const track of shared?.getTracks() ?? []) track.stop();
  shared = undefined;
}

export interface Capture {
  /** Resolves with the recorded audio once `stop` is called or the gate closes. */
  done: Promise<Recording>;
  stop(): void;
  /** Called with each level reading (RMS), for a meter. */
  onLevel?: (rms: number) => void;
  /** Becomes true once sound above the noise floor is heard. */
  readonly started: boolean;
}

export interface Recording {
  samples: Float32Array;
  sampleRate: number;
  peakRms: number;
  snr: number;
  /** Compressed audio, when asked for, for keeping and rescoring later. */
  blob?: Blob;
}

/**
 * Records from a stream. With a gate, recording stops by itself a moment after the player
 * stops; without one, it runs until `stop` or `maxMs`.
 */
export function capture(
  stream: MediaStream,
  options: { noiseRms?: number; idleMs?: number; maxMs: number; gated: boolean; keep?: boolean },
): Capture {
  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  // ScriptProcessor is deprecated but works everywhere without serving a worklet file.
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  source.connect(processor);
  processor.connect(mute).connect(ctx.destination);

  const chunks: Float32Array[] = [];
  const gate = new LevelGate(options.noiseRms ?? 0.002, options.idleMs, options.maxMs);
  const t0 = performance.now();
  let finished = false;
  let resolve!: (r: Recording) => void;
  const done = new Promise<Recording>((r) => (resolve = r));

  let recorder: MediaRecorder | undefined;
  const parts: Blob[] = [];
  if (options.keep && typeof MediaRecorder !== "undefined") {
    try {
      recorder = new MediaRecorder(stream, { audioBitsPerSecond: 24_000 });
      recorder.ondataavailable = (e) => parts.push(e.data);
      recorder.start();
    } catch {
      recorder = undefined;
    }
  }

  const handle: Capture = {
    done,
    get started() {
      return gate.started;
    },
    stop() {
      if (finished) return;
      finished = true;
      processor.disconnect();
      source.disconnect();
      const length = chunks.reduce((n, c) => n + c.length, 0);
      const samples = new Float32Array(length);
      let offset = 0;
      for (const c of chunks) {
        samples.set(c, offset);
        offset += c.length;
      }
      const result = { samples, sampleRate: ctx.sampleRate, peakRms: gate.peak, snr: gate.snr };
      void ctx.close();
      if (!recorder || recorder.state === "inactive") return resolve(result);
      recorder.onstop = () =>
        resolve({ ...result, blob: new Blob(parts, { type: recorder!.mimeType }) });
      recorder.stop();
    },
  };

  processor.onaudioprocess = (e) => {
    if (finished) return;
    const input = e.inputBuffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i]! * input[i]!;
    const rms = Math.sqrt(sum / input.length);
    handle.onLevel?.(rms);
    const now = performance.now() - t0;
    const over = gate.push(rms, now);
    // Keep a little audio before the first sound, so the first onset is not clipped.
    if (!gate.started && chunks.length >= 2) chunks.shift();
    chunks.push(new Float32Array(input));
    if ((options.gated && over) || now >= options.maxMs) handle.stop();
  };
  return handle;
}

/** Measures the quiet room's input level for a moment. */
export async function measureNoise(stream: MediaStream, ms = 1500): Promise<number> {
  const levels: number[] = [];
  const c = capture(stream, { maxMs: ms, gated: false });
  c.onLevel = (rms) => levels.push(rms);
  await c.done;
  levels.sort((a, b) => a - b);
  // A high quantile, so a quiet room with the odd click is not underestimated.
  return levels[Math.floor(levels.length * 0.8)] ?? 0.002;
}

async function resample(samples: Float32Array, rate: number): Promise<Float32Array> {
  if (rate === MODEL_RATE) return samples;
  const length = Math.max(1, Math.ceil((samples.length * MODEL_RATE) / rate));
  const offline = new OfflineAudioContext(1, length, MODEL_RATE);
  const buffer = offline.createBuffer(1, samples.length || 1, rate);
  buffer.copyToChannel(new Float32Array(samples), 0);
  const node = offline.createBufferSource();
  node.buffer = buffer;
  node.connect(offline.destination);
  node.start();
  return (await offline.startRendering()).getChannelData(0);
}

type BasicPitchModule = typeof import("@spotify/basic-pitch");
let model:
  { lib: BasicPitchModule; instance: InstanceType<BasicPitchModule["BasicPitch"]> } | undefined;

/** Loads the transcription model, once. */
export async function loadModel(): Promise<void> {
  if (model) return;
  const lib = await import("@spotify/basic-pitch");
  const url = new URL("model/model.json", document.baseURI).href;
  model = { lib, instance: new lib.BasicPitch(url) };
  await model.instance.model;
}

/** Transcribes recorded audio into note events. */
export async function transcribeEvents(
  rec: Recording,
  onProgress?: (fraction: number) => void,
): Promise<NoteEvent[]> {
  await loadModel();
  const { lib, instance } = model!;
  const audio = await resample(rec.samples, rec.sampleRate);
  let frames: number[][] = [];
  let onsets: number[][] = [];
  await instance.evaluateModel(
    audio,
    (f, o) => {
      frames = frames.concat(f);
      onsets = onsets.concat(o);
    },
    (p) => onProgress?.(p),
  );
  return lib.noteFramesToTime(lib.outputToNotesPoly(frames, onsets, 0.3, 0.25, 5));
}

/** Transcribes an attempt into played notes for scoring. */
export async function transcribe(
  rec: Recording,
  calibration: MicCalibration | undefined,
  onProgress?: (fraction: number) => void,
): Promise<PlayedNote[]> {
  const events = await transcribeEvents(rec, onProgress);
  return notesFromEvents(events, { calibration, snr: rec.snr });
}
