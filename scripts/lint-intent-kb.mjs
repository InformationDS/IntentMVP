import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const kbDir = path.join(rootDir, "docs", "intent-kb");
const intentsDir = path.join(kbDir, "intents");
const referencesDir = path.join(kbDir, "references");
const readmePath = path.join(kbDir, "README.md");
const outputSchemaPath = path.join(referencesDir, "output-schema.md");
const serverPath = path.join(rootDir, "server.mjs");

const riskLevels = new Set(["low", "medium", "high", "critical"]);
const genericNextActions = new Set(["string", "confirm_xxx"]);
const coreIntentOutputFields = [
  "intent",
  "confidence",
  "reason",
  "slots",
  "missing_fields",
  "needs_clarification",
  "clarification_question",
  "needs_confirmation",
  "confirmation_question",
  "next_action",
  "risk_level"
];

const issues = [];

function addIssue(level, filePath, message) {
  issues.push({
    level,
    file: toDisplayPath(filePath),
    message
  });
}

function toDisplayPath(filePath) {
  return path.relative(rootDir, filePath).replaceAll(path.sep, "/");
}

function readText(filePath) {
  return readFileSync(filePath, "utf8");
}

function readMarkdownFiles(dir) {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .sort()
    .map((name) => path.join(dir, name));
}

function between(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start === -1) return "";
  const bodyStart = start + startMarker.length;
  const end = endMarker ? text.indexOf(endMarker, bodyStart) : -1;
  return text.slice(bodyStart, end === -1 ? undefined : end);
}

function unique(values) {
  return [...new Set(values)].sort();
}

function extractBacktickedIdentifiers(text) {
  return [...text.matchAll(/`([a-z][a-z0-9_]+)`/g)].map((match) => match[1]);
}

function parseMarkdownTableRows(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) continue;
    if (/^\|\s*-+/.test(trimmed)) continue;
    const cells = trimmed
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim());
    if (cells.length >= 2) rows.push(cells);
  }
  return rows;
}

function extractReadmeDefinedIntents(readme) {
  const section = between(readme, "## 当前已定义 Intent", "## 与后续状态机的关系");
  const intents = [];
  for (const row of parseMarkdownTableRows(section)) {
    if (row[0] === "Intent") continue;
    const match = row[0].match(/`([a-z][a-z0-9_]+)`/);
    if (match) intents.push(match[1]);
  }
  return unique(intents);
}

function extractDynamicLoadRows(readme) {
  const section = between(readme, "根据第一阶段结果，只加载对应 intent 文档和必要 references：", "## 当前已定义 Intent");
  const result = new Map();
  for (const row of parseMarkdownTableRows(section)) {
    if (row[0] === "Intent") continue;
    const intentMatch = row[0].match(/`([a-z][a-z0-9_]+)`/);
    if (!intentMatch) continue;
    const docs = [...row[1].matchAll(/`([^`]+\.md)`/g)].map((match) => match[1]);
    result.set(intentMatch[1], docs);
  }
  return result;
}

function extractNextActions(outputSchema) {
  const section = between(outputSchema, "## MVP next_action 集合", "## 低置信度策略");
  return new Set(
    section
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^[a-z][a-z0-9_]+$/.test(line))
  );
}

function extractJsonBlocks(text) {
  return [...text.matchAll(/```json\s*([\s\S]*?)```/g)].map((match) => match[1].trim());
}

function extractTextCodeBlocks(text) {
  return [...text.matchAll(/```text\s*([\s\S]*?)```/g)].map((match) => match[1].trim());
}

function validateJsonBlocks(filePath, text, allowedNextActions) {
  for (const [index, block] of extractJsonBlocks(text).entries()) {
    let value;
    try {
      value = JSON.parse(block);
    } catch (error) {
      addIssue("error", filePath, `JSON 示例 #${index + 1} 无法解析：${error.message}`);
      continue;
    }

    if (!value || typeof value !== "object" || Array.isArray(value)) continue;

    if (typeof value.next_action === "string") {
      validateNextAction(filePath, value.next_action, allowedNextActions, `JSON 示例 #${index + 1}`);
    }

    if (typeof value.risk_level === "string") {
      validateRiskLevel(filePath, value.risk_level, `JSON 示例 #${index + 1}`);
    }

    const looksLikeIntentOutput = ["slots", "missing_fields", "next_action", "risk_level", "needs_clarification", "needs_confirmation"].some((field) => field in value);
    if (typeof value.intent === "string" && looksLikeIntentOutput) {
      for (const field of coreIntentOutputFields) {
        if (!(field in value)) {
          addIssue("error", filePath, `JSON 示例 #${index + 1} 缺少字段 \`${field}\``);
        }
      }
      validateIntentOutputConsistency(filePath, value, `JSON 示例 #${index + 1}`);
    }
  }
}

function validateNextAction(filePath, action, allowedNextActions, context) {
  if (action.includes("|")) return;
  if (genericNextActions.has(action)) return;
  if (!allowedNextActions.has(action)) {
    addIssue("error", filePath, `${context} 使用了未定义 next_action：\`${action}\``);
  }
}

function validateRiskLevel(filePath, riskLevel, context) {
  if (riskLevel.includes("|")) return;
  if (!riskLevels.has(riskLevel)) {
    addIssue("error", filePath, `${context} 使用了未定义 risk_level：\`${riskLevel}\``);
  }
}

function resolveKbDoc(doc) {
  const direct = path.resolve(kbDir, doc);
  if (existsSync(direct)) return direct;
  if (!doc.includes("/") && !doc.includes("\\")) {
    const referenceDoc = path.resolve(referencesDir, doc);
    if (existsSync(referenceDoc)) return referenceDoc;
  }
  return direct;
}

function validateIntentOutputConsistency(filePath, value, context) {
  if (!Array.isArray(value.missing_fields)) {
    addIssue("error", filePath, `${context} 的 missing_fields 必须是数组`);
    return;
  }

  if (typeof value.needs_clarification !== "boolean") {
    addIssue("error", filePath, `${context} 的 needs_clarification 必须是 boolean`);
  }

  if (typeof value.needs_confirmation !== "boolean") {
    addIssue("error", filePath, `${context} 的 needs_confirmation 必须是 boolean`);
  }

  const hasMissingFields = value.missing_fields.length > 0;
  if (hasMissingFields && value.needs_clarification !== true) {
    addIssue("error", filePath, `${context} 有 missing_fields 但 needs_clarification 不是 true`);
  }

  if (value.needs_clarification === true && value.next_action !== "ask_clarification") {
    addIssue("error", filePath, `${context} 需要追问但 next_action 不是 ask_clarification`);
  }

  if (value.needs_clarification === true && !value.clarification_question) {
    addIssue("error", filePath, `${context} 需要追问但 clarification_question 为空`);
  }

  if (value.needs_confirmation === true && value.needs_clarification === true) {
    addIssue("error", filePath, `${context} 同时设置了 clarification 和 confirmation`);
  }

  if (value.needs_confirmation === true && !value.confirmation_question) {
    addIssue("error", filePath, `${context} 需要二次确认但 confirmation_question 为空`);
  }

  if (value.risk_level === "critical" && value.next_action !== "reject") {
    addIssue("error", filePath, `${context} 是 critical 风险但 next_action 不是 reject`);
  }
}

function validateTextMentions(filePath, text, allowedNextActions) {
  for (const match of text.matchAll(/next_action\s*[:=]\s*`?"?([a-z][a-z0-9_]+)"?`?/g)) {
    validateNextAction(filePath, match[1], allowedNextActions, "文本规则");
  }

  for (const match of text.matchAll(/risk_level\s*[:=]\s*`?"?([a-z][a-z0-9_|]+)"?`?/g)) {
    validateRiskLevel(filePath, match[1], "文本规则");
  }
}

function validateLinks(filePath, text) {
  for (const match of text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const rawTarget = match[1].trim();
    if (!rawTarget || /^(https?:|mailto:|#)/i.test(rawTarget)) continue;
    const targetWithoutAnchor = rawTarget.split("#")[0];
    if (!targetWithoutAnchor) continue;
    const resolved = path.resolve(path.dirname(filePath), targetWithoutAnchor);
    if (!existsSync(resolved)) {
      addIssue("error", filePath, `本地链接不存在：${rawTarget}`);
      continue;
    }
    if (rawTarget.endsWith("/") && !statSync(resolved).isDirectory()) {
      addIssue("error", filePath, `本地链接应指向目录但实际不是目录：${rawTarget}`);
    }
  }
}

function validateIntentInventory(readme, intentFiles, dynamicLoadRows) {
  const readmeIntents = extractReadmeDefinedIntents(readme);
  const fileIntents = intentFiles.map((filePath) => path.basename(filePath, ".md"));
  const dynamicLoadIntents = unique([...dynamicLoadRows.keys()]);

  for (const intent of readmeIntents) {
    const hasIntentDoc = fileIntents.includes(intent);
    const isSafetyOnly = intent === "delete_record";
    if (!hasIntentDoc && !isSafetyOnly) {
      addIssue("error", readmePath, `README 声明了 intent \`${intent}\`，但 intents/ 下没有对应文档`);
    }
  }

  for (const intent of fileIntents) {
    if (!readmeIntents.includes(intent)) {
      addIssue("error", readmePath, `intents/${intent}.md 存在，但 README 当前 intent 清单未声明`);
    }
  }

  for (const intent of readmeIntents) {
    if (!dynamicLoadIntents.includes(intent)) {
      addIssue("error", readmePath, `README intent \`${intent}\` 未出现在动态加载表`);
    }
  }

  for (const [intent, docs] of dynamicLoadRows) {
    if (!readmeIntents.includes(intent)) {
      addIssue("error", readmePath, `动态加载表声明了未列入当前 intent 清单的 \`${intent}\``);
    }
    for (const doc of docs) {
      const resolved = resolveKbDoc(doc);
      if (!existsSync(resolved)) {
        addIssue("error", readmePath, `动态加载表中 \`${intent}\` 引用的文档不存在：${doc}`);
      }
    }
  }
}

function validateServerDrift(readme, allowedNextActions) {
  if (!existsSync(serverPath)) return;
  const server = readText(serverPath);
  const readmeIntents = new Set(extractReadmeDefinedIntents(readme));
  const serverIntents = new Set([...server.matchAll(/intent:\s*"([a-z][a-z0-9_]+)"/g)].map((match) => match[1]));
  const serverNextActions = new Set([
    ...server.matchAll(/next_action:\s*"([^"]+)"/g),
    ...server.matchAll(/next_action"\s*:\s*"([^"]+)"/g)
  ].map((match) => match[1]).filter((action) => !action.includes("|")));

  for (const intent of readmeIntents) {
    if (!serverIntents.has(intent)) {
      addIssue("warn", serverPath, `server.mjs 未声明文档 intent：\`${intent}\``);
    }
  }

  for (const intent of serverIntents) {
    if (!readmeIntents.has(intent)) {
      addIssue("warn", serverPath, `server.mjs 声明了文档清单外 intent：\`${intent}\``);
    }
  }

  for (const action of serverNextActions) {
    if (!allowedNextActions.has(action) && !genericNextActions.has(action)) {
      addIssue("warn", serverPath, `server.mjs 使用了文档 schema 外 next_action：\`${action}\``);
    }
  }
}

function collectExampleExpectations(filePath, text) {
  const examples = [];
  const fileIntent = path.basename(filePath, ".md");

  if (filePath.endsWith(path.join("references", "routing-rules.md"))) {
    const section = between(text, "## 易混边界", "## 第一阶段建议输出");
    for (const row of parseMarkdownTableRows(section)) {
      if (row[0] === "用户输入") continue;
      const input = row[0].trim();
      const intents = extractBacktickedIdentifiers(row[1]);
      if (input && intents.length === 1) {
        examples.push({ input, intent: intents[0], filePath });
      }
    }
    return examples;
  }

  if (!filePath.includes(`${path.sep}intents${path.sep}`)) return examples;

  const positiveMarker = fileIntent === "unknown" ? "## 应识别为 `unknown`" : `应识别为 \`${fileIntent}\`：`;
  const positiveSection = between(text, positiveMarker, fileIntent === "unknown" ? "## 不应识别为 `unknown`" : `不应识别为 \`${fileIntent}\`：`);
  for (const block of extractTextCodeBlocks(positiveSection)) {
    for (const line of block.split(/\r?\n/).map((item) => item.trim()).filter(Boolean)) {
      if (line.includes("->")) continue;
      examples.push({ input: line, intent: fileIntent, filePath });
    }
  }

  return examples;
}

function validateDuplicateExampleExpectations(markdownFiles) {
  const byInput = new Map();

  for (const filePath of markdownFiles) {
    const text = readText(filePath);
    for (const example of collectExampleExpectations(filePath, text)) {
      const normalizedInput = example.input.replace(/\s+/g, " ").trim();
      if (!normalizedInput) continue;
      const current = byInput.get(normalizedInput) || [];
      current.push(example);
      byInput.set(normalizedInput, current);
    }
  }

  for (const [input, examples] of byInput) {
    const intents = unique(examples.map((item) => item.intent));
    if (intents.length <= 1) continue;
    const sources = examples.map((item) => toDisplayPath(item.filePath)).join(", ");
    addIssue("error", examples[0].filePath, `同一示例被归到多个 intent：\`${input}\` -> ${intents.join(", ")}；来源：${sources}`);
  }
}

function printReport() {
  const order = { error: 0, warn: 1, info: 2 };
  issues.sort((a, b) => order[a.level] - order[b.level] || a.file.localeCompare(b.file) || a.message.localeCompare(b.message));

  const counts = issues.reduce(
    (acc, issue) => {
      acc[issue.level] += 1;
      return acc;
    },
    { error: 0, warn: 0, info: 0 }
  );

  console.log("Intent KB lint report");
  console.log(`errors: ${counts.error}, warnings: ${counts.warn}, info: ${counts.info}`);
  console.log("");

  if (issues.length === 0) {
    console.log("No issues found.");
    return;
  }

  for (const issue of issues) {
    console.log(`[${issue.level}] ${issue.file}: ${issue.message}`);
  }
}

function main() {
  if (!existsSync(kbDir)) {
    addIssue("error", kbDir, "docs/intent-kb 目录不存在");
    printReport();
    process.exit(1);
  }

  const readme = readText(readmePath);
  const outputSchema = readText(outputSchemaPath);
  const intentFiles = readMarkdownFiles(intentsDir);
  const referenceFiles = readMarkdownFiles(referencesDir);
  const markdownFiles = [readmePath, ...referenceFiles, ...intentFiles];
  const dynamicLoadRows = extractDynamicLoadRows(readme);
  const allowedNextActions = extractNextActions(outputSchema);

  if (allowedNextActions.size === 0) {
    addIssue("error", outputSchemaPath, "未能解析 MVP next_action 集合");
  }

  validateIntentInventory(readme, intentFiles, dynamicLoadRows);

  for (const filePath of markdownFiles) {
    const text = readText(filePath);
    validateJsonBlocks(filePath, text, allowedNextActions);
    validateTextMentions(filePath, text, allowedNextActions);
    validateLinks(filePath, text);
  }

  validateDuplicateExampleExpectations(markdownFiles);
  validateServerDrift(readme, allowedNextActions);

  printReport();
  process.exit(issues.some((issue) => issue.level === "error") ? 1 : 0);
}

main();
