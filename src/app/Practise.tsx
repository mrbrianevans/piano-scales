import { useSignal } from "@preact/signals";
import { SELF_RATINGS, type SelfRating, selfScores } from "../scoring/self.ts";
import { ExerciseCard } from "./ExerciseCard.tsx";
import { current, error, nextExercise, recordAttempt, settings, view } from "./state.ts";

export function Practise() {
  const saving = useSignal(false);
  const choice = current.value;

  if (!choice) {
    return (
      <section class="card">
        <h2>No exercise available</h2>
        <p>{error.value ?? "Your settings leave nothing to practise."}</p>
        <button type="button" onClick={() => (view.value = "settings")}>
          Open settings
        </button>
      </section>
    );
  }

  const rate = async (value: SelfRating["value"]) => {
    saving.value = true;
    try {
      await recordAttempt("self", selfScores(value));
      nextExercise();
    } finally {
      saving.value = false;
    }
  };

  return (
    <>
      <ExerciseCard
        spec={choice.spec}
        keyboardSize={settings.value.keyboardSize}
        reason={choice.reason}
        predicted={choice.predicted}
      />
      <section class="card">
        <h3>How did it go?</h3>
        <div class="ratings">
          {SELF_RATINGS.map((r) => (
            <button
              key={r.value}
              type="button"
              class={`rating rating-${r.value}`}
              disabled={saving.value}
              onClick={() => rate(r.value)}
            >
              <strong>{r.label}</strong>
              <small>{r.hint}</small>
            </button>
          ))}
        </div>
        <div class="row">
          <button type="button" class="ghost" onClick={nextExercise}>
            Skip this exercise
          </button>
        </div>
      </section>
    </>
  );
}
