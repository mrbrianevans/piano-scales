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
import { PITCH_CLASSES, type PitchClass, spelledName } from "../music/notes.ts";
import { SCALE_TYPES, SCALE_TYPE_LABELS, tonicSpelling } from "../music/scales.ts";
import {
  MINOR_FORMS,
  POOLS,
  POOL_LABELS,
  type ScaleRef,
  type Settings,
  type Weights,
} from "../settings.ts";
import { nextExercise, settings, updateSettings } from "./state.ts";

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

function keyName(pc: PitchClass): string {
  return spelledName(tonicSpelling(pc, "major"));
}

const refId = (r: ScaleRef) => `${r.tonic}:${r.scaleType}`;

export function SettingsView() {
  const s = settings.value;
  const save = async (patch: Partial<Settings>) => {
    await updateSettings(patch);
    nextExercise();
  };
  const setWeight = (k: keyof Weights, v: number) => save({ weights: { ...s.weights, [k]: v } });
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
        <h2>Scheduler</h2>
        <label class="field">
          <span>Target success rate: {Math.round(s.targetSuccess * 100)}%</span>
          <input
            type="range"
            min={0.6}
            max={0.95}
            step={0.01}
            value={s.targetSuccess}
            onChange={(e) =>
              save({ targetSuccess: Number((e.currentTarget as HTMLInputElement).value) })
            }
          />
        </label>
        {(["stretch", "review", "variety"] as const).map((k) => (
          <label key={k} class="field">
            <span>
              {k[0]!.toUpperCase() + k.slice(1)} weight: {Math.round(s.weights[k] * 100)}
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={s.weights[k]}
              onChange={(e) => setWeight(k, Number((e.currentTarget as HTMLInputElement).value))}
            />
          </label>
        ))}
      </section>
    </>
  );
}
