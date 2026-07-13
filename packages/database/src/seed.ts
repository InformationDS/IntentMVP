import type { NewExerciseLibraryEntry, NewLesson, NewStudent, NewTrainingRecord, Repositories } from "@intent-mvp/domain";

export function seedStudent(repositories: Repositories, student: NewStudent) {
  return repositories.students.create(student);
}

export function seedLesson(repositories: Repositories, lesson: NewLesson) {
  return repositories.lessons.create(lesson);
}

export function seedTrainingRecord(repositories: Repositories, record: NewTrainingRecord) {
  return repositories.trainingRecords.create(record);
}

export function seedExercise(repositories: Repositories, exercise: NewExerciseLibraryEntry) {
  return repositories.exerciseLibrary.create(exercise);
}
