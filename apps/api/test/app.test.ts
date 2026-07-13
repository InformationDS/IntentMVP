import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createApplicationExecutorRegistry } from "../src/executors/registry.js";
import { buildTestApp, candidate } from "./test-app.js";

describe("api shell", () => {
  it("returns health without requiring llm configuration", async () => {
    const app = buildApp({ version: "test" });
    const response = await app.inject({ method: "GET", url: "/api/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true, version: "test" });

    await app.close();
  });

  it("persists a scheduled lesson and returns a resource link", async () => {
    const harness = await buildTestApp({ llmResponses: [candidate({
      slots: { student_name: "小王", start_at: "2026-07-14T05:00:00.000Z", duration_minutes: 60 }
    })] });
    try {
      const created = await harness.app.inject({ method: "POST", url: "/api/conversations", payload: {} });
      expect(created.statusCode).toBe(201);
      const conversationId = (created.json() as { id: string }).id;
      const response = await harness.app.inject({
        method: "POST", url: `/api/conversations/${conversationId}/messages`,
        payload: { text: "明天下午三点给小王排课", idempotencyKey: "msg-1" }
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ outcome: { kind: "completed", resource: { type: "lesson" } } });
      const lessons = await harness.app.inject({ method: "GET", url: "/api/lessons" });
      expect(lessons.json()).toHaveLength(1);
    } finally {
      await harness.close();
    }
  });

  it("requires confirmation before cancelling a uniquely identified lesson", async () => {
    const harness = await buildTestApp({ llmResponses: [candidate({
      intent: "cancel_lesson", risk_level: "high", next_action: "confirm_cancel_lesson",
      needs_confirmation: true, confirmation_question: "确认取消课程？",
      slots: { student_name: "小王", target_lesson_id: "lesson_1" }
    })] });
    try {
      const now = new Date().toISOString();
      harness.container.repositories.lessons.create({ id: "lesson_1", studentId: "stu_1", startAt: now, endAt: new Date(Date.now() + 3_600_000).toISOString(), status: "scheduled", notes: null, idempotencyKey: null, createdAt: now, updatedAt: now });
      const created = await harness.app.inject({ method: "POST", url: "/api/conversations", payload: {} });
      const conversationId = (created.json() as { id: string }).id;
      const proposed = await harness.app.inject({ method: "POST", url: `/api/conversations/${conversationId}/messages`, payload: { text: "取消小王的课程", idempotencyKey: "cancel-1" } });
      expect(proposed.json()).toMatchObject({ state: "awaiting_confirmation", pendingAction: { targetId: "lesson_1" } });
      expect(harness.container.repositories.lessons.findById("lesson_1")?.status).toBe("scheduled");
      const actionId = (proposed.json() as { pendingAction: { id: string } }).pendingAction.id;
      const confirmed = await harness.app.inject({ method: "POST", url: `/api/pending-actions/${actionId}/confirm`, payload: { idempotencyKey: "cancel-confirm-1" } });
      expect(confirmed.json()).toMatchObject({ code: "COMPLETED", outcome: { kind: "completed", resource: { type: "lesson", id: "lesson_1" } } });
      expect(harness.container.repositories.lessons.findById("lesson_1")?.status).toBe("cancelled");
    } finally { await harness.close(); }
  });

  it("rejects critical and unknown intents without business writes", async () => {
    const harness = await buildTestApp({ llmResponses: [
      candidate({ intent: "delete_record", risk_level: "critical", next_action: "reject" }),
      candidate({ intent: "unknown", risk_level: "low", next_action: "reject" })
    ] });
    try {
      const created = await harness.app.inject({ method: "POST", url: "/api/conversations", payload: {} });
      const conversationId = (created.json() as { id: string }).id;
      for (const text of ["删除记录", "这是什么"]) {
        const response = await harness.app.inject({ method: "POST", url: `/api/conversations/${conversationId}/messages`, payload: { text } });
        expect(response.json()).toMatchObject({ outcome: { kind: "rejected" } });
      }
      expect(harness.container.repositories.lessons.listByStudent("stu_1")).toHaveLength(0);
      expect(harness.container.repositories.trainingRecords.listByStudent("stu_1")).toHaveLength(0);
    } finally { await harness.close(); }
  });

  it("exposes configuration and read-only management resources", async () => {
    const harness = await buildTestApp({ llmResponses: [] });
    try {
      expect((await harness.app.inject({ method: "GET", url: "/api/configuration" })).statusCode).toBe(200);
      const updated = await harness.app.inject({ method: "POST", url: "/api/configuration", payload: { defaultLessonDurationMinutes: 75 } });
      expect(updated.json()).toMatchObject({ defaultLessonDurationMinutes: 75 });
      const added = await harness.app.inject({ method: "POST", url: "/api/configuration/exercises", payload: { name: "深蹲", aliases: ["杠铃深蹲"], bodyParts: ["leg"] } });
      expect(added.statusCode).toBe(201);
      const exercise = added.json() as { id: string; version: number };
      expect((await harness.app.inject({ method: "POST", url: `/api/configuration/exercises/${exercise.id}/deactivate`, payload: { expectedVersion: exercise.version } })).json()).toEqual({});
      expect((await harness.app.inject({ method: "GET", url: "/api/students" })).json()).toEqual([{ id: "stu_1", name: "小王" }]);
      expect((await harness.app.inject({ method: "GET", url: "/api/activity" })).statusCode).toBe(200);
    } finally { await harness.close(); }
  });

  it("registers every approved intent with a concrete executor", async () => {
    const harness = await buildTestApp({ llmResponses: [] });
    try {
      expect([...createApplicationExecutorRegistry(harness.container).keys()]).toHaveLength(10);
    } finally { await harness.close(); }
  });
});
