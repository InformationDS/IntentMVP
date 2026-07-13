import { afterEach, describe, expect, it } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, openDatabase, createRepositories, createUnitOfWork } from "../../packages/database/dist/index.js";
import type { IntentCandidate, LlmClient } from "../../packages/contracts/dist/index.js";
import { createContainer } from "../../apps/api/src/container.js";
import { buildApp } from "../../apps/api/src/app.js";

const temporaryDirectories: string[] = [];
const now = "2026-07-14T00:00:00.000Z";

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("recovery, transaction, backup, and security acceptance", () => {
  it("rolls back the lesson when the audit insert fails", async () => {
    const directory = temporaryDirectory("audit-rollback");
    const db = openDatabase(join(directory, "intent-mvp.sqlite"));
    migrate(db);
    const candidate = {
      intent: "schedule_lesson", confidence: 0.99, reason: "test", slots: {
        student_name: "小王", start_at: "2026-07-15T05:00:00.000Z", duration_minutes: 60
      }, missing_fields: [], needs_clarification: false, clarification_question: null,
      needs_confirmation: false, confirmation_question: null, next_action: "create_lesson", risk_level: "low"
    } as unknown as IntentCandidate;
    const llm: LlmClient = { complete: async () => ({ content: JSON.stringify(candidate) }) };
    const container = createContainer({ db, knowledgeBaseRoot: join(process.cwd(), "docs", "intent-kb"), secretsPath: join(directory, "secrets", "llm.json"), llm });
    container.repositories.students.create({ id: "stu_wang", name: "小王", createdAt: now, updatedAt: now });
    db.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT, 'forced audit failure'); END");
    const app = buildApp({ version: "resilience-test", container });
    try {
      const created = await app.inject({ method: "POST", url: "/api/conversations" });
      const conversationId = (created.json() as { id: string }).id;
      const response = await app.inject({ method: "POST", url: `/api/conversations/${conversationId}/messages`, payload: { text: "明天下午三点给小王排课", idempotencyKey: "audit-failure" } });
      expect(response.statusCode).toBe(500);
      expect(container.repositories.lessons.listByStudent("stu_wang")).toHaveLength(0);
      expect(container.repositories.auditLogs.list()).toHaveLength(0);
    } finally {
      await app.close();
      db.close();
    }
  });

  it("restores stopped data after restart and full-directory backup", () => {
    const source = temporaryDirectory("backup-source");
    const backup = temporaryDirectory("backup-copy");
    const secretPath = join(source, "secrets", "llm.json");
    mkdirSync(join(source, "secrets"), { recursive: true });
    writeFileSync(secretPath, JSON.stringify({ apiKey: "synthetic-backup-secret" }), "utf8");
    const sourceDb = openDatabase(join(source, "intent-mvp.sqlite"));
    migrate(sourceDb);
    const repositories = createRepositories(sourceDb);
    repositories.students.create({ id: "stu_wang", name: "小王", createdAt: now, updatedAt: now });
    repositories.lessons.create({ id: "lesson_1", studentId: "stu_wang", startAt: "2026-07-15T05:00:00.000Z", endAt: "2026-07-15T06:00:00.000Z", status: "scheduled", createdAt: now, updatedAt: now });
    repositories.trainingRecords.create({ id: "training_1", studentId: "stu_wang", trainingDate: "2026-07-14", bodyParts: ["leg"], createdAt: now, updatedAt: now });
    repositories.appSettings.set({ key: "default_lesson_duration_minutes", value: 60, version: 1, updatedAt: now });
    repositories.llmConfigMetadata.set({ baseUrl: "https://provider.example/v1", model: "mock-model", configured: true, version: 1, updatedAt: now });
    repositories.conversations.create({ id: "conversation_1", state: "awaiting_clarification", slots: { student_name: "小王" }, version: 1, createdAt: now, updatedAt: now });
    repositories.conversationMessages.create({ id: "message_1", conversationId: "conversation_1", role: "assistant", content: "这节课几点开始？", createdAt: now });
    sourceDb.close();

    cpSync(source, backup, { recursive: true });
    for (const directory of [source, backup]) {
      const restoredDb = openDatabase(join(directory, "intent-mvp.sqlite"));
      const restored = createRepositories(restoredDb);
      expect(restored.lessons.findById("lesson_1")?.status).toBe("scheduled");
      expect(restored.trainingRecords.findById("training_1")?.bodyParts).toEqual(["leg"]);
      expect(restored.appSettings.get("default_lesson_duration_minutes")?.value).toBe(60);
      expect(restored.conversations.findById("conversation_1")?.state).toBe("awaiting_clarification");
      expect(restored.conversationMessages.listByConversation("conversation_1")[0]?.content).toBe("这节课几点开始？");
      expect(restored.llmConfigMetadata.get()).not.toHaveProperty("apiKey");
      restoredDb.close();
      expect(JSON.parse(readFileSync(join(directory, "secrets", "llm.json"), "utf8"))).toEqual({ apiKey: "synthetic-backup-secret" });
    }
  });

  it("migrates an empty directory and leaves no partial transaction", () => {
    const directory = temporaryDirectory("first-start");
    const db = openDatabase(join(directory, "intent-mvp.sqlite"));
    migrate(db);
    const unitOfWork = createUnitOfWork(db);
    expect(() => unitOfWork.transaction((repositories) => {
      repositories.students.create({ id: "stu_partial", name: "不会保留", createdAt: now, updatedAt: now });
      throw new Error("forced rollback");
    })).toThrow("forced rollback");
    const repositories = createRepositories(db);
    expect(repositories.students.findById("stu_partial")).toBeUndefined();
    repositories.students.create({ id: "stu_first", name: "首条数据", createdAt: now, updatedAt: now });
    expect(repositories.students.findById("stu_first")?.name).toBe("首条数据");
    db.close();
  });
});

function temporaryDirectory(name: string): string {
  const directory = mkdtempSync(join(tmpdir(), `intent-mvp-${name}-`));
  temporaryDirectories.push(directory);
  return directory;
}
