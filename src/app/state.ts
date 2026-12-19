import { computed, signal } from "@preact/signals";
import { chooseNext, type Choice } from "../scheduler/index.ts";
import { type Settings, withDefaults } from "../settings.ts";
import { DexieRepository } from "../storage/dexie.ts";
import { exportData, importData, type ImportResult, parseExport } from "../storage/transfer.ts";
import type { Attempt, AttemptSource, PlayedNote, Repository, Scores } from "../storage/types.ts";

export type View = "practise" | "history" | "settings";

export const SCORER_VERSION = 1;

const repo: Repository = new DexieRepository();

export const view = signal<View>("practise");
export const settings = signal<Settings>(withDefaults(undefined));
export const attempts = signal<Attempt[]>([]);
export const current = signal<Choice | undefined>(undefined);
export const ready = signal(false);
export const error = signal<string | undefined>(undefined);

export const lastAttempt = computed(() => attempts.value.at(-1));

export async function init(): Promise<void> {
  settings.value = withDefaults(await repo.getSettings());
  attempts.value = await repo.getAttempts();
  nextExercise();
  ready.value = true;
}

export function nextExercise(): void {
  try {
    current.value = chooseNext(settings.value, attempts.value, Math.random);
    error.value = undefined;
  } catch (e) {
    current.value = undefined;
    error.value = (e as Error).message;
  }
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  settings.value = { ...settings.value, ...patch };
  await repo.saveSettings(settings.value);
}

export async function recordAttempt(
  source: AttemptSource,
  scores: Scores,
  notes: PlayedNote[] = [],
  startedAt = Date.now(),
): Promise<Attempt> {
  const choice = current.value;
  if (!choice) throw new Error("No exercise to record");
  const attempt: Attempt = {
    id: crypto.randomUUID(),
    startedAt,
    spec: choice.spec,
    source,
    notes,
    scores,
    scorerVersion: SCORER_VERSION,
    reason: choice.reason,
    keyboardSize: settings.value.keyboardSize,
  };
  await repo.saveAttempt(attempt);
  attempts.value = [...attempts.value, attempt];
  return attempt;
}

export async function deleteAttempt(id: string): Promise<void> {
  await repo.deleteAttempt(id);
  attempts.value = attempts.value.filter((a) => a.id !== id);
}

export async function clearHistory(): Promise<void> {
  await repo.clearAttempts();
  attempts.value = [];
  nextExercise();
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
  return result;
}
