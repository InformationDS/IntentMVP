import { approvedIntentNames, type IntentCandidate, type IntentExecutor } from "@intent-mvp/contracts";
import type { createContainer } from "../container.js";

type RegisteredIntentName = (typeof approvedIntentNames)[number];

export type ExecutorRegistry = ReadonlyMap<RegisteredIntentName, IntentExecutor>;

export function createExecutorRegistry(executors: Record<RegisteredIntentName, IntentExecutor>): ExecutorRegistry {
  const registry: Map<RegisteredIntentName, IntentExecutor> = new Map();
  for (const intent of approvedIntentNames) {
    if (!executors[intent]) throw new Error(`Missing executor: ${intent}`);
    registry.set(intent, executors[intent]);
  }
  for (const intent of approvedIntentNames) {
    if (!registry.has(intent)) throw new Error(`Missing executor: ${intent}`);
  }
  return registry;
}

type Container = ReturnType<typeof createContainer>;

const failed = (code: string, message: string) => ({ kind: "failed" as const, message, error: { code, retryable: false } });
const complete = (message: string, type?: "lesson" | "training_record", id?: string) => ({
  kind: "completed" as const, message, ...(type && id ? { resource: { type, id } } : {})
});

function text(slots: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) if (typeof slots[key] === "string" && slots[key]) return slots[key] as string;
  return undefined;
}

function numeric(slots: Record<string, unknown>, ...keys: string[]): number | undefined {
  for (const key of keys) if (typeof slots[key] === "number" && Number.isFinite(slots[key])) return slots[key] as number;
  return undefined;
}

function student(container: Container, slots: Record<string, unknown>) {
  const id = text(slots, "student_id", "studentId");
  if (id) return container.repositories.students.findById(id);
  const name = text(slots, "student_name", "studentName");
  return name ? container.repositories.students.list().find((item) => item.name === name) : undefined;
}

function clarify(candidate: IntentCandidate, question: string): IntentCandidate {
  return { ...candidate, missing_fields: candidate.missing_fields.length ? candidate.missing_fields : ["target"], needs_clarification: true, clarification_question: question, needs_confirmation: false, confirmation_question: null, next_action: "ask_clarification" } as IntentCandidate;
}

function enrichTarget(container: Container, candidate: IntentCandidate, type: "lesson" | "training_record"): IntentCandidate {
  const slots = { ...candidate.slots };
  const directId = text(slots, type === "lesson" ? "target_lesson_id" : "target_training_record_id", "target_id", "targetId");
  const direct = directId ? (type === "lesson" ? container.repositories.lessons.findById(directId) : container.repositories.trainingRecords.findById(directId)) : undefined;
  const owner = student(container, slots);
  const matches = direct ? [direct] : !owner ? [] : type === "lesson"
    ? container.repositories.lessons.listByStudent(owner.id).filter((item) => item.status === "scheduled")
    : container.repositories.trainingRecords.listByStudent(owner.id);
  if (matches.length !== 1) return clarify(candidate, matches.length === 0 ? "未找到唯一目标，请补充课程或训练记录日期。" : "找到多条记录，请补充日期或在列表中选择目标。");
  const target = matches[0]!;
  return { ...candidate, slots: { ...slots, targetType: type, targetId: target.id, targetVersion: target.version } } as IntentCandidate;
}

export function prepareApplicationCandidate(container: Container, candidate: IntentCandidate): IntentCandidate {
  switch (candidate.intent) {
    case "cancel_lesson":
    case "update_lesson": return enrichTarget(container, candidate, "lesson");
    case "update_training_record": return enrichTarget(container, candidate, "training_record");
    default: return candidate;
  }
}

function outcomeFrom<T extends { id: string }>(result: { ok: true; value: T } | { ok: false; error: { code: string; message: string; retryable: boolean } }, message: string, type?: "lesson" | "training_record") {
  return result.ok ? complete(message, type, result.value.id) : failed(result.error.code, result.error.message);
}

export function createApplicationExecutorRegistry(container: Container): ExecutorRegistry {
  const schedule: IntentExecutor = { execute: async ({ candidate, idempotencyKey }) => {
    const owner = student(container, candidate.slots); const startAt = text(candidate.slots, "start_at", "startAt");
    const minutes = numeric(candidate.slots, "duration_minutes", "durationMinutes") ?? container.configuration.getDefaultLessonDuration();
    if (!owner || !startAt) return failed("TARGET_NOT_FOUND", "无法唯一定位学员或课程时间。");
    return outcomeFrom(container.course.scheduleLesson({ studentId: owner.id, startAt, endAt: new Date(new Date(startAt).getTime() + minutes * 60_000).toISOString(), notes: text(candidate.slots, "notes", "note") ?? null, idempotencyKey }), "课程已创建。", "lesson");
  } };
  const record: IntentExecutor = { execute: async ({ candidate, idempotencyKey }) => {
    const owner = student(container, candidate.slots); const raw = candidate.slots.exercises;
    const exercises = Array.isArray(raw) ? raw.map((item) => {
      const value = item as Record<string, unknown>; return { name: String(value.name ?? value.exercise_name ?? ""), weightKg: Number(value.weightKg ?? value.weight ?? 0), sets: Number(value.sets ?? 0), reps: Number(value.reps ?? 0), ...(typeof value.note === "string" ? { note: value.note } : {}) };
    }) : [];
    if (!owner) return failed("STUDENT_NOT_FOUND", "无法唯一定位学员。");
    return outcomeFrom(container.training.recordTraining({ studentId: owner.id, trainingDate: text(candidate.slots, "training_date", "trainingDate") ?? container.clock.now().toISOString().slice(0, 10), exercises, notes: text(candidate.slots, "notes", "summary") ?? null, idempotencyKey }), "训练记录已创建。", "training_record");
  } };
  const querySchedule: IntentExecutor = { execute: async ({ candidate }) => {
    const owner = student(container, candidate.slots); const queryType = text(candidate.slots, "query_type", "queryType") as "previous_lesson" | "recent_lesson" | "next_lesson" | "all" | "range" | undefined;
    const result = container.course.querySchedule({ ...(owner ? { studentId: owner.id } : {}), ...(queryType ? { queryType } : {}) });
    return complete(result.lessons.length ? `找到 ${result.lessons.length} 节课程。` : "没有符合条件的课程。");
  } };
  const queryStatus: IntentExecutor = { execute: async ({ candidate }) => {
    const owner = student(container, candidate.slots); if (!owner) return failed("STUDENT_NOT_FOUND", "无法唯一定位学员。");
    const focus = text(candidate.slots, "focus"); const result = container.training.queryStudentRecentStatus({ studentId: owner.id, ...(focus ? { focus } : {}) });
    return complete(`${owner.name} 近期共有 ${result.directAnswer.recordCount} 条训练记录。`);
  } };
  const updateLesson: IntentExecutor = { execute: async ({ candidate, idempotencyKey }) => {
    const id = text(candidate.slots, "targetId", "target_id"); const version = numeric(candidate.slots, "targetVersion", "target_version");
    if (!id || version === undefined) return failed("TARGET_NOT_FOUND", "未找到唯一课程目标。");
    const current = container.repositories.lessons.findById(id); if (!current) return failed("TARGET_NOT_FOUND", "未找到课程。");
    const startAt = text(candidate.slots, "new_start_at", "start_at", "startAt"); const minutes = numeric(candidate.slots, "duration_minutes", "durationMinutes");
    return outcomeFrom(container.course.updateLesson({ lessonId: id, expectedVersion: version, ...(startAt ? { startAt, endAt: new Date(new Date(startAt).getTime() + (minutes ?? 60) * 60_000).toISOString() } : {}), ...(text(candidate.slots, "new_note", "notes") !== undefined ? { notes: text(candidate.slots, "new_note", "notes") ?? null } : {}), idempotencyKey }), "课程已更新。", "lesson");
  } };
  const cancel: IntentExecutor = { execute: async ({ candidate, idempotencyKey }) => {
    const id = text(candidate.slots, "targetId", "target_id"); const version = numeric(candidate.slots, "targetVersion", "target_version");
    if (!id || version === undefined) return failed("TARGET_NOT_FOUND", "未找到唯一课程目标。");
    return outcomeFrom(container.course.cancelLesson({ lessonId: id, expectedVersion: version, confirmed: true, idempotencyKey }), "课程已取消。", "lesson");
  } };
  const updateTraining: IntentExecutor = { execute: async ({ candidate, idempotencyKey }) => {
    const id = text(candidate.slots, "targetId", "target_id"); const version = numeric(candidate.slots, "targetVersion", "target_version");
    if (!id || version === undefined) return failed("TARGET_NOT_FOUND", "未找到唯一训练记录目标。");
    const append = text(candidate.slots, "notes_append", "append_text", "summary_append");
    const result = container.training.updateTrainingRecord({ trainingRecordId: id, expectedVersion: version, patch: append ? { notesAppend: append } : {}, confirmed: true, idempotencyKey });
    return outcomeFrom(result, "训练记录已更新。", "training_record");
  } };
  const rejected: IntentExecutor = { execute: async () => ({ kind: "rejected", message: "该操作已被安全策略拒绝。", error: { code: "SAFETY_REJECTED", retryable: false } }) };
  return createExecutorRegistry({
    schedule_lesson: schedule, record_training: record, query_schedule: querySchedule, query_student_recent_status: queryStatus,
    update_lesson: updateLesson, cancel_lesson: cancel, update_training_record: updateTraining,
    delete_record: rejected, critical_management_action: rejected, unknown: rejected
  });
}
