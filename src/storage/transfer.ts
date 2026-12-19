import { type Settings, withDefaults } from "../settings.ts";
import type { Attempt, Repository, SessionRecord } from "./types.ts";

export const EXPORT_FORMAT = "piano-scales-export";
export const EXPORT_VERSION = 2;

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  version: number;
  exportedAt: number;
  settings: Settings;
  sessions: SessionRecord[];
  attempts: Attempt[];
}

/** Everything needed to restore the app elsewhere. Abilities and memory are derived, so they are left out. */
export async function exportData(repo: Repository, now = Date.now()): Promise<ExportFile> {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: now,
    settings: withDefaults(await repo.getSettings()),
    sessions: await repo.getSessions(),
    attempts: await repo.getAttempts(),
  };
}

export interface ImportResult {
  added: number;
  updated: number;
}

function isAttempt(value: unknown): value is Attempt {
  if (typeof value !== "object" || value === null) return false;
  const a = value as Record<string, unknown>;
  return (
    typeof a.id === "string" &&
    typeof a.startedAt === "number" &&
    typeof a.spec === "object" &&
    Array.isArray(a.notes) &&
    typeof a.scores === "object"
  );
}

export function parseExport(text: string): ExportFile {
  const data = JSON.parse(text) as Partial<ExportFile>;
  if (data.format !== EXPORT_FORMAT) throw new Error("This is not a Piano Scales export file.");
  if (typeof data.version !== "number" || data.version > EXPORT_VERSION) {
    throw new Error("This export was made by a newer version of the app.");
  }
  if (!Array.isArray(data.attempts) || !data.attempts.every(isAttempt)) {
    throw new Error("The export file's attempts are malformed.");
  }
  // Version 1 exports held self-rated attempts, which are no longer a thing.
  const attempts = (data.attempts as (Attempt | { source: string })[]).filter(
    (a) => a.source !== "self",
  ) as Attempt[];
  for (const a of attempts) a.sessionId ??= "imported";
  return { ...data, sessions: data.sessions ?? [], attempts } as ExportFile;
}

/**
 * Merges an export into the repository. Attempts are matched by id, so importing
 * the same file twice changes nothing. Settings are replaced only if asked.
 */
export async function importData(
  repo: Repository,
  file: ExportFile,
  options: { replaceSettings: boolean },
): Promise<ImportResult> {
  const existing = new Set((await repo.getAttempts()).map((a) => a.id));
  const updated = file.attempts.filter((a) => existing.has(a.id)).length;
  for (const session of file.sessions) await repo.saveSession(session);
  await repo.saveAttempts(file.attempts);
  if (options.replaceSettings) await repo.saveSettings(withDefaults(file.settings));
  return { added: file.attempts.length - updated, updated };
}
