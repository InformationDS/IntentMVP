# Update Lesson Candidate Completeness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `把小王明天的课改到下午四点` reliably yield an executable `update_lesson` candidate without weakening ambiguity or write-safety checks.

**Architecture:** The LLM continues to extract semantic slots. The update-lesson knowledge base states the same-day rule explicitly; a narrow interpreter normalizer then copies an already extracted, single-day target date into an otherwise complete new time. It never parses free text, invents a target, resolves an ambiguous target, or performs a write.

**Tech Stack:** TypeScript, TypeBox, Vitest, Markdown intent KB, existing real-LLM evaluator.

## Global Constraints

- Business timezone stays `Asia/Shanghai`.
- Do not change `apps/api/src/executors/registry.ts` or `packages/contracts/**`.
- Never log prompts, raw completions, API keys, or Authorization headers.
- Run real-provider work only from a system process with outbound network permission.
- If the target date is missing or a range, the new clock is missing, the operation is not `reschedule_lesson`, or multiple lessons match, retain clarification and make no write.

---

### Task 1: Create the Test-owned red regression

**Files:**
- Modify: `packages/intent-engine/test/interpreter.test.ts`
- Modify: `tests/api/execution-adapters.test.ts`

**Interfaces:**
- Consumes: `createIntentInterpreter(...).interpret(input): Promise<IntentCandidate>`.
- Produces: an accepted candidate with `next_action: "resolve_target_lesson"` only for the safe same-day shape.

- [ ] **Step 1: Add a failing interpreter fixture**

Add a fake-LLM candidate for the canonical message where the candidate has `student_name`, `update_operation: "reschedule_lesson"`, `target_lesson_selector.time.date_semantic: { type: "relative_day", offset_days: 1 }`, and `new_time.time_semantic: { period: "afternoon", hour: 4, minute: 0 }`, but has `missing_fields: ["新日期"]`, `needs_clarification: true`, and `next_action: "ask_clarification"`.

```ts
expect(candidate).toMatchObject({
  missing_fields: [], needs_clarification: false,
  clarification_question: null, next_action: "resolve_target_lesson",
  slots: { new_time: { date_semantic: { type: "relative_day", offset_days: 1 } } }
});
```

- [ ] **Step 2: Add four failing no-completion cases**

```ts
it.each([
  ["no target date", { target_lesson_selector: { time: {} } }],
  ["target date range", { target_lesson_selector: { time: { date_semantic: { type: "date_range" } } } }],
  ["no new clock", { new_time: {} }],
  ["not rescheduling", { update_operation: "update_lesson_note" }]
])("does not complete %s", async (_name, slotsPatch) => {
  // Merge slotsPatch into the Task 1 fixture, interpret it, and assert
  // needs_clarification is true and next_action is ask_clarification.
});
```

- [ ] **Step 3: Add ambiguity safety coverage**

Seed two scheduled lessons for 小王 on the inherited Shanghai date, submit the date-only target candidate, and assert `clarify`, zero lesson updates, and zero audit entries.

- [ ] **Step 4: Run the red suite**

Run: `node_modules\.bin\vitest.cmd run packages\intent-engine\test\interpreter.test.ts tests\api\execution-adapters.test.ts`

Expected: the positive case fails because the interpreter preserves the model clarification; ambiguity and negative cases confirm no writes.

- [ ] **Step 5: Commit Test assets**

```powershell
git add "packages\intent-engine\test\interpreter.test.ts" "tests\api\execution-adapters.test.ts"
git commit -m "test: cover safe same-day lesson update completion"
```

### Task 2: Make same-day semantics explicit in the model contract

**Files:**
- Modify: `docs/intent-kb/intents/update_lesson.md`
- Modify: `docs/intent-kb/evals/cases.jsonl`

**Interfaces:**
- Consumes: the second-stage prompt assembled by `buildIntentSystemPrompt`.
- Produces: a mandatory output example for an original `明天` course moved to `下午四点`.

- [ ] **Step 1: Add this rule after the reschedule minimum condition**

```text
同日改期继承规则：若原课程 selector 已表达一个单日日期，而新时间只表达时刻（例如“把小王明天的课改到下午四点”），`new_time.date_semantic` 必须复制原课程的日期语义。此规则只适用于单节 `reschedule_lesson`；原课程日期为范围、原课程日期缺失或新开始时刻缺失时，必须澄清，不能猜测。
```

- [ ] **Step 2: Add the complete JSON example**

Use the canonical wording. Set both target and new `date_semantic` to `{ "type": "relative_day", "offset_days": 1 }`; set new `time_semantic` to `{ "period": "afternoon", "hour": 4, "minute": 0 }`; use no missing fields, no clarification, and `resolve_target_lesson`.

- [ ] **Step 3: Add this KB evaluation record**

```json
{"id":"update-lesson.012","source":"docs/intent-kb/intents/update_lesson.md#同日改期继承规则","input":"把小王明天的课改到下午四点","expected":{"intent":"update_lesson","missing_fields":[],"needs_clarification":false,"next_action":"resolve_target_lesson"},"assertions":["intent","missing_fields","needs_clarification","next_action"],"tags":["output-example","update_lesson","same-day-reschedule"]}
```

- [ ] **Step 4: Validate and commit**

Run: `pnpm.cmd run verify:build`

Expected: PASS.

```powershell
git add "docs\intent-kb\intents\update_lesson.md" "docs\intent-kb\evals\cases.jsonl"
git commit -m "docs: clarify same-day lesson reschedule candidate"
```

### Task 3: Normalize only the structurally safe candidate

**Files:**
- Modify: `packages/intent-engine/src/normalize.ts`
- Modify: `packages/intent-engine/src/interpreter.ts`

**Interfaces:**
- Add: `completeSameDayLessonReschedule(candidate: IntentCandidate): IntentCandidate`.
- Call it after `tryParseCandidate` validates the TypeBox contract, in both normal and repair paths.

- [ ] **Step 1: Implement the guarded normalizer**

```ts
export function completeSameDayLessonReschedule(candidate: IntentCandidate): IntentCandidate {
  if (candidate.intent !== "update_lesson") return candidate;
  const slots = asRecord(candidate.slots);
  const target = asRecord(asRecord(slots.target_lesson_selector).time);
  const targetDate = asRecord(target.date_semantic);
  const newTime = asRecord(slots.new_time);
  if (text(slots.update_operation) !== "reschedule_lesson" || !text(slots.student_name)
    || !isSingleDayDate(targetDate) || !isClockTime(asRecord(newTime.time_semantic))
    || newTime.date_semantic !== undefined) return candidate;
  return { ...candidate, slots: { ...slots, new_time: { ...newTime,
    date_text: target.date_text ?? null, date_semantic: targetDate } },
    missing_fields: [], needs_clarification: false, clarification_question: null,
    needs_confirmation: false, confirmation_question: null, next_action: "resolve_target_lesson" };
}
```

`asRecord` returns `{}` for an array or non-object. `isSingleDayDate` accepts only `relative_day`, `weekday`, and `absolute_date`. `isClockTime` requires finite `hour` 0–23 and `minute` 0–59. All other shapes return the original candidate unchanged.

- [ ] **Step 2: Apply it through one parser wrapper**

```ts
function parseCandidate(content: string, expectedIntent?: IntentCandidate["intent"]) {
  const candidate = tryParseCandidate(content, expectedIntent);
  return candidate === null ? null : completeSameDayLessonReschedule(candidate);
}
```

Replace all four `tryParseCandidate` call sites in `packages/intent-engine/src/interpreter.ts` with `parseCandidate` so both stage paths behave identically.

- [ ] **Step 3: Run focused green tests**

Run: `node_modules\.bin\vitest.cmd run packages\intent-engine\test\interpreter.test.ts tests\api\execution-adapters.test.ts`

Expected: all focused tests pass, including positive completion, negative preservation, and ambiguity no-write behavior.

- [ ] **Step 4: Run full gates and commit**

```powershell
pnpm.cmd run test:integration
pnpm.cmd run verify:build
git diff --check
git add "packages\intent-engine\src\normalize.ts" "packages\intent-engine\src\interpreter.ts"
git commit -m "fix: complete safe same-day lesson reschedules"
```

Expected: integration PASS, build PASS, no whitespace errors.

### Task 4: Retest the real provider safely

**Files:**
- Modify: `docs/handoffs/TEST_REPORT.md`
- Modify: `docs/handoffs/CURRENT_PHASE.md`

- [ ] **Step 1: Run the evaluation outside the restricted sandbox**

```powershell
$env:INTENT_MVP_EVAL_TIMEOUT_MS = "60000"
pnpm.cmd run eval:real-llm
```

- [ ] **Step 2: Apply the acceptance rule**

Require three `real-upl-001` runs to yield `update_lesson` → `execute`, or classify a remaining failure as a model miss only when it structurally omits the target single-day date or the new clock time. Reconfirm the multi-lesson same-day case still clarifies with zero business/audit writes.

- [ ] **Step 3: Record only de-sensitized evidence and commit**

```powershell
git add "docs\handoffs\TEST_REPORT.md" "docs\handoffs\CURRENT_PHASE.md"
git commit -m "test: verify same-day lesson update completion"
```

## Self-review

- The plan repairs only an unambiguous semantic omission already implied by the user message and extracted target date.
- It does not infer from free text or weaken the existing target-count safeguard.
- It retains model prompt improvement, deterministic regression protection, and provider verification as separate gates.
