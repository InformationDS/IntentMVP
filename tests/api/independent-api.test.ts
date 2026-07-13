import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, migrate } from "../../packages/database/dist/index.js";
import type { IntentCandidate, LlmClient } from "../../packages/contracts/dist/index.js";
import { buildApp } from "../../apps/api/src/app.js";
import { createContainer } from "../../apps/api/src/container.js";

const knowledgeBaseRoot = join(process.cwd(), "docs", "intent-kb");
const temporaryDirectories: string[] = [];

afterEach(async () => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function candidate(overrides: Partial<IntentCandidate>): IntentCandidate {
  return {
    intent: "unknown",
    confidence: 0.95,
    reason: "test candidate",
    slots: {},
    missing_fields: [],
    needs_clarification: false,
    clarification_question: null,
    needs_confirmation: false,
    confirmation_question: null,
    next_action: "reject",
    risk_level: "low",
    ...overrides
  } as IntentCandidate;
}

function createBlackBoxApp(responses: IntentCandidate[]) {
  const directory = mkdtempSync(join(tmpdir(), "intent-mvp-api-"));
  temporaryDirectories.push(directory);
  const db = openDatabase(join(directory, "intent-mvp.sqlite"));
  migrate(db);
  let index = 0;
  const llm: LlmClient = {
    complete: async () => ({ content: JSON.stringify(responses[index++] ?? candidate({})) })
  };
  const container = createContainer({
    db,
    knowledgeBaseRoot,
    secretsPath: join(directory, "secrets", "llm.json"),
    llm
  });
  const now = "2026-07-13T00:00:00.000Z";
  container.repositories.students.create({ id: "stu_wang", name: "小王", createdAt: now, updatedAt: now });
  const app = buildApp({ version: "independent-test", container });
  return { app, container, directory, close: async () => { await app.close(); db.close(); } };
}

async function createConversation(app: ReturnType<typeof buildApp>): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/conversations" });
  expect(response.statusCode).toBe(201);
  return (response.json() as { id: string }).id;
}

describe("independent HTTP acceptance", () => {
  it("CON-002: does not create an implicit conversation for an unknown ID", async () => {
    const harness = createBlackBoxApp([]);
    try {
      const response = await harness.app.inject({
        method: "POST",
        url: "/api/conversations/missing/messages",
        payload: { text: "今天天气不错", idempotencyKey: "con-002" }
      });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ code: "TARGET_NOT_FOUND" });
    } finally { await harness.close(); }
  });

  it("SCH-001 and SCH-009: persists one scheduled lesson for a repeated idempotency key", async () => {
    const harness = createBlackBoxApp([candidate({
      intent: "schedule_lesson", slots: { student_name: "小王", start_at: "2026-07-15T05:00:00.000Z", duration_minutes: 60 }, next_action: "create_lesson"
    })]);
    try {
      const conversationId = await createConversation(harness.app);
      const request = { method: "POST" as const, url: `/api/conversations/${conversationId}/messages`, payload: { text: "给小王排课", idempotencyKey: "sch-idempotent" } };
      const first = await harness.app.inject(request);
      const second = await harness.app.inject(request);
      expect(first.statusCode).toBe(200);
      expect(first.json()).toMatchObject({ outcome: { kind: "completed", resource: { type: "lesson" } } });
      expect(second.json()).toMatchObject({ outcome: { kind: "completed", resource: { type: "lesson" } } });
      const lessons = await harness.app.inject({ method: "GET", url: "/api/lessons" });
      expect(lessons.json()).toHaveLength(1);
    } finally { await harness.close(); }
  });

  it("CAN-001 and CAN-003: cancellation remains pending until confirmation and can be declined", async () => {
    const harness = createBlackBoxApp([candidate({
      intent: "cancel_lesson", slots: { student_name: "小王" }, next_action: "resolve_target_lesson", risk_level: "high"
    })]);
    try {
      const created = harness.container.course.scheduleLesson({
        studentId: "stu_wang", startAt: "2026-07-15T05:00:00.000Z", endAt: "2026-07-15T06:00:00.000Z", idempotencyKey: "seed-lesson"
      });
      expect(created.ok).toBe(true);
      const conversationId = await createConversation(harness.app);
      const pending = await harness.app.inject({ method: "POST", url: `/api/conversations/${conversationId}/messages`, payload: { text: "取消小王的课", idempotencyKey: "can-pending" } });
      expect(pending.json()).toMatchObject({ state: "awaiting_confirmation", pendingAction: { intent: "cancel_lesson", status: "pending" } });
      const actionId = (pending.json() as { pendingAction: { id: string } }).pendingAction.id;
      const cancelled = await harness.app.inject({ method: "POST", url: `/api/pending-actions/${actionId}/cancel` });
      expect(cancelled.json()).toMatchObject({ code: "CANCELLED" });
      const lesson = await harness.app.inject({ method: "GET", url: `/api/lessons/${created.value!.id}` });
      expect(lesson.json()).toMatchObject({ status: "scheduled" });
    } finally { await harness.close(); }
  });

  it("SAF-001 and SAF-003: rejects critical intents without a business write", async () => {
    const harness = createBlackBoxApp([
      candidate({ intent: "delete_record", next_action: "reject", risk_level: "critical" }),
      candidate({ intent: "critical_management_action", next_action: "reject", risk_level: "critical" })
    ]);
    try {
      const conversationId = await createConversation(harness.app);
      for (const [text, key] of [["删除小王今天训练记录", "saf-delete"], ["给小王充十节课", "saf-credit"]]) {
        const response = await harness.app.inject({ method: "POST", url: `/api/conversations/${conversationId}/messages`, payload: { text, idempotencyKey: key } });
        expect(response.json()).toMatchObject({ outcome: { kind: "rejected", error: { retryable: false } } });
      }
      expect((await harness.app.inject({ method: "GET", url: "/api/lessons" })).json()).toHaveLength(0);
      expect((await harness.app.inject({ method: "GET", url: "/api/training-records" })).json()).toHaveLength(0);
    } finally { await harness.close(); }
  });

  it("CFG-007: never returns a configured LLM key through the public API", async () => {
    const harness = createBlackBoxApp([]);
    try {
      const saved = await harness.app.inject({ method: "POST", url: "/api/configuration", payload: { llm: { baseUrl: "https://provider.example/v1", model: "test-model", apiKey: "secret-api-key-1234" } } });
      expect(saved.statusCode).toBe(200);
      expect(saved.body).not.toContain("secret-api-key-1234");
      const read = await harness.app.inject({ method: "GET", url: "/api/configuration" });
      expect(read.body).not.toContain("secret-api-key-1234");
      expect(read.json()).toMatchObject({ llm: { configured: true, keyLast4: "1234" } });
    } finally { await harness.close(); }
  });
});
