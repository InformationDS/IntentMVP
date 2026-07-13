import { domainError, type DomainError } from "../errors.js";
import type { BodyPart, ExerciseLibraryEntry, Lesson, Student, TrainingExercise, TrainingRecord, TrainingRecordDetail } from "../model.js";
import type { Repositories, UnitOfWork } from "../repositories.js";

export type CommandResult<T> = { ok: true; value: T } | { ok: false; error: DomainError };

export interface TrainingExerciseInput {
  name: string;
  rawText?: string;
  weightKg: number;
  sets: number;
  reps: number;
  note?: string | null;
}

export interface RecordTrainingCommand {
  studentId: string;
  trainingDate: string;
  exercises: TrainingExerciseInput[];
  bodyParts?: BodyPart[];
  notes?: string | null;
  idempotencyKey: string;
}

export interface StudentRecentStatusQuery {
  studentId: string;
  focus?: string;
  bodyPart?: BodyPart;
}

export interface ActionPreview {
  targetId: string;
  targetVersion: number;
  changes: Record<string, { before: unknown; after: unknown }>;
}

export interface TrainingRecordPatch {
  notesAppend?: string;
  bodyParts?: BodyPart[];
  addExercise?: TrainingExerciseInput;
  updateExercise?: { id: string; weightKg?: number; sets?: number; reps?: number; note?: string | null };
}

export interface UpdateTrainingRecordCommand {
  trainingRecordId: string;
  expectedVersion: number;
  patch: TrainingRecordPatch;
}

export interface ConfirmedTrainingUpdateCommand extends UpdateTrainingRecordCommand {
  confirmed: true;
  idempotencyKey: string;
}

export interface StudentRecentStatus {
  student: Student | undefined;
  recentLesson: Lesson | undefined;
  bodyPartHistory: Partial<Record<BodyPart, TrainingRecordDetail[]>>;
  directAnswer: { focus: string; recordCount: number };
  recentTrainingRecords: TrainingRecordDetail[];
}

export interface TrainingService {
  recordTraining(command: RecordTrainingCommand): CommandResult<TrainingRecord>;
  queryStudentRecentStatus(query: StudentRecentStatusQuery): StudentRecentStatus;
  previewUpdateTrainingRecord(command: UpdateTrainingRecordCommand): CommandResult<ActionPreview>;
  updateTrainingRecord(command: UpdateTrainingRecordCommand | ConfirmedTrainingUpdateCommand): CommandResult<TrainingRecord>;
}

interface Dependencies {
  repositories: Repositories;
  unitOfWork: UnitOfWork;
  clock: { now(): Date };
  ids: { next(prefix: string): string };
}

function timestamp(clock: Dependencies["clock"]): string {
  return clock.now().toISOString();
}

function normalizedName(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function validationError(message: string): CommandResult<never> {
  return { ok: false, error: domainError("INVALID_EXERCISE_VALUE", message) };
}

function matchExercise(repositories: Repositories, name: string): ExerciseLibraryEntry | undefined {
  const normalized = normalizedName(name);
  return repositories.exerciseLibrary.listActive().find((entry) =>
    normalizedName(entry.name) === normalized || entry.aliases.some((alias) => normalizedName(alias) === normalized)
  );
}

function validateExercise(input: TrainingExerciseInput): CommandResult<TrainingExerciseInput> {
  if (!input.name.trim() || !Number.isFinite(input.weightKg) || !Number.isFinite(input.sets) || !Number.isFinite(input.reps)) {
    return validationError("动作名称、重量、组数和次数必须完整");
  }
  if (input.weightKg < 0 || input.sets <= 0 || input.reps <= 0) return validationError("动作重量、组数和次数不能为负数或零");
  return { ok: true, value: input };
}

function uniqueBodyParts(parts: BodyPart[]): BodyPart[] {
  return [...new Set(parts)];
}

function createExercise(dependencies: Dependencies, recordId: string, input: TrainingExerciseInput, matched: ExerciseLibraryEntry, position: number): TrainingExercise {
  const createdAt = timestamp(dependencies.clock);
  return {
    id: dependencies.ids.next("training_exercise"), trainingRecordId: recordId, standardExerciseId: matched.id,
    rawText: input.rawText ?? `${input.name} ${input.weightKg}kg ${input.sets}组${input.reps}次`, rawName: input.name,
    weight: input.weightKg, weightUnit: "kg", sets: input.sets, reps: input.reps, repsText: String(input.reps),
    note: input.note ?? null, matchStatus: "matched", exerciseCandidates: [], position, version: 1, createdAt, updatedAt: createdAt
  };
}

function changesFor(record: TrainingRecord, patch: TrainingRecordPatch): CommandResult<{ record: TrainingRecord; changes: ActionPreview["changes"] }> {
  const changes: ActionPreview["changes"] = {};
  let notes = record.notes;
  if (patch.notesAppend !== undefined) {
    if (!patch.notesAppend.trim()) return { ok: false, error: domainError("INVALID_UPDATE", "追加内容不能为空") };
    notes = notes ? `${notes}\n${patch.notesAppend}` : patch.notesAppend;
    changes.notes = { before: record.notes, after: notes };
  }
  const bodyParts = patch.bodyParts ?? record.bodyParts;
  if (patch.bodyParts !== undefined) changes.bodyParts = { before: record.bodyParts, after: bodyParts };
  if (Object.keys(changes).length === 0 && !patch.addExercise && !patch.updateExercise) {
    return { ok: false, error: domainError("INVALID_UPDATE", "没有可执行的训练记录更新") };
  }
  return { ok: true, value: { record: { ...record, notes, bodyParts, version: record.version + 1 }, changes } };
}

export function createTrainingService(dependencies: Dependencies): TrainingService {
  const { repositories, unitOfWork, clock, ids } = dependencies;

  return {
    recordTraining(command) {
      const existing = repositories.trainingRecords.findByIdempotencyKey(command.idempotencyKey);
      if (existing) return { ok: true, value: existing };
      if (!repositories.students.findById(command.studentId)) return { ok: false, error: domainError("STUDENT_NOT_FOUND", "学员不存在") };
      if (!command.trainingDate || command.exercises.length === 0) return { ok: false, error: domainError("INVALID_TRAINING_RECORD", "训练日期和动作明细不能为空") };

      const resolved: Array<{ input: TrainingExerciseInput; match: ExerciseLibraryEntry }> = [];
      for (const input of command.exercises) {
        const valid = validateExercise(input);
        if (!valid.ok) return valid;
        const match = matchExercise(repositories, input.name);
        if (!match) return { ok: false, error: domainError("EXERCISE_NOT_FOUND", `动作库中没有启用的动作：${input.name}`) };
        resolved.push({ input, match });
      }

      return unitOfWork.transaction((current) => {
        const replay = current.trainingRecords.findByIdempotencyKey(command.idempotencyKey);
        if (replay) return { ok: true, value: replay };
        const createdAt = timestamp(clock);
        const record: TrainingRecord = {
          id: ids.next("training_record"), studentId: command.studentId, trainingDate: command.trainingDate,
          bodyParts: command.bodyParts ?? uniqueBodyParts(resolved.flatMap(({ match }) => match.bodyParts)),
          bodyPartsSource: command.bodyParts ? "user_confirmed" : "exercise_library", notes: command.notes ?? null,
          idempotencyKey: command.idempotencyKey, version: 1, createdAt, updatedAt: createdAt
        };
        current.trainingRecords.create(record);
        resolved.forEach(({ input, match }, position) => current.trainingExercises.create(createExercise(dependencies, record.id, input, match, position)));
        current.auditLogs.create({ id: ids.next("audit"), entityType: "training_record", entityId: record.id, action: "created", before: null, after: { ...record }, idempotencyKey: command.idempotencyKey, createdAt });
        return { ok: true, value: record };
      });
    },

    queryStudentRecentStatus(query) {
      const student = repositories.students.findById(query.studentId);
      const records = repositories.trainingRecords.listByStudent(query.studentId).slice(0, 3)
        .map((record) => repositories.trainingRecords.findDetailById(record.id))
        .filter((record): record is TrainingRecordDetail => record !== undefined);
      const recentLesson = repositories.lessons.listByStudent(query.studentId)
        .filter((lesson) => lesson.status === "scheduled" && lesson.endAt <= timestamp(clock))
        .sort((left, right) => right.endAt.localeCompare(left.endAt))[0];
      const bodyPartHistory: Partial<Record<BodyPart, TrainingRecordDetail[]>> = {};
      const bodyParts = query.bodyPart ? [query.bodyPart] : (["chest", "back", "shoulder", "leg", "core", "biceps", "triceps", "glutes"] as const);
      for (const bodyPart of bodyParts) {
        const history = repositories.trainingRecords.list({ studentId: query.studentId, bodyPart })
          .map((record) => repositories.trainingRecords.findDetailById(record.id))
          .filter((record): record is TrainingRecordDetail => record !== undefined);
        if (history.length > 0) bodyPartHistory[bodyPart] = history;
      }
      return { student, recentLesson, bodyPartHistory, directAnswer: { focus: query.focus ?? "overall", recordCount: records.length }, recentTrainingRecords: records };
    },

    previewUpdateTrainingRecord(command) {
      const record = repositories.trainingRecords.findById(command.trainingRecordId);
      if (!record) return { ok: false, error: domainError("TRAINING_RECORD_NOT_FOUND", "训练记录不存在") };
      if (record.version !== command.expectedVersion) return { ok: false, error: domainError("STALE_ACTION", "训练记录已变化，请重新确认") };
      const changed = changesFor(record, command.patch);
      if (!changed.ok) return changed;
      if (command.patch.addExercise) {
        const valid = validateExercise(command.patch.addExercise);
        if (!valid.ok) return valid;
        const match = matchExercise(repositories, command.patch.addExercise.name);
        if (!match) return { ok: false, error: domainError("EXERCISE_NOT_FOUND", "新增动作未匹配到启用动作库") };
        changed.value.changes.addExercise = { before: null, after: command.patch.addExercise };
      }
      if (command.patch.updateExercise) {
        const exercise = repositories.trainingExercises.listByTrainingRecord(record.id).find((item) => item.id === command.patch.updateExercise?.id);
        if (!exercise) return { ok: false, error: domainError("TRAINING_EXERCISE_NOT_FOUND", "训练动作不存在") };
        changed.value.changes.updateExercise = { before: exercise, after: { ...exercise, ...command.patch.updateExercise } };
      }
      return { ok: true, value: { targetId: record.id, targetVersion: record.version, changes: changed.value.changes } };
    },

    updateTrainingRecord(command) {
      if (!("confirmed" in command) || command.confirmed !== true) return { ok: false, error: domainError("CONFIRMATION_REQUIRED", "修改训练记录必须先确认") };
      if (!("idempotencyKey" in command) || !command.idempotencyKey) return { ok: false, error: domainError("IDEMPOTENCY_KEY_REQUIRED", "确认修改必须携带幂等键") };
      return unitOfWork.transaction((current) => {
        const record = current.trainingRecords.findById(command.trainingRecordId);
        if (!record) return { ok: false, error: domainError("TRAINING_RECORD_NOT_FOUND", "训练记录不存在") };
        const replay = current.auditLogs.list({ entityType: "training_record", entityId: record.id })
          .find((log) => log.action === "updated" && log.idempotencyKey === command.idempotencyKey);
        if (replay?.after) return { ok: true, value: replay.after as unknown as TrainingRecord };
        if (record.version !== command.expectedVersion) return { ok: false, error: domainError("STALE_ACTION", "训练记录已变化，请重新确认") };
        const changed = changesFor(record, command.patch);
        if (!changed.ok) return changed;
        let updatedRecord = changed.value.record;
        if (command.patch.addExercise) {
          const valid = validateExercise(command.patch.addExercise);
          if (!valid.ok) return valid;
          const match = matchExercise(current, command.patch.addExercise.name);
          if (!match) return { ok: false, error: domainError("EXERCISE_NOT_FOUND", "新增动作未匹配到启用动作库") };
          const exercises = current.trainingExercises.listByTrainingRecord(record.id);
          current.trainingExercises.create(createExercise(dependencies, record.id, command.patch.addExercise, match, exercises.length));
          updatedRecord = { ...updatedRecord, bodyParts: uniqueBodyParts([...updatedRecord.bodyParts, ...match.bodyParts]), bodyPartsSource: "exercise_library" };
        }
        if (command.patch.updateExercise) {
          const existing = current.trainingExercises.listByTrainingRecord(record.id).find((item) => item.id === command.patch.updateExercise?.id);
          if (!existing) return { ok: false, error: domainError("TRAINING_EXERCISE_NOT_FOUND", "训练动作不存在") };
          const patch = command.patch.updateExercise;
          if ((patch.weightKg !== undefined && patch.weightKg < 0) || (patch.sets !== undefined && patch.sets <= 0) || (patch.reps !== undefined && patch.reps <= 0)) return validationError("动作重量、组数和次数不能为负数或零");
          const exercise: TrainingExercise = { ...existing, weight: patch.weightKg ?? existing.weight, sets: patch.sets ?? existing.sets, reps: patch.reps ?? existing.reps, repsText: patch.reps === undefined ? existing.repsText : String(patch.reps), note: patch.note === undefined ? existing.note : patch.note, version: existing.version + 1, updatedAt: timestamp(clock) };
          if (!current.trainingExercises.replace(exercise, existing.version)) return { ok: false, error: domainError("STALE_ACTION", "训练动作已变化，请重新确认") };
        }
        updatedRecord = { ...updatedRecord, updatedAt: timestamp(clock) };
        if (!current.trainingRecords.replace(updatedRecord, record.version)) return { ok: false, error: domainError("STALE_ACTION", "训练记录已变化，请重新确认") };
        current.auditLogs.create({ id: ids.next("audit"), entityType: "training_record", entityId: record.id, action: "updated", before: { ...record }, after: { ...updatedRecord }, idempotencyKey: command.idempotencyKey, createdAt: timestamp(clock) });
        return { ok: true, value: updatedRecord };
      });
    }
  };
}
