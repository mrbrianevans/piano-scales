import { useSignal } from "@preact/signals";
import { useEffect, useMemo } from "preact/hooks";
import { DYNAMICS_LABELS, HANDS_LABELS, describeSpec } from "../exercise/describe.ts";
import { expectedDurationMs } from "../exercise/expected.ts";
import { DYNAMICS, HANDS, OCTAVES } from "../exercise/spec.ts";
import { PITCH_CLASSES, type PitchClass } from "../music/notes.ts";
import { CIRCLE_OF_FIFTHS, CIRCLE_OF_FOURTHS } from "../scheduler/deck.ts";
import { STAGE_LABELS, remainingEstimate } from "../scheduler/placement.ts";
import { SCALE_TYPES, SCALE_TYPE_LABELS } from "../music/scales.ts";
import {
  KEY_SELECTIONS,
  type Limits,
  ORDERS,
  type Order,
  type SessionConfig,
  withSessionDefaults,
} from "../settings.ts";
import { ExerciseCard } from "./ExerciseCard.tsx";
import { Listener } from "./Listener.tsx";
import { ListeningSetup } from "./ListeningSetup.tsx";
import { PlacementCard } from "./Placement.tsx";
import { keyName } from "./labels.ts";
import { endSession, isSuspect, next, previewCount, running, startSession } from "./session.ts";
import { attempts, error, settings, updateSettings, view } from "./state.ts";

const ORDER_LABELS: Record<Order, string> = {
  random: "Random",
  fifths: "Circle of fifths",
  fourths: "Circle of fourths",
};

const KEY_LABELS = { all: "All", naturals: "Naturals only", custom: "Custom…" } as const;

export function Practise() {
  const run = running.value;
  if (!run) return <StartScreen />;
  if (run.finished) return <Summary />;
  return <RunScreen />;
}

function StartScreen() {
  const config = useSignal<SessionConfig>(settings.value.session);
  const c = config.value;
  const set = (patch: Partial<SessionConfig>) => (config.value = { ...c, ...patch });
  const setLimits = (patch: Partial<Limits>) => set({ limits: { ...c.limits, ...patch } });
  const count = useMemo(
    () => previewCount(c),
    // The estimate depends on the config and on what has been learned so far.
    [JSON.stringify(c), attempts.value.length, settings.value],
  );
  const circle = c.order === "fourths" ? CIRCLE_OF_FOURTHS : CIRCLE_OF_FIFTHS;
  const cursor = settings.value.cursors[c.order === "fourths" ? "fourths" : "fifths"];

  const status = settings.value.placement.status;
  const presets = settings.value.presets;
  const savePreset = async () => {
    const name = prompt("Name this preset", `Preset ${presets.length + 1}`)?.trim();
    if (!name) return;
    const others = presets.filter((p) => p.name !== name);
    await updateSettings({ presets: [...others, { name, config: c }] });
  };
  const deletePreset = async (name: string) => {
    await updateSettings({ presets: presets.filter((p) => p.name !== name) });
  };

  return (
    <>
      {(status === "pending" || status === "running") && <PlacementCard />}
      <section class="card">
        <h2>Start a session</h2>
        <fieldset class="group">
          <legend>Presets</legend>
          <div class="chips">
            {presets.map((p) => (
              <span key={p.name} class="preset">
                <button
                  type="button"
                  class="ghost small"
                  onClick={() => (config.value = withSessionDefaults(p.config))}
                >
                  {p.name}
                </button>
                <button
                  type="button"
                  class="ghost small"
                  aria-label={`Delete preset ${p.name}`}
                  onClick={() => deletePreset(p.name)}
                >
                  ✕
                </button>
              </span>
            ))}
            <button type="button" class="ghost small" onClick={savePreset}>
              Save these options…
            </button>
          </div>
        </fieldset>
        <fieldset class="group">
          <legend>Scales</legend>
          {settings.value.pool === "curated" ? (
            <p class="note">
              Using your curated list of scales. Change it, or go back to choosing scale types, in
              Settings.
            </p>
          ) : (
            <div class="chips">
              {SCALE_TYPES.map((t) => (
                <label key={t} class="chip">
                  <input
                    type="checkbox"
                    checked={c.scaleTypes.includes(t)}
                    onChange={(e) => {
                      const on = (e.currentTarget as HTMLInputElement).checked;
                      const next = on ? [...c.scaleTypes, t] : c.scaleTypes.filter((x) => x !== t);
                      // At least one type must stay selected.
                      if (next.length)
                        set({ scaleTypes: SCALE_TYPES.filter((x) => next.includes(x)) });
                      else (e.currentTarget as HTMLInputElement).checked = true;
                    }}
                  />
                  <span class="capitalize">{SCALE_TYPE_LABELS[t]}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <fieldset class="group">
          <legend>Length</legend>
          <div class="row">
            <select
              aria-label="Length unit"
              value={c.length.mode}
              onChange={(e) =>
                set({
                  length: {
                    mode: (e.currentTarget as HTMLSelectElement).value as "minutes" | "scales",
                    value: (e.currentTarget as HTMLSelectElement).value === "minutes" ? 10 : 20,
                  },
                })
              }
            >
              <option value="minutes">Minutes</option>
              <option value="scales">Scales</option>
            </select>
            <input
              type="number"
              min={1}
              max={c.length.mode === "minutes" ? 120 : 60}
              value={c.length.value}
              aria-label="Length"
              onInput={(e) =>
                set({
                  length: {
                    ...c.length,
                    value: Math.max(1, Number((e.currentTarget as HTMLInputElement).value) || 1),
                  },
                })
              }
            />
            <span class="note">≈ {count} scales</span>
          </div>
        </fieldset>

        <fieldset class="group">
          <legend>Order</legend>
          <div class="chips">
            {ORDERS.map((o) => (
              <label key={o} class="chip">
                <input
                  type="radio"
                  name="order"
                  checked={c.order === o}
                  onChange={() => set({ order: o, startKey: undefined })}
                />
                <span>{ORDER_LABELS[o]}</span>
              </label>
            ))}
          </div>
          {c.order !== "random" && (
            <label class="field">
              <span>Start at</span>
              <select
                value={c.startKey ?? "continue"}
                onChange={(e) => {
                  const v = (e.currentTarget as HTMLSelectElement).value;
                  set({ startKey: v === "continue" ? undefined : (Number(v) as PitchClass) });
                }}
              >
                <option value="continue">Continue from {keyName(circle[cursor % 12]!)}</option>
                {circle.map((k) => (
                  <option key={k} value={k}>
                    {keyName(k)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </fieldset>

        <fieldset class="group">
          <legend>Keys</legend>
          <div class="chips">
            {KEY_SELECTIONS.map((k) => (
              <label key={k} class="chip">
                <input
                  type="radio"
                  name="keys"
                  checked={c.keys === k}
                  onChange={() => set({ keys: k })}
                />
                <span>{KEY_LABELS[k]}</span>
              </label>
            ))}
          </div>
          {c.keys === "custom" && (
            <div class="chips">
              {PITCH_CLASSES.map((k) => (
                <label key={k} class="chip">
                  <input
                    type="checkbox"
                    checked={c.customKeys.includes(k)}
                    onChange={(e) =>
                      set({
                        customKeys: (e.currentTarget as HTMLInputElement).checked
                          ? [...c.customKeys, k]
                          : c.customKeys.filter((x) => x !== k),
                      })
                    }
                  />
                  <span>{keyName(k)}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <fieldset class="group">
          <legend>Limits</legend>
          <label class="toggle">
            <input
              type="checkbox"
              checked={c.limits.noStaccato}
              onChange={(e) =>
                setLimits({ noStaccato: (e.currentTarget as HTMLInputElement).checked })
              }
            />
            No staccato
          </label>
          <label class="toggle">
            <input
              type="checkbox"
              checked={c.limits.noSwing}
              onChange={(e) =>
                setLimits({ noSwing: (e.currentTarget as HTMLInputElement).checked })
              }
            />
            No swung rhythm
          </label>
          <div class="row">
            <label class="field">
              <span>Max octaves</span>
              <select
                value={c.limits.maxOctaves ?? ""}
                onChange={(e) => {
                  const v = (e.currentTarget as HTMLSelectElement).value;
                  setLimits({ maxOctaves: v ? (Number(v) as Limits["maxOctaves"]) : undefined });
                }}
              >
                <option value="">Any</option>
                {OCTAVES.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </label>
            <label class="field">
              <span>Hands</span>
              <select
                value={c.limits.hands ?? ""}
                onChange={(e) => {
                  const v = (e.currentTarget as HTMLSelectElement).value;
                  setLimits({ hands: v ? (v as Limits["hands"]) : undefined });
                }}
              >
                <option value="">Any</option>
                {HANDS.map((h) => (
                  <option key={h} value={h}>
                    {HANDS_LABELS[h]}
                  </option>
                ))}
              </select>
            </label>
            <label class="field">
              <span>Dynamics</span>
              <select
                value={c.limits.dynamics ?? ""}
                onChange={(e) => {
                  const v = (e.currentTarget as HTMLSelectElement).value;
                  setLimits({ dynamics: v ? (v as Limits["dynamics"]) : undefined });
                }}
              >
                <option value="">Any</option>
                {DYNAMICS.map((d) => (
                  <option key={d} value={d}>
                    {DYNAMICS_LABELS[d]}
                  </option>
                ))}
              </select>
            </label>
            <label class="field">
              <span>Tempo cap (♩ =)</span>
              <input
                type="number"
                min={40}
                max={208}
                placeholder="None"
                value={c.limits.tempoCap ?? ""}
                onInput={(e) => {
                  const v = Number((e.currentTarget as HTMLInputElement).value);
                  setLimits({ tempoCap: v >= 40 ? v : undefined });
                }}
              />
            </label>
          </div>
          {count === 0 && (
            <p class="note warn">These keys and limits leave nothing to practise. Relax one.</p>
          )}
        </fieldset>

        <label class="field">
          <span>
            Challenge:{" "}
            {c.challenge < 0.34 ? "maintain" : c.challenge > 0.66 ? "stretch" : "balanced"}
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={c.challenge}
            onInput={(e) => set({ challenge: Number((e.currentTarget as HTMLInputElement).value) })}
          />
        </label>

        <ListeningSetup />
        <p class="note">
          {settings.value.listening === "off"
            ? "Not listening: exercises are shown to practise, but nothing is scored or saved."
            : "Listening is on: attempts are scored and saved."}
        </p>
        {error.value && <p class="note warn">{error.value}</p>}
        <div class="row">
          <button type="button" disabled={count === 0} onClick={() => startSession(c)}>
            Start
          </button>
        </div>
      </section>
    </>
  );
}

function RunScreen() {
  const run = running.value!;
  const autoAdvance = useSignal(false);
  const { choice } = run;
  const slots = run.plan.slots.length;

  // In unmarked mode the app cannot hear the attempt, so it can advance after the
  // estimated duration if the player asks for that.
  useEffect(() => {
    if (!autoAdvance.value || run.plan.scored) return;
    const keyboard = settings.value.keyboardSize;
    const ms =
      expectedDurationMs(choice.spec, keyboard) +
      ((settings.value.countInBeats * 60) / choice.spec.tempo.bpm) * 1000 +
      settings.value.overheadSeconds * 250;
    const timer = setTimeout(next, ms);
    return () => clearTimeout(timer);
  }, [run.index, autoAdvance.value, choice]);

  const placing = run.placement;
  return (
    <>
      <section class="card progress">
        {placing ? (
          <>
            <p>
              <strong>Finding your level</strong> · {STAGE_LABELS[placing.stage]} · attempt{" "}
              {placing.attempts + 1}
            </p>
            <progress
              value={placing.attempts}
              max={placing.attempts + remainingEstimate(placing)}
            />
          </>
        ) : (
          <>
            <p>
              <strong>
                Scale {Math.min(run.index + 1, slots)} of {slots}
              </strong>
              {!run.plan.scored && <span class="badge"> Not scoring</span>}
            </p>
            <progress value={run.index} max={slots} />
          </>
        )}
      </section>
      <ExerciseCard
        spec={choice.spec}
        keyboardSize={settings.value.keyboardSize}
        reason={choice.reason}
        predicted={run.plan.scored ? choice.predicted : undefined}
      />
      {choice.note && <p class="note">{choice.note}</p>}
      {isSuspect(run) && (
        <p class="note warn">
          Three unrelated attempts in a row went badly. That is often tiredness or a poor microphone
          setup, so these results count for less. Consider a break.
        </p>
      )}
      {run.plan.scored ? (
        <Listener />
      ) : (
        <section class="card">
          <div class="row">
            <button type="button" onClick={next}>
              Next
            </button>
            <button type="button" class="ghost" onClick={endSession}>
              End session
            </button>
          </div>
          {!run.plan.scored && (
            <label class="toggle">
              <input
                type="checkbox"
                checked={autoAdvance.value}
                onChange={(e) =>
                  (autoAdvance.value = (e.currentTarget as HTMLInputElement).checked)
                }
              />
              Move on automatically after the estimated time
            </label>
          )}
        </section>
      )}
    </>
  );
}

function Summary() {
  const run = running.value!;
  const done = run.results.length;
  const passed = run.results.filter((r) => r.success).length;
  if (run.placement) {
    return (
      <section class="card">
        <h2>Level found</h2>
        <p>
          After {run.placement.attempts} {run.placement.attempts === 1 ? "try" : "tries"}, a
          comfortable starting point is: <strong>{describeSpec(run.placement.level)}</strong>.
        </p>
        <p class="note">
          This keeps being refined as you practise. You can find your level again from Settings.
        </p>
        <div class="row">
          <button type="button" onClick={endSession}>
            Start practising
          </button>
        </div>
      </section>
    );
  }
  return (
    <section class="card">
      <h2>Session finished</h2>
      {run.plan.scored ? (
        <p>
          {passed} of {done} attempts met the bar. They are saved in your history.
        </p>
      ) : (
        <p>Nothing was scored or saved, so this session does not change your schedule.</p>
      )}
      <div class="row">
        <button type="button" onClick={endSession}>
          Done
        </button>
        <button
          type="button"
          class="ghost"
          onClick={() => ((view.value = "history"), endSession())}
        >
          View history
        </button>
      </div>
    </section>
  );
}
