import { useSignal } from "@preact/signals";
import { type MidiInputInfo, listMidiInputs, midiSupported } from "../input/midi.ts";
import type { Listening } from "../settings.ts";
import { settings, updateSettings } from "./state.ts";

const LABELS: Record<Exclude<Listening, "mic">, string> = {
  off: "Off (unmarked)",
  midi: "MIDI keyboard",
};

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
        {(Object.keys(LABELS) as Exclude<Listening, "mic">[]).map((l) => (
          <label key={l} class="chip">
            <input
              type="radio"
              name="listening"
              checked={s.listening === l}
              disabled={l === "midi" && !midiSupported()}
              onChange={() => choose(l)}
            />
            <span>{LABELS[l]}</span>
          </label>
        ))}
      </div>
      {!midiSupported() && <p class="note">This browser has no Web MIDI support.</p>}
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
