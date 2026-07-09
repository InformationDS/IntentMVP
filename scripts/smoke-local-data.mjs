import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const port = Number(process.env.LOCAL_DATA_SMOKE_PORT || 6298);
const baseUrl = `http://127.0.0.1:${port}`;
const dataDir = mkdtempSync(path.join(tmpdir(), "intent-mvp-data-"));

seedData();

let server;
try {
  server = spawn(process.execPath, ["server.mjs"], {
    cwd: rootDir,
    env: {
      ...process.env,
      PORT: String(port),
      INTENT_MVP_DATA_DIR: dataDir,
      INTENT_MVP_NOW: "2026-07-07T10:00:00+10:00",
      INTENT_MVP_FORCE_MOCK: "1",
      LLM_API_KEY: "",
      OPENAI_API_KEY: "",
      REQUIRE_REAL_LLM: "0"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  server.stdout.on("data", (chunk) => process.stdout.write(chunk));
  server.stderr.on("data", (chunk) => process.stderr.write(chunk));

  await waitForServer();

  await assertQueryToday();
  await assertQueryStudentToday();
  await assertQueryStudentNextLesson();
  await assertCreateLessonAfterConfirmation();
  await assertConflictDoesNotWrite();
  await assertUnknownStudentDoesNotExecute();
  await assertCancelConfirmationDoesNotWrite();

  console.log("Local data smoke passed.");
} finally {
  if (server) server.kill();
}

async function assertQueryToday() {
  const result = await postJson("/api/interpret", { text: "今天有多少节课" });
  assert(result.execution_decision.status === "ready", "query today should be ready");
  assert(result.execution_decision.data_result.count === 2, "query today should return two lessons");
}

async function assertQueryStudentToday() {
  const result = await postJson("/api/interpret", { text: "小王今天有课吗" });
  assert(result.execution_decision.status === "ready", "query student today should be ready");
  assert(result.data_context.student_match.status === "unique", "student should match");
  assert(result.execution_decision.data_result.count === 1, "小王 today should have one lesson");
}

async function assertQueryStudentNextLesson() {
  const result = await postJson("/api/interpret", { text: "小王下次课是什么时候" });
  assert(result.execution_decision.status === "ready", "query next lesson should be ready");
  assert(result.execution_decision.data_result.lessons[0].lesson_id === "les_today_xw_1500", "next lesson should be today's 15:00 lesson");
}

async function assertCreateLessonAfterConfirmation() {
  const before = readLessons().length;
  const result = await postJson("/api/interpret", { text: "给小王安排明天下午4点的课" });
  assert(result.execution_decision.status === "requires_confirmation", "non-conflicting lesson should require confirmation");

  const confirmed = await postJson("/api/confirm", {
    action_token: result.execution_decision.action_token,
    confirmed: true
  });
  assert(confirmed.status === "executed", "confirm true should execute");
  assert(confirmed.result.persisted === true, "confirmed schedule should persist");
  assert(readLessons().length === before + 1, "lessons.json should gain one lesson");
}

async function assertConflictDoesNotWrite() {
  const before = readLessons().length;
  const result = await postJson("/api/interpret", { text: "给小王安排明天下午3点的课" });
  assert(result.execution_decision.status === "blocked", "conflicting lesson should be blocked");
  assert(result.execution_decision.data_result.conflicts.length === 1, "conflict should include existing lesson");
  assert(readLessons().length === before, "conflict should not write");
}

async function assertUnknownStudentDoesNotExecute() {
  const before = readLessons().length;
  const result = await postJson("/api/interpret", { text: "给小赵安排明天下午4点的课" });
  assert(result.execution_decision.status === "ask_clarification", "unknown student should ask clarification");
  assert(readLessons().length === before, "unknown student should not write");
}

async function assertCancelConfirmationDoesNotWrite() {
  const before = readLessons().length;
  const result = await postJson("/api/interpret", { text: "给小王安排后天下午4点的课" });
  assert(result.execution_decision.status === "requires_confirmation", "lesson should require confirmation before cancellation test");

  const cancelled = await postJson("/api/confirm", {
    action_token: result.execution_decision.action_token,
    confirmed: false
  });
  assert(cancelled.status === "cancelled_by_user", "confirm false should cancel");
  assert(readLessons().length === before, "cancelled confirmation should not write");
}

async function waitForServer() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/`);
      if (response.ok) return;
    } catch {
      await delay(300);
    }
  }
  throw new Error("Server did not start in time");
}

async function postJson(urlPath, body) {
  const response = await fetch(`${baseUrl}${urlPath}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(`${urlPath} failed: ${response.status} ${JSON.stringify(data)}`);
  }
  return data;
}

function readLessons() {
  return JSON.parse(readFileSync(path.join(dataDir, "lessons.json"), "utf8"));
}

function seedData() {
  writeFileSync(path.join(dataDir, "students.json"), `${JSON.stringify([
    { student_id: "stu_001", name: "小王", aliases: ["王同学", "王哥"], status: "active" },
    { student_id: "stu_002", name: "李雷", aliases: ["小李"], status: "active" }
  ], null, 2)}\n`, "utf8");

  writeFileSync(path.join(dataDir, "lessons.json"), `${JSON.stringify([
    {
      lesson_id: "les_tomorrow_xw_1500",
      student_id: "stu_001",
      student_name: "小王",
      start_at: "2026-07-08T15:00:00+10:00",
      end_at: "2026-07-08T16:00:00+10:00",
      status: "scheduled",
      topic: "臀腿训练",
      note: null,
      created_at: "2026-07-07T10:00:00+10:00",
      updated_at: "2026-07-07T10:00:00+10:00"
    },
    {
      lesson_id: "les_today_xw_1500",
      student_id: "stu_001",
      student_name: "小王",
      start_at: "2026-07-07T15:00:00+10:00",
      end_at: "2026-07-07T16:00:00+10:00",
      status: "scheduled",
      topic: "力量训练",
      note: null,
      created_at: "2026-07-07T10:00:00+10:00",
      updated_at: "2026-07-07T10:00:00+10:00"
    },
    {
      lesson_id: "les_today_ll_1800",
      student_id: "stu_002",
      student_name: "李雷",
      start_at: "2026-07-07T18:00:00+10:00",
      end_at: "2026-07-07T19:00:00+10:00",
      status: "scheduled",
      topic: "上肢训练",
      note: null,
      created_at: "2026-07-07T10:00:00+10:00",
      updated_at: "2026-07-07T10:00:00+10:00"
    }
  ], null, 2)}\n`, "utf8");

  writeFileSync(path.join(dataDir, "training-records.json"), "[]\n", "utf8");
  writeFileSync(path.join(dataDir, "intent-events.jsonl"), "", "utf8");
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
