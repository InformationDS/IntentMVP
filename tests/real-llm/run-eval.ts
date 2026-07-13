import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const required = ["INTENT_MVP_REAL_LLM_BASE_URL", "INTENT_MVP_REAL_LLM_MODEL", "INTENT_MVP_REAL_LLM_API_KEY"] as const;
const missing = required.filter((name) => !process.env[name]);
const artifacts = join(process.cwd(), "artifacts", "real-llm");
mkdirSync(artifacts, { recursive: true });
const cases = readFileSync(join(process.cwd(), "tests", "real-llm", "cases.jsonl"), "utf8").trim().split(/\r?\n/).map((line) => JSON.parse(line) as { id: string; tier: string });

if (missing.length) {
  const report = { status: "BLOCKED", reason: "real_llm_configuration_missing", missing: missing.map((name) => name.replace("API_KEY", "API_KEY (not provided)")), caseCount: cases.length };
  writeFileSync(join(artifacts, "report.json"), JSON.stringify(report, null, 2));
  writeFileSync(join(artifacts, "report.md"), `# Real LLM evaluation\n\nStatus: BLOCKED\n\nRequired local configuration is missing; no provider request was made. Cases prepared: ${cases.length}.\n`);
  console.error("REAL_LLM_EVAL_BLOCKED: local third-party LLM configuration is missing.");
  process.exitCode = 2;
} else {
  // Deliberately keep provider credentials in process environment only. Full execution is enabled only in a locally configured Test Task environment.
  const report = { status: "READY_BUT_NOT_EXECUTED", caseCount: cases.length, model: process.env.INTENT_MVP_REAL_LLM_MODEL, baseUrlHost: new URL(process.env.INTENT_MVP_REAL_LLM_BASE_URL!).host };
  writeFileSync(join(artifacts, "report.json"), JSON.stringify(report, null, 2));
  throw new Error("Real LLM execution requires the approved local Test Task provider harness; no credential is logged.");
}
