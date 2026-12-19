import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { describeSpec } from "../exercise/describe.ts";
import type { Attempt } from "../storage/types.ts";
import { REASON_LABELS } from "./ExerciseCard.tsx";
import {
  attempts,
  clearHistory,
  deleteAttempt,
  downloadExport,
  importFile,
  repo,
} from "./state.ts";

const SOURCE_LABELS: Record<Attempt["source"], string> = {
  midi: "MIDI",
  mic: "Microphone",
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function scoreClass(score: number): string {
  return score >= 0.8 ? "good" : score >= 0.5 ? "fair" : "poor";
}

export function History() {
  const message = useSignal<string | undefined>(undefined);
  const list = attempts.value.slice().reverse();
  const recorded = useSignal<Set<string>>(new Set());
  const playing = useSignal<{ id: string; url: string } | undefined>(undefined);

  useEffect(() => {
    void repo.recordingIds().then((ids) => (recorded.value = new Set(ids)));
  }, [attempts.value]);
  useEffect(() => () => playing.value && URL.revokeObjectURL(playing.value.url), []);

  const play = async (id: string) => {
    const row = await repo.getRecording(id);
    if (!row) return;
    if (playing.value) URL.revokeObjectURL(playing.value.url);
    playing.value = { id, url: URL.createObjectURL(row.blob) };
  };

  const onImport = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      const replace = confirm("Also replace your settings with the ones in this file?");
      const { added, updated } = await importFile(file, replace);
      message.value = `Imported ${added} new and ${updated} existing attempts.`;
    } catch (err) {
      message.value = (err as Error).message;
    }
  };

  const onClear = async () => {
    if (confirm("Delete every attempt? Export first if you want a backup.")) await clearHistory();
  };

  return (
    <>
      <section class="card">
        <h2>History</h2>
        <p>
          {list.length} attempt{list.length === 1 ? "" : "s"} recorded.
        </p>
        <div class="row">
          <button type="button" onClick={downloadExport}>
            Export
          </button>
          <label class="button">
            Import
            <input type="file" accept="application/json,.json" onChange={onImport} hidden />
          </label>
          <button type="button" class="danger" onClick={onClear} disabled={!list.length}>
            Clear history
          </button>
        </div>
        {message.value && <p class="note">{message.value}</p>}
      </section>
      {list.length > 0 && (
        <section class="card">
          <ol class="attempts">
            {list.map((a) => (
              <li key={a.id}>
                <div class="attempt-main">
                  <span class={`score ${scoreClass(a.scores.overall)}`}>
                    {Math.round(a.scores.overall * 100)}
                  </span>
                  <div>
                    <p class="attempt-spec">{describeSpec(a.spec)}</p>
                    <p class="attempt-meta">
                      {dateFormat.format(a.startedAt)} · {SOURCE_LABELS[a.source]}
                      {a.reason && ` · ${REASON_LABELS[a.reason].label}`}
                    </p>
                    {playing.value?.id === a.id && (
                      <audio controls autoPlay src={playing.value.url} class="playback" />
                    )}
                  </div>
                </div>
                {recorded.value.has(a.id) && playing.value?.id !== a.id && (
                  <button
                    type="button"
                    class="ghost small"
                    aria-label="Play recording"
                    onClick={() => play(a.id)}
                  >
                    ▶
                  </button>
                )}
                <button
                  type="button"
                  class="ghost small"
                  aria-label="Delete attempt"
                  onClick={() => deleteAttempt(a.id)}
                >
                  ✕
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
