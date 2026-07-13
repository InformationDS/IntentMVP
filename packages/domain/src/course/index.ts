import type { AuditLog, Lesson } from "../model.js";
import type { Repositories, UnitOfWork } from "../repositories.js";

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(prefix: string): string;
}

export interface CourseDependencies {
  repositories: Repositories;
  unitOfWork: UnitOfWork;
  clock: Clock;
  ids: IdGenerator;
}

export interface CommandError {
  code: string;
  message: string;
  retryable: boolean;
}

export type CommandResult<T> = { ok: true; value: T } | { ok: false; error: CommandError };

export interface ScheduleQuery {
  studentId?: string;
  startAt?: string;
  endAt?: string;
  queryType?: "previous_lesson" | "recent_lesson" | "next_lesson" | "all" | "range";
  statusFilter?: "scheduled" | "historical" | "cancelled" | "all";
}

export interface ScheduleQueryResult {
  lessons: Lesson[];
}

export interface ScheduleLessonCommand {
  studentId: string;
  startAt: string;
  endAt: string;
  notes?: string | null;
  idempotencyKey: string;
}

export interface UpdateLessonCommand {
  lessonId: string;
  expectedVersion: number;
  startAt?: string;
  endAt?: string;
  notes?: string | null;
  idempotencyKey: string;
}

export interface CancelLessonCommand {
  lessonId: string;
}

export interface ConfirmedCancelLessonCommand {
  lessonId: string;
  expectedVersion: number;
  confirmed: boolean;
  idempotencyKey: string;
}

export interface ActionPreview {
  lessonId: string;
  targetVersion: number;
  requiresConfirmation: true;
  before: Lesson;
  after: Pick<Lesson, "status">;
}

export interface CourseService {
  querySchedule(query: ScheduleQuery): ScheduleQueryResult;
  scheduleLesson(command: ScheduleLessonCommand): CommandResult<Lesson>;
  updateLesson(command: UpdateLessonCommand): CommandResult<Lesson>;
  previewCancelLesson(command: CancelLessonCommand): CommandResult<ActionPreview>;
  cancelLesson(command: ConfirmedCancelLessonCommand): CommandResult<Lesson>;
  listAuditLogs(filter?: { entityType?: string; entityId?: string }): AuditLog[];
}

function failure(code: string, message: string): CommandResult<never> {
  return { ok: false, error: { code, message, retryable: false } };
}

function lessonSnapshot(lesson: Lesson): Record<string, unknown> {
  return { ...lesson };
}

function overlaps(candidateStart: string, candidateEnd: string, lesson: Lesson): boolean {
  return lesson.status === "scheduled" && candidateStart < lesson.endAt && candidateEnd > lesson.startAt;
}

function isValidRange(startAt: string, endAt: string): boolean {
  return startAt < endAt;
}

function isRetry(repositories: Repositories, lessonId: string, idempotencyKey: string, action: string): boolean {
  return repositories.auditLogs.list({ entityType: "lesson", entityId: lessonId })
    .some((log) => log.action === action && log.idempotencyKey === idempotencyKey);
}

export function createCourseService(dependencies: CourseDependencies): CourseService {
  const timestamp = () => dependencies.clock.now().toISOString();

  const writeAudit = (repositories: Repositories, lesson: Lesson, action: string, before: Record<string, unknown> | null, idempotencyKey: string) => {
    repositories.auditLogs.create({
      id: dependencies.ids.next("audit"), entityType: "lesson", entityId: lesson.id, action,
      before, after: lessonSnapshot(lesson), idempotencyKey, createdAt: timestamp()
    });
  };

  const lessonMatchesQuery = (lesson: Lesson, query: ScheduleQuery): boolean => {
    const now = timestamp();
    const queryType = query.queryType ?? "range";
    if (query.studentId !== undefined && lesson.studentId !== query.studentId) return false;
    if (queryType === "previous_lesson" || queryType === "recent_lesson") return lesson.endAt <= now && lesson.status === "scheduled";
    if (queryType === "next_lesson") return lesson.startAt >= now && lesson.status === "scheduled";
    const status = query.statusFilter ?? (queryType === "all" ? "all" : "scheduled");
    if (status === "scheduled" && lesson.status !== "scheduled") return false;
    if (status === "cancelled" && lesson.status !== "cancelled") return false;
    if (status === "historical" && !(lesson.endAt <= now && lesson.status === "scheduled")) return false;
    return true;
  };

  return {
    querySchedule(query) {
      const queryType = query.queryType ?? "range";
      const source = query.startAt !== undefined && query.endAt !== undefined
        ? dependencies.repositories.lessons.listByRange(query.startAt, query.endAt)
        : query.studentId !== undefined
          ? dependencies.repositories.lessons.listByStudent(query.studentId)
          : dependencies.repositories.lessons.listByRange("0000-01-01T00:00:00.000Z", "9999-12-31T23:59:59.999Z");
      const lessons = source.filter((lesson) => lessonMatchesQuery(lesson, query));
      if (queryType === "previous_lesson" || queryType === "recent_lesson") return { lessons: lessons.sort((left, right) => right.endAt.localeCompare(left.endAt)).slice(0, 1) };
      if (queryType === "next_lesson") return { lessons: lessons.sort((left, right) => left.startAt.localeCompare(right.startAt)).slice(0, 1) };
      return { lessons };
    },

    scheduleLesson(command) {
      return dependencies.unitOfWork.transaction((repositories) => {
        const existing = repositories.lessons.findByIdempotencyKey(command.idempotencyKey);
        if (existing) return { ok: true, value: existing };
        if (!repositories.students.findById(command.studentId)) return failure("TARGET_NOT_FOUND", "未找到学员");
        if (!isValidRange(command.startAt, command.endAt)) return failure("VALIDATION_ERROR", "课程结束时间必须晚于开始时间");
        const conflict = repositories.lessons.listByRange(command.startAt, command.endAt)
          .some((lesson) => overlaps(command.startAt, command.endAt, lesson));
        if (conflict) return failure("LESSON_CONFLICT", "该时间已有课程安排");
        const now = timestamp();
        const lesson = repositories.lessons.create({
          id: dependencies.ids.next("lesson"), studentId: command.studentId, startAt: command.startAt, endAt: command.endAt,
          status: "scheduled", notes: command.notes ?? null, idempotencyKey: command.idempotencyKey, createdAt: now, updatedAt: now
        });
        writeAudit(repositories, lesson, "lesson_scheduled", null, command.idempotencyKey);
        return { ok: true, value: lesson };
      });
    },

    updateLesson(command) {
      return dependencies.unitOfWork.transaction((repositories) => {
        const current = repositories.lessons.findById(command.lessonId);
        if (!current) return failure("TARGET_NOT_FOUND", "未找到课程");
        if (isRetry(repositories, current.id, command.idempotencyKey, "lesson_updated")) return { ok: true, value: current };
        if (current.version !== command.expectedVersion) return failure("STALE_ACTION", "课程已变化，请重新确认");
        const startAt = command.startAt ?? current.startAt;
        const endAt = command.endAt ?? current.endAt;
        if (!isValidRange(startAt, endAt)) return failure("VALIDATION_ERROR", "课程结束时间必须晚于开始时间");
        const conflict = repositories.lessons.listByRange(startAt, endAt)
          .some((lesson) => lesson.id !== current.id && overlaps(startAt, endAt, lesson));
        if (conflict) return failure("LESSON_CONFLICT", "该时间已有课程安排");
        const updated: Lesson = { ...current, startAt, endAt, notes: command.notes === undefined ? current.notes : command.notes, version: current.version + 1, updatedAt: timestamp() };
        if (!repositories.lessons.replace(updated, current.version)) return failure("STALE_ACTION", "课程已变化，请重新确认");
        writeAudit(repositories, updated, "lesson_updated", lessonSnapshot(current), command.idempotencyKey);
        return { ok: true, value: updated };
      });
    },

    previewCancelLesson(command) {
      const lesson = dependencies.repositories.lessons.findById(command.lessonId);
      if (!lesson) return failure("TARGET_NOT_FOUND", "未找到课程");
      if (lesson.status === "cancelled") return failure("VALIDATION_ERROR", "课程已经取消");
      return { ok: true, value: { lessonId: lesson.id, targetVersion: lesson.version, requiresConfirmation: true, before: lesson, after: { status: "cancelled" } } };
    },

    cancelLesson(command) {
      return dependencies.unitOfWork.transaction((repositories) => {
        const current = repositories.lessons.findById(command.lessonId);
        if (!current) return failure("TARGET_NOT_FOUND", "未找到课程");
        if (!command.confirmed) return failure("CONFIRMATION_REQUIRED", "取消课程需要明确确认");
        if (isRetry(repositories, current.id, command.idempotencyKey, "lesson_cancelled")) return { ok: true, value: current };
        if (current.version !== command.expectedVersion) return failure("STALE_ACTION", "课程已变化，请重新确认");
        if (current.status === "cancelled") return failure("VALIDATION_ERROR", "课程已经取消");
        const cancelled: Lesson = { ...current, status: "cancelled", version: current.version + 1, updatedAt: timestamp() };
        if (!repositories.lessons.replace(cancelled, current.version)) return failure("STALE_ACTION", "课程已变化，请重新确认");
        writeAudit(repositories, cancelled, "lesson_cancelled", lessonSnapshot(current), command.idempotencyKey);
        return { ok: true, value: cancelled };
      });
    },

    listAuditLogs(filter) {
      return dependencies.repositories.auditLogs.list(filter);
    }
  };
}
