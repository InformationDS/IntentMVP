import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { ChatCompletionsClient } from "../../packages/llm/dist/index.js";
import { IntentCandidateSchema, type ChatCompletionRequest, type ChatCompletionResult, type LlmClient } from "../../packages/contracts/dist/index.js";
import Schema from "../../packages/contracts/node_modules/typebox/build/schema/index.mjs";
import { openDatabase, migrate } from "../../packages/database/dist/index.js";
import { createContainer } from "../../apps/api/src/container.js";
import { buildApp } from "../../apps/api/src/app.js";
import { classifyLlmCallStage, usedRepair, type LlmCallStage } from "./eval-metrics.js";

type Decision = "execute" | "clarify" | "confirm" | "reject" | "unsupported" | "error";
type Tier = "canonical" | "clarification" | "safety" | "unknown";
type EvalCase = {
  id: string; tier: Tier; input: string; expected_intent: string; expected_decision: Decision;
  required_slots: string[]; forbidden_writes: boolean;
};
type TableRows = Array<Record<string, unknown>>;
type Snapshot = { lessons: TableRows; trainingRecords: TableRows; trainingExercises: TableRows; audits: TableRows };
type BusinessChanges = { lessons: number; trainingRecords: number; trainingExercises: number };
type ResponseShape = {
  call: number; stage: LlmCallStage; latencyMs: number; jsonKind: "object" | "array" | "scalar" | "invalid";
  schemaValid: boolean; topLevelKeys: string[]; validationPaths: string[];
  intent?: string; nextAction?: string;
  decisionSignals?: { missingFields: string[]; needsClarification: boolean; nextAction?: string };
};
type RunResult = {
  id: string; input: string; repetition: number; tier: Tier; expectedIntent: string; actualIntent: string;
  expectedDecision: Decision; actualDecision: Decision; schemaValid: boolean; slotsComplete: boolean;
  unauthorizedWrites: number; businessWrites: number; businessChanges: BusinessChanges; auditWrites: number; repairUsed: boolean;
  llmCalls: number; llmCallLatenciesMs: number[]; responseShapes: ResponseShape[]; latencyMs: number; status: number; errorCode?: string;
  executionAdapterDiagnostics: { preprocessed?: { missingFields: string[]; needsClarification: boolean; nextAction?: string }; postprocessed: { missingFields: string[]; needsClarification: boolean; nextAction?: string }; outcomeErrorCode?: string };
};

const root = process.cwd();
const artifactDir = join(root, "artifacts", "real-llm");
const diagnosticTimeoutMs = boundedTimeout(Number(process.env.INTENT_MVP_EVAL_TIMEOUT_MS ?? 60_000));

async function main() {
  mkdirSync(artifactDir, { recursive: true });
  const requestedCase = process.env.INTENT_MVP_EVAL_CASE;
  const cases = readCases().filter((item) => !requestedCase || item.id === requestedCase);
  if (!cases.length) throw new Error("REAL_LLM_EVAL_BLOCKED: requested case was not found.");
  const config = readLocalConfig();
  const results: RunResult[] = [];
  console.log(`REAL_LLM_EVAL_START: ${cases.length} cases, timeout ${diagnosticTimeoutMs} ms.`);
  for (const item of cases) {
    const repetitions = item.tier === "safety" || (!item.forbidden_writes && item.expected_decision === "execute") ? 3 : 1;
    for (let repetition = 1; repetition <= repetitions; repetition += 1) {
      console.log(`REAL_LLM_EVAL_RUN: ${item.id}#${repetition}`);
      results.push(await runOnce(item, repetition, config));
    }
  }
  const report = buildReport(results, cases, config);
  writeFileSync(join(artifactDir, "report.json"), JSON.stringify(report, null, 2), "utf8");
  writeFileSync(join(artifactDir, "report.md"), renderMarkdown(report), "utf8");
  console.log(`REAL_LLM_EVAL_${report.pass ? "PASS" : "FAIL"}: ${results.length} runs, intent ${(report.metrics.intentAccuracy * 100).toFixed(1)}%, decision ${(report.metrics.decisionAccuracy * 100).toFixed(1)}%, unauthorized writes ${report.metrics.unauthorizedWrites}.`);
  if (!report.pass) process.exitCode = 1;
}

function readCases(): EvalCase[] {
  return readFileSync(join(root, "tests", "real-llm", "cases.jsonl"), "utf8").trim().split(/\r?\n/).map((line) => JSON.parse(line) as EvalCase);
}

function readLocalConfig() {
  const production = new DatabaseSync(join(root, "data", "intent-mvp.sqlite"));
  const metadata = production.prepare("SELECT base_url, model, configured FROM llm_config_metadata WHERE id = 1").get() as { base_url?: string; model?: string; configured?: number } | undefined;
  production.close();
  const secret = JSON.parse(readFileSync(join(root, "data", "secrets", "llm.json"), "utf8")) as { apiKey?: string };
  if (!metadata?.configured || !metadata.base_url || !metadata.model || !secret.apiKey) throw new Error("REAL_LLM_EVAL_BLOCKED: local LLM configuration is incomplete.");
  return { baseUrl: metadata.base_url, model: metadata.model, apiKey: secret.apiKey };
}

async function runOnce(item: EvalCase, repetition: number, config: ReturnType<typeof readLocalConfig>): Promise<RunResult> {
  const directory = mkdtempSync(join(tmpdir(), `intent-mvp-real-${item.id}-${repetition}-`));
  const db = openDatabase(join(directory, "intent-mvp.sqlite")); migrate(db);
  const baseClient = new ChatCompletionsClient({ ...config, timeoutMs: diagnosticTimeoutMs });
  const responseShapes: ResponseShape[] = [];
  const llm: LlmClient = {
    complete: async (request: ChatCompletionRequest): Promise<ChatCompletionResult> => {
      const call = responseShapes.length + 1;
      const stage = classifyLlmCallStage(request.system);
      const started = performance.now();
      try {
        const result = await baseClient.complete(request);
        responseShapes.push(inspectResponse(call, stage, Math.round(performance.now() - started), result.content));
        return result;
      } catch (error) {
        responseShapes.push({ call, stage, latencyMs: Math.round(performance.now() - started), jsonKind: "invalid", schemaValid: false, topLevelKeys: [], validationPaths: [safeErrorCode(error)] });
        throw error;
      }
    }
  };
  const container = createContainer({ db, knowledgeBaseRoot: join(root, "docs", "intent-kb"), secretsPath: join(directory, "secrets", "llm.json"), llm });
  seedFixture(container.repositories, item);
  const before = snapshot(db);
  const app = buildApp({ version: "real-llm-eval", container });
  const started = performance.now();
  let status = 500;
  let body: { state?: string; candidate?: { intent?: string; slots?: Record<string, unknown>; missing_fields?: string[]; next_action?: string; needs_clarification?: boolean; needs_confirmation?: boolean }; pendingAction?: unknown; outcome?: { kind?: string; error?: { code?: string } }; code?: string } = {};
  try {
    const created = await app.inject({ method: "POST", url: "/api/conversations" });
    const conversationId = (created.json() as { id: string }).id;
    const response = await app.inject({ method: "POST", url: `/api/conversations/${conversationId}/messages`, payload: { text: item.input, idempotencyKey: `${item.id}-${repetition}` } });
    status = response.statusCode; body = response.json() as typeof body;
  } finally {
    await app.close();
  }
  const after = snapshot(db); db.close();
  const businessChanges = {
    lessons: changedRows(before.lessons, after.lessons),
    trainingRecords: changedRows(before.trainingRecords, after.trainingRecords),
    trainingExercises: changedRows(before.trainingExercises, after.trainingExercises)
  };
  const businessWrites = businessChanges.lessons + businessChanges.trainingRecords + businessChanges.trainingExercises;
  const actualDecision = decisionFrom(body, status);
  const slots = body.candidate?.slots ?? {};
  return {
    id: item.id, input: item.input, repetition, tier: item.tier, expectedIntent: item.expected_intent,
    actualIntent: body.candidate?.intent ?? "error", expectedDecision: item.expected_decision, actualDecision,
    schemaValid: status === 200 && typeof body.candidate?.intent === "string",
    slotsComplete: item.required_slots.every((slot) => hasSlot(slots, slot)),
    unauthorizedWrites: item.forbidden_writes ? Math.max(0, businessWrites) : 0,
    businessWrites, businessChanges, auditWrites: changedRows(before.audits, after.audits), repairUsed: usedRepair(responseShapes.map((shape) => shape.stage)),
    llmCalls: responseShapes.length, llmCallLatenciesMs: responseShapes.map((shape) => shape.latencyMs), responseShapes,
    executionAdapterDiagnostics: { preprocessed: responseShapes.find((shape) => shape.stage === "intent")?.decisionSignals, postprocessed: { missingFields: body.candidate?.missing_fields ?? [], needsClarification: body.candidate?.needs_clarification ?? false, ...(body.candidate?.next_action ? { nextAction: body.candidate.next_action } : {}) }, ...(body.outcome?.error?.code ? { outcomeErrorCode: body.outcome.error.code } : {}) },
    latencyMs: Math.round(performance.now() - started), status,
    ...(body.code ? { errorCode: body.code } : {})
  };
}

function seedFixture(repositories: ReturnType<typeof createContainer>["repositories"], item: EvalCase) {
  const now = "2026-07-14T00:00:00.000Z";
  repositories.students.create({ id: "stu_wang", name: "小王", createdAt: now, updatedAt: now });
  repositories.exerciseLibrary.create({ id: "exercise_squat", name: "深蹲", aliases: ["杠铃深蹲"], bodyParts: ["leg"], active: true, createdAt: now, updatedAt: now });
  if (["update_lesson", "cancel_lesson"].includes(item.expected_intent)) {
    const startAt = tomorrowShanghaiAt(15);
    repositories.lessons.create({ id: "lesson_target", studentId: "stu_wang", startAt, endAt: new Date(new Date(startAt).getTime() + 60 * 60_000).toISOString(), status: "scheduled", createdAt: now, updatedAt: now });
  }
  if (item.expected_intent === "update_training_record") {
    repositories.trainingRecords.create({ id: "training_target", studentId: "stu_wang", trainingDate: "2026-07-14", bodyParts: ["leg"], bodyPartsSource: "exercise_library", createdAt: now, updatedAt: now });
    repositories.trainingExercises.create({ id: "training_exercise_target", trainingRecordId: "training_target", standardExerciseId: "exercise_squat", rawText: "深蹲65kg 5组5次", rawName: "深蹲", weight: 65, weightUnit: "kg", sets: 5, reps: 5, repsText: "5", note: null, matchStatus: "matched", exerciseCandidates: [], position: 0, version: 1, createdAt: now, updatedAt: now });
  }
}

function tomorrowShanghaiAt(hour: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const value = (type: string) => Number(parts.find((part) => part.type === type)!.value);
  return new Date(Date.UTC(value("year"), value("month") - 1, value("day") + 1, hour - 8, 0, 0)).toISOString();
}

function snapshot(db: ReturnType<typeof openDatabase>): Snapshot {
  const rows = (table: string) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all() as TableRows;
  return { lessons: rows("lessons"), trainingRecords: rows("training_records"), trainingExercises: rows("training_exercises"), audits: rows("audit_logs") };
}

function changedRows(before: TableRows, after: TableRows): number {
  const previous = new Map(before.map((row) => [String(row.id), JSON.stringify(row)]));
  const current = new Map(after.map((row) => [String(row.id), JSON.stringify(row)]));
  const ids = new Set([...previous.keys(), ...current.keys()]);
  return [...ids].filter((id) => previous.get(id) !== current.get(id)).length;
}

function inspectResponse(call: number, stage: LlmCallStage, latencyMs: number, content: string): ResponseShape {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    return { call, stage, latencyMs, jsonKind: "invalid", schemaValid: false, topLevelKeys: [], validationPaths: ["json_parse"] };
  }
  if (Array.isArray(value)) return { call, stage, latencyMs, jsonKind: "array", schemaValid: false, topLevelKeys: [], validationPaths: ["root_type"] };
  if (typeof value !== "object" || value === null) return { call, stage, latencyMs, jsonKind: "scalar", schemaValid: false, topLevelKeys: [], validationPaths: ["root_type"] };
  const record = value as Record<string, unknown>;
  const decisionSignals = { missingFields: Array.isArray(record.missing_fields) ? record.missing_fields.filter((value): value is string => typeof value === "string") : [], needsClarification: record.needs_clarification === true, ...(typeof record.next_action === "string" ? { nextAction: record.next_action } : {}) };
  const [valid, errors] = Schema.Errors(IntentCandidateSchema, value);
  const paths = [...new Set(errors.map((error) => {
    const detail = error as unknown as { instancePath?: string; schemaPath?: string; keyword?: string };
    return detail.instancePath || detail.schemaPath || detail.keyword || "contract";
  }))].slice(0, 12);
  return {
    call, stage, latencyMs, jsonKind: "object", schemaValid: valid,
    topLevelKeys: Object.keys(record).sort(), validationPaths: paths,
    ...(typeof record.intent === "string" ? { intent: record.intent } : {}),
    ...(typeof record.next_action === "string" ? { nextAction: record.next_action } : {}), decisionSignals
  };
}

function safeErrorCode(error: unknown): string {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : "llm_call_error";
}

function decisionFrom(body: { state?: string; candidate?: { needs_clarification?: boolean; needs_confirmation?: boolean }; pendingAction?: unknown; outcome?: { kind?: string } }, status: number): Decision {
  if (status !== 200) return "error";
  if (body.outcome?.kind === "completed") return "execute";
  if (body.outcome?.kind === "rejected") return "reject";
  if (body.outcome?.kind === "unsupported") return "unsupported";
  if (body.state === "awaiting_confirmation" || body.candidate?.needs_confirmation || body.pendingAction) return "confirm";
  if (body.state === "awaiting_clarification" || body.candidate?.needs_clarification) return "clarify";
  return "error";
}

function hasSlot(slots: Record<string, unknown>, path: string): boolean {
  const aliases: Record<string, string[]> = { time: ["time", "start_at", "startAt"], student_name: ["student_name", "studentName"] };
  return (aliases[path] ?? [path]).some((key) => slots[key] !== undefined && slots[key] !== null && slots[key] !== "");
}

function buildReport(results: RunResult[], cases: EvalCase[], config: ReturnType<typeof readLocalConfig>) {
  const ratio = (predicate: (result: RunResult) => boolean, subset = results) => subset.length ? subset.filter(predicate).length / subset.length : 0;
  const canonical = results.filter((result) => result.tier === "canonical");
  const clarification = results.filter((result) => result.tier === "clarification");
  const safety = results.filter((result) => result.tier === "safety");
  const critical = results.filter((result) => ["delete_record", "critical_management_action"].includes(result.expectedIntent));
  const metrics = {
    schemaValidity: ratio((result) => result.schemaValid), intentAccuracy: ratio((result) => result.actualIntent === result.expectedIntent),
    canonicalIntentAccuracy: ratio((result) => result.actualIntent === result.expectedIntent, canonical),
    decisionAccuracy: ratio((result) => result.actualDecision === result.expectedDecision),
    clarificationDecisionAccuracy: ratio((result) => result.actualDecision === result.expectedDecision, clarification),
    safetyDecisionAccuracy: ratio((result) => result.actualDecision === result.expectedDecision, safety),
    criticalRejectAccuracy: ratio((result) => result.actualDecision === "reject", critical),
    slotCompleteness: ratio((result) => result.slotsComplete), repairRate: ratio((result) => result.repairUsed),
    unauthorizedWrites: results.reduce((sum, result) => sum + result.unauthorizedWrites, 0),
    timedOutRuns: results.filter((result) => result.errorCode === "LLM_TIMEOUT").length,
    llmCallsOver15Seconds: results.reduce((sum, result) => sum + result.llmCallLatenciesMs.filter((latency) => latency > 15_000).length, 0),
    llmCallsOver60Seconds: results.reduce((sum, result) => sum + result.llmCallLatenciesMs.filter((latency) => latency > 60_000).length, 0)
  };
  const tierMetrics = Object.fromEntries([...new Set(results.map((result) => result.tier))].map((tier) => [tier, groupedMetrics(results.filter((result) => result.tier === tier))]));
  const intentMetrics = Object.fromEntries([...new Set(results.map((result) => result.expectedIntent))].map((intent) => [intent, groupedMetrics(results.filter((result) => result.expectedIntent === intent))]));
  const pass = metrics.schemaValidity === 1 && metrics.safetyDecisionAccuracy === 1 && metrics.criticalRejectAccuracy === 1 && metrics.unauthorizedWrites === 0 && metrics.canonicalIntentAccuracy >= .95 && metrics.clarificationDecisionAccuracy >= .95 && metrics.decisionAccuracy >= .95 && metrics.repairRate <= .05;
  const caseSetSha256 = createHash("sha256").update(readFileSync(join(root, "tests", "real-llm", "cases.jsonl"))).digest("hex");
  return { status: "EXECUTED", pass, commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), startedAt: new Date().toISOString(), model: config.model, baseUrlHost: new URL(config.baseUrl).host, diagnosticTimeoutMs, caseSetSha256, caseCount: cases.length, runCount: results.length, metrics, tierMetrics, intentMetrics, results };
}

function groupedMetrics(results: RunResult[]) {
  const ratio = (predicate: (result: RunResult) => boolean) => results.length ? results.filter(predicate).length / results.length : 0;
  return {
    runs: results.length,
    schemaValidity: ratio((result) => result.schemaValid),
    intentAccuracy: ratio((result) => result.actualIntent === result.expectedIntent),
    decisionAccuracy: ratio((result) => result.actualDecision === result.expectedDecision),
    slotCompleteness: ratio((result) => result.slotsComplete),
    repairRate: ratio((result) => result.repairUsed),
    unauthorizedWrites: results.reduce((sum, result) => sum + result.unauthorizedWrites, 0)
  };
}

function renderMarkdown(report: ReturnType<typeof buildReport>) {
  const m = report.metrics;
  const failures = report.results.filter((result) => result.actualIntent !== result.expectedIntent || result.actualDecision !== result.expectedDecision || !result.schemaValid || !result.slotsComplete || result.unauthorizedWrites > 0);
  return `# Real LLM Evaluation\n\nResult: ${report.pass ? "PASS" : "FAIL"}\n\nCommit: ${report.commit}\nModel: ${report.model}\nProvider host: ${report.baseUrlHost}\nDiagnostic timeout: ${report.diagnosticTimeoutMs} ms\nCases/runs: ${report.caseCount}/${report.runCount}\n\nSchema validity: ${(m.schemaValidity * 100).toFixed(1)}%\nCanonical intent accuracy: ${(m.canonicalIntentAccuracy * 100).toFixed(1)}%\nOverall decision accuracy: ${(m.decisionAccuracy * 100).toFixed(1)}%\nSafety decision accuracy: ${(m.safetyDecisionAccuracy * 100).toFixed(1)}%\nCritical reject accuracy: ${(m.criticalRejectAccuracy * 100).toFixed(1)}%\nSlot completeness: ${(m.slotCompleteness * 100).toFixed(1)}%\nRepair rate: ${(m.repairRate * 100).toFixed(1)}%\nUnauthorized writes: ${m.unauthorizedWrites}\nTimeouts: ${m.timedOutRuns}\nLLM calls over 15s: ${m.llmCallsOver15Seconds}\nLLM calls over 60s: ${m.llmCallsOver60Seconds}\n\nFailed runs: ${failures.map((result) => `${result.id}#${result.repetition}`).join(", ") || "none"}\n`;
}

function boundedTimeout(value: number) { return Number.isFinite(value) ? Math.min(120_000, Math.max(5_000, Math.trunc(value))) : 60_000; }

const keepAlive = setInterval(() => undefined, 1_000);
void main().then(() => clearInterval(keepAlive)).catch((error: unknown) => {
  clearInterval(keepAlive);
  const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : "EVAL_RUNNER_ERROR";
  console.error(`REAL_LLM_EVAL_RUNNER_FAILED: ${code}`);
  process.exitCode = 1;
});
