import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type {
  AppSetting,
  ExerciseLibraryEntry,
  ExerciseLibraryRepository
} from "@intent-mvp/domain";
import {
  createConfigurationService,
  FileSecretStore,
  InMemorySecretStore
} from "../src/index.js";
import { LlmProtocolError } from "@intent-mvp/llm";

const createdDirectories: string[] = [];

afterEach(() => {
  for (const directory of createdDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("configuration service", () => {
  it("preserves the old key when an update omits apiKey", () => {
    const secretStore = new InMemorySecretStore("old-secret-key");
    const service = createConfigurationService({ secretStore });

    service.updateLlm({ baseUrl: "https://new.example/v1", model: "new-model" });

    expect(secretStore.read()).toBe("old-secret-key");
  });

  it("never returns the api key", () => {
    const service = createConfigurationService({ secretStore: new InMemorySecretStore("secret-api-key") });

    const config = service.getLlm();

    expect(config).toEqual(expect.objectContaining({ configured: false, keyLast4: "-key" }));
    expect(config).not.toHaveProperty("apiKey");
    expect(JSON.stringify(config)).not.toContain("secret-api-key");
  });

  it("accepts only fifteen-minute default lesson durations from 15 through 240", () => {
    const service = createConfigurationService({ secretStore: new InMemorySecretStore() });

    expect(() => service.updateDefaultLessonDuration(14)).toThrow("VALIDATION_ERROR");
    expect(() => service.updateDefaultLessonDuration(75)).not.toThrow();
    expect(service.getDefaultLessonDuration()).toBe(75);
    expect(() => service.updateDefaultLessonDuration(241)).toThrow("VALIDATION_ERROR");
    expect(() => service.updateDefaultLessonDuration(76)).toThrow("VALIDATION_ERROR");
  });

  it("atomically replaces the file secret without leaving a sibling temporary file", () => {
    const directory = mkdtempSync(join(tmpdir(), "intent-mvp-config-"));
    createdDirectories.push(directory);
    const secretPath = join(directory, "secrets", "llm.json");
    const store = new FileSecretStore(secretPath);

    store.write("first-key");
    store.write("second-key");

    expect(store.read()).toBe("second-key");
    expect(readFileSync(secretPath, "utf8")).toContain("second-key");
    expect(readdirSync(join(directory, "secrets"))).toEqual(["llm.json"]);
  });

  it("retains the existing file secret when atomic rename fails", () => {
    const directory = mkdtempSync(join(tmpdir(), "intent-mvp-config-"));
    createdDirectories.push(directory);
    const secretPath = join(directory, "secrets", "llm.json");
    const initialStore = new FileSecretStore(secretPath);
    initialStore.write("first-key");
    const store = new FileSecretStore(secretPath, {
      rename: () => { throw new Error("simulated rename failure"); }
    });

    expect(() => store.write("second-key")).toThrow("simulated rename failure");
    expect(initialStore.read()).toBe("first-key");
    expect(readdirSync(join(directory, "secrets"))).toEqual(["llm.json"]);
  });

  it("clears a key only through the explicit clear operation", () => {
    const secretStore = new InMemorySecretStore("secret-api-key");
    const service = createConfigurationService({ secretStore });

    service.updateLlm({ baseUrl: "https://llm.example/v1", model: "model-a" });
    service.clearLlmKey();

    expect(secretStore.read()).toBeUndefined();
    expect(service.getLlm()).toEqual(expect.objectContaining({ configured: false, keyLast4: null }));
  });

  it("deactivates an action instead of removing its library record", () => {
    const settings = new Map<string, AppSetting>();
    const actions = new Map<string, ExerciseLibraryEntry>();
    const action: ExerciseLibraryEntry = {
      id: "exercise_1", name: "卧推", aliases: ["bench"], bodyParts: ["chest"], active: true,
      version: 1, createdAt: "2026-07-13T00:00:00.000Z", updatedAt: "2026-07-13T00:00:00.000Z"
    };
    actions.set(action.id, action);
    const service = createConfigurationService({
      secretStore: new InMemorySecretStore(),
      settingsRepository: {
        get: (key) => settings.get(key),
        set: (setting) => { settings.set(setting.key, setting); return setting; }
      },
      exerciseLibraryRepository: {
        findById: (id) => actions.get(id),
        listActive: () => [...actions.values()].filter((item) => item.active),
        create: (entry) => entry as ExerciseLibraryEntry,
        replace: (entry, expectedVersion) => {
          if (actions.get(entry.id)?.version !== expectedVersion) return undefined;
          actions.set(entry.id, entry);
          return entry;
        }
      },
      clock: { now: () => new Date("2026-07-13T01:00:00.000Z") }
    });

    const changed = service.deactivateAction("exercise_1", 1);

    expect(changed).toEqual(expect.objectContaining({ id: "exercise_1", active: false, version: 2 }));
    expect(actions.get("exercise_1")).toEqual(expect.objectContaining({ active: false }));
  });

  it("tests a minimal connection without mutating configuration or a conversation", async () => {
    const secretStore = new InMemorySecretStore("secret-api-key");
    const requests: Array<{ system: string; user: string }> = [];
    const service = createConfigurationService({
      secretStore,
      llmClientFactory: () => ({
        complete: async (request) => {
          requests.push(request);
          return { content: "{\"ok\":true}" };
        }
      }),
      clock: { now: () => new Date("2026-07-13T00:00:00.000Z") }
    });
    service.updateLlm({ baseUrl: "https://llm.example/v1", model: "model-a" });
    const before = service.getLlm();

    const result = await service.testConnection();

    expect(result).toEqual({ ok: true, latencyMs: 0, model: "model-a" });
    expect(requests).toEqual([expect.objectContaining({ user: expect.not.stringMatching(/课程|学员|训练/) })]);
    expect(service.getLlm()).toEqual(before);
  });

  it("does not treat a key without base URL and model as configured or call the client", async () => {
    const complete = async () => ({ content: "{\"ok\":true}" });
    const service = createConfigurationService({
      secretStore: new InMemorySecretStore("secret-api-key"),
      llmClientFactory: () => ({ complete }),
      clock: { now: () => new Date("2026-07-13T00:00:00.000Z") }
    });

    expect(service.getLlm()).toEqual(expect.objectContaining({ configured: false, keyLast4: "-key" }));
    await expect(service.testConnection()).resolves.toEqual({
      ok: false, latencyMs: 0, model: null, errorCode: "LLM_NOT_CONFIGURED"
    });
  });

  it("returns a safe provider failure category from a connection test", async () => {
    const service = createConfigurationService({
      secretStore: new InMemorySecretStore("secret-api-key"),
      llmClientFactory: () => ({
        complete: async () => { throw new LlmProtocolError("LLM_AUTH_FAILED", "Provider rejected authentication.", false); }
      }),
      clock: { now: () => new Date("2026-07-13T00:00:00.000Z") }
    });
    service.updateLlm({ baseUrl: "https://llm.example/v1", model: "model-a" });

    await expect(service.testConnection()).resolves.toEqual({
      ok: false, latencyMs: 0, model: "model-a", errorCode: "LLM_AUTH_FAILED"
    });
  });
});
