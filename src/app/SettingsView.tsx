import {
  ARTICULATION_LABELS,
  DIRECTION_LABELS,
  DYNAMICS_LABELS,
  HANDS_LABELS,
  RHYTHM_LABELS,
  SUBDIVISION_LABELS,
  octavesLabel,
} from "../exercise/describe.ts";
import {
  ARTICULATIONS,
  DIRECTIONS,
  DYNAMICS,
  HANDS,
  KEYBOARD_SIZES,
  OCTAVES,
  RHYTHMS,
  SUBDIVISIONS,
} from "../exercise/spec.ts";
import { PITCH_CLASSES, spelledName } from "../music/notes.ts";
import { SCALE_TYPES, SCALE_TYPE_LABELS, tonicSpelling } from "../music/scales.ts";
import { MINOR_FORMS, POOLS, POOL_LABELS, type ScaleRef, type Settings } from "../settings.ts";
import { describeSpec } from "../exercise/describe.ts";
import { keyName } from "./labels.ts";
import { recalibrate } from "./session.ts";
import { settings, updateSettings, view } from "./state.ts";

const PLACEMENT_TEXT: Record<Settings["placement"]["status"], string> = {
  pending: "Not found yet. You'll be offered a short probe on the Practise tab.",
  running: "Being found now.",
  done: "Found by a placement probe, and refined by every scored attempt since.",
  skipped: "You chose a starting point; scored attempts correct it.",
};

interface GroupProps<T extends string | number> {
  legend: string;
  options: readonly T[];
  selected: readonly T[];
  label: (value: T) => string;
  onChange: (values: T[]) => void;
  /** Whether at least one option must stay selected. */
  required?: boolean;
}

function CheckboxGroup<T extends string | number>(props: GroupProps<T>) {
  const { legend, options, selected, label, onChange, required = true } = props;
  const toggle = (value: T, on: boolean) => {
    const next = on ? [...selected, value] : selected.filter((v) => v !== value);
    if (required && next.length === 0) return;
    onChange(options.filter((o) => next.includes(o)));
  };
  return (
    <fieldset class="group">
      <legend>{legend}</legend>
      <div class="chips">
        {options.map((o) => (
          <label key={o} class="chip">
            <input
              type="checkbox"
              checked={selected.includes(o)}
              onChange={(e) => toggle(o, (e.currentTarget as HTMLInputElement).checked)}
            />
            <span>{label(o)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const refId = (r: ScaleRef) => `${r.tonic}:${r.scaleType}`;

export function SettingsView() {
  const s = settings.value;
  const save = async (patch: Partial<Settings>) => {
    await updateSettings(patch);
  };
  const allRefs = SCALE_TYPES.flatMap((scaleType) =>
    PITCH_CLASSES.map((tonic): ScaleRef => ({ tonic, scaleType })),
  );

  return (
    <>
      <section class="card">
        <h2>Instrument</h2>
        <label class="field">
          <span>Keyboard size</span>
          <select
            value={s.keyboardSize}
            onChange={(e) =>
              save({
                keyboardSize: Number(
                  (e.currentTarget as HTMLSelectElement).value,
                ) as Settings["keyboardSize"],
              })
            }
          >
            {KEYBOARD_SIZES.map((k) => (
              <option key={k} value={k}>
                {k} keys
              </option>
            ))}
          </select>
        </label>
      </section>

      <section class="card">
        <h2>Scales</h2>
        <label class="field">
          <span>Choose from</span>
          <select
            value={s.pool}
            onChange={(e) =>
              save({ pool: (e.currentTarget as HTMLSelectElement).value as Settings["pool"] })
            }
          >
            {POOLS.map((p) => (
              <option key={p} value={p}>
                {POOL_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        {s.pool === "curated" ? (
          <CheckboxGroup
            legend="Curated scales"
            options={allRefs.map(refId)}
            selected={s.curated.map(refId)}
            label={(id) => {
              const r = allRefs.find((x) => refId(x) === id)!;
              return `${spelledName(tonicSpelling(r.tonic, r.scaleType))} ${SCALE_TYPE_LABELS[r.scaleType]}`;
            }}
            onChange={(ids) => save({ curated: allRefs.filter((r) => ids.includes(refId(r))) })}
          />
        ) : (
          <>
            <CheckboxGroup
              legend="Keys"
              options={PITCH_CLASSES}
              selected={s.enabledKeys}
              label={keyName}
              onChange={(enabledKeys) => save({ enabledKeys })}
            />
            {s.pool !== "majors" && (
              <CheckboxGroup
                legend="Minor forms"
                options={MINOR_FORMS}
                selected={s.minorForms}
                label={(t) => SCALE_TYPE_LABELS[t]}
                onChange={(minorForms) => save({ minorForms })}
              />
            )}
            {s.pool === "mixed" && (
              <label class="toggle">
                <input
                  type="checkbox"
                  checked={s.includeChromatic}
                  onChange={(e) =>
                    save({ includeChromatic: (e.currentTarget as HTMLInputElement).checked })
                  }
                />
                Include chromatic scales
              </label>
            )}
          </>
        )}
      </section>

      <section class="card">
        <h2>Exercise dimensions</h2>
        <CheckboxGroup
          legend="Octaves"
          options={OCTAVES}
          selected={s.octaves}
          label={octavesLabel}
          onChange={(octaves) => save({ octaves })}
        />
        <CheckboxGroup
          legend="Direction"
          options={DIRECTIONS}
          selected={s.directions}
          label={(d) => DIRECTION_LABELS[d]}
          onChange={(directions) => save({ directions })}
        />
        <CheckboxGroup
          legend="Hands"
          options={HANDS}
          selected={s.hands}
          label={(h) => HANDS_LABELS[h]}
          onChange={(hands) => save({ hands })}
        />
        <CheckboxGroup
          legend="Articulation"
          options={ARTICULATIONS}
          selected={s.articulations}
          label={(a) => ARTICULATION_LABELS[a]}
          onChange={(articulations) => save({ articulations })}
        />
        <CheckboxGroup
          legend="Rhythm"
          options={RHYTHMS}
          selected={s.rhythms}
          label={(r) => RHYTHM_LABELS[r]}
          onChange={(rhythms) => save({ rhythms })}
        />
        <CheckboxGroup
          legend="Dynamics"
          options={DYNAMICS}
          selected={s.dynamics}
          label={(d) => DYNAMICS_LABELS[d]}
          onChange={(dynamics) => save({ dynamics })}
        />
        <CheckboxGroup
          legend="Note values"
          options={SUBDIVISIONS}
          selected={s.subdivisions}
          label={(d) => SUBDIVISION_LABELS[d]}
          onChange={(subdivisions) => save({ subdivisions })}
        />
      </section>

      <section class="card">
        <h2>Practice</h2>
        <label class="field">
          <span>Lowest tempo (crotchet =)</span>
          <input
            type="number"
            min={40}
            max={120}
            value={s.minTempo}
            onChange={(e) =>
              save({
                minTempo: Math.max(40, Number((e.currentTarget as HTMLInputElement).value) || 50),
              })
            }
          />
        </label>
        <label class="field">
          <span>Seconds between attempts (for time estimates)</span>
          <input
            type="number"
            min={0}
            max={120}
            value={s.overheadSeconds}
            onChange={(e) =>
              save({
                overheadSeconds: Math.max(
                  0,
                  Number((e.currentTarget as HTMLInputElement).value) || 0,
                ),
              })
            }
          />
        </label>
        <label class="field">
          <span>Minors in circle orders</span>
          <select
            value={s.minorMode}
            onChange={(e) =>
              save({
                minorMode: (e.currentTarget as HTMLSelectElement).value as Settings["minorMode"],
              })
            }
          >
            <option value="relative">Relative minors (same key signature)</option>
            <option value="parallel">Parallel minors (same tonic)</option>
          </select>
        </label>
      </section>

      <section class="card">
        <h2>Listening</h2>
        <label class="field">
          <span>Count-in beats</span>
          <input
            type="number"
            min={0}
            max={8}
            value={s.countInBeats}
            onChange={(e) =>
              save({
                countInBeats: Math.min(
                  8,
                  Math.max(0, Math.round(Number((e.currentTarget as HTMLInputElement).value) || 0)),
                ),
              })
            }
          />
        </label>
        <label class="toggle">
          <input
            type="checkbox"
            checked={s.audibleClick}
            onChange={(e) => save({ audibleClick: (e.currentTarget as HTMLInputElement).checked })}
          />
          Audible count-in click (MIDI only; with the microphone the count-in is always silent)
        </label>
        <label class="field">
          <span>Keep microphone recordings</span>
          <select
            value={s.keepRecordings}
            onChange={(e) =>
              save({ keepRecordings: Number((e.currentTarget as HTMLSelectElement).value) })
            }
          >
            <option value={0}>None (notes only)</option>
            <option value={10}>Last 10 attempts</option>
            <option value={50}>Last 50 attempts</option>
            <option value={200}>Last 200 attempts</option>
          </select>
        </label>
        <p class="note">
          Recordings stay on this device (about 100 KB each). You can listen back to them in
          History, and a better listening model can transcribe them again later. Without them, only
          the transcribed notes are kept.
        </p>
      </section>

      <section class="card">
        <h2>Your level</h2>
        <p>{PLACEMENT_TEXT[s.placement.status]}</p>
        {s.placement.declared && (
          <p class="note">Starting point: {describeSpec(s.placement.declared)}</p>
        )}
        <button
          type="button"
          class="ghost"
          onClick={async () => {
            await recalibrate();
            view.value = "practise";
          }}
        >
          Find my level again
        </button>
      </section>
    </>
  );
}
