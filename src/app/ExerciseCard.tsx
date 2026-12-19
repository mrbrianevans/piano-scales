import {
  ARTICULATION_LABELS,
  DIRECTION_LABELS,
  DYNAMICS_LABELS,
  HANDS_LABELS,
  RHYTHM_LABELS,
  SUBDIVISION_LABELS,
  describeScale,
  octavesLabel,
} from "../exercise/describe.ts";
import { expectedSteps } from "../exercise/expected.ts";
import { layout } from "../exercise/layout.ts";
import type { ExerciseSpec, KeyboardSize } from "../exercise/spec.ts";
import { spelledName } from "../music/notes.ts";
import { spelledScale } from "../music/scales.ts";
import type { Reason } from "../storage/types.ts";
import { Keyboard } from "./Keyboard.tsx";

export const REASON_LABELS: Record<Reason, { label: string; hint: string }> = {
  warmup: { label: "Warm-up", hint: "A comfortable one to start with" },
  maintenance: { label: "Maintain", hint: "Keeping what you can already do sharp" },
  stretch: { label: "Stretch", hint: "A little beyond what is comfortable" },
  variation: { label: "Variation", hint: "One thing changed from your usual" },
  retry: { label: "Try again", hint: "One thing made easier after a tough attempt" },
  placement: { label: "Finding your level", hint: "Failing is expected while finding your edge" },
};

interface Props {
  spec: ExerciseSpec;
  keyboardSize: KeyboardSize;
  reason?: Reason;
  predicted?: number;
  active?: ReadonlySet<number>;
}

export function ExerciseCard({ spec, keyboardSize, reason, predicted, active }: Props) {
  const parts = layout(spec, keyboardSize);
  const stepsJson = parts
    ? JSON.stringify(expectedSteps(spec, keyboardSize).map((s) => [s.beat, s.pitches]))
    : undefined;
  const notes = spelledScale(spec.tonic, spec.scaleType).map(spelledName).join(" ");
  const facts: [string, string][] = [
    ["Range", octavesLabel(spec.octaves)],
    ["Direction", DIRECTION_LABELS[spec.direction]],
    ["Hands", HANDS_LABELS[spec.hands]],
    ["Touch", ARTICULATION_LABELS[spec.articulation]],
    ["Rhythm", RHYTHM_LABELS[spec.rhythm]],
    ["Dynamics", DYNAMICS_LABELS[spec.dynamics]],
  ];
  return (
    <section class="card exercise" aria-live="polite" data-steps={stepsJson}>
      <header class="exercise-head">
        <div>
          <h2 class="scale-name">{describeScale(spec)}</h2>
          <p class="scale-notes">{notes}</p>
        </div>
        {reason && (
          <span class={`badge reason-${reason}`} title={REASON_LABELS[reason].hint}>
            {REASON_LABELS[reason].label}
            {predicted !== undefined && ` · ${Math.round(predicted * 100)}%`}
          </span>
        )}
      </header>
      <p class="tempo">
        <span class="tempo-bpm">♩ = {spec.tempo.bpm}</span>
        <span class="tempo-sub">playing {SUBDIVISION_LABELS[spec.tempo.subdivision]}</span>
      </p>
      <dl class="facts">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {parts && <Keyboard parts={parts} tonic={spec.tonic} active={active} />}
      <p class="legend">
        <span class="swatch lh" /> left hand <span class="swatch rh" /> right hand
        {parts && parts.length > 1 && (
          <>
            <span class="swatch both" /> both hands
          </>
        )}
      </p>
    </section>
  );
}
