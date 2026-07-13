import { afterEach, describe, expect, it } from "vitest";
import { createDomainHarness } from "./support.js";

const createdHarnesses: Array<ReturnType<typeof createDomainHarness>> = [];

function harness(name: string) {
  const value = createDomainHarness(name);
  createdHarnesses.push(value);
  return value;
}

afterEach(() => {
  while (createdHarnesses.length > 0) createdHarnesses.pop()?.close();
});

describe("course service", () => {
  it("rejects overlapping lessons for the single coach", () => {
    const app = harness("course-overlap");
    app.seedStudent({ id: "stu_1", name: "小王" });
    app.seedLesson({
      id: "lesson_existing", studentId: "stu_1",
      startAt: "2026-07-14T04:30:00.000Z", endAt: "2026-07-14T05:30:00.000Z"
    });

    expect(app.course.scheduleLesson({
      studentId: "stu_1", startAt: "2026-07-14T04:00:00.000Z", endAt: "2026-07-14T05:00:00.000Z", idempotencyKey: "idem-1"
    })).toEqual(expect.objectContaining({ ok: false, error: expect.objectContaining({ code: "LESSON_CONFLICT" }) }));
  });

  it("returns the same lesson for a repeated idempotency key", () => {
    const app = harness("course-idempotency");
    app.seedStudent({ id: "stu_1", name: "小王" });
    const command = {
      studentId: "stu_1", startAt: "2026-07-15T04:00:00.000Z", endAt: "2026-07-15T05:00:00.000Z", idempotencyKey: "idem-2"
    };

    expect(app.course.scheduleLesson(command)).toEqual(app.course.scheduleLesson(command));
  });

  it("returns range lessons and a student's previous and next lessons", () => {
    const app = harness("course-query");
    app.seedStudent({ id: "stu_1", name: "小王" });
    app.seedLesson({ id: "past", studentId: "stu_1", startAt: "2026-07-12T04:00:00.000Z", endAt: "2026-07-12T05:00:00.000Z" });
    app.seedLesson({ id: "in-range", studentId: "stu_1", startAt: "2026-07-14T04:00:00.000Z", endAt: "2026-07-14T05:00:00.000Z" });
    app.seedLesson({ id: "next", studentId: "stu_1", startAt: "2026-07-15T04:00:00.000Z", endAt: "2026-07-15T05:00:00.000Z" });

    expect(app.course.querySchedule({ startAt: "2026-07-14T00:00:00.000Z", endAt: "2026-07-15T00:00:00.000Z" }).lessons.map((lesson: { id: string }) => lesson.id)).toEqual(["in-range"]);
    expect(app.course.querySchedule({ studentId: "stu_1", queryType: "previous_lesson" }).lessons.map((lesson: { id: string }) => lesson.id)).toEqual(["past"]);
    expect(app.course.querySchedule({ studentId: "stu_1", queryType: "next_lesson" }).lessons.map((lesson: { id: string }) => lesson.id)).toEqual(["in-range"]);
  });

  it("does not move a lesson into another single-coach booking", () => {
    const app = harness("course-update-conflict");
    app.seedStudent({ id: "stu_1", name: "小王" });
    app.seedLesson({ id: "lesson_1", studentId: "stu_1", startAt: "2026-07-14T04:00:00.000Z", endAt: "2026-07-14T05:00:00.000Z" });
    app.seedLesson({ id: "lesson_2", studentId: "stu_1", startAt: "2026-07-14T06:00:00.000Z", endAt: "2026-07-14T07:00:00.000Z" });

    expect(app.course.updateLesson({
      lessonId: "lesson_1", expectedVersion: 1, startAt: "2026-07-14T06:30:00.000Z", endAt: "2026-07-14T07:30:00.000Z", idempotencyKey: "update-conflict"
    })).toEqual(expect.objectContaining({ ok: false, error: expect.objectContaining({ code: "LESSON_CONFLICT" }) }));
  });

  it("previews a cancellation and requires its explicit confirmation before changing the lesson", () => {
    const app = harness("course-cancel-confirmation");
    app.seedStudent({ id: "stu_1", name: "小王" });
    app.seedLesson({ id: "lesson_1", studentId: "stu_1", startAt: "2026-07-14T04:00:00.000Z", endAt: "2026-07-14T05:00:00.000Z" });

    const preview = app.course.previewCancelLesson({ lessonId: "lesson_1" });
    expect(preview).toEqual(expect.objectContaining({ ok: true, value: expect.objectContaining({ targetVersion: 1, requiresConfirmation: true }) }));
    expect(app.course.cancelLesson({ lessonId: "lesson_1", expectedVersion: 1, confirmed: false, idempotencyKey: "cancel-1" }))
      .toEqual(expect.objectContaining({ ok: false, error: expect.objectContaining({ code: "CONFIRMATION_REQUIRED" }) }));
    expect(app.course.querySchedule({ studentId: "stu_1", queryType: "all" }).lessons[0]).toEqual(expect.objectContaining({ status: "scheduled" }));
  });

  it("rejects a stale cancellation without changing the lesson", () => {
    const app = harness("course-stale-cancel");
    app.seedStudent({ id: "stu_1", name: "小王" });
    app.seedLesson({ id: "lesson_1", studentId: "stu_1", startAt: "2026-07-14T04:00:00.000Z", endAt: "2026-07-14T05:00:00.000Z" });
    expect(app.course.updateLesson({ lessonId: "lesson_1", expectedVersion: 1, notes: "已更新", idempotencyKey: "update-1" })).toEqual(expect.objectContaining({ ok: true }));

    expect(app.course.cancelLesson({ lessonId: "lesson_1", expectedVersion: 1, confirmed: true, idempotencyKey: "cancel-stale" }))
      .toEqual(expect.objectContaining({ ok: false, error: expect.objectContaining({ code: "STALE_ACTION" }) }));
    expect(app.course.querySchedule({ studentId: "stu_1", queryType: "all" }).lessons[0]).toEqual(expect.objectContaining({ status: "scheduled", version: 2 }));
  });

  it("writes one audit row with before and after for every successful mutation", () => {
    const app = harness("course-audit");
    app.seedStudent({ id: "stu_1", name: "小王" });
    const scheduled = app.course.scheduleLesson({
      studentId: "stu_1", startAt: "2026-07-14T04:00:00.000Z", endAt: "2026-07-14T05:00:00.000Z", idempotencyKey: "schedule-audit"
    });
    expect(scheduled).toEqual(expect.objectContaining({ ok: true }));
    const lessonId = (scheduled as { value: { id: string } }).value.id;
    const updated = app.course.updateLesson({ lessonId, expectedVersion: 1, notes: "延后确认", idempotencyKey: "update-audit" });
    expect(updated).toEqual(expect.objectContaining({ ok: true, value: expect.objectContaining({ version: 2 }) }));

    const audits = app.course.listAuditLogs({ entityType: "lesson", entityId: lessonId });
    expect(audits).toHaveLength(2);
    expect(audits.find((audit: { action: string }) => audit.action === "lesson_updated"))
      .toEqual(expect.objectContaining({ before: expect.objectContaining({ notes: null, version: 1 }), after: expect.objectContaining({ notes: "延后确认", version: 2 }) }));
  });
});
