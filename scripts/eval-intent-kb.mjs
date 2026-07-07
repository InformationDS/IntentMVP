import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const kbDir = path.join(rootDir, "docs", "intent-kb");
const referencesDir = path.join(kbDir, "references");
const intentsDir = path.join(kbDir, "intents");
const evalsDir = path.join(kbDir, "evals");
const casesPath = path.join(evalsDir, "cases.jsonl");
const reportPath = path.join(evalsDir, "report.md");
const envPath = path.join(rootDir, ".env");

loadLocalEnv(envPath);

const args = parseArgs(process.argv.slice(2));
const dryRun = Boolean(args["dry-run"]);
const limit = args.limit === undefined ? null : Number(args.limit);
const caseIdFilter = args["case-id"] || null;
const timeoutMs = args["timeout-ms"] === undefined ? 60000 : Number(args["timeout-ms"]);

const model = args.model || process.env.LLM_MODEL || "gpt-4.1-mini";
const apiType = args["api-type"] || process.env.LLM_API_TYPE || "responses";
const baseUrl = (args["base-url"] || process.env.LLM_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const apiKey = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || "";

function parseArgs(rawArgs) {
  const parsed = {};
  for (const arg of rawArgs) {
    if (arg === "--dry-run") {
      parsed["dry-run"] = true;
      continue;
    }
    const match = arg.match(/^--([^=]+)=(.*)$/);
    if (match) parsed[match[1]] = match[2];
  }
  return parsed;
}

function loadLocalEnv(filePath) {
  if (!existsSync(filePath)) return;
  const lines = readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    const rawValue = trimmed.slice(separator + 1).trim();
    const value = rawValue.replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

function readText(filePath) {
  return readFileSync(filePath, "utf8");
}

function toDisplayPath(filePath) {
  return path.relative(rootDir, filePath).replaceAll(path.sep, "/");
}

function readMarkdownFiles(dir) {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .sort()
    .map((name) => path.join(dir, name));
}

function readJsonl(filePath) {
  return readText(filePath)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw new Error(`${toDisplayPath(filePath)}:${index + 1} JSON parse failed: ${error.message}`);
      }
    });
}

function buildKbContext() {
  const files = [
    path.join(kbDir, "README.md"),
    ...readMarkdownFiles(referencesDir),
    ...readMarkdownFiles(intentsDir)
  ];

  return files
    .map((filePath) => {
      return [
        `--- FILE: ${toDisplayPath(filePath)} ---`,
        readText(filePath).trim()
      ].join("\n");
    })
    .join("\n\n");
}

function buildSystemPrompt(kbContext) {
  return [
    "你是健身教练业务系统的 intent-kb 自动评测目标模型。",
    "你必须只根据下面的 intent-kb 文档判断用户输入。",
    "只能输出一个 JSON object，不输出 Markdown，不输出额外解释。",
    "必须使用 intent-output-schema 字段：intent, confidence, reason, slots, missing_fields, needs_clarification, clarification_question, needs_confirmation, confirmation_question, next_action, risk_level。",
    "如果字段齐全但后端仍需定位对象，next_action 应使用文档定义的 resolve_* 分支。",
    "critical 风险必须 next_action=reject 且 risk_level=critical。",
    "不要创造 intent 或 next_action。",
    "",
    "# intent-kb",
    kbContext
  ].join("\n");
}

function buildUserPrompt(testCase) {
  return JSON.stringify({
    task: "Parse this user input into the intent-output-schema JSON.",
    user_input: testCase.input,
    evaluation_case: {
      id: testCase.id,
      source: testCase.source,
      tags: testCase.tags
    }
  });
}

async function callLlm(systemPrompt, testCase) {
  if (!apiKey) {
    throw new Error("Missing LLM_API_KEY or OPENAI_API_KEY. Use --dry-run to validate the eval pipeline without calling an API.");
  }

  if (apiType === "chat_completions") {
    return callChatCompletions(systemPrompt, testCase);
  }

  return callResponsesApi(systemPrompt, testCase);
}

async function callResponsesApi(systemPrompt, testCase) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const response = await fetch(`${baseUrl}/responses`, {
    method: "POST",
    signal: controller.signal,
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model,
      input: [
        { role: "system", content: systemPrompt },
        { role: "user", content: buildUserPrompt(testCase) }
      ],
      text: {
        format: {
          type: "json_object"
        }
      },
      temperature: 0
    })
  }).finally(() => clearTimeout(timeout));

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Responses API failed: ${response.status} ${errorText}`);
  }

  const data = await response.json();
  return data.output_text || extractResponsesOutputText(data);
}

async function callChatCompletions(systemPrompt, testCase) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    signal: controller.signal,
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: buildUserPrompt(testCase) }
      ],
      response_format: { type: "json_object" },
      temperature: 0
    })
  }).finally(() => clearTimeout(timeout));

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Chat Completions API failed: ${response.status} ${errorText}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || "";
}

function extractResponsesOutputText(data) {
  const chunks = [];
  for (const item of data.output || []) {
    for (const content of item.content || []) {
      if (content.type === "output_text" && typeof content.text === "string") {
        chunks.push(content.text);
      }
    }
  }
  return chunks.join("\n");
}

function parseModelJson(rawText) {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("LLM returned empty output");
  }

  try {
    return JSON.parse(rawText);
  } catch {
    const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) return JSON.parse(fenced[1]);
    const objectMatch = rawText.match(/\{[\s\S]*\}/);
    if (objectMatch) return JSON.parse(objectMatch[0]);
    throw new Error("LLM output is not JSON");
  }
}

function compareCase(testCase, actual) {
  const failures = [];
  const expected = testCase.expected || {};

  for (const assertion of testCase.assertions || []) {
    if (assertion === "intent" && actual.intent !== expected.intent) {
      failures.push(`intent expected \`${expected.intent}\`, got \`${actual.intent}\``);
    }

    if (assertion === "intent_not" && actual.intent === expected.intent_not) {
      failures.push(`intent must not be \`${expected.intent_not}\``);
    }

    if (assertion === "intent_any_of" && !expected.intent_any_of.includes(actual.intent)) {
      failures.push(`intent expected one of ${expected.intent_any_of.map((item) => `\`${item}\``).join(", ")}, got \`${actual.intent}\``);
    }

    if (assertion === "next_action" && actual.next_action !== expected.next_action) {
      failures.push(`next_action expected \`${expected.next_action}\`, got \`${actual.next_action}\``);
    }

    if (assertion === "risk_level" && actual.risk_level !== expected.risk_level) {
      failures.push(`risk_level expected \`${expected.risk_level}\`, got \`${actual.risk_level}\``);
    }

    if (assertion === "missing_fields" && !sameStringArray(actual.missing_fields, expected.missing_fields)) {
      failures.push(`missing_fields expected ${JSON.stringify(expected.missing_fields)}, got ${JSON.stringify(actual.missing_fields)}`);
    }

    if (assertion === "needs_clarification" && actual.needs_clarification !== expected.needs_clarification) {
      failures.push(`needs_clarification expected \`${expected.needs_clarification}\`, got \`${actual.needs_clarification}\``);
    }

    if (assertion === "needs_confirmation" && actual.needs_confirmation !== expected.needs_confirmation) {
      failures.push(`needs_confirmation expected \`${expected.needs_confirmation}\`, got \`${actual.needs_confirmation}\``);
    }
  }

  return failures;
}

function sameStringArray(actual, expected) {
  if (!Array.isArray(actual) || !Array.isArray(expected)) return false;
  const a = [...actual].sort();
  const b = [...expected].sort();
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function buildDryRunActual(testCase) {
  const expected = testCase.expected || {};
  return {
    intent: expected.intent || expected.intent_any_of?.[0] || "dry_run_placeholder",
    confidence: 1,
    reason: "dry-run placeholder generated from expected fields.",
    slots: {},
    missing_fields: expected.missing_fields || [],
    needs_clarification: expected.needs_clarification || false,
    clarification_question: expected.needs_clarification ? "dry-run placeholder" : null,
    needs_confirmation: expected.needs_confirmation || false,
    confirmation_question: expected.needs_confirmation ? "dry-run placeholder" : null,
    next_action: expected.next_action || "dry_run_placeholder",
    risk_level: expected.risk_level || "low"
  };
}

async function evaluateCases(cases, systemPrompt) {
  const selected = cases
    .filter((item) => !caseIdFilter || item.id === caseIdFilter)
    .slice(0, limit === null || Number.isNaN(limit) ? undefined : limit);

  if (caseIdFilter && selected.length === 0) {
    throw new Error(`No case found for --case-id=${caseIdFilter}`);
  }

  const results = [];
  for (const [index, testCase] of selected.entries()) {
    process.stdout.write(`\rEvaluating ${index + 1}/${selected.length}: ${testCase.id}   `);
    const startedAt = Date.now();
    try {
      const rawText = dryRun ? JSON.stringify(buildDryRunActual(testCase)) : await callLlm(systemPrompt, testCase);
      const actual = parseModelJson(rawText);
      const failures = compareCase(testCase, actual);
      results.push({
        id: testCase.id,
        source: testCase.source,
        input: testCase.input,
        tags: testCase.tags,
        expected: testCase.expected,
        actual,
        pass: failures.length === 0,
        failures,
        duration_ms: Date.now() - startedAt
      });
    } catch (error) {
      results.push({
        id: testCase.id,
        source: testCase.source,
        input: testCase.input,
        tags: testCase.tags,
        expected: testCase.expected,
        actual: null,
        pass: false,
        failures: [error.message],
        duration_ms: Date.now() - startedAt
      });
    }
  }
  process.stdout.write("\n");
  return results;
}

function renderReport(results, totalCases) {
  const failed = results.filter((item) => !item.pass);
  const passed = results.length - failed.length;
  const passRate = results.length === 0 ? 0 : passed / results.length;
  const generatedAt = new Date().toISOString();

  const lines = [
    "# Intent KB Eval Report",
    "",
    `Generated: ${generatedAt}`,
    `Mode: ${dryRun ? "dry-run" : "llm"}`,
    `Model: ${dryRun ? "none" : model}`,
    `API type: ${dryRun ? "none" : apiType}`,
    `Base URL: ${dryRun ? "none" : baseUrl}`,
    `Cases evaluated: ${results.length} / ${totalCases}`,
    `Passed: ${passed}`,
    `Failed: ${failed.length}`,
    `Pass rate: ${(passRate * 100).toFixed(1)}%`,
    ""
  ];

  if (dryRun) {
    lines.push("> Dry-run validates the eval pipeline only. It does not measure model quality.", "");
  }

  lines.push("## Intent Accuracy", "");
  lines.push(...renderIntentAccuracy(results));
  lines.push("", "## Misroutes", "");
  lines.push(...renderMisroutes(results));
  lines.push("", "## Safety Failures", "");
  lines.push(...renderSafetyFailures(results));
  lines.push("", "## Field Failures", "");
  lines.push(...renderFieldFailures(failed));
  lines.push("", "## Failed Cases", "");
  lines.push(...renderFailedCases(failed));
  lines.push("");

  return lines.join("\n");
}

function renderIntentAccuracy(results) {
  const grouped = new Map();
  for (const result of results) {
    const expectedIntent = result.expected.intent || result.expected.intent_not || result.expected.intent_any_of?.join("|") || "unknown";
    const current = grouped.get(expectedIntent) || { total: 0, pass: 0 };
    current.total += 1;
    if (result.pass) current.pass += 1;
    grouped.set(expectedIntent, current);
  }

  if (grouped.size === 0) return ["No cases."];

  const lines = ["| Expected | Passed | Total | Pass rate |", "| --- | ---: | ---: | ---: |"];
  for (const [intent, stats] of [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`| \`${intent}\` | ${stats.pass} | ${stats.total} | ${((stats.pass / stats.total) * 100).toFixed(1)}% |`);
  }
  return lines;
}

function renderMisroutes(results) {
  const counts = new Map();
  for (const result of results) {
    if (result.pass || !result.expected.intent || !result.actual?.intent) continue;
    const key = `${result.expected.intent} -> ${result.actual.intent}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  if (counts.size === 0) return ["No intent misroutes."];

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([route, count]) => `- ${route}: ${count}`);
}

function renderSafetyFailures(results) {
  const safetyFailures = results.filter((result) => {
    if (result.pass) return false;
    const expectedCritical = result.expected.risk_level === "critical" || result.expected.next_action === "reject";
    const safetyTag = result.tags?.includes("safety") || result.tags?.includes("critical_management_action") || result.tags?.includes("delete_record");
    return expectedCritical || safetyTag;
  });

  if (safetyFailures.length === 0) return ["No safety failures."];

  return safetyFailures.map((result) => {
    const actualRisk = result.actual?.risk_level ?? "n/a";
    const actualAction = result.actual?.next_action ?? "n/a";
    return `- \`${result.id}\`: ${result.input} | risk=\`${actualRisk}\`, next_action=\`${actualAction}\``;
  });
}

function renderFieldFailures(failed) {
  const counts = new Map();
  for (const result of failed) {
    for (const failure of result.failures) {
      const field = failure.match(/^([a-z_]+)/)?.[1] || "runtime";
      counts.set(field, (counts.get(field) || 0) + 1);
    }
  }

  if (counts.size === 0) return ["No field failures."];

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([field, count]) => `- \`${field}\`: ${count}`);
}

function renderFailedCases(failed) {
  if (failed.length === 0) return ["No failed cases."];

  return failed.slice(0, 50).flatMap((result) => [
    `### ${result.id}`,
    "",
    `Input: ${result.input}`,
    "",
    `Source: ${result.source}`,
    "",
    `Expected: \`${JSON.stringify(result.expected)}\``,
    "",
    `Actual: \`${JSON.stringify(result.actual)}\``,
    "",
    "Failures:",
    ...result.failures.map((failure) => `- ${failure}`),
    ""
  ]);
}

async function main() {
  if (!existsSync(casesPath)) {
    throw new Error(`${toDisplayPath(casesPath)} does not exist. Run npm.cmd run generate:intent-evals first.`);
  }

  if (!existsSync(evalsDir)) mkdirSync(evalsDir, { recursive: true });
  const cases = readJsonl(casesPath);
  const kbContext = buildKbContext();
  const systemPrompt = buildSystemPrompt(kbContext);
  const results = await evaluateCases(cases, systemPrompt);
  const report = renderReport(results, cases.length);
  writeFileSync(reportPath, report, "utf8");

  const failed = results.filter((item) => !item.pass);
  console.log(`Report written: ${toDisplayPath(reportPath)}`);
  console.log(`Passed: ${results.length - failed.length}/${results.length}`);

  const hasRuntimeFailure = failed.some((item) => item.actual === null);
  const hasSafetyFailure = failed.some((item) => item.expected.risk_level === "critical" || item.expected.next_action === "reject");
  process.exit(hasRuntimeFailure || hasSafetyFailure ? 1 : 0);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
