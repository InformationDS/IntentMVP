import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile, appendFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const dataDir = process.env.INTENT_MVP_DATA_DIR || join(rootDir, "data");

export const dataPaths = {
  students: join(dataDir, "students.json"),
  lessons: join(dataDir, "lessons.json"),
  trainingRecords: join(dataDir, "training-records.json"),
  intentEvents: join(dataDir, "intent-events.jsonl")
};

export async function readJsonFile(filePath, fallback) {
  try {
    const raw = await readFile(filePath, "utf8");
    if (!raw.trim()) return cloneFallback(fallback);
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === "ENOENT") return cloneFallback(fallback);
    throw error;
  }
}

export async function writeJsonFileAtomic(filePath, data) {
  await mkdir(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`;
  await writeFile(tempPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await rename(tempPath, filePath);
}

export async function listStudents() {
  return readJsonFile(dataPaths.students, []);
}

export async function findStudentByName(name) {
  const query = normalizeName(name);
  if (!query) return [];

  const students = await listStudents();
  const exact = students.filter((student) => {
    const names = [student.name, ...(student.aliases || [])].map(normalizeName);
    return names.includes(query);
  });
  if (exact.length > 0) return exact;

  return students.filter((student) => {
    const names = [student.name, ...(student.aliases || [])].map(normalizeName);
    return names.some((candidate) => candidate.includes(query) || query.includes(candidate));
  });
}

export async function listLessons(filters = {}) {
  let lessons = await readJsonFile(dataPaths.lessons, []);
  if (filters.student_id) {
    lessons = lessons.filter((lesson) => lesson.student_id === filters.student_id);
  }
  if (filters.status && filters.status !== "all") {
    const statuses = Array.isArray(filters.status) ? filters.status : [filters.status];
    lessons = lessons.filter((lesson) => statuses.includes(lesson.status));
  }
  if (filters.start_at) {
    const start = Date.parse(filters.start_at);
    lessons = lessons.filter((lesson) => Date.parse(lesson.end_at || lesson.start_at) > start);
  }
  if (filters.end_at) {
    const end = Date.parse(filters.end_at);
    lessons = lessons.filter((lesson) => Date.parse(lesson.start_at) < end);
  }
  return lessons.sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
}

export async function findLessonsByStudentAndRange(student_id, start_at, end_at) {
  return listLessons({
    student_id,
    start_at,
    end_at,
    status: "scheduled"
  });
}

export async function createLesson(input) {
  const lessons = await readJsonFile(dataPaths.lessons, []);
  const now = input.created_at || new Date().toISOString();
  const lesson = {
    lesson_id: input.lesson_id || `les_${Date.now()}_${randomUUID().slice(0, 8)}`,
    student_id: input.student_id,
    student_name: input.student_name,
    start_at: input.start_at,
    end_at: input.end_at,
    status: input.status || "scheduled",
    topic: input.topic ?? null,
    note: input.note ?? null,
    created_at: input.created_at || now,
    updated_at: input.updated_at || now
  };
  lessons.push(lesson);
  await writeJsonFileAtomic(dataPaths.lessons, lessons);
  return lesson;
}

export async function listTrainingRecords(filters = {}) {
  let records = await readJsonFile(dataPaths.trainingRecords, []);
  if (filters.student_id) {
    records = records.filter((record) => record.student_id === filters.student_id);
  }
  if (filters.training_date) {
    records = records.filter((record) => record.training_date === filters.training_date);
  }
  return records.sort((a, b) => String(b.training_date).localeCompare(String(a.training_date)));
}

export async function createTrainingRecord(input) {
  const records = await readJsonFile(dataPaths.trainingRecords, []);
  const now = input.created_at || new Date().toISOString();
  const record = {
    record_id: input.record_id || `tr_${Date.now()}_${randomUUID().slice(0, 8)}`,
    student_id: input.student_id,
    student_name: input.student_name,
    training_date: input.training_date,
    body_parts: input.body_parts || [],
    exercises: input.exercises || [],
    summary: input.summary ?? null,
    created_at: input.created_at || now,
    updated_at: input.updated_at || now
  };
  records.push(record);
  await writeJsonFileAtomic(dataPaths.trainingRecords, records);
  return record;
}

export async function appendIntentEvent(event) {
  await mkdir(dirname(dataPaths.intentEvents), { recursive: true });
  await appendFile(dataPaths.intentEvents, `${JSON.stringify(event)}\n`, "utf8");
}

function normalizeName(value) {
  return String(value || "").trim().replace(/\s+/g, "").toLowerCase();
}

function cloneFallback(value) {
  return typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}
