import { Dexie, type EntityTable } from "dexie";
import type { Settings } from "../settings.ts";
import type { Attempt, Repository, Skill } from "./types.ts";

interface SettingsRow {
  id: "settings";
  value: Settings;
}

class ScalesDb extends Dexie {
  attempts!: EntityTable<Attempt, "id">;
  skills!: EntityTable<Skill, "key">;
  settings!: EntityTable<SettingsRow, "id">;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      attempts: "id, startedAt, source, scorerVersion",
      skills: "key, lastPractised",
      settings: "id",
    });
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
    await this.db.attempts.delete(id);
  }

  async clearAttempts(): Promise<void> {
    await this.db.transaction("rw", this.db.attempts, this.db.skills, async () => {
      await this.db.attempts.clear();
      await this.db.skills.clear();
    });
  }

  getSkills(): Promise<Skill[]> {
    return this.db.skills.toArray();
  }

  async replaceSkills(skills: Skill[]): Promise<void> {
    await this.db.transaction("rw", this.db.skills, async () => {
      await this.db.skills.clear();
      await this.db.skills.bulkPut(skills);
    });
  }

  async getSettings(): Promise<Partial<Settings> | undefined> {
    return (await this.db.settings.get("settings"))?.value;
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
