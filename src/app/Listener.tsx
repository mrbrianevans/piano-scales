import { useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { expectedDurationMs, expectedSteps } from "../exercise/expected.ts";
import { type Capture, capture, sharedMic, transcribe } from "../input/mic.ts";
import { countIn } from "../input/metronome.ts";
import { recordMidi } from "../input/midi.ts";
import { NoteRecorder, isComplete } from "../input/recorder.ts";
import { scoreAttempt } from "../scoring/score.ts";
import type { PlayedNote, Scores } from "../storage/types.ts";
import { endSession, next, recordScored, running, skip } from "./session.ts";
import { keepRecording, settings } from "./state.ts";

type Phase = "listening" | "scoring" | "done" | "unreliable" | "error";

/** Extra time allowed beyond the expected duration before a microphone attempt is cut off. */
const MIC_SLACK_MS = 20_000;

const pct = (x: number | undefined) => (x === undefined ? "–" : `${Math.round(x * 100)}%`);

/** Listens for one attempt on the current exercise, scores it, and saves it. */
export function Listener() {
  const run = running.value!;
  const phase = useSignal<Phase>("listening");
  const playing = useSignal(false);
  const message = useSignal("");
  const result = useSignal<Scores | undefined>(undefined);
  const beat = useSignal(0);
  const level = useSignal(0);
  const progress = useSignal(0);
  const mic = settings.value.listening === "mic";
  const placing = !!run.placement;
  const active = useRef<Capture | undefined>(undefined);
  const finishNow = () => active.current?.stop();
  const abort = useSignal<AbortController | undefined>(undefined);
  const { spec } = run.choice;

  useEffect(() => {
    phase.value = "listening";
    playing.value = false;
    result.value = undefined;
    beat.value = 0;
    progress.value = 0;
    const s = settings.value;
    const keyboard = s.keyboardSize;
    const source = s.listening === "mic" ? "mic" : "midi";
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    const score = async (notes: PlayedNote[], blob?: Blob) => {
      if (cancelled) return;
      const scored = scoreAttempt(spec, keyboard, notes, source);
      if ("unreliable" in scored) {
        message.value = scored.unreliable;
        phase.value = "unreliable";
        return;
      }
      result.value = scored.scores;
      const attempt = await recordScored(source, notes, scored.scores);
      if (blob) await keepRecording(attempt.id, blob);
      phase.value = "done";
    };
    const fail = (e: Error) => {
      if (cancelled) return;
      message.value = e.message;
      phase.value = "error";
    };

    if (source === "midi") {
      const expected = expectedSteps(spec, keyboard).reduce((n, st) => n + st.pitches.length, 0);
      const recorder = new NoteRecorder();
      let stop: (() => void) | undefined;
      let timer: ReturnType<typeof setInterval> | undefined;
      const finish = () => {
        clearInterval(timer);
        stop?.();
        phase.value = "scoring";
        void score(recorder.finish(performance.now()));
      };
      recordMidi(s.midiInputId, recorder).then((unsubscribe) => {
        if (cancelled) return unsubscribe();
        stop = unsubscribe;
        timer = setInterval(() => {
          if (recorder.started) playing.value = true;
          if (isComplete(recorder, expected, performance.now())) finish();
        }, 100);
      }, fail);
      cleanup = () => {
        clearInterval(timer);
        stop?.();
      };
    } else {
      let cap: Capture | undefined;
      let timer: ReturnType<typeof setInterval> | undefined;
      sharedMic().then((stream) => {
        if (cancelled) return;
        cap = capture(stream, {
          noiseRms: s.micCalibration?.noiseRms,
          maxMs: expectedDurationMs(spec, keyboard) * 2 + MIC_SLACK_MS,
          gated: true,
          keep: s.keepRecordings > 0,
        });
        active.current = cap;
        cap.onLevel = (rms) => (level.value = rms);
        timer = setInterval(() => {
          if (cap?.started) playing.value = true;
        }, 100);
        cap.done
          .then(async (rec) => {
            clearInterval(timer);
            if (cancelled) return;
            phase.value = "scoring";
            const notes = await transcribe(rec, s.micCalibration, (p) => (progress.value = p));
            await score(notes, rec.blob);
          })
          .catch(fail);
      }, fail);
      cleanup = () => {
        clearInterval(timer);
        cap?.stop();
      };
    }
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [run.shownAt]);

  const startCountIn = async () => {
    abort.value?.abort();
    const controller = new AbortController();
    abort.value = controller;
    await countIn(
      spec.tempo.bpm,
      settings.value.countInBeats,
      // With the microphone, an audible click would be recorded too.
      settings.value.audibleClick && !mic,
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
          {mic && (
            <meter
              class="level"
              aria-label="Input level"
              min={0}
              max={1}
              value={Math.min(1, Math.sqrt(level.value) * 2.5)}
            />
          )}
          <div class="beats" aria-hidden="true">
            {Array.from({ length: settings.value.countInBeats }, (_, i) => (
              <span key={i} class={beat.value === i + 1 ? "beat on" : "beat"} />
            ))}
          </div>
          <div class="row">
            <button type="button" class="ghost" onClick={startCountIn}>
              Count me in
            </button>
            {mic && playing.value && (
              <button type="button" class="ghost" onClick={finishNow}>
                I've finished
              </button>
            )}
            <button type="button" class="ghost" onClick={skip}>
              {placing ? "Too hard, skip" : "Skip"}
            </button>
          </div>
        </>
      )}
      {phase.value === "scoring" && (
        <p class="listen-status">
          {mic ? `Listening back… ${Math.round(progress.value * 100)}%` : "Scoring…"}
        </p>
      )}
      {phase.value === "unreliable" && (
        <>
          <p class="listen-status warn">Not scoring. {message.value}</p>
          <p class="note">This attempt is not saved and does not affect your schedule.</p>
          <div class="row">
            <button type="button" onClick={next}>
              {placing ? "Try again" : "Next"}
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
          {!s.success && !placing && (
            <p class="note">It will come back a little easier later in the session.</p>
          )}
          {placing && (
            <p class="note">
              {s.success
                ? "Next, something a little harder."
                : "That's useful: it shows your edge."}
            </p>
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
