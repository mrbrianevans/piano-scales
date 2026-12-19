import { useSignal } from "@preact/signals";
import {
  capture,
  loadModel,
  measureNoise,
  micSupported,
  openMic,
  transcribeEvents,
} from "../input/mic.ts";
import { type MidiInputInfo, listMidiInputs, midiSupported } from "../input/midi.ts";
import { buildCalibration } from "../input/transcribe.ts";
import type { Listening } from "../settings.ts";
import { settings, updateSettings } from "./state.ts";

const LABELS: Record<Listening, string> = {
  off: "Off (unmarked)",
  mic: "Microphone",
  midi: "MIDI keyboard",
};

const LISTENINGS: Listening[] = ["off", "mic", "midi"];

const supported = (l: Listening) =>
  l === "off" || (l === "midi" ? midiSupported() : micSupported());

type Step = "idle" | "loading" | "quiet" | "soft" | "loud" | "working";

const STEP_TEXT: Record<Step, string> = {
  idle: "",
  loading: "Loading the listening model (first time only)…",
  quiet: "Stay quiet for a moment…",
  soft: "Play middle C softly, four times, then stop.",
  loud: "Now play middle C loudly, four times, then stop.",
  working: "Listening back…",
};

/**
 * Measures the room once: its noise level, and how a soft and a loud note sound through
 * this microphone. Loudness only means something relative to this.
 */
function MicCalibrator() {
  const step = useSignal<Step>("idle");
  const problem = useSignal("");
  const cal = settings.value.micCalibration;

  const run = async () => {
    problem.value = "";
    let stream: MediaStream | undefined;
    try {
      step.value = "loading";
      stream = await openMic();
      await loadModel();
      step.value = "quiet";
      const noise = await measureNoise(stream);
      const take = async (s: Step) => {
        step.value = s;
        const c = capture(stream!, { noiseRms: noise, idleMs: 1500, maxMs: 12_000, gated: true });
        const rec = await c.done;
        step.value = "working";
        const events = await transcribeEvents(rec);
        // Keep the notes near middle C; anything else is probably a harmonic or noise.
        const amplitudes = events
          .filter((e) => Math.abs(e.pitchMidi - 60) <= 1)
          .map((e) => e.amplitude);
        return { peakRms: rec.peakRms, amplitudes };
      };
      const soft = await take("soft");
      const loud = await take("loud");
      const result = buildCalibration(noise, soft, loud, Date.now());
      if ("problem" in result) problem.value = result.problem;
      else await updateSettings({ micCalibration: result.calibration });
    } catch (e) {
      problem.value = (e as Error).message;
    } finally {
      for (const t of stream?.getTracks() ?? []) t.stop();
      step.value = "idle";
    }
  };

  return (
    <div class="calibration">
      {step.value === "idle" ? (
        <>
          <p class="note">
            {cal
              ? `Calibrated ${new Date(cal.calibratedAt).toLocaleDateString()}. Calibrate again if you move room or device.`
              : "Before scoring, the app measures your room and microphone. It takes under a minute."}
          </p>
          <p class="note">
            Put the device near the piano. Use the visual count-in or headphones, so clicks are not
            recorded.
          </p>
          <button type="button" class={cal ? "ghost" : ""} onClick={run}>
            {cal ? "Calibrate again" : "Calibrate microphone"}
          </button>
        </>
      ) : (
        <p class="listen-status" aria-live="polite">
          {STEP_TEXT[step.value]}
        </p>
      )}
      {problem.value && <p class="note warn">{problem.value}</p>}
    </div>
  );
}

/** Chooses how the app listens. With listening off, nothing is scored or saved. */
export function ListeningSetup() {
  const inputs = useSignal<MidiInputInfo[]>([]);
  const status = useSignal("");
  const s = settings.value;

  const connect = async () => {
    try {
      inputs.value = await listMidiInputs();
      status.value = inputs.value.length
        ? ""
        : "No MIDI keyboard found. Plug one in and try again.";
      if (inputs.value.length && !inputs.value.some((i) => i.id === s.midiInputId)) {
        await updateSettings({ midiInputId: inputs.value[0]!.id });
      }
    } catch (e) {
      status.value = (e as Error).message;
    }
  };

  const choose = async (listening: Listening) => {
    await updateSettings({ listening });
    if (listening === "midi") await connect();
  };

  return (
    <fieldset class="group">
      <legend>Listening</legend>
      <div class="chips">
        {LISTENINGS.map((l) => (
          <label key={l} class="chip">
            <input
              type="radio"
              name="listening"
              checked={s.listening === l}
              disabled={!supported(l)}
              onChange={() => choose(l)}
            />
            <span>{LABELS[l]}</span>
          </label>
        ))}
      </div>
      {!midiSupported() && <p class="note">This browser has no Web MIDI support.</p>}
      {s.listening === "mic" && <MicCalibrator />}
      {s.listening === "midi" && (
        <label class="field">
          <span>Keyboard</span>
          <select
            value={s.midiInputId ?? ""}
            onFocus={connect}
            onChange={(e) =>
              updateSettings({ midiInputId: (e.currentTarget as HTMLSelectElement).value })
            }
          >
            {inputs.value.length === 0 && (
              <option value={s.midiInputId ?? ""}>Detect keyboards…</option>
            )}
            {inputs.value.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {status.value && <p class="note warn">{status.value}</p>}
    </fieldset>
  );
}
