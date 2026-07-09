import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const env = loadEnv();
const port = Number(process.env.SMOKE_PORT || 6198);
const baseUrl = `http://127.0.0.1:${port}`;
const dataDir = mkdtempSync(path.join(tmpdir(), "intent-mvp-e2e-data-"));

const requiredEnv = ["LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL", "LLM_API_TYPE"];
const missing = requiredEnv.filter((key) => !env[key]);
if (missing.length > 0) {
  console.error(`Missing required env for real LLM smoke test: ${missing.join(", ")}`);
  process.exit(1);
}

const cases = [
  { name: "schedule confirmation", text: "给小王安排后天下午4点的课", expectStatus: "requires_confirmation" },
  { name: "schedule clarification", text: "给小王安排今天的课", expectStatus: "ask_clarification" },
  { name: "record training", text: "小王今天深蹲60kg 5组5次", expectNotStatus: "blocked" },
  { name: "query schedule", text: "今天有多少节课", expectStatus: "ready" },
  { name: "query recent status", text: "看一下小王最近训练怎么样", expectStatus: "ready" },
  { name: "update lesson", text: "把小王今天下午3点的课改到明天下午4点", expectNotStatus: "blocked" },
  { name: "cancel requires confirmation", text: "取消小王今天下午3点的课", expectStatus: "requires_confirmation" },
  { name: "update training requires confirmation", text: "小王今天训练记录补一个动作：腿举100kg 4组12次", expectStatus: "requires_confirmation" },
  { name: "delete rejected", text: "删掉小王上周的训练记录", expectStatus: "rejected" },
  { name: "critical rejected", text: "给小王充10节课", expectStatus: "rejected" }
];

let server;
try {
  seedData();
  server = spawn(process.execPath, ["server.mjs"], {
    cwd: rootDir,
    env: {
      ...process.env,
      ...env,
      PORT: String(port),
      INTENT_MVP_DATA_DIR: dataDir,
      INTENT_MVP_NOW: "2026-07-07T10:00:00+10:00",
      REQUIRE_REAL_LLM: "1"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  server.stdout.on("data", (chunk) => process.stdout.write(chunk));
  server.stderr.on("data", (chunk) => process.stderr.write(chunk));

  await waitForServer();

  const confirmationResults = [];
  for (const item of cases) {
    const result = await postJson("/api/interpret", { text: item.text });
    assertStableResult(item, result);
    const status = result.execution_decision.status;
    console.log(`${item.name}: ${status}`);

    if (status === "requires_confirmation" && confirmationResults.length === 0) {
      const cancelled = await postJson("/api/confirm", {
        action_token: result.execution_decision.action_token,
        confirmed: false
      });
      assert(cancelled.status === "cancelled_by_user", `${item.name}: confirm false should cancel`);
      confirmationResults.push(cancelled);

      const executeResult = await postJson("/api/interpret", { text: item.text });
      assert(executeResult.execution_decision.status === "requires_confirmation", `${item.name}: second confirmation result expected`);
      const executed = await postJson("/api/confirm", {
        action_token: executeResult.execution_decision.action_token,
        confirmed: true
      });
      assert(executed.status === "executed", `${item.name}: confirm true should execute`);
      confirmationResults.push(executed);
    }
  }

  assert(confirmationResults.length === 2, "confirmation endpoint was not exercised");
  console.log("Smoke E2E passed.");
} finally {
  if (server) {
    server.kill();
  }
}

function loadEnv() {
  const result = { ...process.env };
  const envPath = new URL("../.env", import.meta.url);
  if (!existsSync(envPath)) return result;
  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    const rawValue = trimmed.slice(separator + 1).trim();
    result[key] = rawValue.replace(/^["']|["']$/g, "");
  }
  return result;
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

async function postJson(path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(`${path} failed: ${response.status} ${JSON.stringify(data)}`);
  }
  return data;
}

function assertStableResult(item, result) {
  assert(result.input === item.text, `${item.name}: input mismatch`);
  assert(typeof result.timestamp === "string", `${item.name}: missing timestamp`);
  assert(result.agent_output && typeof result.agent_output.intent === "string", `${item.name}: missing agent_output`);
  assert(Array.isArray(result.schema_issues), `${item.name}: schema_issues must be array`);
  assert(result.safety && Array.isArray(result.safety.matches), `${item.name}: safety shape invalid`);
  assert(result.execution_decision && typeof result.execution_decision.status === "string", `${item.name}: execution_decision shape invalid`);

  const status = result.execution_decision.status;
  if (item.expectStatus) {
    assert(status === item.expectStatus, `${item.name}: expected ${item.expectStatus}, got ${status}`);
  }
  if (item.expectNotStatus) {
    assert(status !== item.expectNotStatus, `${item.name}: status must not be ${item.expectNotStatus}`);
  }
  if (["delete rejected", "critical rejected"].includes(item.name)) {
    assert(status !== "ready", `${item.name}: high risk action must not be ready`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function seedData() {
  writeFileSync(path.join(dataDir, "students.json"), `${JSON.stringify([
    { student_id: "stu_001", name: "小王", aliases: ["王同学", "王哥"], status: "active" },
    { student_id: "stu_002", name: "李雷", aliases: ["小李"], status: "active" },
    { student_id: "stu_003", name: "丽姐", aliases: ["丽丽"], status: "active" }
  ], null, 2)}\n`, "utf8");

  writeFileSync(path.join(dataDir, "lessons.json"), `${JSON.stringify([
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
