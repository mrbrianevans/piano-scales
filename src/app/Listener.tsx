import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { expectedSteps } from "../exercise/expected.ts";
import { countIn } from "../input/metronome.ts";
import { recordMidi } from "../input/midi.ts";
import { NoteRecorder, isComplete } from "../input/recorder.ts";
import { scoreAttempt } from "../scoring/score.ts";
import type { Scores } from "../storage/types.ts";
import { endSession, next, recordScored, running } from "./session.ts";
import { settings } from "./state.ts";

type Phase = "listening" | "scoring" | "done" | "unreliable" | "error";

const pct = (x: number | undefined) => (x === undefined ? "–" : `${Math.round(x * 100)}%`);

/** Listens for one attempt on the current exercise, scores it, and saves it. */
export function Listener() {
  const run = running.value!;
  const phase = useSignal<Phase>("listening");
  const playing = useSignal(false);
  const message = useSignal("");
  const result = useSignal<Scores | undefined>(undefined);
  const beat = useSignal(0);
  const abort = useSignal<AbortController | undefined>(undefined);
  const { spec } = run.choice;

  useEffect(() => {
    phase.value = "listening";
    playing.value = false;
    result.value = undefined;
    beat.value = 0;
    const keyboard = settings.value.keyboardSize;
    const expected = expectedSteps(spec, keyboard).reduce((n, s) => n + s.pitches.length, 0);
    const recorder = new NoteRecorder();
    let stop: (() => void) | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;

    const finish = async () => {
      clearInterval(timer);
      stop?.();
      phase.value = "scoring";
      const notes = recorder.finish(performance.now());
      const scored = scoreAttempt(spec, keyboard, notes, "midi");
      if ("unreliable" in scored) {
        message.value = scored.unreliable;
        phase.value = "unreliable";
        return;
      }
      result.value = scored.scores;
      await recordScored("midi", notes, scored.scores);
      phase.value = "done";
    };

    recordMidi(settings.value.midiInputId, recorder).then(
      (unsubscribe) => {
        if (cancelled) return unsubscribe();
        stop = unsubscribe;
        timer = setInterval(() => {
          if (recorder.started) playing.value = true;
          if (isComplete(recorder, expected, performance.now())) void finish();
        }, 100);
      },
      (e: Error) => {
        message.value = e.message;
        phase.value = "error";
      },
    );
    return () => {
      cancelled = true;
      clearInterval(timer);
      stop?.();
    };
  }, [run.shownAt]);

  const startCountIn = async () => {
    abort.value?.abort();
    const controller = new AbortController();
    abort.value = controller;
    await countIn(
      spec.tempo.bpm,
      settings.value.countInBeats,
      settings.value.audibleClick,
      (b) => (beat.value = b),
      controller.signal,
    );
    beat.value = 0;
  };

  const s = result.value;
  return (
    <section class="card listener" aria-live="polite">
      {phase.value === "listening" && (
        <>
          <p class="listen-status">
            {playing.value ? "Listening…" : "Play the scale whenever you are ready."}
          </p>
          <div class="beats" aria-hidden="true">
            {Array.from({ length: settings.value.countInBeats }, (_, i) => (
              <span key={i} class={beat.value === i + 1 ? "beat on" : "beat"} />
            ))}
          </div>
          <div class="row">
            <button type="button" class="ghost" onClick={startCountIn}>
              Count me in
            </button>
            <button type="button" class="ghost" onClick={next}>
              Skip
            </button>
          </div>
        </>
      )}
      {phase.value === "scoring" && <p class="listen-status">Scoring…</p>}
      {phase.value === "unreliable" && (
        <>
          <p class="listen-status warn">Not scoring. {message.value}</p>
          <p class="note">This attempt is not saved and does not affect your schedule.</p>
          <div class="row">
            <button type="button" onClick={next}>
              Next
            </button>
            <button type="button" class="ghost" onClick={endSession}>
              End session
            </button>
          </div>
        </>
      )}
      {phase.value === "error" && (
        <>
          <p class="listen-status warn">{message.value}</p>
          <div class="row">
            <button type="button" class="ghost" onClick={endSession}>
              End session
            </button>
          </div>
        </>
      )}
      {phase.value === "done" && s && (
        <>
          <p class={`listen-status ${s.success ? "good" : "warn"}`}>
            {s.success ? "Nice, that met the bar." : "Not quite this time."} Score{" "}
            {Math.round(s.overall * 100)}
          </p>
          <dl class="facts">
            <div>
              <dt>Notes</dt>
              <dd>{pct(s.pitch)}</dd>
            </div>
            <div>
              <dt>Tempo</dt>
              <dd>
                {s.playedBpm ? `♩ = ${Math.round(s.playedBpm)}` : "–"} of {spec.tempo.bpm}
              </dd>
            </div>
            <div>
              <dt>Evenness</dt>
              <dd>{pct(s.evenness)}</dd>
            </div>
            {s.articulation !== undefined && (
              <div>
                <dt>Touch</dt>
                <dd>{pct(s.articulation)}</dd>
              </div>
            )}
            {s.dynamics !== undefined && (
              <div>
                <dt>Dynamics</dt>
                <dd>{pct(s.dynamics)}</dd>
              </div>
            )}
          </dl>
          {!s.success && (
            <p class="note">It will come back a little easier later in the session.</p>
          )}
          <div class="row">
            <button type="button" onClick={next}>
              Next
            </button>
            <button type="button" class="ghost" onClick={endSession}>
              End session
            </button>
          </div>
        </>
      )}
    </section>
  );
}
