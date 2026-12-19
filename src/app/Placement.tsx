import { useSignal } from "@preact/signals";
import { HANDS_LABELS, describeSpec, octavesLabel } from "../exercise/describe.ts";
import { floorSpec } from "../exercise/ladders.ts";
import { type ExerciseSpec, type Hands, type Octaves, isTwoHanded } from "../exercise/spec.ts";
import { maxBpm } from "../exercise/tempo.ts";
import { validSpec } from "../scheduler/constraints.ts";
import { declareLevel, startPlacement } from "./session.ts";
import { error, settings } from "./state.ts";

/**
 * Offered until the player's level is known: a short probe if the app can listen, or the
 * option to say where to start. Placement needs scoring, so without listening it is deferred.
 */
export function PlacementCard() {
  const declaring = useSignal(false);
  const s = settings.value;
  const listening = s.listening !== "off";

  if (declaring.value) return <DeclareLevel onDone={() => (declaring.value = false)} />;

  return (
    <section class="card placement">
      <h2>Find your level</h2>
      {listening ? (
        <p>
          A short run of about 10-15 scales (5-8 minutes) finds where you are. It starts very easy
          and gets harder. Failing is expected: that is how it finds your edge. Every attempt is
          saved as normal practice.
        </p>
      ) : (
        <p>
          Finding your level needs the app to listen. Turn on the microphone or a MIDI keyboard
          below, or say where you would like to start. Until then exercises start from the easiest.
        </p>
      )}
      {error.value && listening && <p class="note warn">{error.value}</p>}
      <div class="row">
        {listening && (
          <button type="button" onClick={startPlacement}>
            Start
          </button>
        )}
        <button type="button" class="ghost" onClick={() => (declaring.value = true)}>
          Skip, I'll start from here
        </button>
      </div>
    </section>
  );
}

const HAND_CHOICES: Hands[] = ["right", "together", "contrary"];

/** The player states a level. The model treats it as a starting guess and corrects it. */
function DeclareLevel({ onDone }: { onDone: () => void }) {
  const s = settings.value;
  const octaves = useSignal<Octaves>(1);
  const hands = useSignal<Hands>("right");
  const bpm = useSignal(Math.max(s.minTempo, 60));

  const spec: ExerciseSpec = {
    ...floorSpec(s.minTempo),
    octaves: octaves.value,
    hands: hands.value,
    tempo: { bpm: bpm.value, subdivision: "quaver" },
  };
  const ceiling = maxBpm(spec, "quaver");
  const fitted = { ...spec, tempo: { ...spec.tempo, bpm: Math.min(bpm.value, ceiling) } };
  const valid = validSpec(fitted, s);

  const save = async () => {
    await declareLevel(fitted);
    onDone();
  };

  return (
    <section class="card placement">
      <h2>Where would you like to start?</h2>
      <p class="note">
        Pick something you can play comfortably most of the time. The app adjusts from there.
      </p>
      <div class="row">
        <label class="field">
          <span>Range</span>
          <select
            value={octaves.value}
            onChange={(e) =>
              (octaves.value = Number((e.currentTarget as HTMLSelectElement).value) as Octaves)
            }
          >
            {s.octaves.map((o) => (
              <option key={o} value={o}>
                {octavesLabel(o)}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>Hands</span>
          <select
            value={hands.value}
            onChange={(e) => (hands.value = (e.currentTarget as HTMLSelectElement).value as Hands)}
          >
            {HAND_CHOICES.filter((h) => s.hands.includes(h) || !isTwoHanded(h)).map((h) => (
              <option key={h} value={h}>
                {HANDS_LABELS[h]}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>Tempo (♩ =, quavers)</span>
          <input
            type="number"
            min={s.minTempo}
            max={ceiling}
            step={4}
            value={bpm.value}
            onInput={(e) =>
              (bpm.value = Math.max(
                s.minTempo,
                Number((e.currentTarget as HTMLInputElement).value) || s.minTempo,
              ))
            }
          />
        </label>
      </div>
      <p class="note">{valid ? describeSpec(fitted) : "That does not fit on your keyboard."}</p>
      <div class="row">
        <button type="button" disabled={!valid} onClick={save}>
          Start from here
        </button>
        <button type="button" class="ghost" onClick={onDone}>
          Back
        </button>
      </div>
    </section>
  );
}
