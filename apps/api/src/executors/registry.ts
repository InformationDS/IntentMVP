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

const businessTimeZone = "Asia/Shanghai";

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

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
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

function reconcileResolvedLessonClarification(candidate: IntentCandidate, slots: Record<string, unknown>): IntentCandidate {
  const missingFields = candidate.missing_fields.filter((field) => field !== "target_lesson_selector" && !field.startsWith("target_lesson_selector."));
  if (missingFields.length > 0) {
    return {
      ...candidate,
      slots,
      missing_fields: missingFields,
      needs_clarification: true,
      clarification_question: candidate.clarification_question ?? "请补充缺失信息。",
      needs_confirmation: false,
      confirmation_question: null,
      next_action: "ask_clarification"
    } as IntentCandidate;
  }
  return {
    ...candidate,
    slots,
    missing_fields: [],
    needs_clarification: false,
    clarification_question: null,
    next_action: candidate.needs_confirmation ? candidate.next_action : "resolve_target_lesson"
  } as IntentCandidate;
}

function enrichTarget(container: Container, candidate: IntentCandidate, type: "lesson" | "training_record"): IntentCandidate {
  const slots = { ...candidate.slots };
  const directId = text(slots, type === "lesson" ? "target_lesson_id" : "target_training_record_id", "target_id", "targetId");
  const direct = directId ? (type === "lesson" ? container.repositories.lessons.findById(directId) : container.repositories.trainingRecords.findById(directId)) : undefined;
  const owner = student(container, slots);
  const matches = direct ? [direct] : !owner ? [] : type === "lesson"
    ? matchingLessons(container, owner.id, slots)
    : container.repositories.trainingRecords.listByStudent(owner.id);
  if (matches.length !== 1) return clarify(candidate, matches.length === 0 ? "未找到唯一目标，请补充课程或训练记录日期。" : "找到多条记录，请补充日期或在列表中选择目标。");
  const target = matches[0]!;
  const resolvedSlots = { ...slots, targetType: type, targetId: target.id, targetVersion: target.version };
  return type === "lesson"
    ? reconcileResolvedLessonClarification(candidate, resolvedSlots)
    : { ...candidate, slots: resolvedSlots } as IntentCandidate;
}

export function prepareApplicationCandidate(container: Container, candidate: IntentCandidate): IntentCandidate {
  switch (candidate.intent) {
    case "schedule_lesson": return prepareScheduleCandidate(container, candidate);
    case "record_training": return prepareTrainingCandidate(container, candidate);
    case "cancel_lesson":
      return enrichTarget(container, candidate, "lesson");
    case "update_lesson": return prepareLessonUpdateCandidate(container, candidate);
    case "update_training_record": return enrichTarget(container, candidate, "training_record");
    default: return candidate;
  }
}

function prepareScheduleCandidate(container: Container, candidate: IntentCandidate): IntentCandidate {
  const slots = { ...candidate.slots };
  if (text(slots, "start_at", "startAt")) return candidate;
  if (slots.time === undefined) return candidate;
  const startAt = resolveSemanticTime(slots.time, container.clock.now());
  if (!startAt) return clarify(candidate, "无法识别课程日期或开始时间，请补充具体日期和时间。");
  const durationMinutes = durationFromSemanticTime(slots.time);
  return {
    ...candidate,
    slots: {
      ...slots,
      start_at: startAt,
      ...(durationMinutes === undefined ? {} : { duration_minutes: durationMinutes })
    }
  } as IntentCandidate;
}

function prepareTrainingCandidate(container: Container, candidate: IntentCandidate): IntentCandidate {
  const slots = { ...candidate.slots };
  const trainingDate = text(slots, "training_date", "trainingDate")
    ?? (slots.training_time === undefined ? undefined : resolveSemanticDate(slots.training_time, container.clock.now()));
  if (slots.training_time !== undefined && !trainingDate) {
    return clarify(candidate, "无法识别训练日期，请补充具体日期。");
  }
  const rawExercises = slots.exercises;
  const exercises = Array.isArray(rawExercises) ? rawExercises.map((item) => {
    const value = record(item) ?? {};
    const name = text(value, "name", "exercise_name", "raw_name", "standard_exercise_name") ?? "";
    return { ...value, name };
  }) : rawExercises;
  return {
    ...candidate,
    slots: {
      ...slots,
      ...(trainingDate === undefined ? {} : { training_date: trainingDate }),
      ...(exercises === undefined ? {} : { exercises })
    }
  } as IntentCandidate;
}

function prepareLessonUpdateCandidate(container: Container, candidate: IntentCandidate): IntentCandidate {
  const targeted = enrichTarget(container, candidate, "lesson");
  if (targeted.needs_clarification) return targeted;
  const slots = { ...targeted.slots };
  const operation = text(slots, "update_operation");
  const existingStart = text(slots, "new_start_at", "start_at", "startAt");
  if (existingStart || (operation !== "reschedule_lesson" && slots.new_time === undefined)) return targeted;
  const startAt = resolveSemanticTime(slots.new_time, container.clock.now());
  if (!startAt) return clarify(targeted, "无法识别新的课程日期或开始时间，请补充具体日期和时间。");
  const durationMinutes = durationFromSemanticTime(slots.new_time);
  return {
    ...targeted,
    slots: {
      ...slots,
      new_start_at: startAt,
      ...(durationMinutes === undefined ? {} : { duration_minutes: durationMinutes })
    }
  } as IntentCandidate;
}

function matchingLessons(container: Container, studentId: string, slots: Record<string, unknown>) {
  const lessons = container.repositories.lessons.listByStudent(studentId).filter((item) => item.status === "scheduled");
  const selector = record(slots.target_lesson_selector);
  const directSelectorId = selector ? text(selector, "lesson_id", "lessonId") : undefined;
  if (directSelectorId) return lessons.filter((lesson) => lesson.id === directSelectorId);
  const selectorTime = selector ? selector.time : undefined;
  if (selectorTime === undefined) return lessons;
  const date = resolveSemanticDateParts(selectorTime, container.clock.now());
  if (!date) return [];
  const exactStartAt = resolveSemanticTime(selectorTime, container.clock.now());
  if (exactStartAt) return lessons.filter((lesson) => lesson.startAt === exactStartAt);
  return lessons.filter((lesson) => sameShanghaiDate(lesson.startAt, date));
}

function durationFromSemanticTime(value: unknown): number | undefined {
  const semantic = record(value);
  const duration = semantic ? numeric(semantic, "duration_minutes", "durationMinutes") : undefined;
  return duration !== undefined && duration > 0 ? duration : undefined;
}

function resolveSemanticDate(value: unknown, now: Date): string | undefined {
  const parts = resolveSemanticDateParts(value, now);
  return parts ? `${parts.year.toString().padStart(4, "0")}-${parts.month.toString().padStart(2, "0")}-${parts.day.toString().padStart(2, "0")}` : undefined;
}

function resolveSemanticTime(value: unknown, now: Date): string | undefined {
  const date = resolveSemanticDateParts(value, now);
  const time = record(value);
  const clock = time ? record(time.time_semantic) : undefined;
  const hourValue = clock ? numeric(clock, "hour") : undefined;
  const minute = clock ? numeric(clock, "minute") ?? 0 : 0;
  if (!date || hourValue === undefined || !Number.isInteger(hourValue) || !Number.isInteger(minute) || minute < 0 || minute > 59) return undefined;
  const hour = normalizeShanghaiHour(hourValue, text(clock ?? {}, "period"));
  if (hour === undefined) return undefined;
  return new Date(Date.UTC(date.year, date.month - 1, date.day, hour - 8, minute)).toISOString();
}

function resolveSemanticDateParts(value: unknown, now: Date): { year: number; month: number; day: number } | undefined {
  const time = record(value);
  const semantic = time ? record(time.date_semantic) : undefined;
  if (!semantic) return undefined;
  const type = text(semantic, "type");
  const current = shanghaiDateParts(now);
  if (type === "absolute_date") {
    const month = numeric(semantic, "month");
    const day = numeric(semantic, "day");
    const year = numeric(semantic, "year") ?? current.year;
    if (month === undefined || day === undefined || !validDate(year, month, day)) return undefined;
    return { year, month, day };
  }
  if (type === "relative_day") {
    const offset = numeric(semantic, "offset_days");
    return offset === undefined || !Number.isInteger(offset) ? undefined : addDays(current, offset);
  }
  if (type === "weekday") {
    const weekday = numeric(semantic, "weekday");
    if (weekday === undefined || !Number.isInteger(weekday) || weekday < 1 || weekday > 7) return undefined;
    const modifier = text(semantic, "week_modifier");
    const today = weekdayFor(current);
    let offset = (weekday - today + 7) % 7;
    if (modifier === "next") offset += 7;
    if (modifier === "last") offset = -((today - weekday + 7) % 7 || 7);
    return addDays(current, offset);
  }
  return undefined;
}

function normalizeShanghaiHour(hour: number, period: string | undefined): number | undefined {
  if (hour < 0 || hour > 23) return undefined;
  if (period === "afternoon" || period === "evening") return hour < 12 ? hour + 12 : hour;
  if (period === "noon") return hour === 0 ? 12 : hour;
  return hour;
}

function shanghaiDateParts(date: Date): { year: number; month: number; day: number } {
  const values = new Intl.DateTimeFormat("en-CA", { timeZone: businessTimeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(date);
  const numberFor = (type: Intl.DateTimeFormatPartTypes) => Number(values.find((part) => part.type === type)?.value);
  return { year: numberFor("year"), month: numberFor("month"), day: numberFor("day") };
}

function validDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function addDays(date: { year: number; month: number; day: number }, days: number): { year: number; month: number; day: number } {
  const value = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: value.getUTCFullYear(), month: value.getUTCMonth() + 1, day: value.getUTCDate() };
}

function weekdayFor(date: { year: number; month: number; day: number }): number {
  return ((new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay() + 6) % 7) + 1;
}

function sameShanghaiDate(instant: string, expected: { year: number; month: number; day: number }): boolean {
  const actual = shanghaiDateParts(new Date(instant));
  return actual.year === expected.year && actual.month === expected.month && actual.day === expected.day;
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
    const currentDurationMinutes = Math.round((new Date(current.endAt).getTime() - new Date(current.startAt).getTime()) / 60_000);
    return outcomeFrom(container.course.updateLesson({ lessonId: id, expectedVersion: version, ...(startAt ? { startAt, endAt: new Date(new Date(startAt).getTime() + (minutes ?? currentDurationMinutes) * 60_000).toISOString() } : {}), ...(text(candidate.slots, "new_note", "notes") !== undefined ? { notes: text(candidate.slots, "new_note", "notes") ?? null } : {}), idempotencyKey }), "课程已更新。", "lesson");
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
