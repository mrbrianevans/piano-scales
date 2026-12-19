import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ExerciseSpec } from "../src/exercise/spec.ts";
import { DEFAULT_SETTINGS } from "../src/settings.ts";
import { DexieRepository } from "../src/storage/dexie.ts";
import { exportData, importData, parseExport } from "../src/storage/transfer.ts";
import type { Attempt } from "../src/storage/types.ts";

const spec: ExerciseSpec = {
  tonic: 0,
  scaleType: "major",
  octaves: 1,
  direction: "ascending",
  articulation: "legato",
  rhythm: "straight",
  hands: "right",
  dynamics: "mf",
  tempo: { bpm: 80, subdivision: "quaver" },
};

const attempt = (id: string, startedAt: number): Attempt => ({
  id,
  sessionId: "s1",
  startedAt,
  spec,
  source: "midi",
  notes: [],
  scores: { overall: 0.85, success: true, confidence: 1, pitch: 1, tempo: 1 },
  scorerVersion: 1,
  keyboardSize: 88,
});

let repo: DexieRepository;
let n = 0;

beforeEach(() => {
  repo = new DexieRepository(`test-${n++}`);
});

afterEach(async () => {
  await repo.delete();
});

describe("DexieRepository", () => {
  test("saves and lists attempts in time order", async () => {
    await repo.saveAttempt(attempt("b", 200));
    await repo.saveAttempt(attempt("a", 100));
    expect((await repo.getAttempts()).map((a) => a.id)).toEqual(["a", "b"]);
    expect((await repo.getAttempts(150)).map((a) => a.id)).toEqual(["b"]);
  });

  test("deletes and clears", async () => {
    await repo.saveAttempts([attempt("a", 1), attempt("b", 2)]);
    await repo.deleteAttempt("a");
    expect(await repo.getAttempts()).toHaveLength(1);
    await repo.clearAttempts();
    expect(await repo.getAttempts()).toHaveLength(0);
  });

  test("stores settings", async () => {
    expect(await repo.getSettings()).toBeUndefined();
    await repo.saveSettings({ ...DEFAULT_SETTINGS, keyboardSize: 61 });
    expect((await repo.getSettings())?.keyboardSize).toBe(61);
  });

  test("replaces the derived cache and remembers what it was built from", async () => {
    const row = (component: string) => ({
      component,
      value: 1,
      uncertainty: 1,
      attempts: 1,
      lastUpdated: 1,
    });
    await repo.replaceCache([row("x")], [], { modelVersion: 1, attempts: 1 });
    await repo.replaceCache([row("y")], [], { modelVersion: 1, attempts: 2 });
    expect((await repo.getAbilities()).map((a) => a.component)).toEqual(["y"]);
    expect((await repo.getCacheMeta())?.attempts).toBe(2);
    await repo.clearAttempts();
    expect(await repo.getAbilities()).toEqual([]);
    expect(await repo.getCacheMeta()).toBeUndefined();
  });

  test("saves sessions", async () => {
    await repo.saveSession({
      id: "s1",
      startedAt: 1,
      kind: "practice",
      config: DEFAULT_SETTINGS.session,
    });
    expect((await repo.getSessions()).map((s) => s.id)).toEqual(["s1"]);
  });

  test("keeps recordings oldest first and drops them with their attempt", async () => {
    const blob = new Blob(["x"], { type: "audio/webm" });
    await repo.saveAttempts([attempt("a", 1), attempt("b", 2)]);
    await repo.saveRecording({ attemptId: "b", createdAt: 20, blob });
    await repo.saveRecording({ attemptId: "a", createdAt: 10, blob });
    expect(await repo.recordingIds()).toEqual(["a", "b"]);
    expect((await repo.getRecording("a"))?.createdAt).toBe(10);
    await repo.deleteAttempt("a");
    expect(await repo.recordingIds()).toEqual(["b"]);
    await repo.deleteRecordings(["b"]);
    expect(await repo.recordingIds()).toEqual([]);
  });
});

describe("export and import", () => {
  test("round-trips through JSON and merges by id", async () => {
    await repo.saveAttempts([attempt("a", 1), attempt("b", 2)]);
    const file = parseExport(JSON.stringify(await exportData(repo)));

    const other = new DexieRepository(`test-${n++}`);
    await other.saveAttempt(attempt("a", 1));
    expect(await importData(other, file, { replaceSettings: true })).toEqual({
      added: 1,
      updated: 1,
    });
    expect(await other.getAttempts()).toHaveLength(2);
    expect(await importData(other, file, { replaceSettings: false })).toEqual({
      added: 0,
      updated: 2,
    });
    await other.delete();
  });

  test("rejects other files", () => {
    expect(() => parseExport(JSON.stringify({ hello: 1 }))).toThrow("not a Piano Scales export");
    expect(() =>
      parseExport(JSON.stringify({ format: "piano-scales-export", version: 1, attempts: [{}] })),
    ).toThrow("malformed");
  });
});
