import type { DatabaseSync } from "node:sqlite";
import type {
  AppSetting, AuditLog, Conversation, ConversationMessage, ExerciseLibraryEntry, IntentEvent,
  Lesson, LlmConfigMetadata, NewExerciseLibraryEntry, NewLesson, NewStudent, NewTrainingRecord,
  PendingAction, Repositories, Student, TrainingExercise, TrainingRecord, UnitOfWork
} from "@intent-mvp/domain";

type Row = Record<string, unknown>;
type SqlParameters = Array<null | number | bigint | string | NodeJS.ArrayBufferView>;

function rows(db: DatabaseSync, sql: string, ...parameters: SqlParameters): Row[] {
  return db.prepare(sql).all(...parameters) as Row[];
}

function row(db: DatabaseSync, sql: string, ...parameters: SqlParameters): Row | undefined {
  return db.prepare(sql).get(...parameters) as Row | undefined;
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string") return fallback;
  return JSON.parse(value) as T;
}

function stringify(value: unknown): string {
  return JSON.stringify(value);
}

function wasUpdated(result: { changes: number | bigint }): boolean {
  return result.changes !== 0 && result.changes !== 0n;
}

function toStudent(value: Row): Student {
  return {
    id: value.id as string, name: value.name as string, phone: value.phone as string | null,
    notes: value.notes as string | null, active: value.active === 1, version: value.version as number,
    createdAt: value.created_at as string, updatedAt: value.updated_at as string
  };
}

function toLesson(value: Row): Lesson {
  return {
    id: value.id as string, studentId: value.student_id as string, startAt: value.start_at as string,
    endAt: value.end_at as string, status: value.status as Lesson["status"], notes: value.notes as string | null,
    idempotencyKey: value.idempotency_key as string | null, version: value.version as number,
    createdAt: value.created_at as string, updatedAt: value.updated_at as string
  };
}

function toTrainingRecord(value: Row): TrainingRecord {
  return {
    id: value.id as string, studentId: value.student_id as string, trainingDate: value.training_date as string,
    bodyParts: parseJson(value.body_parts_json, []), bodyPartsSource: value.body_parts_source as TrainingRecord["bodyPartsSource"],
    notes: value.notes as string | null, idempotencyKey: value.idempotency_key as string | null,
    version: value.version as number, createdAt: value.created_at as string, updatedAt: value.updated_at as string
  };
}

function toExercise(value: Row): TrainingExercise {
  return {
    id: value.id as string, trainingRecordId: value.training_record_id as string,
    standardExerciseId: value.standard_exercise_id as string | null, rawText: value.raw_text as string,
    rawName: value.raw_name as string | null, weight: value.weight as number | null,
    weightUnit: value.weight_unit as string | null, sets: value.sets as number | null,
    reps: value.reps as number | null, repsText: value.reps_text as string | null,
    note: value.note as string | null, matchStatus: value.match_status as TrainingExercise["matchStatus"],
    exerciseCandidates: parseJson(value.exercise_candidates_json, []), position: value.position as number,
    version: value.version as number, createdAt: value.created_at as string, updatedAt: value.updated_at as string
  };
}

function toExerciseLibrary(value: Row): ExerciseLibraryEntry {
  return {
    id: value.id as string, name: value.name as string, aliases: parseJson(value.aliases_json, []),
    bodyParts: parseJson(value.body_parts_json, []), active: value.active === 1, version: value.version as number,
    createdAt: value.created_at as string, updatedAt: value.updated_at as string
  };
}

function toConversation(value: Row): Conversation {
  return {
    id: value.id as string, state: value.state as Conversation["state"], slots: parseJson(value.slots_json, {}),
    version: value.version as number, createdAt: value.created_at as string, updatedAt: value.updated_at as string
  };
}

function toPendingAction(value: Row): PendingAction {
  return {
    id: value.id as string, conversationId: value.conversation_id as string, intent: value.intent as PendingAction["intent"],
    targetType: value.target_type as string | null, targetId: value.target_id as string | null,
    targetVersion: value.target_version as number | null, preview: parseJson(value.preview_json, {}),
    expiresAt: value.expires_at as string, status: value.status as PendingAction["status"],
    idempotencyKey: value.idempotency_key as string | null, version: value.version as number,
    createdAt: value.created_at as string, updatedAt: value.updated_at as string
  };
}

function toIntentEvent(value: Row): IntentEvent {
  return {
    id: value.id as string, conversationId: value.conversation_id as string | null,
    eventType: value.event_type as string, intent: value.intent as IntentEvent["intent"],
    payload: parseJson(value.payload_json, {}), idempotencyKey: value.idempotency_key as string | null,
    createdAt: value.created_at as string
  };
}

function toAuditLog(value: Row): AuditLog {
  return {
    id: value.id as string, entityType: value.entity_type as string, entityId: value.entity_id as string,
    action: value.action as string, before: value.before_json === null ? null : parseJson(value.before_json, {}),
    after: value.after_json === null ? null : parseJson(value.after_json, {}),
    idempotencyKey: value.idempotency_key as string | null, createdAt: value.created_at as string
  };
}

export function createRepositories(db: DatabaseSync): Repositories {
  return {
    students: {
      findById: (id) => { const value = row(db, "SELECT * FROM students WHERE id = ?", id); return value ? toStudent(value) : undefined; },
      list: () => rows(db, "SELECT * FROM students ORDER BY name, id").map(toStudent),
      create: (input: NewStudent) => {
        const student: Student = { ...input, phone: input.phone ?? null, notes: input.notes ?? null, active: input.active ?? true, version: 1 };
        db.prepare("INSERT INTO students (id, name, phone, notes, active, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .run(student.id, student.name, student.phone, student.notes, student.active ? 1 : 0, student.version, student.createdAt, student.updatedAt);
        return student;
      },
      replace: (student, expectedVersion) => {
        const result = db.prepare("UPDATE students SET name = ?, phone = ?, notes = ?, active = ?, version = ?, updated_at = ? WHERE id = ? AND version = ?")
          .run(student.name, student.phone, student.notes, student.active ? 1 : 0, student.version, student.updatedAt, student.id, expectedVersion);
        return wasUpdated(result) ? student : undefined;
      }
    },
    lessons: {
      findById: (id) => { const value = row(db, "SELECT * FROM lessons WHERE id = ?", id); return value ? toLesson(value) : undefined; },
      findByIdempotencyKey: (key) => { const value = row(db, "SELECT * FROM lessons WHERE idempotency_key = ?", key); return value ? toLesson(value) : undefined; },
      listByStudent: (studentId) => rows(db, "SELECT * FROM lessons WHERE student_id = ? ORDER BY start_at", studentId).map(toLesson),
      listByRange: (startAt, endAt) => rows(db, "SELECT * FROM lessons WHERE start_at < ? AND end_at > ? ORDER BY start_at", endAt, startAt).map(toLesson),
      create: (input: NewLesson) => {
        const lesson: Lesson = { ...input, notes: input.notes ?? null, idempotencyKey: input.idempotencyKey ?? null, version: 1 };
        db.prepare("INSERT INTO lessons (id, student_id, start_at, end_at, status, notes, idempotency_key, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(lesson.id, lesson.studentId, lesson.startAt, lesson.endAt, lesson.status, lesson.notes, lesson.idempotencyKey, lesson.version, lesson.createdAt, lesson.updatedAt);
        return lesson;
      },
      replace: (lesson, expectedVersion) => {
        const result = db.prepare("UPDATE lessons SET student_id = ?, start_at = ?, end_at = ?, status = ?, notes = ?, version = ?, updated_at = ? WHERE id = ? AND version = ?")
          .run(lesson.studentId, lesson.startAt, lesson.endAt, lesson.status, lesson.notes, lesson.version, lesson.updatedAt, lesson.id, expectedVersion);
        return wasUpdated(result) ? lesson : undefined;
      }
    },
    trainingRecords: {
      findById: (id) => { const value = row(db, "SELECT * FROM training_records WHERE id = ?", id); return value ? toTrainingRecord(value) : undefined; },
      findByIdempotencyKey: (key) => { const value = row(db, "SELECT * FROM training_records WHERE idempotency_key = ?", key); return value ? toTrainingRecord(value) : undefined; },
      list: (filter = {}) => {
        const conditions: string[] = [];
        const parameters: SqlParameters = [];
        if (filter.studentId !== undefined) { conditions.push("student_id = ?"); parameters.push(filter.studentId); }
        if (filter.startDate !== undefined) { conditions.push("training_date >= ?"); parameters.push(filter.startDate); }
        if (filter.endDate !== undefined) { conditions.push("training_date <= ?"); parameters.push(filter.endDate); }
        if (filter.bodyPart !== undefined) {
          conditions.push("EXISTS (SELECT 1 FROM json_each(training_records.body_parts_json) AS body_part WHERE body_part.value = ?)");
          parameters.push(filter.bodyPart);
        }
        const where = conditions.length === 0 ? "" : ` WHERE ${conditions.join(" AND ")}`;
        return rows(db, `SELECT * FROM training_records${where} ORDER BY training_date DESC, id`, ...parameters).map(toTrainingRecord);
      },
      listByStudent: (studentId) => rows(db, "SELECT * FROM training_records WHERE student_id = ? ORDER BY training_date DESC", studentId).map(toTrainingRecord),
      findDetailById: (id) => {
        const record = row(db, "SELECT * FROM training_records WHERE id = ?", id);
        if (!record) return undefined;
        return { ...toTrainingRecord(record), exercises: rows(db, "SELECT * FROM training_exercises WHERE training_record_id = ? ORDER BY position", id).map(toExercise) };
      },
      create: (input: NewTrainingRecord) => {
        const record: TrainingRecord = { ...input, bodyPartsSource: input.bodyPartsSource ?? null, notes: input.notes ?? null, idempotencyKey: input.idempotencyKey ?? null, version: 1 };
        db.prepare("INSERT INTO training_records (id, student_id, training_date, body_parts_json, body_parts_source, notes, idempotency_key, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(record.id, record.studentId, record.trainingDate, stringify(record.bodyParts), record.bodyPartsSource, record.notes, record.idempotencyKey, record.version, record.createdAt, record.updatedAt);
        return record;
      },
      replace: (record, expectedVersion) => {
        const result = db.prepare("UPDATE training_records SET training_date = ?, body_parts_json = ?, body_parts_source = ?, notes = ?, version = ?, updated_at = ? WHERE id = ? AND version = ?")
          .run(record.trainingDate, stringify(record.bodyParts), record.bodyPartsSource, record.notes, record.version, record.updatedAt, record.id, expectedVersion);
        return wasUpdated(result) ? record : undefined;
      }
    },
    trainingExercises: {
      listByTrainingRecord: (trainingRecordId) => rows(db, "SELECT * FROM training_exercises WHERE training_record_id = ? ORDER BY position", trainingRecordId).map(toExercise),
      create: (exercise) => {
        db.prepare("INSERT INTO training_exercises (id, training_record_id, standard_exercise_id, raw_text, raw_name, weight, weight_unit, sets, reps, reps_text, note, match_status, exercise_candidates_json, position, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(exercise.id, exercise.trainingRecordId, exercise.standardExerciseId, exercise.rawText, exercise.rawName, exercise.weight, exercise.weightUnit, exercise.sets, exercise.reps, exercise.repsText, exercise.note, exercise.matchStatus, stringify(exercise.exerciseCandidates), exercise.position, exercise.version, exercise.createdAt, exercise.updatedAt);
        return exercise;
      },
      replace: (exercise, expectedVersion) => {
        const result = db.prepare("UPDATE training_exercises SET standard_exercise_id = ?, raw_text = ?, raw_name = ?, weight = ?, weight_unit = ?, sets = ?, reps = ?, reps_text = ?, note = ?, match_status = ?, exercise_candidates_json = ?, position = ?, version = ?, updated_at = ? WHERE id = ? AND version = ?")
          .run(exercise.standardExerciseId, exercise.rawText, exercise.rawName, exercise.weight, exercise.weightUnit, exercise.sets, exercise.reps, exercise.repsText, exercise.note, exercise.matchStatus, stringify(exercise.exerciseCandidates), exercise.position, exercise.version, exercise.updatedAt, exercise.id, expectedVersion);
        return wasUpdated(result) ? exercise : undefined;
      }
    },
    exerciseLibrary: {
      findById: (id) => { const value = row(db, "SELECT * FROM exercise_library WHERE id = ?", id); return value ? toExerciseLibrary(value) : undefined; },
      listActive: () => rows(db, "SELECT * FROM exercise_library WHERE active = 1 ORDER BY name").map(toExerciseLibrary),
      create: (input: NewExerciseLibraryEntry) => {
        const entry: ExerciseLibraryEntry = { ...input, aliases: input.aliases ?? [], active: input.active ?? true, version: 1 };
        db.prepare("INSERT INTO exercise_library (id, name, aliases_json, body_parts_json, active, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .run(entry.id, entry.name, stringify(entry.aliases), stringify(entry.bodyParts), entry.active ? 1 : 0, entry.version, entry.createdAt, entry.updatedAt);
        return entry;
      },
      replace: (entry, expectedVersion) => {
        const result = db.prepare("UPDATE exercise_library SET name = ?, aliases_json = ?, body_parts_json = ?, active = ?, version = ?, updated_at = ? WHERE id = ? AND version = ?")
          .run(entry.name, stringify(entry.aliases), stringify(entry.bodyParts), entry.active ? 1 : 0, entry.version, entry.updatedAt, entry.id, expectedVersion);
        return wasUpdated(result) ? entry : undefined;
      }
    },
    appSettings: {
      get: (key) => { const value = row(db, "SELECT * FROM app_settings WHERE key = ?", key); return value ? { key: value.key as string, value: parseJson(value.value_json, null), version: value.version as number, updatedAt: value.updated_at as string } : undefined; },
      set: (setting) => {
        db.prepare("INSERT INTO app_settings (key, value_json, version, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, version = excluded.version, updated_at = excluded.updated_at")
          .run(setting.key, stringify(setting.value), setting.version, setting.updatedAt);
        return setting;
      }
    },
    llmConfigMetadata: {
      get: () => { const value = row(db, "SELECT * FROM llm_config_metadata WHERE id = 1"); return value ? { baseUrl: value.base_url as string | null, model: value.model as string | null, configured: value.configured === 1, version: value.version as number, updatedAt: value.updated_at as string } : undefined; },
      set: (metadata) => {
        db.prepare("INSERT INTO llm_config_metadata (id, base_url, model, configured, version, updated_at) VALUES (1, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET base_url = excluded.base_url, model = excluded.model, configured = excluded.configured, version = excluded.version, updated_at = excluded.updated_at")
          .run(metadata.baseUrl, metadata.model, metadata.configured ? 1 : 0, metadata.version, metadata.updatedAt);
        return metadata;
      }
    },
    conversations: {
      findById: (id) => { const value = row(db, "SELECT * FROM conversations WHERE id = ?", id); return value ? toConversation(value) : undefined; },
      create: (conversation) => {
        db.prepare("INSERT INTO conversations (id, state, slots_json, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
          .run(conversation.id, conversation.state, stringify(conversation.slots), conversation.version, conversation.createdAt, conversation.updatedAt);
        return conversation;
      },
      replace: (conversation, expectedVersion) => {
        const result = db.prepare("UPDATE conversations SET state = ?, slots_json = ?, version = ?, updated_at = ? WHERE id = ? AND version = ?")
          .run(conversation.state, stringify(conversation.slots), conversation.version, conversation.updatedAt, conversation.id, expectedVersion);
        return wasUpdated(result) ? conversation : undefined;
      }
    },
    conversationMessages: {
      listByConversation: (conversationId) => rows(db, "SELECT * FROM conversation_messages WHERE conversation_id = ? ORDER BY created_at, id", conversationId).map((value) => ({ id: value.id as string, conversationId: value.conversation_id as string, role: value.role as ConversationMessage["role"], content: value.content as string, createdAt: value.created_at as string })),
      create: (message) => {
        db.prepare("INSERT INTO conversation_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)")
          .run(message.id, message.conversationId, message.role, message.content, message.createdAt);
        return message;
      }
    },
    pendingActions: {
      findById: (id) => { const value = row(db, "SELECT * FROM pending_actions WHERE id = ?", id); return value ? toPendingAction(value) : undefined; },
      findByIdempotencyKey: (key) => { const value = row(db, "SELECT * FROM pending_actions WHERE idempotency_key = ?", key); return value ? toPendingAction(value) : undefined; },
      listExpired: (before) => rows(db, "SELECT * FROM pending_actions WHERE status = 'pending' AND expires_at <= ? ORDER BY expires_at", before).map(toPendingAction),
      create: (action) => {
        db.prepare("INSERT INTO pending_actions (id, conversation_id, intent, target_type, target_id, target_version, preview_json, expires_at, status, idempotency_key, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(action.id, action.conversationId, action.intent, action.targetType, action.targetId, action.targetVersion, stringify(action.preview), action.expiresAt, action.status, action.idempotencyKey, action.version, action.createdAt, action.updatedAt);
        return action;
      },
      replace: (action, expectedVersion) => {
        const result = db.prepare("UPDATE pending_actions SET target_type = ?, target_id = ?, target_version = ?, preview_json = ?, expires_at = ?, status = ?, version = ?, updated_at = ? WHERE id = ? AND version = ?")
          .run(action.targetType, action.targetId, action.targetVersion, stringify(action.preview), action.expiresAt, action.status, action.version, action.updatedAt, action.id, expectedVersion);
        return wasUpdated(result) ? action : undefined;
      }
    },
    intentEvents: {
      findById: (id) => { const value = row(db, "SELECT * FROM intent_events WHERE id = ?", id); return value ? toIntentEvent(value) : undefined; },
      list: (filter = {}) => {
        const conditions: string[] = [];
        const parameters: SqlParameters = [];
        if (filter.conversationId !== undefined) { conditions.push("conversation_id = ?"); parameters.push(filter.conversationId); }
        if (filter.eventType !== undefined) { conditions.push("event_type = ?"); parameters.push(filter.eventType); }
        if (filter.intent !== undefined) { conditions.push("intent = ?"); parameters.push(filter.intent); }
        if (filter.from !== undefined) { conditions.push("created_at >= ?"); parameters.push(filter.from); }
        if (filter.to !== undefined) { conditions.push("created_at <= ?"); parameters.push(filter.to); }
        const where = conditions.length === 0 ? "" : ` WHERE ${conditions.join(" AND ")}`;
        return rows(db, `SELECT * FROM intent_events${where} ORDER BY created_at DESC, id`, ...parameters).map(toIntentEvent);
      },
      create: (event) => {
        db.prepare("INSERT OR IGNORE INTO intent_events (id, conversation_id, event_type, intent, payload_json, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .run(event.id, event.conversationId, event.eventType, event.intent, stringify(event.payload), event.idempotencyKey, event.createdAt);
        return event;
      }
    },
    auditLogs: {
      findById: (id) => { const value = row(db, "SELECT * FROM audit_logs WHERE id = ?", id); return value ? toAuditLog(value) : undefined; },
      list: (filter = {}) => {
        const conditions: string[] = [];
        const parameters: SqlParameters = [];
        if (filter.entityType !== undefined) { conditions.push("entity_type = ?"); parameters.push(filter.entityType); }
        if (filter.entityId !== undefined) { conditions.push("entity_id = ?"); parameters.push(filter.entityId); }
        if (filter.from !== undefined) { conditions.push("created_at >= ?"); parameters.push(filter.from); }
        if (filter.to !== undefined) { conditions.push("created_at <= ?"); parameters.push(filter.to); }
        const where = conditions.length === 0 ? "" : ` WHERE ${conditions.join(" AND ")}`;
        return rows(db, `SELECT * FROM audit_logs${where} ORDER BY created_at DESC, id`, ...parameters).map(toAuditLog);
      },
      create: (log) => {
        db.prepare("INSERT INTO audit_logs (id, entity_type, entity_id, action, before_json, after_json, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .run(log.id, log.entityType, log.entityId, log.action, log.before === null ? null : stringify(log.before), log.after === null ? null : stringify(log.after), log.idempotencyKey, log.createdAt);
        return log;
      }
    }
  };
}

export function createUnitOfWork(db: DatabaseSync): UnitOfWork {
  const repositories = createRepositories(db);
  let active = false;
  return {
    transaction<T>(work: (current: Repositories) => T): T {
      if (active) return work(repositories);
      active = true;
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = work(repositories);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      } finally {
        active = false;
      }
    }
  };
}
