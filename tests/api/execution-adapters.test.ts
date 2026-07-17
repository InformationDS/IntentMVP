import { afterEach, describe, expect, it } from "vitest";
import { buildTestApp, candidate } from "../../apps/api/test/test-app.js";

const standardTime = { date_semantic: { type: "absolute_date", year: 2026, month: 7, day: 15 }, time_semantic: { period: "afternoon", hour: 3, minute: 0 } };
const sent: Array<Awaited<ReturnType<typeof buildTestApp>>> = [];
afterEach(async () => { await Promise.all(sent.splice(0).map((h) => h.close())); });

function shanghaiRelativeDayTime(offsetDays: number, hour: number) {
  const values = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(values.find((value) => value.type === type)?.value);
  return new Date(Date.UTC(part("year"), part("month") - 1, part("day") + offsetDays, hour - 8)).toISOString();
}

async function message(h: Awaited<ReturnType<typeof buildTestApp>>, key: string) {
  const created = await h.app.inject({ method: "POST", url: "/api/conversations" });
  return h.app.inject({ method: "POST", url: `/api/conversations/${created.json().id}/messages`, payload: { text: "deterministic adapter case", idempotencyKey: key } });
}

describe("intent-kb standard slots execution adapters", () => {
  it("derives Asia/Shanghai schedule times and persists one lesson and audit", async () => {
    const h = await buildTestApp({ llmResponses: [candidate({ slots: { student_name: "小王", time: standardTime }, next_action: "create_lesson" })] }); sent.push(h);
    const r = await message(h, "adapter-schedule");
    expect(r.json()).toMatchObject({ outcome: { kind: "completed", resource: { type: "lesson" } } });
    expect(h.container.repositories.lessons.listByStudent("stu_1")).toMatchObject([{ startAt: "2026-07-15T07:00:00.000Z", endAt: "2026-07-15T08:00:00.000Z" }]);
    expect(h.container.repositories.auditLogs.list()).toHaveLength(1);
  });

  it("adapts record_training standard exercise and training_time slots", async () => {
    const h = await buildTestApp({ llmResponses: [candidate({ intent: "record_training", slots: { student_name: "小王", training_time: standardTime, exercises: [{ raw_name: "深蹲", weight: 65, sets: 5, reps: 5 }] }, next_action: "record_training" })] }); sent.push(h);
    h.container.repositories.exerciseLibrary.create({ id: "squat", name: "深蹲", aliases: [], bodyParts: ["leg"], active: true, createdAt: "2026-07-14T00:00:00.000Z", updatedAt: "2026-07-14T00:00:00.000Z" });
    const r = await message(h, "adapter-record");
    expect(r.json()).toMatchObject({ outcome: { kind: "completed", resource: { type: "training_record" } } });
    const record = h.container.repositories.trainingRecords.list()[0]!;
    expect(h.container.repositories.trainingRecords.list()).toHaveLength(1); expect(h.container.repositories.trainingExercises.listByTrainingRecord(record.id)).toHaveLength(1); expect(h.container.repositories.auditLogs.list()).toHaveLength(1);
  });

  it("updates the uniquely selected lesson from intent-kb selector and new_time", async () => {
    const h = await buildTestApp({ llmResponses: [candidate({ intent: "update_lesson", risk_level: "low", slots: { student_name: "小王", target_lesson_selector: { time: standardTime }, update_operation: "reschedule_lesson", new_time: { ...standardTime, time_semantic: { period: "afternoon", hour: 4, minute: 0 } } }, next_action: "update_lesson" })] }); sent.push(h);
    h.container.course.scheduleLesson({ studentId: "stu_1", startAt: "2026-07-15T07:00:00.000Z", endAt: "2026-07-15T08:00:00.000Z", idempotencyKey: "seed-unique" });
    const r = await message(h, "adapter-update-unique");
    expect(r.json()).toMatchObject({ outcome: { kind: "completed", resource: { type: "lesson" } } });
    expect(h.container.repositories.lessons.listByStudent("stu_1")[0]).toMatchObject({ startAt: "2026-07-15T08:00:00.000Z", endAt: "2026-07-15T09:00:00.000Z" }); expect(h.container.repositories.auditLogs.list()).toHaveLength(2);
  });

  it("clarifies a multiple-lesson selector without business writes", async () => {
    const h = await buildTestApp({ llmResponses: [candidate({ intent: "update_lesson", risk_level: "low", slots: { student_name: "小王", target_lesson_selector: { time: { date_semantic: standardTime.date_semantic } }, update_operation: "reschedule_lesson", new_time: standardTime }, next_action: "update_lesson" })] }); sent.push(h);
    for (const [startAt, endAt, key] of [["2026-07-15T07:00:00.000Z", "2026-07-15T08:00:00.000Z", "a"], ["2026-07-15T10:00:00.000Z", "2026-07-15T11:00:00.000Z", "b"]] as const) h.container.course.scheduleLesson({ studentId: "stu_1", startAt, endAt, idempotencyKey: key });
    const r = await message(h, "adapter-update-multiple"); expect(r.json()).toMatchObject({ state: "awaiting_clarification" }); expect(h.container.repositories.lessons.listByStudent("stu_1")).toHaveLength(2);
  });

  it("retains clarification for an inherited Shanghai date that matches multiple lessons", async () => {
    const relativeTomorrow = { type: "relative_day", offset_days: 1 };
    const h = await buildTestApp({ llmResponses: [candidate({
      intent: "update_lesson", risk_level: "low",
      slots: {
        student_name: "小王",
        target_lesson_selector: { time: { date_semantic: relativeTomorrow } },
        update_operation: "reschedule_lesson",
        new_time: { time_semantic: { period: "afternoon", hour: 4, minute: 0 } }
      },
      next_action: "resolve_target_lesson"
    })] });
    sent.push(h);
    const firstStart = shanghaiRelativeDayTime(1, 15);
    const secondStart = shanghaiRelativeDayTime(1, 17);
    h.container.course.scheduleLesson({ studentId: "stu_1", startAt: firstStart, endAt: shanghaiRelativeDayTime(1, 16), idempotencyKey: "seed-inherited-first" });
    h.container.course.scheduleLesson({ studentId: "stu_1", startAt: secondStart, endAt: shanghaiRelativeDayTime(1, 18), idempotencyKey: "seed-inherited-second" });
    const beforeLessons = h.container.repositories.lessons.listByStudent("stu_1");
    const beforeAudits = h.container.repositories.auditLogs.list();

    const r = await message(h, "adapter-update-inherited-multiple");

    expect(r.json()).toMatchObject({ state: "awaiting_clarification" });
    expect(h.container.repositories.lessons.listByStudent("stu_1")).toEqual(beforeLessons);
    expect(h.container.repositories.auditLogs.list()).toEqual(beforeAudits);
  });

  it("never reports an unchanged lesson as successful when new_time is unparseable", async () => {
    const h = await buildTestApp({ llmResponses: [candidate({ intent: "update_lesson", risk_level: "low", slots: { student_name: "小王", target_lesson_selector: { time: standardTime }, update_operation: "reschedule_lesson", new_time: { raw_text: "稍后" } }, next_action: "update_lesson" })] }); sent.push(h);
    h.container.course.scheduleLesson({ studentId: "stu_1", startAt: "2026-07-15T07:00:00.000Z", endAt: "2026-07-15T08:00:00.000Z", idempotencyKey: "seed-invalid" });
    const r = await message(h, "adapter-update-invalid"); expect(r.json()).not.toMatchObject({ outcome: { kind: "completed" } }); expect(h.container.repositories.lessons.listByStudent("stu_1")[0]).toMatchObject({ startAt: "2026-07-15T07:00:00.000Z", endAt: "2026-07-15T08:00:00.000Z" });
  });
});
