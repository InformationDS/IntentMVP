import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeLlmClient } from "../../packages/llm/src/fake-llm.js";
import { openDatabase, migrate } from "../../packages/database/src/index.js";
import { createContainer } from "../../apps/api/src/container.js";
import { buildApp } from "../../apps/api/src/app.js";

async function main() {
const dataDir = mkdtempSync(join(tmpdir(), "intent-mvp-playwright-"));
mkdirSync(join(dataDir, "secrets"), { recursive: true });
const fake = new FakeLlmClient();
fake.complete = async (request) => {
  fake.requests.push(request);
  const message = request.user.split("user_message: ").at(-1) ?? "";
  const base = { confidence: 0.99, reason: "test fake", missing_fields: [], needs_clarification: false, clarification_question: null, needs_confirmation: false, confirmation_question: null, risk_level: "low" as const };
  if (message.includes("取消")) return { content: JSON.stringify({ ...base, intent: "cancel_lesson", slots: { student_name: "小王" }, next_action: "resolve_target_lesson", risk_level: "high" }) };
  if (message.includes("修改训练") || message.includes("追加")) return { content: JSON.stringify({ ...base, intent: "update_training_record", slots: { student_name: "小王", summary_append: "状态良好" }, next_action: "resolve_target_training_record", risk_level: "high" }) };
  if (message.includes("记录训练")) return { content: JSON.stringify({ ...base, intent: "record_training", slots: { student_name: "小王", exercises: [{ name: "深蹲", weightKg: 65, sets: 5, reps: 5 }] }, next_action: "record_training" }) };
  if (message.includes("删除") || message.includes("充")) return { content: JSON.stringify({ ...base, intent: message.includes("删除") ? "delete_record" : "critical_management_action", slots: {}, next_action: "reject", risk_level: "critical" }) };
  if (message.includes("明天给小王排课")) return { content: JSON.stringify({ ...base, intent: "schedule_lesson", slots: { student_name: "小王" }, missing_fields: ["start_at"], needs_clarification: true, clarification_question: "这节课几点开始？", next_action: "ask_clarification" }) };
  return { content: JSON.stringify({ ...base, intent: "schedule_lesson", slots: { student_name: "小王", start_at: "2026-07-15T05:00:00.000Z", duration_minutes: 60 }, next_action: "create_lesson" }) };
};
const db = openDatabase(join(dataDir, "intent-mvp.sqlite"));
migrate(db);
const container = createContainer({ db, knowledgeBaseRoot: join(process.cwd(), "docs", "intent-kb"), secretsPath: join(dataDir, "secrets", "llm.json"), llm: fake });
container.repositories.students.create({ id: "stu_wang", name: "小王", createdAt: "2026-07-13T00:00:00.000Z", updatedAt: "2026-07-13T00:00:00.000Z" });
const app = buildApp({ version: "playwright", container });
await app.listen({ host: "127.0.0.1", port: 3000 });
async function close() { await app.close(); db.close(); }
process.once("SIGINT", () => void close());
process.once("SIGTERM", () => void close());
}

void main();
