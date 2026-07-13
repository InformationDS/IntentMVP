import { describe, expect, it } from "vitest";
import { createDomainHarness } from "./support.js";
import { createTrainingService } from "../src/training/index.js";

function seedStudent(harness: ReturnType<typeof createDomainHarness>) {
  harness.seedStudent({ id: "stu_1", name: "小王" });
}

function seedActiveExercise(harness: ReturnType<typeof createDomainHarness>) {
  harness.seedExercise({ id: "exercise_squat", name: "深蹲", aliases: ["杠铃深蹲"], bodyParts: ["leg", "glutes"] });
}

function recordCommand(overrides: Record<string, unknown> = {}) {
  return {
    studentId: "stu_1",
    trainingDate: "2026-07-13",
    exercises: [{ name: "深蹲", weightKg: 60, sets: 5, reps: 5 }],
    idempotencyKey: "training-create-1",
    ...overrides
  };
}

describe("training service", () => {
  it("requires every exercise to match an active library entry", () => {
    const harness = createDomainHarness("training-library");
    try {
      seedStudent(harness);
      expect(harness.training.recordTraining(recordCommand({ exercises: [{ name: "不存在动作", weightKg: 10, sets: 3, reps: 10 }] })))
        .toMatchObject({ ok: false, error: { code: "EXERCISE_NOT_FOUND" } });
    } finally { harness.close(); }
  });

  it("matches an exercise alias and derives body parts from the library", () => {
    const harness = createDomainHarness("training-alias");
    try {
      seedStudent(harness);
      seedActiveExercise(harness);
      expect(harness.training.recordTraining(recordCommand({ exercises: [{ name: "杠铃深蹲", weightKg: 60, sets: 5, reps: 5 }] })))
        .toMatchObject({ ok: true, value: { bodyParts: ["leg", "glutes"], bodyPartsSource: "exercise_library" } });
    } finally { harness.close(); }
  });

  it("rejects inactive actions and negative exercise values", () => {
    const harness = createDomainHarness("training-validation");
    try {
      seedStudent(harness);
      harness.seedExercise({ id: "inactive", name: "卧推", bodyParts: ["chest"], active: false });
      expect(harness.training.recordTraining(recordCommand({ exercises: [{ name: "卧推", weightKg: 40, sets: 3, reps: 10 }] })))
        .toMatchObject({ ok: false, error: { code: "EXERCISE_NOT_FOUND" } });
      seedActiveExercise(harness);
      expect(harness.training.recordTraining(recordCommand({ exercises: [{ name: "深蹲", weightKg: -1, sets: 3, reps: 10 }] })))
        .toMatchObject({ ok: false, error: { code: "INVALID_EXERCISE_VALUE" } });
    } finally { harness.close(); }
  });

  it("returns the three most recent records independently of the direct answer query", () => {
    const harness = createDomainHarness("training-recent");
    try {
      seedStudent(harness);
      seedActiveExercise(harness);
      for (const date of ["2026-07-10", "2026-07-11", "2026-07-12", "2026-07-13"]) {
        expect(harness.training.recordTraining(recordCommand({ trainingDate: date, idempotencyKey: `key-${date}` }))).toMatchObject({ ok: true });
      }
      harness.seedLesson({ id: "lesson_recent", studentId: "stu_1", startAt: "2026-07-12T08:00:00.000Z", endAt: "2026-07-12T09:00:00.000Z" });
      expect(harness.training.queryStudentRecentStatus({ studentId: "stu_1", focus: "body_part", bodyPart: "leg" }))
        .toMatchObject({ student: { id: "stu_1", name: "小王" }, recentLesson: { id: "lesson_recent" }, bodyPartHistory: { leg: [
          { trainingDate: "2026-07-13" }, { trainingDate: "2026-07-12" }, { trainingDate: "2026-07-11" }, { trainingDate: "2026-07-10" }
        ] }, recentTrainingRecords: [
          { trainingDate: "2026-07-13" }, { trainingDate: "2026-07-12" }, { trainingDate: "2026-07-11" }
        ] });
    } finally { harness.close(); }
  });

  it("makes update previews explicit and requires confirmation before it writes", () => {
    const harness = createDomainHarness("training-confirmation");
    try {
      seedStudent(harness); seedActiveExercise(harness);
      const created = harness.training.recordTraining(recordCommand());
      if (!created.ok) throw new Error("setup failed");
      const command = { trainingRecordId: created.value.id, expectedVersion: created.value.version, patch: { notesAppend: "膝盖状态不错" } };
      expect(harness.training.previewUpdateTrainingRecord(command)).toMatchObject({
        ok: true, value: { targetId: created.value.id, targetVersion: 1, changes: { notes: { before: null, after: "膝盖状态不错" } } }
      });
      expect(harness.training.updateTrainingRecord(command)).toMatchObject({ ok: false, error: { code: "CONFIRMATION_REQUIRED" } });
      expect(harness.training.updateTrainingRecord({ ...command, confirmed: true })).toMatchObject({ ok: false, error: { code: "IDEMPOTENCY_KEY_REQUIRED" } });
    } finally { harness.close(); }
  });

  it("rejects a stale confirmed update without replacing the record", () => {
    const harness = createDomainHarness("training-stale");
    try {
      seedStudent(harness); seedActiveExercise(harness);
      const created = harness.training.recordTraining(recordCommand());
      if (!created.ok) throw new Error("setup failed");
      const command = { trainingRecordId: created.value.id, expectedVersion: 0, patch: { notesAppend: "新备注" }, confirmed: true as const, idempotencyKey: "training-stale-1" };
      expect(harness.training.updateTrainingRecord(command)).toMatchObject({ ok: false, error: { code: "STALE_ACTION" } });
      expect(harness.findTrainingDetail(created.value.id)).toMatchObject({ notes: null, version: 1 });
    } finally { harness.close(); }
  });

  it("replays a confirmed update with its required idempotency key and writes one audit diff", () => {
    const harness = createDomainHarness("training-update-idempotency");
    try {
      seedStudent(harness); seedActiveExercise(harness);
      const first = harness.training.recordTraining(recordCommand());
      if (!first.ok) throw new Error("setup failed");
      const update = { trainingRecordId: first.value.id, expectedVersion: 1, confirmed: true as const, idempotencyKey: "training-update-1", patch: { notesAppend: "稳定" } };
      const changed = harness.training.updateTrainingRecord(update);
      expect(harness.training.updateTrainingRecord(update)).toEqual(changed);
      expect(changed).toMatchObject({ ok: true, value: { version: 2, notes: "稳定" } });
      expect(harness.listAuditLogs()).toEqual([
        expect.objectContaining({ action: "created", after: expect.objectContaining({ version: 1 }) }),
        expect.objectContaining({ action: "updated", before: expect.objectContaining({ notes: null }), after: expect.objectContaining({ notes: "稳定", version: 2 }) })
      ]);
    } finally { harness.close(); }
  });

  it("rolls back a multi-exercise record when any exercise fails validation", () => {
    const harness = createDomainHarness("training-rollback");
    try {
      seedStudent(harness); seedActiveExercise(harness);
      expect(harness.training.recordTraining(recordCommand({ exercises: [
        { name: "深蹲", weightKg: 60, sets: 5, reps: 5 },
        { name: "不存在动作", weightKg: 10, sets: 3, reps: 10 }
      ] }))).toMatchObject({ ok: false, error: { code: "EXERCISE_NOT_FOUND" } });
      expect(harness.training.queryStudentRecentStatus({ studentId: "stu_1" }).recentTrainingRecords).toEqual([]);
      expect(harness.listAuditLogs()).toEqual([]);
    } finally { harness.close(); }
  });
});
