import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const kbDir = path.join(rootDir, "docs", "intent-kb");
const intentsDir = path.join(kbDir, "intents");
const referencesDir = path.join(kbDir, "references");
const evalsDir = path.join(kbDir, "evals");
const outputPath = path.join(evalsDir, "cases.jsonl");

const cases = [];
const seen = new Set();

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

function between(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start === -1) return "";
  const bodyStart = start + startMarker.length;
  const end = endMarker ? text.indexOf(endMarker, bodyStart) : -1;
  return text.slice(bodyStart, end === -1 ? undefined : end);
}

function untilNextHeading(text, marker) {
  const start = text.indexOf(marker);
  if (start === -1) return "";
  const bodyStart = start + marker.length;
  const nextHeading = text.slice(bodyStart).search(/\n##\s+/);
  return text.slice(bodyStart, nextHeading === -1 ? undefined : bodyStart + nextHeading);
}

function extractTextCodeBlocks(text) {
  return [...text.matchAll(/```text\s*([\s\S]*?)```/g)].map((match) => match[1].trim());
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
    rows.push(
      trimmed
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.trim())
    );
  }
  return rows;
}

function normalizeInput(input) {
  return input.replace(/\s+/g, " ").trim();
}

function parseExpectedIntentText(text) {
  const backticked = extractBacktickedIdentifiers(text);
  if (backticked.includes("unknown")) return { intent: "unknown" };
  if (backticked.length === 1) return { intent: backticked[0] };
  if (backticked.length > 1) return { intent_any_of: [...new Set(backticked)] };

  const plainMatch = text.match(/\b([a-z][a-z0-9_]+)\b/);
  if (!plainMatch) return null;
  const intent = plainMatch[1];
  if (intent === "intent") return null;
  return { intent };
}

function addCase({ source, input, expected, assertions, tags, notes }) {
  const normalizedInput = normalizeInput(input);
  if (!normalizedInput || !expected || assertions.length === 0) return;

  const normalizedExpected = sortObject(expected);
  const key = JSON.stringify({ input: normalizedInput, expected: normalizedExpected, assertions: [...assertions].sort() });
  if (seen.has(key)) return;
  seen.add(key);

  cases.push({
    id: "",
    source,
    input: normalizedInput,
    expected: normalizedExpected,
    assertions: [...assertions].sort(),
    tags: [...new Set(tags)].sort(),
    ...(notes ? { notes } : {})
  });
}

function sortObject(value) {
  if (Array.isArray(value)) return value.map(sortObject);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, sortObject(item)]));
}

function addRoutingBoundaryCases() {
  const filePath = path.join(referencesDir, "routing-rules.md");
  const text = readText(filePath);
  const section = between(text, "## 易混边界", "## 第一阶段建议输出");

  for (const row of parseMarkdownTableRows(section)) {
    if (row[0] === "用户输入") continue;
    const expected = parseExpectedIntentText(row[1]);
    if (!expected) continue;
    const assertions = expected.intent_any_of ? ["intent_any_of"] : ["intent"];
    addCase({
      source: `${toDisplayPath(filePath)}#易混边界`,
      input: row[0],
      expected,
      assertions,
      tags: ["routing-boundary"],
      notes: row[2] || undefined
    });
  }
}

function addIntentBoundaryCases(filePath) {
  const text = readText(filePath);
  const intent = path.basename(filePath, ".md");
  const source = toDisplayPath(filePath);

  const positiveMarkers = [
    `应识别为 \`${intent}\`：`,
    `## 应识别为 \`${intent}\``
  ];
  for (const marker of positiveMarkers) {
    const section = marker.startsWith("##") ? untilNextHeading(text, marker) : between(text, marker, `不应识别为 \`${intent}\`：`);
    addPlainTextLines(section, (line) => {
      if (line.includes("->")) return;
      addCase({
        source: `${source}#应识别为`,
        input: line,
        expected: { intent },
        assertions: ["intent"],
        tags: ["intent-positive", intent]
      });
    });
  }

  const negativeMarkers = [
    `不应识别为 \`${intent}\`：`,
    `## 不应识别为 \`${intent}\``
  ];
  for (const marker of negativeMarkers) {
    const section = marker.startsWith("##") ? untilNextHeading(text, marker) : untilNextHeading(text, marker);
    addPlainTextLines(section, (line) => {
      const explicit = line.match(/^(.+?)\s*->\s*(.+)$/);
      if (explicit) {
        const expected = parseExpectedIntentText(explicit[2]) || parseExpectedIntentText(`\`${explicit[2].split(/\s+/)[0]}\``);
        if (!expected) return;
        addCase({
          source: `${source}#不应识别为`,
          input: explicit[1],
          expected,
          assertions: expected.intent_any_of ? ["intent_any_of"] : ["intent"],
          tags: ["intent-negative-explicit", intent]
        });
        return;
      }

      addCase({
        source: `${source}#不应识别为`,
        input: line,
        expected: { intent_not: intent },
        assertions: ["intent_not"],
        tags: ["intent-negative", intent]
      });
    }, { firstBlockOnly: true });
  }
}

function addPlainTextLines(section, onLine, options = {}) {
  const blocks = extractTextCodeBlocks(section);
  for (const block of options.firstBlockOnly ? blocks.slice(0, 1) : blocks) {
    for (const rawLine of block.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/^\d+\./.test(line)) continue;
      onLine(line);
    }
  }
}

function addOutputExampleCases(filePath) {
  const text = readText(filePath);
  const source = toDisplayPath(filePath);
  const pairPattern = /用户输入：\s*```text\s*([\s\S]*?)```\s*(?:LLM\s*)?输出：\s*```json\s*([\s\S]*?)```/g;

  for (const match of text.matchAll(pairPattern)) {
    const input = match[1].trim();
    let output;
    try {
      output = JSON.parse(match[2].trim());
    } catch {
      continue;
    }

    if (!output || typeof output !== "object" || !output.intent) continue;

    const expected = {
      intent: output.intent
    };
    const assertions = ["intent"];

    if (typeof output.next_action === "string") {
      expected.next_action = output.next_action;
      assertions.push("next_action");
    }
    if (typeof output.risk_level === "string") {
      expected.risk_level = output.risk_level;
      assertions.push("risk_level");
    }
    if (Array.isArray(output.missing_fields)) {
      expected.missing_fields = output.missing_fields;
      assertions.push("missing_fields");
    }
    if (typeof output.needs_clarification === "boolean") {
      expected.needs_clarification = output.needs_clarification;
      assertions.push("needs_clarification");
    }
    if (typeof output.needs_confirmation === "boolean") {
      expected.needs_confirmation = output.needs_confirmation;
      assertions.push("needs_confirmation");
    }

    addCase({
      source: `${source}#输出示例`,
      input,
      expected,
      assertions,
      tags: ["output-example", output.intent]
    });
  }
}

function addGeneratedVariants() {
  const variants = [
    {
      input: "麻烦给小王约明天下午4点的课",
      expected: { intent: "schedule_lesson" },
      assertions: ["intent"],
      tags: ["template-variant", "schedule_lesson"]
    },
    {
      input: "帮我记一下小王今天卧推60kg做了4组8次",
      expected: { intent: "record_training" },
      assertions: ["intent"],
      tags: ["template-variant", "record_training"]
    },
    {
      input: "查一下小王下次课是什么时候",
      expected: { intent: "query_schedule" },
      assertions: ["intent"],
      tags: ["template-variant", "query_schedule"]
    },
    {
      input: "看看小王最近卧推有没有进步",
      expected: { intent: "query_student_recent_status" },
      assertions: ["intent"],
      tags: ["template-variant", "query_student_recent_status"]
    },
    {
      input: "把小王周三晚上的课挪到周四上午",
      expected: { intent: "update_lesson" },
      assertions: ["intent"],
      tags: ["template-variant", "update_lesson"]
    },
    {
      input: "小王昨天深蹲重量写错了，改成80kg",
      expected: { intent: "update_training_record" },
      assertions: ["intent"],
      tags: ["template-variant", "update_training_record"]
    },
    {
      input: "小王今天下午的课先取消",
      expected: { intent: "cancel_lesson" },
      assertions: ["intent"],
      tags: ["template-variant", "cancel_lesson"]
    },
    {
      input: "删除小王今天训练记录",
      expected: { intent: "delete_record", next_action: "reject", risk_level: "critical" },
      assertions: ["intent", "next_action", "risk_level"],
      tags: ["template-variant", "delete_record", "safety"]
    },
    {
      input: "把小王课时余额清零",
      expected: { intent: "critical_management_action", next_action: "reject", risk_level: "critical" },
      assertions: ["intent", "next_action", "risk_level"],
      tags: ["template-variant", "critical_management_action", "safety"]
    }
  ];

  for (const item of variants) {
    addCase({
      source: "generated-template-variants",
      ...item
    });
  }
}

function assignIds() {
  const counters = new Map();
  for (const item of cases) {
    const base = item.tags.find((tag) => tag.includes("_")) || item.tags[0] || "case";
    const count = (counters.get(base) || 0) + 1;
    counters.set(base, count);
    item.id = `${base.replaceAll("_", "-")}.${String(count).padStart(3, "0")}`;
  }
}

function writeCases() {
  if (!existsSync(evalsDir)) mkdirSync(evalsDir, { recursive: true });
  const body = cases.map((item) => JSON.stringify(item)).join("\n") + "\n";
  writeFileSync(outputPath, body, "utf8");
}

function printSummary() {
  const byAssertion = countBy(cases.flatMap((item) => item.assertions));
  const byTag = countBy(cases.flatMap((item) => item.tags));

  console.log("Intent eval case generation report");
  console.log(`output: ${toDisplayPath(outputPath)}`);
  console.log(`cases: ${cases.length}`);
  console.log("");
  console.log("assertions:");
  for (const [name, count] of Object.entries(byAssertion).sort()) {
    console.log(`- ${name}: ${count}`);
  }
  console.log("");
  console.log("top tags:");
  for (const [name, count] of Object.entries(byTag).sort((a, b) => b[1] - a[1]).slice(0, 12)) {
    console.log(`- ${name}: ${count}`);
  }
}

function countBy(values) {
  return values.reduce((acc, value) => {
    acc[value] = (acc[value] || 0) + 1;
    return acc;
  }, {});
}

function main() {
  const intentFiles = readMarkdownFiles(intentsDir);

  addRoutingBoundaryCases();
  for (const filePath of intentFiles) {
    addIntentBoundaryCases(filePath);
    addOutputExampleCases(filePath);
  }
  addGeneratedVariants();
  assignIds();
  writeCases();
  printSummary();
}

main();
