import { signal } from "@preact/signals";
import { type Derived, cacheMatches, derive, fromRows, metaFor, toRows } from "../model/build.ts";
import { rescoreStale } from "../scoring/rescore.ts";
import { type Settings, withDefaults } from "../settings.ts";
import { DexieRepository } from "../storage/dexie.ts";
import { exportData, importData, type ImportResult, parseExport } from "../storage/transfer.ts";
import type { Attempt, Repository, SessionRecord } from "../storage/types.ts";

export type View = "practise" | "history" | "settings";

export const repo: Repository = new DexieRepository();

export const view = signal<View>("practise");
export const settings = signal<Settings>(withDefaults(undefined));
export const attempts = signal<Attempt[]>([]);
/** What the scheduler has learned. Derived from attempts, never edited directly. */
export const derived = signal<Derived>(derive([]));
export const ready = signal(false);
export const error = signal<string | undefined>(undefined);

export async function init(): Promise<void> {
  settings.value = withDefaults(await repo.getSettings());
  attempts.value = await repo.getAttempts();
  const stale = rescoreStale(attempts.value);
  if (stale.length) {
    await repo.saveAttempts(stale);
    attempts.value = await repo.getAttempts();
  }
  const meta = await repo.getCacheMeta();
  if (!stale.length && cacheMatches(meta, attempts.value) && !settings.value.placement.declared) {
    derived.value = fromRows(await repo.getAbilities(), await repo.getMemory());
  } else {
    await rebuild();
  }
  ready.value = true;
}

/** Recomputes the model from raw attempts and refreshes the cache tables. */
export async function rebuild(): Promise<void> {
  derived.value = derive(attempts.value, settings.value.placement.declared);
  const { abilities, memory } = toRows(derived.value);
  await repo.replaceCache(abilities, memory, metaFor(attempts.value));
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  settings.value = { ...settings.value, ...patch };
  await repo.saveSettings(settings.value);
  if (patch.keepRecordings !== undefined) await pruneRecordings();
}

/** Keeps a microphone recording if the player opted in, dropping the oldest beyond the limit. */
export async function keepRecording(attemptId: string, blob: Blob): Promise<void> {
  if (settings.value.keepRecordings <= 0) return;
  await repo.saveRecording({ attemptId, createdAt: Date.now(), blob });
  await pruneRecordings();
}

export async function pruneRecordings(): Promise<void> {
  const ids = await repo.recordingIds();
  const extra = ids.length - Math.max(0, settings.value.keepRecordings);
  if (extra > 0) await repo.deleteRecordings(ids.slice(0, extra));
}

export async function saveSession(session: SessionRecord): Promise<void> {
  await repo.saveSession(session);
}

/** Saves a scored attempt and brings the derived state up to date. */
export async function addAttempt(attempt: Attempt): Promise<void> {
  await repo.saveAttempt(attempt);
  attempts.value = [...attempts.value, attempt];
  await rebuild();
}

export async function deleteAttempt(id: string): Promise<void> {
  await repo.deleteAttempt(id);
  attempts.value = attempts.value.filter((a) => a.id !== id);
  await rebuild();
}

export async function clearHistory(): Promise<void> {
  await repo.clearAttempts();
  attempts.value = [];
  await rebuild();
}

export async function downloadExport(): Promise<void> {
  const data = await exportData(repo);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `piano-scales-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importFile(file: File, replaceSettings: boolean): Promise<ImportResult> {
  const result = await importData(repo, parseExport(await file.text()), { replaceSettings });
  settings.value = withDefaults(await repo.getSettings());
  attempts.value = await repo.getAttempts();
  await rebuild();
  return result;
}
