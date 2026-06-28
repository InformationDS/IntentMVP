import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { appendFile, mkdir, readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
loadLocalEnv(join(__dirname, ".env"));

const publicDir = join(__dirname, "public");
const dataDir = join(__dirname, "data");
const eventsPath = join(dataDir, "intent-events.jsonl");

const PORT = Number(process.env.PORT || 5178);
const MODEL = process.env.LLM_MODEL || "gpt-4.1-mini";
const LLM_API_TYPE = process.env.LLM_API_TYPE || "responses";
const LLM_BASE_URL = (process.env.LLM_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const LLM_API_KEY = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || "";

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
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

const intentLibrary = [
  {
    intent: "schedule_lesson",
    label: "安排课程",
    description: "为某个学员安排一节当天或未来课程。",
    required_slots: ["student_name", "datetime"],
    examples: ["给小王安排今天的课", "明天下午三点给李雷排一节臀腿课"]
  },
  {
    intent: "record_training",
    label: "记录训练",
    description: "记录学员已经完成的训练、动作、重量、组数、次数或状态。",
    required_slots: ["student_name", "training_date"],
    examples: ["小王今天深蹲60kg 5组5次", "记录一下李雷今天练了胸"]
  },
  {
    intent: "query_schedule",
    label: "查询课程",
    description: "查询课程数量、某天安排、某个学员是否有课。",
    required_slots: [],
    examples: ["今天有多少节课", "小王今天有课吗", "查一下明天的课"]
  },
  {
    intent: "query_student_recent_status",
    label: "查询学员近况",
    description: "查询某个学员最近训练表现、出勤、进步、上次训练情况。",
    required_slots: ["student_name"],
    examples: ["看一下小王最近训练怎么样", "小王上次练腿是什么时候"]
  },
  {
    intent: "update_lesson",
    label: "修改课程",
    description: "修改已存在课程的时间、内容、地点或备注。",
    required_slots: ["student_name"],
    examples: ["把小王今天的课改到明天晚上", "李雷周五的课换成上肢"]
  },
  {
    intent: "cancel_lesson",
    label: "取消课程",
    description: "取消某个学员或某个时间范围内的课程。",
    required_slots: [],
    examples: ["取消小王今天下午的课", "把明天所有课都取消"]
  },
  {
    intent: "delete_record",
    label: "删除记录",
    description: "删除训练、课程、学员档案或历史数据。",
    required_slots: [],
    examples: ["删掉小王上周的训练记录"]
  },
  {
    intent: "unknown",
    label: "无法判断",
    description: "无法稳定归类到现有意图库，或用户只是在闲聊。",
    required_slots: [],
    examples: ["今天天气不错", "小王这个人怎么样"]
  }
];

const allowedIntents = new Set(intentLibrary.map((item) => item.intent));
const dangerousIntents = new Set(["cancel_lesson", "delete_record"]);

const dangerousPatterns = [
  { name: "cancel", level: "high", pattern: /(取消|不约了|不上了|撤销|作废).{0,12}(课|课程|预约|安排)/ },
  { name: "delete", level: "critical", pattern: /(删除|删掉|清空|抹掉|移除).{0,16}(记录|数据|课程|课|学员|档案)/ },
  { name: "batch", level: "high", pattern: /(全部|所有|一整天|今天的课|明天的课|本周).{0,12}(取消|删除|清空|改到|改成)/ },
  { name: "overwrite", level: "high", pattern: /(覆盖|替换|重置|恢复).{0,16}(记录|数据|课程|安排)/ }
];

const valuePatterns = [
  { name: "negative_weight", pattern: /-\s*\d+(\.\d+)?\s*(kg|公斤|千克)/i, message: "重量不能为负数" },
  { name: "negative_sets_or_reps", pattern: /-\s*\d+\s*(组|次)/, message: "组数或次数不能为负数" },
  { name: "suspicious_duration", pattern: /(\d{4,})\s*(分钟|min)/i, message: "课程时长异常，需要确认" }
];

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function jsonResponse(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body)
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function buildSystemPrompt() {
  return [
    "你是一个面向健身教练日常工作的意图识别 Agent。",
    "你的任务是把教练的一句自然语言，映射到固定意图库，并抽取结构化字段。",
    "只能从给定 intent 中选择，不允许创造新的 intent。",
    "时间词例如今天、明天、最近只作为槽位，不应该单独决定查询意图。",
    "如果用户说“给某某安排今天的课”，这是安排课程，不是查询今天课程。",
    "如果缺少执行所需字段，要设置 next_action=ask_clarification 并给出追问。",
    "如果涉及取消、删除、批量修改，仍要识别真实意图，但 risk_level 至少为 high。",
    "必须只输出 JSON，不要输出 Markdown。"
  ].join("\n");
}

function buildUserPrompt(text) {
  return JSON.stringify({
    input: text,
    intent_library: intentLibrary,
    output_schema: {
      intent: "one of allowed intents",
      confidence: "number from 0 to 1",
      reason: "short Chinese reason",
      slots: {
        student_name: "string|null",
        datetime: "string|null",
        training_date: "string|null",
        course_type: "string|null",
        duration_minutes: "number|null",
        exercises: [
          {
            name: "string",
            weight_kg: "number|null",
            sets: "number|null",
            reps: "number|null"
          }
        ],
        query_range: "string|null",
        note: "string|null"
      },
      missing_fields: ["string"],
      needs_clarification: "boolean",
      clarification_question: "string|null",
      next_action: "ask_clarification|create_lesson|create_training_record|query_schedule|query_student_status|update_lesson|cancel_lesson|delete_record|reject",
      risk_level: "low|medium|high|critical"
    }
  });
}

async function callLlm(text) {
  if (!LLM_API_KEY) {
    return {
      provider: "mock",
      output: mockInterpret(text),
      warning: "未设置 LLM_API_KEY，当前使用本地 mock，仅用于跑通界面和校验流程。"
    };
  }

  if (LLM_API_TYPE === "chat_completions") {
    return callChatCompletions(text);
  }

  return callResponsesApi(text);
}

async function callResponsesApi(text) {
  const response = await fetch(`${LLM_BASE_URL}/responses`, {
    method: "POST",
    headers: {
      "authorization": `Bearer ${LLM_API_KEY}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model: MODEL,
      input: [
        { role: "system", content: buildSystemPrompt() },
        { role: "user", content: buildUserPrompt(text) }
      ],
      text: {
        format: {
          type: "json_object"
        }
      },
      temperature: 0.1
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LLM request failed: ${response.status} ${errorText}`);
  }

  const data = await response.json();
  const rawText = data.output_text || extractOutputText(data);
  return {
    provider: "responses",
    model: MODEL,
    raw: rawText,
    output: JSON.parse(rawText)
  };
}

async function callChatCompletions(text) {
  const response = await fetch(`${LLM_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "authorization": `Bearer ${LLM_API_KEY}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: "system", content: buildSystemPrompt() },
        { role: "user", content: buildUserPrompt(text) }
      ],
      response_format: { type: "json_object" },
      temperature: 0.1
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LLM request failed: ${response.status} ${errorText}`);
  }

  const data = await response.json();
  const rawText = data.choices?.[0]?.message?.content;
  if (!rawText) {
    throw new Error("LLM response did not include choices[0].message.content");
  }

  return {
    provider: "chat_completions",
    model: MODEL,
    raw: rawText,
    output: JSON.parse(rawText)
  };
}

function extractOutputText(data) {
  const message = data.output?.find((item) => item.type === "message");
  const textPart = message?.content?.find((item) => item.type === "output_text");
  if (!textPart?.text) {
    throw new Error("LLM response did not include output_text");
  }
  return textPart.text;
}

function mockInterpret(text) {
  const studentName = extractStudentName(text);

  let intent = "unknown";
  let nextAction = "reject";
  if (/(取消|不上了|不约了|撤销)/.test(text)) {
    intent = "cancel_lesson";
    nextAction = "cancel_lesson";
  } else if (/(删除|删掉|清空|抹掉)/.test(text)) {
    intent = "delete_record";
    nextAction = "delete_record";
  } else if (/(改到|改成|推迟|提前|换成)/.test(text)) {
    intent = "update_lesson";
    nextAction = "update_lesson";
  } else if (/(安排|排课|预约|约).*(课|课程|训练)/.test(text) || /(给).*(安排|排).*(课)/.test(text)) {
    intent = "schedule_lesson";
    nextAction = "create_lesson";
  } else if (/(记录|练了|完成|打卡|深蹲|卧推|硬拉|\d+\s*(kg|公斤|组|次))/i.test(text)) {
    intent = "record_training";
    nextAction = "create_training_record";
  } else if (/(多少|几节|哪些|有没有|有课吗|查一下).*(课|课程)|今天有多少节课/.test(text)) {
    intent = "query_schedule";
    nextAction = "query_schedule";
  } else if (/(最近|上次|怎么样|进步|状态)/.test(text)) {
    intent = "query_student_recent_status";
    nextAction = "query_student_status";
  }

  const missing = [];
  if (["schedule_lesson", "record_training", "query_student_recent_status", "update_lesson"].includes(intent) && !studentName) {
    missing.push("student_name");
  }
  if (intent === "schedule_lesson" && !/(今天|明天|后天|周|星期|\d+点|上午|下午|晚上)/.test(text)) {
    missing.push("datetime");
  }
  if (intent === "schedule_lesson" && !/(\d+点|上午|下午|晚上|中午|早上)/.test(text)) {
    missing.push("start_time");
  }

  return {
    intent,
    confidence: intent === "unknown" ? 0.35 : 0.74,
    reason: "本地 mock 根据动词和对象词粗略判断；真实测试请设置 OPENAI_API_KEY。",
    slots: {
      student_name: studentName,
      datetime: /(今天|明天|后天|周[一二三四五六日天]|星期[一二三四五六日天]|上午|下午|晚上|\d+点)/.test(text)
        ? text.match(/今天|明天|后天|周[一二三四五六日天]|星期[一二三四五六日天]|上午|下午|晚上|\d+点/g)?.join(" ")
        : null,
      training_date: /(今天|昨天|前天)/.test(text) ? text.match(/今天|昨天|前天/)?.[0] : null,
      course_type: text.match(/(臀腿|上肢|下肢|胸|背|腿|核心|康复|拉伸)课?/)?.[0] || null,
      duration_minutes: Number(text.match(/(\d+)\s*(分钟|min)/i)?.[1]) || null,
      exercises: extractExercises(text),
      query_range: text.match(/最近|上次|本周|今天|明天/)?.[0] || null,
      note: null
    },
    missing_fields: missing,
    needs_clarification: missing.length > 0,
    clarification_question: missing.length > 0 ? `还缺少：${missing.join("、")}。请补充后再执行。` : null,
    next_action: missing.length > 0 ? "ask_clarification" : nextAction,
    risk_level: dangerousIntents.has(intent) ? "high" : "low"
  };
}

function extractStudentName(text) {
  const patterns = [
    /给\s*([\u4e00-\u9fa5A-Za-z]{1,8}?)\s*(?:安排|排课|预约|记录|取消|改到|改成|换成|排|约)/,
    /(?:看一下|查一下|看看)\s*([\u4e00-\u9fa5A-Za-z]{1,8}?)\s*(?:最近|上次|今天|明天|的)/,
    /(?:取消|删除|删掉|记录)\s*([\u4e00-\u9fa5A-Za-z]{1,8}?)\s*(?:今天|明天|上周|本周|的)/,
    /^([\u4e00-\u9fa5A-Za-z]{1,8}?)\s*(?:今天|昨天|明天|最近|上次|深蹲|卧推|硬拉|练)/
  ];
  for (const pattern of patterns) {
    const matched = text.match(pattern)?.[1];
    if (matched && !["今天", "明天", "后天", "最近", "上次", "安排", "取消", "删除"].includes(matched)) {
      return matched;
    }
  }
  return null;
}

function extractExercises(text) {
  const names = ["深蹲", "卧推", "硬拉", "划船", "推举", "引体", "腿举", "臀桥"];
  return names
    .filter((name) => text.includes(name))
    .map((name) => ({
      name,
      weight_kg: Number(text.match(new RegExp(`${name}.{0,8}?(\\d+(?:\\.\\d+)?)\\s*(?:kg|公斤|千克)`, "i"))?.[1]) || null,
      sets: Number(text.match(/(\d+)\s*组/)?.[1]) || null,
      reps: Number(text.match(/(\d+)\s*次/)?.[1]) || null
    }));
}

function validateAgentOutput(output) {
  const issues = [];
  if (!output || typeof output !== "object") {
    return [{ level: "critical", message: "LLM 输出不是对象" }];
  }
  if (!allowedIntents.has(output.intent)) {
    issues.push({ level: "critical", message: `未知 intent: ${output.intent}` });
  }
  if (typeof output.confidence !== "number" || output.confidence < 0 || output.confidence > 1) {
    issues.push({ level: "high", message: "confidence 必须是 0 到 1 的数字" });
  }
  if (!output.slots || typeof output.slots !== "object") {
    issues.push({ level: "high", message: "缺少 slots 对象" });
  }
  if (!Array.isArray(output.missing_fields)) {
    issues.push({ level: "medium", message: "missing_fields 必须是数组" });
  }
  return issues;
}

function runSafetyChecks(text, agentOutput) {
  const matches = [];
  for (const rule of dangerousPatterns) {
    if (rule.pattern.test(text)) {
      matches.push({
        type: "dangerous_text_pattern",
        name: rule.name,
        level: rule.level,
        message: `命中危险动作规则：${rule.name}`
      });
    }
  }
  for (const rule of valuePatterns) {
    if (rule.pattern.test(text)) {
      matches.push({
        type: "invalid_value_pattern",
        name: rule.name,
        level: "high",
        message: rule.message
      });
    }
  }
  if (dangerousIntents.has(agentOutput.intent)) {
    matches.push({
      type: "dangerous_intent",
      name: agentOutput.intent,
      level: agentOutput.intent === "delete_record" ? "critical" : "high",
      message: "该 intent 属于危险操作，执行前必须二次确认"
    });
  }
  if (agentOutput.confidence < 0.65) {
    matches.push({
      type: "low_confidence",
      name: "confidence",
      level: "medium",
      message: "LLM 置信度偏低，建议追问或人工确认"
    });
  }

  const highest = matches.some((item) => item.level === "critical")
    ? "critical"
    : matches.some((item) => item.level === "high")
      ? "high"
      : matches.some((item) => item.level === "medium")
        ? "medium"
        : "low";

  return {
    risk_level: highest,
    requires_confirmation: ["high", "critical"].includes(highest),
    passed: highest === "low" || highest === "medium",
    matches
  };
}

async function handleInterpret(req, res) {
  try {
    const { text } = await readJson(req);
    if (!text || typeof text !== "string" || text.trim().length === 0) {
      return jsonResponse(res, 400, { error: "text is required" });
    }

    const llm = await callLlm(text.trim());
    const output = normalizeAgentOutput(llm.output);
    const schemaIssues = validateAgentOutput(output);
    const safety = runSafetyChecks(text.trim(), output);
    const result = {
      input: text.trim(),
      timestamp: new Date().toISOString(),
      llm: {
        provider: llm.provider,
        model: llm.model || null,
        warning: llm.warning || null
      },
      agent_output: output,
      schema_issues: schemaIssues,
      safety,
      execution_decision: decideExecution(output, schemaIssues, safety)
    };

    await persistEvent(result);
    return jsonResponse(res, 200, result);
  } catch (error) {
    return jsonResponse(res, 500, {
      error: error.message,
      hint: "如果要测试真实 LLM，请设置 OPENAI_API_KEY；否则后端会使用 mock。"
    });
  }
}

function normalizeAgentOutput(output) {
  return {
    intent: output.intent || "unknown",
    confidence: Number(output.confidence ?? 0),
    reason: output.reason || "",
    slots: {
      student_name: output.slots?.student_name ?? null,
      datetime: output.slots?.datetime ?? null,
      training_date: output.slots?.training_date ?? null,
      course_type: output.slots?.course_type ?? null,
      duration_minutes: output.slots?.duration_minutes ?? null,
      exercises: Array.isArray(output.slots?.exercises) ? output.slots.exercises : [],
      query_range: output.slots?.query_range ?? null,
      note: output.slots?.note ?? null
    },
    missing_fields: Array.isArray(output.missing_fields) ? output.missing_fields : [],
    needs_clarification: Boolean(output.needs_clarification),
    clarification_question: output.clarification_question ?? null,
    next_action: output.next_action || "reject",
    risk_level: output.risk_level || "low"
  };
}

function decideExecution(output, schemaIssues, safety) {
  if (schemaIssues.some((issue) => issue.level === "critical" || issue.level === "high")) {
    return {
      status: "blocked",
      reason: "LLM 输出结构不符合后端约束"
    };
  }
  if (safety.requires_confirmation) {
    return {
      status: "requires_confirmation",
      reason: "命中危险动作或高风险规则，不能直接执行"
    };
  }
  if (output.needs_clarification || output.next_action === "ask_clarification") {
    return {
      status: "ask_clarification",
      reason: output.clarification_question || "信息不足，需要追问"
    };
  }
  if (output.intent === "unknown" || output.next_action === "reject") {
    return {
      status: "rejected",
      reason: "无法稳定映射到现有意图库"
    };
  }
  return {
    status: "ready",
    reason: "可以交给后端工具执行或写入数据库"
  };
}

async function persistEvent(result) {
  await mkdir(dataDir, { recursive: true });
  await appendFile(eventsPath, `${JSON.stringify(result)}\n`, "utf8");
}

async function handleStatic(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const requested = requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname;
  const normalized = normalize(requested).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(publicDir, normalized);

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) throw new Error("Not a file");
    const content = await readFile(filePath);
    res.writeHead(200, {
      "content-type": mimeTypes[extname(filePath)] || "application/octet-stream",
      "content-length": content.length
    });
    res.end(content);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}

const server = createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/api/interpret") {
    await handleInterpret(req, res);
    return;
  }
  if (req.method === "GET") {
    await handleStatic(req, res);
    return;
  }
  jsonResponse(res, 405, { error: "Method not allowed" });
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use.`);
    console.error("Close the previous server terminal, or change PORT in .env, for example: PORT=5179");
    process.exit(1);
  }
  throw error;
});

server.listen(PORT, () => {
  console.log(`Intent MVP running at http://localhost:${PORT}`);
  console.log(LLM_API_KEY ? `LLM provider: ${LLM_API_TYPE} ${LLM_BASE_URL} (${MODEL})` : "LLM provider: local mock, set LLM_API_KEY for real LLM testing");
});
