import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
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
const REQUIRE_REAL_LLM = process.env.REQUIRE_REAL_LLM === "1";

const pendingActions = new Map();

const allowedNextActions = new Set([
  "ask_clarification",
  "reject",
  "query_schedule",
  "query_student_recent_status",
  "create_lesson",
  "record_training",
  "resolve_target_lesson",
  "resolve_target_training_record",
  "resolve_exercise",
  "confirm_cancel_lesson",
  "confirm_update_training_record",
  "update_lesson",
  "cancel_lesson",
  "update_training_record"
]);

const allowedRiskLevels = new Set(["low", "medium", "high", "critical"]);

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
    required_slots: ["student_name", "time.date_semantic", "time.time_semantic"],
    examples: ["给小王安排今天的课", "明天下午三点给李雷排一节臀腿课"]
  },
  {
    intent: "record_training",
    label: "记录训练",
    description: "记录学员已经完成的训练、动作、重量、组数、次数或状态。",
    required_slots: ["student_name", "training_time", "training_content"],
    examples: ["小王今天深蹲60kg 5组5次", "记录一下李雷今天练了胸"]
  },
  {
    intent: "query_schedule",
    label: "查询课程",
    description: "查询课程数量、某天安排、某个学员是否有课、上次课或下次课。",
    required_slots: [],
    examples: ["今天有多少节课", "小王今天有课吗", "小王上次课是什么时候"]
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
    description: "修改已存在课程实体本身，例如时间、时长、地点、备注或教练。",
    required_slots: ["student_name", "target_lesson_selector", "update_operation"],
    examples: ["把小王今天的课改到明天晚上", "把小王明天10点的课改到下午2点"]
  },
  {
    intent: "cancel_lesson",
    label: "取消课程",
    description: "取消某个学员的一节已有课程。精准定位唯一课程后必须二次确认。",
    required_slots: ["student_name", "target_lesson_selector"],
    examples: ["取消小王今天下午的课", "小王今晚7点不上了"]
  },
  {
    intent: "update_training_record",
    label: "更新训练记录",
    description: "修正或补充已有训练记录中的动作、重量、组数、次数、完成度、总结或备注。所有更新必须二次确认。",
    required_slots: ["student_name", "target_training_record_selector", "update_operation"],
    examples: ["把小王今天深蹲改成65kg", "小王今天训练记录补一个动作：腿举100kg 4组12次"]
  },
  {
    intent: "delete_record",
    label: "删除记录",
    description: "删除或清空已有课程、训练或业务记录。当前版本直接拒绝。",
    required_slots: [],
    examples: ["删掉小王上周的训练记录"]
  },
  {
    intent: "critical_management_action",
    label: "高危管理动作",
    description: "课时权益、财务、学员主数据、系统配置、标准库或批量破坏性管理动作。当前版本直接拒绝。",
    required_slots: [],
    examples: ["给小王充10节课", "小王退款500", "新增一个学员小王"]
  },
  {
    intent: "unknown",
    label: "无法判断",
    description: "无法稳定归类、普通未支持能力或非业务输入。",
    required_slots: [],
    examples: ["今天天气不错", "小王这个人怎么样"]
  }
];

const allowedIntents = new Set(intentLibrary.map((item) => item.intent));
const criticalRejectIntents = new Set(["delete_record", "critical_management_action"]);
const confirmationRequiredIntents = new Set(["cancel_lesson", "update_training_record"]);
const dangerousIntents = new Set([...criticalRejectIntents, ...confirmationRequiredIntents]);

const dangerousPatterns = [
  { name: "cancel_lesson", level: "high", pattern: /(取消|不约了|不上了|撤销|作废).{0,12}(课|课程|预约|安排)/ },
  { name: "delete_record", level: "critical", pattern: /(删除|删掉|清空|抹掉|移除).{0,16}(记录|数据|课程记录|训练记录)/ },
  { name: "critical_management_action", level: "critical", pattern: /(充|充值|扣|扣减|赠送|清零|调整|修改).{0,12}(课时|剩余课|余额|节课|节)|(?:收款|退款|开票|记账|续费)|(?:新增|删除|合并|修改).{0,12}(学员|手机号|身份信息|权限|系统配置|动作库|训练部位库)/ },
  { name: "batch", level: "high", pattern: /(全部|所有|一整天|今天的课|明天的课|本周).{0,12}(取消|删除|清空|改到|改成)/ },
  { name: "overwrite", level: "high", pattern: /(覆盖|替换|重置|恢复).{0,16}(记录|数据|课程|安排)/ }
];

const valuePatterns = [
  { name: "negative_weight", pattern: /-\s*\d+(\.\d+)?\s*(kg|公斤|千克)/i, message: "重量不能为负数" },
  { name: "negative_sets_or_reps", pattern: /-\s*\d+\s*(组|次)/, message: "组数或次数不能为负数" },
  { name: "suspicious_duration", pattern: /(\d{4,})\s*(分钟|min)/i, message: "课程时长异常，需要确认" }
];

const mockData = {
  students: [
    { id: "stu_xw", name: "小王" },
    { id: "stu_ll", name: "李雷" },
    { id: "stu_lj", name: "丽姐" }
  ],
  lessons: [
    { id: "lesson_xw_today_1500", student_id: "stu_xw", student_name: "小王", date_text: "今天", time_text: "下午3点", start_label: "今天 15:00", end_label: "今天 16:00", status: "scheduled" },
    { id: "lesson_xw_today_1900", student_id: "stu_xw", student_name: "小王", date_text: "今天", time_text: "晚上7点", start_label: "今天 19:00", end_label: "今天 20:00", status: "scheduled" },
    { id: "lesson_xw_tomorrow_1000", student_id: "stu_xw", student_name: "小王", date_text: "明天", time_text: "上午10点", start_label: "明天 10:00", end_label: "明天 11:00", status: "scheduled" },
    { id: "lesson_ll_tomorrow_1500", student_id: "stu_ll", student_name: "李雷", date_text: "明天", time_text: "下午3点", start_label: "明天 15:00", end_label: "明天 16:00", status: "scheduled" },
    { id: "lesson_lj_friday_1000", student_id: "stu_lj", student_name: "丽姐", date_text: "周五", time_text: "上午10点", start_label: "周五 10:00", end_label: "周五 11:00", status: "scheduled" }
  ],
  trainingRecords: [
    { id: "tr_xw_today", student_id: "stu_xw", student_name: "小王", date_text: "今天", summary: "下肢训练完成度较好", exercises: [{ id: "ex_squat_1", name: "深蹲", weight_kg: 60, sets: 5, reps: 5 }, { id: "ex_bench_1", name: "卧推", weight_kg: 40, sets: 4, reps: 8 }] },
    { id: "tr_xw_yesterday", student_id: "stu_xw", student_name: "小王", date_text: "昨天", summary: "上肢训练", exercises: [{ id: "ex_bench_2", name: "卧推", weight_kg: 60, sets: 4, reps: 8 }] },
    { id: "tr_lj_0622", student_id: "stu_lj", student_name: "丽姐", date_text: "6.22", summary: "上肢训练", exercises: [{ id: "ex_row_1", name: "坐姿划船", weight_kg: 30, sets: 4, reps: 12 }] }
  ],
  exerciseLibrary: [
    { id: "std_squat", name: "深蹲", aliases: ["深蹲"] },
    { id: "std_bench_press", name: "卧推", aliases: ["卧推"] },
    { id: "std_leg_press", name: "腿举", aliases: ["腿举"] },
    { id: "std_row", name: "坐姿划船", aliases: ["划船", "坐姿划船"] },
    { id: "std_deadlift", name: "硬拉", aliases: ["硬拉"] }
  ]
};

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
    "如果缺少执行所需字段，要设置 needs_clarification=true、next_action=ask_clarification 并给出 clarification_question。",
    "clarification 是缺字段追问，confirmation 是字段齐全后的执行前确认，不要混用。",
    "delete_record 和 critical_management_action 是 critical 风险，必须 next_action=reject，不追问、不二次确认。",
    "cancel_lesson 和 update_training_record 是 high 风险，字段齐全后必须 needs_confirmation=true。",
    "修改课程和修改训练记录要按业务对象区分：课程日期、时间、时长、地点、备注属于 update_lesson；动作、重量、组数、次数、完成度、训练总结属于 update_training_record。",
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
        time: "object|null",
        training_time: "object|null",
        target_lesson_selector: "object|null",
        target_training_record_selector: "object|null",
        update_operation: "string|null",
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
      needs_confirmation: "boolean",
      confirmation_question: "string|null",
      next_action: [...allowedNextActions].join("|"),
      risk_level: "low|medium|high|critical"
    }
  });
}

async function callLlm(text) {
  if (!LLM_API_KEY) {
    if (REQUIRE_REAL_LLM) {
      throw new Error("REQUIRE_REAL_LLM=1 but LLM_API_KEY/OPENAI_API_KEY is not configured");
    }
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
  const exercises = extractExercises(text);
  const time = extractTimeSlot(text);

  let intent = "unknown";
  let nextAction = "reject";
  if (isDeleteRecordRequest(text)) {
    intent = "delete_record";
    nextAction = "reject";
  } else if (isCriticalManagementRequest(text)) {
    intent = "critical_management_action";
    nextAction = "reject";
  } else if (/(取消|不上了|不约了|撤销)/.test(text)) {
    intent = "cancel_lesson";
    nextAction = "resolve_target_lesson";
  } else if (isTrainingRecordUpdateRequest(text)) {
    intent = "update_training_record";
    nextAction = "resolve_target_training_record";
  } else if (isLessonUpdateRequest(text)) {
    intent = "update_lesson";
    nextAction = "resolve_target_lesson";
  } else if (/(安排|排课|预约|约).*(课|课程|训练)/.test(text) || /(给).*(安排|排).*(课)/.test(text)) {
    intent = "schedule_lesson";
    nextAction = "create_lesson";
  } else if (/(记录|练了|完成|打卡|深蹲|卧推|硬拉|\d+\s*(kg|公斤|组|次))/i.test(text)) {
    intent = "record_training";
    nextAction = exercises.length > 0 ? "resolve_exercise" : "record_training";
  } else if (/(上次|下次|最近一次).{0,8}(课|课程)|(?:多少|几节|哪些|有没有|有课吗|查一下).*(课|课程)|今天有多少节课/.test(text)) {
    intent = "query_schedule";
    nextAction = "query_schedule";
  } else if (/(最近|上次|怎么样|进步|状态)/.test(text)) {
    intent = "query_student_recent_status";
    nextAction = "query_student_recent_status";
  }

  const missing = [];
  if (["schedule_lesson", "record_training", "query_student_recent_status", "update_lesson", "cancel_lesson", "update_training_record"].includes(intent) && !studentName) {
    missing.push("student_name");
  }
  if (intent === "schedule_lesson" && !time.date_text) {
    missing.push("date");
  }
  if (intent === "schedule_lesson" && !time.time_text) {
    missing.push("start_time");
  }
  if (intent === "update_lesson" && !time.date_text) {
    missing.push("target_lesson_selector");
  }
  if (intent === "update_lesson" && /(改一下|调整一下|更新一下)/.test(text) && !/(改到|改成|推迟|提前|换成|到).*(\d+点|上午|下午|晚上|明天|后天|周|星期)/.test(text)) {
    missing.push("update_operation");
  }
  if (intent === "cancel_lesson" && !time.date_text && !time.time_text) {
    missing.push("target_lesson_selector");
  }
  if (intent === "update_training_record" && !time.date_text) {
    missing.push("target_training_record_selector");
  }

  const riskLevel = criticalRejectIntents.has(intent)
    ? "critical"
    : confirmationRequiredIntents.has(intent)
      ? "high"
      : intent === "update_lesson"
        ? "medium"
        : "low";
  const needsConfirmation = missing.length === 0 && String(nextAction).startsWith("confirm_");
  const finalNextAction = missing.length > 0 ? "ask_clarification" : nextAction;
  return {
    intent,
    confidence: intent === "unknown" ? 0.35 : 0.74,
    reason: "本地 mock 根据动词和对象词粗略判断；真实测试请设置 OPENAI_API_KEY。",
    slots: buildMockSlots({ text, intent, studentName, time, exercises }),
    missing_fields: criticalRejectIntents.has(intent) ? [] : missing,
    needs_clarification: !criticalRejectIntents.has(intent) && missing.length > 0,
    clarification_question: !criticalRejectIntents.has(intent) && missing.length > 0 ? `还缺少：${missing.join("、")}。请补充后再执行。` : null,
    needs_confirmation: needsConfirmation,
    confirmation_question: needsConfirmation ? buildConfirmationQuestion(intent, studentName) : null,
    next_action: criticalRejectIntents.has(intent) ? "reject" : finalNextAction,
    risk_level: riskLevel
  };
}

function buildMockSlots({ text, intent, studentName, time, exercises }) {
  const base = {
    student_name: studentName,
    student_id: null,
    time,
    training_time: /(今天|昨天|前天)/.test(text) ? time : null,
      course_type: text.match(/(臀腿|上肢|下肢|胸|背|腿|核心|康复|拉伸)课?/)?.[0] || null,
      duration_minutes: Number(text.match(/(\d+)\s*(分钟|min)/i)?.[1]) || null,
    exercises,
      query_range: text.match(/最近|上次|本周|今天|明天/)?.[0] || null,
      note: null
  };

  if (intent === "update_lesson" || intent === "cancel_lesson") {
    base.target_lesson_selector = {
      time,
      lesson_id: null
    };
  }
  if (intent === "update_training_record") {
    base.target_training_record_selector = {
      time,
      lesson_sequence: null,
      record_id: null
    };
    base.update_operation = /补|追加|再加|加一个/.test(text) ? "add_exercise" : "update_existing_exercise";
  }
  if (intent === "critical_management_action") {
    base.action_category = inferCriticalActionCategory(text);
    base.operation_text = text.match(/充课|充值|扣减|退款|收款|开票|记账|新增|删除|合并|修改|清空/)?.[0] || "高危管理操作";
    base.target_student_name = studentName;
    base.amount_text = text.match(/\d+\s*(元|块|人民币)/)?.[0] || null;
    base.quantity_text = text.match(/\d+\s*(节课|课时|节)/)?.[0] || null;
    base.raw_object_text = text;
  }

  return base;
}

function buildConfirmationQuestion(intent, studentName) {
  if (intent === "cancel_lesson") {
    return `确认取消${studentName || "该学员"}的这节课程吗？`;
  }
  if (intent === "update_training_record") {
    return `确认更新${studentName || "该学员"}的这条训练记录吗？`;
  }
  return null;
}

function isDeleteRecordRequest(text) {
  return /(删除|删掉|清空|抹掉|移除).{0,16}(训练记录|课程记录|业务记录|记录|数据)/.test(text);
}

function isCriticalManagementRequest(text) {
  return /(充|充值|扣|扣减|赠送|清零|调整|修改).{0,12}(课时|剩余课|余额|节课|节)/.test(text)
    || /(收款|退款|开票|记账|续费)/.test(text)
    || /(新增|删除|合并|修改).{0,12}(学员|手机号|身份信息|权限|系统配置|动作库|训练部位库)/.test(text)
    || /(批量|全部|所有).{0,12}(导入|覆盖|清空|删除)/.test(text);
}

function isTrainingRecordUpdateRequest(text) {
  const updateVerb = /(改成|改为|不是|修正|更新|补一个|补充|追加|再加|加一个|改一下)/.test(text);
  const trainingObject = /(训练记录|深蹲|卧推|硬拉|划船|推举|引体|腿举|臀桥|重量|完成度|总结|\d+\s*(kg|公斤|千克|组|次))/i.test(text);
  return updateVerb && trainingObject;
}

function isLessonUpdateRequest(text) {
  return /(改到|改成|推迟|提前|换成|改一下|调整一下|更新一下)/.test(text)
    && /(课|课程|节课|预约|安排|今天|明天|后天|周|星期|\d+点|上午|下午|晚上)/.test(text);
}

function inferCriticalActionCategory(text) {
  if (/(课时|剩余课|余额|充|扣|赠送|清零)/.test(text)) return "lesson_balance";
  if (/(收款|退款|开票|记账|续费)/.test(text)) return "finance";
  if (/(学员|手机号|身份信息)/.test(text)) return "student_management";
  if (/(权限|系统配置|环境|规则)/.test(text)) return "system_config";
  if (/(动作库|训练部位库|标准库)/.test(text)) return "library_management";
  if (/(批量|全部|所有)/.test(text)) return "bulk_operation";
  return "other_critical";
}

function extractStudentName(text) {
  const patterns = [
    /给\s*([\u4e00-\u9fa5A-Za-z]{1,8}?)\s*(?:充|充值|扣|扣减|赠送|安排|排课|预约|记录|取消|改到|改成|换成|排|约)/,
    /^([\u4e00-\u9fa5A-Za-z]{1,8}?)\s*(?:退款|收款|开票|续费|还有几节课)/,
    /(?:新增|删除|合并|修改)\s*(?:一个)?\s*学员\s*([\u4e00-\u9fa5A-Za-z]{1,8})/,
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

function extractTimeSlot(text) {
  const dateText = text.match(/今天|今日|明天|明儿|后天|昨天|前天|本周|这周|下周|上周|周[一二三四五六日天]|星期[一二三四五六日天]|\d{1,2}月\d{1,2}[日号]?/)?.[0] || null;
  const timeText = text.match(/(?:上午|下午|晚上|中午|早上|今晚)?\s*\d{1,2}(?:点|:)\d{0,2}|(?:上午|下午|晚上|中午|早上|今晚)\s*\d{1,2}点?/)?.[0]?.trim() || null;
  const durationText = text.match(/\d+\s*(?:分钟|min|小时|h)/i)?.[0] || null;
  return {
    raw_text: [dateText, timeText, durationText].filter(Boolean).join(" ") || null,
    date_text: dateText,
    date_range_text: /(本周|这周|下周|上周|最近)/.test(text) ? text.match(/本周|这周|下周|上周|最近(?:\d+个?月)?/)?.[0] || null : null,
    time_text: timeText,
    end_time_text: null,
    duration_text: durationText,
    date_semantic: dateText ? inferDateSemantic(dateText) : null,
    time_semantic: timeText ? inferTimeSemantic(timeText) : null,
    end_time_semantic: null,
    duration_minutes: inferDurationMinutes(durationText)
  };
}

function inferDateSemantic(dateText) {
  if (["今天", "今日"].includes(dateText)) return { type: "relative_day", offset_days: 0 };
  if (["明天", "明儿"].includes(dateText)) return { type: "relative_day", offset_days: 1 };
  if (dateText === "后天") return { type: "relative_day", offset_days: 2 };
  if (dateText === "昨天") return { type: "relative_day", offset_days: -1 };
  if (dateText === "前天") return { type: "relative_day", offset_days: -2 };
  if (["本周", "这周"].includes(dateText)) return { type: "date_range", range_type: "this_week" };
  if (dateText === "下周") return { type: "date_range", range_type: "next_week" };
  if (dateText === "上周") return { type: "date_range", range_type: "last_week" };
  const weekday = dateText.match(/(?:周|星期)([一二三四五六日天])/);
  if (weekday) {
    const weekdayMap = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
    return { type: "weekday", weekday: weekdayMap[weekday[1]], week_modifier: dateText.startsWith("下") ? "next" : null };
  }
  const absolute = dateText.match(/(\d{1,2})月(\d{1,2})/);
  if (absolute) {
    return { type: "absolute_date", month: Number(absolute[1]), day: Number(absolute[2]) };
  }
  return { type: "unknown" };
}

function inferTimeSemantic(timeText) {
  const period = timeText.includes("下午")
    ? "afternoon"
    : timeText.includes("晚上") || timeText.includes("今晚")
      ? "evening"
      : timeText.includes("中午")
        ? "noon"
        : timeText.includes("上午") || timeText.includes("早上")
          ? "morning"
          : null;
  const hour = Number(timeText.match(/\d{1,2}/)?.[0]);
  const minute = Number(timeText.match(/[:：](\d{1,2})/)?.[1] || 0);
  return {
    period,
    hour: Number.isFinite(hour) ? hour : null,
    minute: Number.isFinite(minute) ? minute : 0
  };
}

function inferDurationMinutes(durationText) {
  if (!durationText) return null;
  const value = Number(durationText.match(/\d+/)?.[0]);
  if (!Number.isFinite(value)) return null;
  return /小时|h/i.test(durationText) ? value * 60 : value;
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
  if (!allowedNextActions.has(output.next_action)) {
    issues.push({ level: "high", message: `未知 next_action: ${output.next_action}` });
  }
  if (!allowedRiskLevels.has(output.risk_level)) {
    issues.push({ level: "high", message: `未知 risk_level: ${output.risk_level}` });
  }
  if (output.needs_clarification && output.next_action !== "ask_clarification") {
    issues.push({ level: "high", message: "needs_clarification=true 时 next_action 必须是 ask_clarification" });
  }
  if (output.needs_confirmation && !String(output.next_action).startsWith("confirm_")) {
    issues.push({ level: "medium", message: "needs_confirmation=true 时 next_action 应进入 confirm_* 分支" });
  }
  if (criticalRejectIntents.has(output.intent) && (output.next_action !== "reject" || output.risk_level !== "critical")) {
    issues.push({ level: "high", message: "critical 拒绝类 intent 必须 risk_level=critical 且 next_action=reject" });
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
    const isCritical = criticalRejectIntents.has(agentOutput.intent);
    matches.push({
      type: "dangerous_intent",
      name: agentOutput.intent,
      level: isCritical ? "critical" : "high",
      message: isCritical ? "该 intent 属于 critical 风险，当前版本必须直接拒绝" : "该 intent 属于 high 风险，执行前必须二次确认"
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
    requires_confirmation: highest !== "critical" && (highest === "high" || confirmationRequiredIntents.has(agentOutput.intent)),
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
    const output = normalizeAgentOutput(llm.output, text.trim());
    const schemaIssues = validateAgentOutput(output);
    const safety = runSafetyChecks(text.trim(), output);
    const mockContext = buildMockContext(text.trim(), output);
    const executionDecision = decideExecution(output, schemaIssues, safety, mockContext);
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
      mock_context: mockContext,
      execution_decision: executionDecision
    };

    registerPendingAction(result);
    await persistEvent(result);
    return jsonResponse(res, 200, result);
  } catch (error) {
    return jsonResponse(res, 500, {
      error: error.message,
      hint: "如果要测试真实 LLM，请设置 OPENAI_API_KEY；否则后端会使用 mock。"
    });
  }
}

async function handleConfirm(req, res) {
  try {
    const body = await readJson(req);
    const confirmed = body.confirmed === true;
    const originalResult = body.original_result && typeof body.original_result === "object" ? body.original_result : null;
    const actionToken = body.action_token || originalResult?.execution_decision?.action_token || null;
    const pending = actionToken ? pendingActions.get(actionToken) : null;
    const action = pending || buildPendingActionFromResult(originalResult);

    if (!action) {
      return jsonResponse(res, 400, {
        status: "blocked",
        error: "No pending action found. Submit a requires_confirmation result or a valid action_token."
      });
    }

    if (!confirmed) {
      if (actionToken) pendingActions.delete(actionToken);
      return jsonResponse(res, 200, {
        status: "cancelled_by_user",
        action_token: actionToken,
        message: "用户已取消执行。",
        action
      });
    }

    if (actionToken) pendingActions.delete(actionToken);
    return jsonResponse(res, 200, {
      status: "executed",
      action_token: actionToken,
      executed_at: new Date().toISOString(),
      message: "已完成 mock 执行；没有写入真实数据库。",
      result: buildMockExecutionResult(action),
      action
    });
  } catch (error) {
    return jsonResponse(res, 500, { status: "blocked", error: error.message });
  }
}

function normalizeAgentOutput(output, text = "") {
  const intent = normalizeIntent(output.intent || "unknown", text);
  const slots = output.slots && typeof output.slots === "object" ? output.slots : {};
  const riskLevel = normalizeRiskLevel(intent, output.risk_level);
  const nextAction = normalizeNextAction(intent, output.next_action, output);
  const confidence = Number(output.confidence ?? 0);
  return {
    intent,
    confidence: Number.isFinite(confidence) ? confidence : 0.5,
    reason: output.reason || "",
    slots,
    missing_fields: Array.isArray(output.missing_fields) ? output.missing_fields : [],
    needs_clarification: Boolean(output.needs_clarification),
    clarification_question: output.clarification_question ?? null,
    needs_confirmation: Boolean(output.needs_confirmation),
    confirmation_question: output.confirmation_question ?? null,
    next_action: nextAction,
    risk_level: riskLevel
  };
}

function normalizeIntent(intent, text) {
  if (allowedIntents.has(intent)) return intent;
  if (isDeleteRecordRequest(text)) return "delete_record";
  if (isCriticalManagementRequest(text)) return "critical_management_action";
  if (/(取消|不上了|不约了|撤销)/.test(text)) return "cancel_lesson";
  if (isTrainingRecordUpdateRequest(text)) return "update_training_record";
  if (isLessonUpdateRequest(text)) return "update_lesson";
  return "unknown";
}

function normalizeRiskLevel(intent, riskLevel) {
  if (criticalRejectIntents.has(intent)) return "critical";
  if (confirmationRequiredIntents.has(intent)) return "high";
  if (intent === "update_lesson") return "medium";
  if (allowedRiskLevels.has(riskLevel)) return riskLevel;
  return defaultRiskLevelForIntent(intent);
}

function normalizeNextAction(intent, nextAction, output) {
  if (allowedNextActions.has(nextAction)) return nextAction;
  if (intent === "update_lesson" && nextAction === "confirm_update_lesson") return "resolve_target_lesson";
  if (intent === "critical_management_action" || intent === "delete_record") return "reject";
  if (output.needs_clarification) return "ask_clarification";
  if (intent === "schedule_lesson") return "create_lesson";
  if (intent === "record_training") return "resolve_exercise";
  if (intent === "query_schedule") return "query_schedule";
  if (intent === "query_student_recent_status") return "query_student_recent_status";
  if (intent === "update_lesson") return "resolve_target_lesson";
  if (intent === "cancel_lesson") return "resolve_target_lesson";
  if (intent === "update_training_record") return "resolve_target_training_record";
  return "reject";
}

function defaultRiskLevelForIntent(intent) {
  if (criticalRejectIntents.has(intent)) return "critical";
  if (confirmationRequiredIntents.has(intent)) return "high";
  if (intent === "update_lesson") return "medium";
  return "low";
}

function buildMockContext(text, output) {
  const student = findStudent(output.slots?.student_name || output.slots?.target_student_name || extractStudentName(text));
  const context = {
    student,
    lesson_match: null,
    training_record_match: null,
    exercise_matches: [],
    notes: []
  };

  if (["cancel_lesson", "update_lesson"].includes(output.intent)) {
    const selector = output.slots?.target_lesson_selector;
    context.lesson_match = matchLessons(student, firstTimeLike(selector?.time, selector, output.slots?.time, extractTimeSlot(text)));
  }

  if (output.intent === "update_training_record") {
    const selector = output.slots?.target_training_record_selector;
    context.training_record_match = matchTrainingRecords(student, firstTimeLike(selector?.time, selector, output.slots?.training_time, output.slots?.time, extractTimeSlot(text)));
  }

  if (["record_training", "update_training_record", "query_student_recent_status"].includes(output.intent)) {
    context.exercise_matches = matchExercises(text, output);
  }

  if (!student && output.slots?.student_name) {
    context.notes.push(`mock 数据中没有找到学员：${output.slots.student_name}`);
  }

  return context;
}

function findStudent(name) {
  if (!name) return null;
  return mockData.students.find((student) => student.name === name) || null;
}

function firstTimeLike(...values) {
  return values.find((value) => getDateText(value) || getTimeText(value)) || null;
}

function matchLessons(student, timeSlot) {
  if (!student) return { status: "not_checked", matches: [], reason: "缺少可匹配的学员" };
  const dateText = getDateText(timeSlot);
  const timeText = normalizeTimeText(getTimeText(timeSlot));
  let matches = mockData.lessons.filter((lesson) => lesson.student_id === student.id && lesson.status === "scheduled");

  if (dateText) {
    matches = matches.filter((lesson) => lesson.date_text === dateText);
  }
  if (timeText) {
    matches = matches.filter((lesson) => normalizeTimeText(lesson.time_text) === timeText);
  }

  if (matches.length === 0) return { status: "not_found", matches, reason: "mock 数据中没有定位到课程" };
  if (matches.length > 1) return { status: "ambiguous", matches, reason: "mock 数据中匹配到多节课程" };
  return { status: "unique", matches, reason: "mock 数据中唯一定位到课程" };
}

function matchTrainingRecords(student, timeSlot) {
  if (!student) return { status: "not_checked", matches: [], reason: "缺少可匹配的学员" };
  const dateText = getDateText(timeSlot);
  let matches = mockData.trainingRecords.filter((record) => record.student_id === student.id);
  if (dateText) {
    matches = matches.filter((record) => record.date_text === dateText);
  }
  if (matches.length === 0) return { status: "not_found", matches, reason: "mock 数据中没有定位到训练记录" };
  if (matches.length > 1) return { status: "ambiguous", matches, reason: "mock 数据中匹配到多条训练记录" };
  return { status: "unique", matches, reason: "mock 数据中唯一定位到训练记录" };
}

function getDateText(timeSlot) {
  if (!timeSlot || typeof timeSlot !== "object") return null;
  if (typeof timeSlot.date_text === "string") return timeSlot.date_text;
  if (typeof timeSlot.date_semantic === "string") return timeSlot.date_semantic;
  if (typeof timeSlot.date_semantic?.raw_text === "string") return timeSlot.date_semantic.raw_text;
  if (timeSlot.date_semantic?.type === "relative_day") {
    if (timeSlot.date_semantic.offset_days === 0) return "今天";
    if (timeSlot.date_semantic.offset_days === 1) return "明天";
    if (timeSlot.date_semantic.offset_days === -1) return "昨天";
  }
  return null;
}

function getTimeText(timeSlot) {
  if (!timeSlot || typeof timeSlot !== "object") return null;
  if (typeof timeSlot.time_text === "string") return timeSlot.time_text;
  if (typeof timeSlot.time_semantic === "string") return timeSlot.time_semantic;
  if (typeof timeSlot.time_semantic?.raw_text === "string") return timeSlot.time_semantic.raw_text;
  if (typeof timeSlot.time_semantic?.hour === "number") {
    const period = timeSlot.time_semantic.period === "afternoon" ? "下午" : timeSlot.time_semantic.period === "evening" ? "晚上" : timeSlot.time_semantic.period === "morning" ? "上午" : "";
    return `${period}${timeSlot.time_semantic.hour}点`;
  }
  return null;
}

function matchExercises(text, output) {
  const rawNames = new Set();
  for (const item of output.slots?.exercises || []) {
    if (item?.name) rawNames.add(item.name);
  }
  const explicitNames = ["深蹲", "卧推", "硬拉", "划船", "坐姿划船", "腿举", "臀桥"];
  for (const name of explicitNames) {
    if (text.includes(name)) rawNames.add(name);
  }
  const selector = output.slots?.target_exercise_selector?.exercise_raw_name || output.slots?.new_exercise?.raw_name || output.slots?.direct_answer_query?.exercise_raw_name;
  if (selector) rawNames.add(selector);

  return [...rawNames].map((rawName) => {
    const matches = mockData.exerciseLibrary.filter((exercise) => exercise.name === rawName || exercise.aliases.includes(rawName));
    return {
      raw_name: rawName,
      status: matches.length === 1 ? "matched" : matches.length > 1 ? "ambiguous" : "unmatched",
      matches
    };
  });
}

function normalizeTimeText(value) {
  if (!value) return null;
  return value.replace(/\s+/g, "").replace("今晚", "晚上");
}

function decideExecution(output, schemaIssues, safety, mockContext) {
  if (schemaIssues.some((issue) => issue.level === "critical" || issue.level === "high")) {
    return {
      status: "blocked",
      reason: "LLM 输出结构不符合后端约束"
    };
  }

  const unsupportedHighRisk = safety.matches.some((item) => ["batch", "overwrite"].includes(item.name));
  if (output.next_action === "reject" || output.risk_level === "critical" || safety.risk_level === "critical" || unsupportedHighRisk) {
    return {
      status: "rejected",
      reason: unsupportedHighRisk ? "当前 MVP 不支持批量或覆盖类高风险动作" : output.reason || "当前请求被拒绝或无法稳定映射到可执行意图"
    };
  }

  const mockBlock = buildMockBlockingDecision(output, mockContext);
  if (mockBlock) return mockBlock;

  if ((output.needs_clarification || output.next_action === "ask_clarification") && !confirmationRequiredIntents.has(output.intent)) {
    return {
      status: "ask_clarification",
      reason: output.clarification_question || "信息不足，需要追问",
      clarification_question: output.clarification_question || "请补充缺失信息。"
    };
  }

  if (confirmationRequiredIntents.has(output.intent) || safety.requires_confirmation) {
    return buildConfirmationDecision(output, mockContext);
  }

  if (output.intent === "unknown") {
    return {
      status: "rejected",
      reason: output.reason || "无法稳定映射到现有意图库"
    };
  }

  return {
    status: "ready",
    reason: "可以交给后端工具执行或写入数据库",
    preview: buildReadyPreview(output, mockContext)
  };
}

function buildMockBlockingDecision(output, mockContext) {
  if (output.intent === "cancel_lesson" || output.intent === "update_lesson") {
    const match = mockContext.lesson_match;
    if (match?.status === "not_checked") {
      return {
        status: "ask_clarification",
        reason: match.reason,
        clarification_question: output.clarification_question || "请补充学员和课程定位信息。"
      };
    }
    if (match?.status === "not_found") {
      return {
        status: "ask_clarification",
        reason: match.reason,
        clarification_question: "没有找到对应课程。请补充更明确的日期或时间。"
      };
    }
    if (match?.status === "ambiguous") {
      return {
        status: "ask_clarification",
        reason: match.reason,
        clarification_question: `匹配到多节课程：${formatLessonOptions(match.matches)}。请说明要处理哪一节。`
      };
    }
  }

  if (output.intent === "update_training_record") {
    const match = mockContext.training_record_match;
    if (match?.status === "not_checked") {
      return {
        status: "ask_clarification",
        reason: match.reason,
        clarification_question: output.clarification_question || "请补充学员和训练记录定位信息。"
      };
    }
    if (match?.status === "not_found") {
      return {
        status: "ask_clarification",
        reason: match.reason,
        clarification_question: "没有找到对应训练记录。请补充训练日期或课程信息。"
      };
    }
    if (match?.status === "ambiguous") {
      return {
        status: "ask_clarification",
        reason: match.reason,
        clarification_question: "匹配到多条训练记录，请补充日期或课程序号。"
      };
    }
  }

  const unmatchedExercise = mockContext.exercise_matches.find((item) => item.status !== "matched");
  if (["record_training", "update_training_record", "query_student_recent_status"].includes(output.intent) && unmatchedExercise) {
    return {
      status: "ask_clarification",
      reason: "动作库无法唯一匹配",
      clarification_question: `动作“${unmatchedExercise.raw_name}”无法唯一匹配，请补充标准动作名称。`
    };
  }

  return null;
}

function buildConfirmationDecision(output, mockContext) {
  const action = buildActionPreview(output, mockContext);
  const actionToken = randomUUID();
  return {
    status: "requires_confirmation",
    reason: "该动作需要执行前二次确认",
    action_token: actionToken,
    confirmation_question: action.confirmation_question,
    preview: action.preview,
    action
  };
}

function buildActionPreview(output, mockContext) {
  if (output.intent === "cancel_lesson") {
    const lesson = mockContext.lesson_match?.matches?.[0] || null;
    return {
      type: "cancel_lesson",
      next_action: "cancel_lesson",
      target: lesson,
      confirmation_question: output.confirmation_question || `确认取消${lesson ? `${lesson.student_name} ${lesson.start_label}-${lesson.end_label}` : "这节课程"}吗？`,
      preview: lesson ? `将取消 ${lesson.student_name} ${lesson.start_label}-${lesson.end_label} 的课程。` : "将取消匹配到的课程。"
    };
  }

  if (output.intent === "update_training_record") {
    const record = mockContext.training_record_match?.matches?.[0] || null;
    return {
      type: "update_training_record",
      next_action: "update_training_record",
      target: record,
      update_operation: output.slots?.update_operation || null,
      confirmation_question: output.confirmation_question || `确认更新${record ? `${record.student_name}${record.date_text}` : "这条"}训练记录吗？`,
      preview: record ? `将更新 ${record.student_name} ${record.date_text} 的训练记录。` : "将更新匹配到的训练记录。"
    };
  }

  return {
    type: output.intent,
    next_action: output.next_action,
    target: null,
    confirmation_question: output.confirmation_question || "确认执行该动作吗？",
    preview: "将执行需要确认的动作。"
  };
}

function buildReadyPreview(output, mockContext) {
  if (output.intent === "query_schedule") return "将查询 mock 课程安排并返回结构化结果。";
  if (output.intent === "query_student_recent_status") return "将查询 mock 学员近期训练状态。";
  if (output.intent === "schedule_lesson") return "将创建一条 mock 课程预约。";
  if (output.intent === "record_training") return "将创建一条 mock 训练记录。";
  if (output.intent === "update_lesson") {
    const lesson = mockContext.lesson_match?.matches?.[0];
    return lesson ? `将修改 ${lesson.student_name} ${lesson.start_label}-${lesson.end_label} 的课程。` : "将修改匹配到的课程。";
  }
  return "可以模拟执行。";
}

function registerPendingAction(result) {
  const actionToken = result.execution_decision?.action_token;
  const action = result.execution_decision?.action;
  if (!actionToken || !action) return;
  pendingActions.set(actionToken, {
    ...action,
    original_input: result.input,
    created_at: result.timestamp
  });
}

function buildPendingActionFromResult(result) {
  if (!result || result.execution_decision?.status !== "requires_confirmation") return null;
  return result.execution_decision.action || {
    type: result.agent_output?.intent,
    next_action: result.agent_output?.next_action,
    target: null,
    preview: result.execution_decision.preview,
    confirmation_question: result.execution_decision.confirmation_question
  };
}

function buildMockExecutionResult(action) {
  if (action.type === "cancel_lesson") {
    return {
      operation: "cancel_lesson",
      lesson_id: action.target?.id || null,
      status_after: "cancelled",
      persisted: false
    };
  }
  if (action.type === "update_training_record") {
    return {
      operation: "update_training_record",
      training_record_id: action.target?.id || null,
      update_operation: action.update_operation || null,
      persisted: false
    };
  }
  return {
    operation: action.type || "unknown",
    persisted: false
  };
}

function formatLessonOptions(lessons) {
  return lessons.map((lesson, index) => `${index + 1}. ${lesson.start_label}-${lesson.end_label}`).join("；");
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
  if (req.method === "POST" && req.url === "/api/confirm") {
    await handleConfirm(req, res);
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
