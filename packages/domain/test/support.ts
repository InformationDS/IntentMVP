import { createRepositories, createUnitOfWork, migrate, openDatabase } from "../../database/src/index.js";
import { FakeClock, FakeIds } from "../../test-kit/src/index.js";
import { createCourseService } from "../src/course/index.js";
import { createTrainingService } from "../src/training/index.js";

const now = "2026-07-13T00:00:00.000Z";

export function createDomainHarness(_testName: string) {
  const db = openDatabase(":memory:");
  migrate(db);
  const repositories = createRepositories(db);
  const unitOfWork = createUnitOfWork(db);
  const clock = new FakeClock(new Date(now));
  const ids = new FakeIds();
  const dependencies = { repositories, unitOfWork, clock, ids };

  return {
    get course() { return createCourseService(dependencies); },
    get training() { return createTrainingService(dependencies); },
    seedStudent: (input: { id: string; name: string; phone?: string | null; notes?: string | null }) => repositories.students.create({
      id: input.id, name: input.name, phone: input.phone, notes: input.notes, active: true, createdAt: now, updatedAt: now
    }),
    seedLesson: (input: { id: string; studentId: string; startAt: string; endAt: string; status?: "scheduled" | "cancelled" }) => repositories.lessons.create({
      id: input.id, studentId: input.studentId, startAt: input.startAt, endAt: input.endAt, status: input.status ?? "scheduled", createdAt: now, updatedAt: now
    }),
    seedExercise: (input: { id: string; name: string; aliases?: string[]; bodyParts: Array<"chest" | "back" | "shoulder" | "leg" | "core" | "biceps" | "triceps" | "glutes">; active?: boolean }) => repositories.exerciseLibrary.create({
      id: input.id, name: input.name, aliases: input.aliases ?? [], bodyParts: input.bodyParts, active: input.active ?? true, createdAt: now, updatedAt: now
    }),
    listAuditLogs: () => repositories.auditLogs.list(),
    findTrainingDetail: (id: string) => repositories.trainingRecords.findDetailById(id),
    close: () => db.close()
  };
}
