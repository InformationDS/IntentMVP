const samples = [
  "给小王安排今天的课",
  "明天下午3点给李雷安排一节臀腿课",
  "今天有多少节课",
  "小王今天深蹲60kg 5组5次",
  "看一下小王最近训练怎么样",
  "把小王今天下午的课改到周五晚上",
  "取消小王今天下午的课",
  "删掉小王上周的训练记录",
  "给小王安排今天的课，然后取消明天所有课"
];

const utterance = document.querySelector("#utterance");
const runButton = document.querySelector("#runButton");
const sampleButton = document.querySelector("#sampleButton");
const summary = document.querySelector("#summary");
const safety = document.querySelector("#safety");
const jsonOutput = document.querySelector("#jsonOutput");
const providerStatus = document.querySelector("#providerStatus");

function setLoading(isLoading) {
  runButton.disabled = isLoading;
  runButton.textContent = isLoading ? "判断中..." : "判断意图";
}

function renderSummary(result) {
  const output = result.agent_output;
  const decision = result.execution_decision;
  const rows = [
    ["Intent", output.intent],
    ["置信度", output.confidence.toFixed(2)],
    ["下一步", output.next_action],
    ["执行决策", `${decision.status}：${decision.reason}`],
    ["是否追问", output.needs_clarification ? "是" : "否"],
    ["追问", output.clarification_question || "-"],
    ["判断依据", output.reason || "-"]
  ];

  summary.innerHTML = rows
    .map(([key, value]) => `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(String(value))}</dd>`)
    .join("");
}

function renderSafety(result) {
  const checks = result.safety;
  const matches = checks.matches || [];
  const className = checks.requires_confirmation ? "danger" : checks.risk_level === "medium" ? "warn" : "ok";

  safety.innerHTML = `
    <div class="badge ${className}">风险等级：${escapeHtml(checks.risk_level)}</div>
    <div class="badge ${className}">执行前确认：${checks.requires_confirmation ? "需要" : "不需要"}</div>
    <ul class="checks">
      ${
        matches.length
          ? matches.map((item) => `<li><strong>${escapeHtml(item.level)}</strong> ${escapeHtml(item.message)}</li>`).join("")
          : "<li>未命中危险动作或异常值规则</li>"
      }
    </ul>
  `;
}

function renderResult(result) {
  providerStatus.textContent = result.llm.warning ? "Mock 模式" : `${result.llm.provider}${result.llm.model ? ` / ${result.llm.model}` : ""}`;
  providerStatus.className = result.llm.warning ? "status warn" : "status ok";
  renderSummary(result);
  renderSafety(result);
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

function escapeHtml(value) {
  return value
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
