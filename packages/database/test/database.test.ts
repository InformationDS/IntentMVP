import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../src/database.js";
import { migrate } from "../src/migrate.js";
import { createRepositories, createUnitOfWork } from "../src/repositories.js";
import { seedStudent } from "../src/seed.js";

describe("database migrations", () => {
  it("creates every required table and enables foreign keys", () => {
    const db = openDatabase(":memory:");
    migrate(db);
    const tables = (db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
    ).all() as Array<{ name: string }>).map((row) => row.name);

    const foreignKeys = db.prepare("PRAGMA foreign_keys").get() as {
      foreign_keys: number;
    };
    expect(foreignKeys.foreign_keys).toBe(1);
    expect(tables).toEqual(expect.arrayContaining([
      "students", "lessons", "training_records", "training_exercises",
      "exercise_library", "app_settings", "llm_config_metadata",
      "conversations", "conversation_messages", "pending_actions",
      "intent_events", "audit_logs", "schema_migrations"
    ]));
    db.close();
  });

  it("uses repositories, seeds, and transactions without leaking a rollback", () => {
    const db = openDatabase(":memory:");
    migrate(db);
    const repositories = createRepositories(db);
    const unitOfWork = createUnitOfWork(db);

    const student = seedStudent(repositories, {
      id: "student_1",
      name: "小王",
      createdAt: "2026-07-13T00:00:00.000Z",
      updatedAt: "2026-07-13T00:00:00.000Z"
    });
    expect(repositories.students.findById(student.id)).toEqual(student);

    expect(() => unitOfWork.transaction((tx) => {
      tx.students.create({
        id: "student_rolled_back",
        name: "小李",
        createdAt: "2026-07-13T00:00:00.000Z",
        updatedAt: "2026-07-13T00:00:00.000Z"
      });
      throw new Error("rollback");
    })).toThrow("rollback");
    expect(repositories.students.findById("student_rolled_back")).toBeUndefined();
    db.close();
  });

  it("is idempotent and enforces foreign keys, idempotency, and WAL", () => {
    const db = openDatabase(":memory:");
    migrate(db);
    migrate(db);
    expect(db.prepare("SELECT COUNT(*) AS count FROM schema_migrations").get())
      .toEqual({ count: 1 });
    expect(() => db.prepare(
      "INSERT INTO lessons (id, student_id, start_at, end_at, status, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).run("lesson_orphan", "student_missing", "2026-07-14T00:00:00.000Z", "2026-07-14T01:00:00.000Z", "scheduled", 1, "2026-07-13T00:00:00.000Z", "2026-07-13T00:00:00.000Z")).toThrow();
    db.prepare("INSERT INTO intent_events (id, event_type, payload_json, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?)")
      .run("event_1", "completed", "{}", "event-idempotency", "2026-07-13T00:00:00.000Z");
    expect(() => db.prepare("INSERT INTO intent_events (id, event_type, payload_json, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?)")
      .run("event_2", "completed", "{}", "event-idempotency", "2026-07-13T00:00:00.000Z")).toThrow();
    db.close();

    const fileDb = openDatabase(join(tmpdir(), `intent-mvp-database-wal-${randomUUID()}.sqlite`));
    expect(fileDb.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    fileDb.close();
  });

  it("provides filtered training and activity detail while rejecting stale replacements", () => {
    const db = openDatabase(":memory:");
    migrate(db);
    const repositories = createRepositories(db);
    const timestamp = "2026-07-13T00:00:00.000Z";
    seedStudent(repositories, { id: "student_training", name: "小赵", createdAt: timestamp, updatedAt: timestamp });
    const record = repositories.trainingRecords.create({
      id: "record_1", studentId: "student_training", trainingDate: "2026-07-12", bodyParts: ["back"], createdAt: timestamp, updatedAt: timestamp
    });
    repositories.trainingExercises.create({
      id: "exercise_1", trainingRecordId: record.id, standardExerciseId: null, rawText: "划船 3x10", rawName: "划船",
      weight: null, weightUnit: null, sets: 3, reps: 10, repsText: null, note: null, matchStatus: "unmatched",
      exerciseCandidates: [], position: 0, version: 1, createdAt: timestamp, updatedAt: timestamp
    });
    db.prepare("INSERT INTO training_records (id, student_id, training_date, body_parts_json, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run("record_non_exact_body_part", record.studentId, "2026-07-11", "[\"upper_back\"]", 1, timestamp, timestamp);
    const event = repositories.intentEvents.create({
      id: "event_training", conversationId: null, eventType: "completed", intent: "record_training", payload: { recordId: record.id }, idempotencyKey: "event-training", createdAt: timestamp
    });

    expect(repositories.trainingRecords.list({ studentId: record.studentId, startDate: "2026-07-01", endDate: "2026-07-31" }))
      .toEqual([record, expect.objectContaining({ id: "record_non_exact_body_part" })]);
    expect(repositories.trainingRecords.list({ studentId: record.studentId, bodyPart: "back" }))
      .toEqual([record]);
    expect(repositories.trainingRecords.findDetailById(record.id)).toEqual({
      ...record,
      exercises: [expect.objectContaining({ id: "exercise_1" })]
    });
    expect(repositories.intentEvents.list({ intent: "record_training", eventType: "completed" })).toEqual([event]);
    expect(repositories.intentEvents.findById(event.id)).toEqual(event);
    expect(repositories.trainingRecords.replace({ ...record, notes: "已更新", version: 2, updatedAt: "2026-07-13T01:00:00.000Z" }, 0)).toBeUndefined();
    expect(repositories.trainingRecords.findById(record.id)).toEqual(record);
    db.close();
  });
});
