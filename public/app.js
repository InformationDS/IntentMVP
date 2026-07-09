const samples = [
  "给小王安排今天下午3点的课",
  "给小王安排今天的课",
  "小王今天深蹲60kg 5组5次",
  "今天有多少节课",
  "看一下小王最近训练怎么样",
  "把小王今天下午3点的课改到明天下午4点",
  "取消小王今天下午3点的课",
  "小王今天训练记录补一个动作：腿举100kg 4组12次",
  "删掉小王上周的训练记录",
  "给小王充10节课",
  "小王有课吗",
  "今天天气怎么样"
];

const utterance = document.querySelector("#utterance");
const runButton = document.querySelector("#runButton");
const sampleButton = document.querySelector("#sampleButton");
const summary = document.querySelector("#summary");
const safety = document.querySelector("#safety");
const schemaIssues = document.querySelector("#schemaIssues");
const slotsSummary = document.querySelector("#slotsSummary");
const dataLayer = document.querySelector("#dataLayer");
const jsonOutput = document.querySelector("#jsonOutput");
const confirmOutput = document.querySelector("#confirmOutput");
const providerStatus = document.querySelector("#providerStatus");
const decisionPanel = document.querySelector("#decisionPanel");
const decisionText = document.querySelector("#decisionText");
const confirmActions = document.querySelector("#confirmActions");
const confirmButton = document.querySelector("#confirmButton");
const cancelConfirmButton = document.querySelector("#cancelConfirmButton");

let latestResult = null;

function setLoading(isLoading) {
  runButton.disabled = isLoading;
  runButton.textContent = isLoading ? "判断中..." : "判断意图";
}

function renderSummary(result) {
  const output = result.agent_output;
  const decision = result.execution_decision;
  const rows = [
    ["Intent", output.intent],
    ["置信度", formatConfidence(output.confidence)],
    ["Reason", output.reason || "-"],
    ["Next Action", output.next_action],
    ["执行状态", decision.status],
    ["Risk Level", output.risk_level],
    ["缺字段", output.missing_fields?.length ? output.missing_fields.join("、") : "-"],
    ["追问", output.clarification_question || "-"],
    ["确认问题", decision.confirmation_question || output.confirmation_question || "-"]
  ];

  summary.innerHTML = rows
    .map(([key, value]) => `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(String(value))}</dd>`)
    .join("");
}

function renderDecision(result) {
  const decision = result.execution_decision;
  decisionPanel.className = `decision-panel panel state-${decision.status}`;
  decisionText.innerHTML = `
    <span class="state-label">${escapeHtml(decision.status)}</span>
    <span>${escapeHtml(decision.reason || "-")}</span>
    ${decision.preview ? `<span class="decision-preview">${escapeHtml(String(decision.preview))}</span>` : ""}
  `;
  confirmActions.hidden = decision.status !== "requires_confirmation";
  confirmButton.disabled = false;
  cancelConfirmButton.disabled = false;
}

function renderSafety(result) {
  const checks = result.safety;
  const matches = checks.matches || [];
  const className = checks.risk_level === "critical" ? "danger" : checks.risk_level === "high" ? "danger" : checks.risk_level === "medium" ? "warn" : "ok";

  safety.innerHTML = `
    <div class="badge ${className}">综合风险：${escapeHtml(checks.risk_level)}</div>
    <div class="badge ${className}">执行前确认：${checks.requires_confirmation ? "需要" : "不需要"}</div>
    <ul class="checks">
      ${
        matches.length
          ? matches.map((item) => `<li><strong>${escapeHtml(item.level)}</strong> ${escapeHtml(item.message)} <code>${escapeHtml(item.name)}</code></li>`).join("")
          : "<li>未命中危险动作或异常值规则</li>"
      }
    </ul>
  `;
}

function renderSchemaIssues(result) {
  const issues = result.schema_issues || [];
  schemaIssues.innerHTML = issues.length
    ? `<ul class="checks">${issues.map((issue) => `<li><strong>${escapeHtml(issue.level)}</strong> ${escapeHtml(issue.message)}</li>`).join("")}</ul>`
    : '<div class="badge ok">无结构问题</div>';
}

function renderSlots(result) {
  const slots = result.agent_output?.slots || {};
  const mock = result.mock_context || {};
  const rows = [
    ["student_name", slots.student_name || slots.target_student_name || "-"],
    ["time", summarizeValue(slots.time || slots.training_time || slots.target_lesson_selector?.time || slots.target_training_record_selector?.time)],
    ["update_operation", slots.update_operation || "-"],
    ["exercises", summarizeValue(slots.exercises || slots.new_exercise || slots.target_exercise_selector)],
    ["mock student", mock.student ? `${mock.student.name} / ${mock.student.id}` : "-"],
    ["lesson match", summarizeMatch(mock.lesson_match)],
    ["training record", summarizeMatch(mock.training_record_match)],
    ["exercise matches", summarizeValue(mock.exercise_matches)]
  ];

  slotsSummary.innerHTML = `<dl class="summary compact">${rows.map(([key, value]) => `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(String(value))}</dd>`).join("")}</dl>`;
}

function renderDataLayer(result) {
  const context = result.data_context || {};
  const decision = result.execution_decision || {};
  const student = context.student_match;
  const blocks = [];

  if (student) {
    blocks.push(renderInfoBlock("学员匹配", [
      ["状态", student.status],
      ["输入姓名", student.query || "-"],
      ["匹配结果", student.matches?.length ? student.matches.map((item) => `${item.name} / ${item.student_id}`).join("；") : "-"]
    ]));
  }

  if (decision.data_result?.type === "schedule_query") {
    blocks.push(renderLessonsBlock("查询课程结果", decision.data_result.lessons || [], decision.data_result.count));
  }

  if (decision.data_result?.type === "lesson_create_preview") {
    blocks.push(renderInfoBlock("课程创建预览", lessonRows(decision.data_result.lesson)));
  }

  if (decision.data_result?.type === "lesson_conflict") {
    blocks.push(renderInfoBlock("待创建课程", lessonRows(decision.data_result.proposed_lesson)));
    blocks.push(renderLessonsBlock("冲突课程", decision.data_result.conflicts || [], decision.data_result.conflicts?.length || 0));
  }

  if (decision.data_result?.type === "training_record_create_preview") {
    const record = decision.data_result.record;
    blocks.push(renderInfoBlock("训练记录预览", [
      ["学员", `${record.student_name} / ${record.student_id}`],
      ["日期", record.training_date],
      ["部位", record.body_parts?.join("、") || "-"],
      ["动作", record.exercises?.map((item) => `${item.raw_name || "-"} ${item.weight ?? "-"}${item.weight_unit || ""} ${item.sets ?? "-"}组${item.reps ?? "-"}次`).join("；") || "-"],
      ["总结", record.summary || "-"]
    ]));
  }

  dataLayer.innerHTML = blocks.length ? blocks.join("") : '<div class="badge">暂无本地数据读写结果</div>';
}

function renderInfoBlock(title, rows) {
  return `
    <section class="data-block">
      <h3>${escapeHtml(title)}</h3>
      <dl class="summary compact">
        ${rows.map(([key, value]) => `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(String(value ?? "-"))}</dd>`).join("")}
      </dl>
    </section>
  `;
}

function renderLessonsBlock(title, lessons, count) {
  return `
    <section class="data-block">
      <h3>${escapeHtml(title)}（${Number(count) || 0}）</h3>
      ${
        lessons.length
          ? `<ul class="data-list">${lessons.map((lesson) => `<li>${escapeHtml(lesson.student_name)}：${escapeHtml(formatLesson(lesson))} / ${escapeHtml(lesson.status || "-")} / ${escapeHtml(lesson.topic || "-")}</li>`).join("")}</ul>`
          : '<div class="badge">没有匹配课程</div>'
      }
    </section>
  `;
}

function lessonRows(lesson) {
  if (!lesson) return [["课程", "-"]];
  return [
    ["学员", `${lesson.student_name} / ${lesson.student_id}`],
    ["时间", formatLesson(lesson)],
    ["状态", lesson.status || "-"],
    ["主题", lesson.topic || "-"],
    ["备注", lesson.note || "-"]
  ];
}

function renderResult(result) {
  latestResult = result;
  providerStatus.textContent = result.llm.warning ? "Mock 模式" : `${result.llm.provider}${result.llm.model ? ` / ${result.llm.model}` : ""}`;
  providerStatus.className = result.llm.warning ? "status warn" : "status ok";
  confirmOutput.textContent = "{}";
  renderDecision(result);
  renderSummary(result);
  renderSafety(result);
  renderSchemaIssues(result);
  renderSlots(result);
  renderDataLayer(result);
  jsonOutput.textContent = JSON.stringify(result, null, 2);
}

async function runInterpretation() {
  const text = utterance.value.trim();
  if (!text) return;
  setLoading(true);
  try {
    const response = await fetch("/api/interpret", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "请求失败");
    }
    renderResult(data);
  } catch (error) {
    jsonOutput.textContent = JSON.stringify({ error: error.message }, null, 2);
  } finally {
    setLoading(false);
  }
}

async function submitConfirmation(confirmed) {
  if (!latestResult) return;
  confirmButton.disabled = true;
  cancelConfirmButton.disabled = true;
  try {
    const response = await fetch("/api/confirm", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action_token: latestResult.execution_decision?.action_token,
        original_result: latestResult,
        confirmed
      })
    });
    const data = await response.json();
    confirmOutput.textContent = JSON.stringify(data, null, 2);
    if (!response.ok) {
      throw new Error(data.error || "确认请求失败");
    }
    confirmActions.hidden = true;
  } catch (error) {
    confirmOutput.textContent = JSON.stringify({ error: error.message }, null, 2);
  } finally {
    confirmButton.disabled = false;
    cancelConfirmButton.disabled = false;
  }
}

function formatConfidence(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(2) : "-";
}

function summarizeValue(value) {
  if (value === null || value === undefined) return "-";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function summarizeMatch(match) {
  if (!match) return "-";
  return `${match.status || "-"}${match.matches?.length ? ` / ${match.matches.length} match(es)` : ""}${match.reason ? ` / ${match.reason}` : ""}`;
}

function formatLesson(lesson) {
  return `${formatDateTime(lesson.start_at)}-${formatTime(lesson.end_at)}`;
}

function formatDateTime(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}` : String(value || "-");
}

function formatTime(value) {
  const match = String(value || "").match(/T(\d{2}):(\d{2})/);
  return match ? `${match[1]}:${match[2]}` : String(value || "-");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

runButton.addEventListener("click", runInterpretation);
sampleButton.addEventListener("click", () => {
  const current = utterance.value.trim();
  const index = samples.indexOf(current);
  utterance.value = samples[(index + 1 + samples.length) % samples.length];
});

confirmButton.addEventListener("click", () => submitConfirmation(true));
cancelConfirmButton.addEventListener("click", () => submitConfirmation(false));

document.querySelectorAll("[data-example]").forEach((button) => {
  button.addEventListener("click", () => {
    utterance.value = button.dataset.example;
    runInterpretation();
  });
});

utterance.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    runInterpretation();
  }
});
