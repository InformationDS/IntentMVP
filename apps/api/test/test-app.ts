import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FakeLlmClient } from "@intent-mvp/llm";
import { migrate, openDatabase } from "@intent-mvp/database";
import { buildApp } from "../src/app.js";
import { createContainer } from "../src/container.js";

export function candidate(overrides: Record<string, unknown> = {}) {
  return {
    intent: "schedule_lesson", confidence: 0.95, reason: "test candidate", slots: {}, missing_fields: [],
    risk_level: "low", needs_clarification: false, clarification_question: null,
    needs_confirmation: false, confirmation_question: null, next_action: "create_lesson", ...overrides
  };
}

export async function buildTestApp(options: { llmResponses: Array<Record<string, unknown>> }) {
  const dataPath = mkdtempSync(join(tmpdir(), "intent-mvp-api-"));
  const db = openDatabase(":memory:");
  migrate(db);
  const container = createContainer({
    db, knowledgeBaseRoot: fileURLToPath(new URL("../../../docs/intent-kb", import.meta.url)),
    secretsPath: join(dataPath, "secrets", "llm.json"), llm: new FakeLlmClient(options.llmResponses)
  });
  const now = new Date().toISOString();
  container.repositories.students.create({ id: "stu_1", name: "小王", phone: null, notes: null, active: true, createdAt: now, updatedAt: now });
  const app = buildApp({ version: "test", container });
  return { app, dataPath, container, async close() { await app.close(); db.close(); rmSync(dataPath, { recursive: true, force: true }); } };
}
