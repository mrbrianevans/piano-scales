import { Dexie, type EntityTable } from "dexie";
import type { MemoryItem } from "../model/memory.ts";
import type { Settings } from "../settings.ts";
import type {
  AbilityRow,
  Attempt,
  CacheMeta,
  RecordingRow,
  Repository,
  SessionRecord,
} from "./types.ts";

type SettingsRow = { id: "settings"; value: Settings } | { id: "cache"; value: CacheMeta };

class ScalesDb extends Dexie {
  attempts!: EntityTable<Attempt, "id">;
  sessions!: EntityTable<SessionRecord, "id">;
  abilities!: EntityTable<AbilityRow, "component">;
  memory!: EntityTable<MemoryItem, "key">;
  settings!: EntityTable<SettingsRow, "id">;
  recordings!: EntityTable<RecordingRow, "attemptId">;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      attempts: "id, startedAt, source, scorerVersion",
      skills: "key, lastPractised",
      settings: "id",
    });
    // Version 2 drops self-rated attempts (nothing is saved unless the app listened)
    // and replaces the skills cache with abilities and memory.
    this.version(2)
      .stores({
        attempts: "id, sessionId, startedAt, source, scorerVersion",
        sessions: "id, startedAt, kind",
        abilities: "component",
        memory: "key, lastPractised",
        skills: null,
        settings: "id",
      })
      .upgrade((tx) => tx.table("attempts").where("source").equals("self").delete());
    // Version 3 adds opt-in recordings of microphone attempts.
    this.version(3).stores({ recordings: "attemptId, createdAt" });
  }
}

/** IndexedDB storage through Dexie. Works offline and across tabs. */
export class DexieRepository implements Repository {
  private db: ScalesDb;

  constructor(name = "piano-scales") {
    this.db = new ScalesDb(name);
  }

  async saveAttempt(attempt: Attempt): Promise<void> {
    await this.db.attempts.put(attempt);
  }

  async saveAttempts(attempts: Attempt[]): Promise<void> {
    await this.db.attempts.bulkPut(attempts);
  }

  getAttempts(since = 0): Promise<Attempt[]> {
    return this.db.attempts.where("startedAt").aboveOrEqual(since).sortBy("startedAt");
  }

  async deleteAttempt(id: string): Promise<void> {
    await this.db.transaction("rw", [this.db.attempts, this.db.recordings], async () => {
      await this.db.attempts.delete(id);
      await this.db.recordings.delete(id);
    });
  }

  async clearAttempts(): Promise<void> {
    await this.db.transaction(
      "rw",
      [
        this.db.attempts,
        this.db.sessions,
        this.db.abilities,
        this.db.memory,
        this.db.settings,
        this.db.recordings,
      ],
      async () => {
        await this.db.attempts.clear();
        await this.db.recordings.clear();
        await this.db.sessions.clear();
        await this.db.abilities.clear();
        await this.db.memory.clear();
        await this.db.settings.delete("cache");
      },
    );
  }

  async saveSession(session: SessionRecord): Promise<void> {
    await this.db.sessions.put(session);
  }

  getSessions(): Promise<SessionRecord[]> {
    return this.db.sessions.orderBy("startedAt").toArray();
  }

  getAbilities(): Promise<AbilityRow[]> {
    return this.db.abilities.toArray();
  }

  getMemory(): Promise<MemoryItem[]> {
    return this.db.memory.toArray();
  }

  async getCacheMeta(): Promise<CacheMeta | undefined> {
    const row = await this.db.settings.get("cache");
    return row?.id === "cache" ? row.value : undefined;
  }

  async replaceCache(abilities: AbilityRow[], memory: MemoryItem[], meta: CacheMeta) {
    const { db } = this;
    await db.transaction("rw", [db.abilities, db.memory, db.settings], async () => {
      await db.abilities.clear();
      await db.abilities.bulkPut(abilities);
      await db.memory.clear();
      await db.memory.bulkPut(memory);
      await db.settings.put({ id: "cache", value: meta });
    });
  }

  async saveRecording(recording: RecordingRow): Promise<void> {
    await this.db.recordings.put(recording);
  }

  getRecording(attemptId: string): Promise<RecordingRow | undefined> {
    return this.db.recordings.get(attemptId);
  }

  async recordingIds(): Promise<string[]> {
    return (await this.db.recordings.orderBy("createdAt").primaryKeys()) as string[];
  }

  async deleteRecordings(attemptIds: string[]): Promise<void> {
    await this.db.recordings.bulkDelete(attemptIds);
  }

  async getSettings(): Promise<Partial<Settings> | undefined> {
    const row = await this.db.settings.get("settings");
    return row?.id === "settings" ? row.value : undefined;
  }

  async saveSettings(settings: Settings): Promise<void> {
    await this.db.settings.put({ id: "settings", value: settings });
  }

  close(): void {
    this.db.close();
  }

  async delete(): Promise<void> {
    await this.db.delete();
  }
}
