import { describe, expect, it } from "vitest";
import Schema from "typebox/schema";
import { IntentCandidateSchema } from "@intent-mvp/contracts";
import type { IntentKnowledgeBase } from "../src/kb-loader.js";
import { createIntentInterpreter, normalizeIntentName, normalizeJsonObject } from "../src/index.js";
import { FakeLlmClient } from "@intent-mvp/llm";
import { LlmProtocolError } from "@intent-mvp/llm";

const kb: IntentKnowledgeBase = {
  routingRules: "路由规则",
  outputSchema: "输出契约",
  safetyPolicy: "安全策略",
  sharedRules: "通用规则",
  timePolicy: "时间规则",
  intentDocument: "课程意图规则"
};

const validCandidate = {
  intent: "schedule_lesson",
  confidence: 0.9,
  reason: "用户要安排课程",
  slots: { student_name: "小王" },
  missing_fields: [],
  needs_clarification: false,
  clarification_question: null,
  needs_confirmation: false,
  confirmation_question: null,
  next_action: "create_lesson",
  risk_level: "critical"
};

const sameDayLessonRescheduleCandidate = {
  intent: "update_lesson",
  confidence: 0.9,
  reason: "用户要把明天的小王课程改到下午四点",
  slots: {
    student_name: "小王",
    target_lesson_selector: {
      time: { date_semantic: { type: "relative_day", offset_days: 1 } }
    },
    update_operation: "reschedule_lesson",
    new_time: { time_semantic: { period: "afternoon", hour: 4, minute: 0 } }
  },
  missing_fields: ["新日期"],
  needs_clarification: true,
  clarification_question: "请补充新课程日期。",
  needs_confirmation: false,
  confirmation_question: null,
  next_action: "ask_clarification",
  risk_level: "low"
};

describe("intent interpreter", () => {
  it("uses a payload accepted by the frozen intent candidate contract", () => {
    expect(Schema.Check(IntentCandidateSchema, validCandidate)).toBe(true);
  });

  it("parses a fenced candidate payload before interpreter validation", () => {
    const parsed = normalizeJsonObject(`\`\`\`json\n${JSON.stringify({ ...validCandidate, intent: " schedule_lesson " })}\n\`\`\``);
    const candidate = { ...parsed, intent: normalizeIntentName(parsed.intent) };
    expect(Schema.Check(IntentCandidateSchema, candidate)).toBe(true);
  });

  it("keeps the candidate payload intact through the shared fake LLM", async () => {
    const content = `\`\`\`json\n${JSON.stringify({ ...validCandidate, intent: " schedule_lesson " })}\n\`\`\``;
    const result = await new FakeLlmClient([content]).complete({ system: "system", user: "user" });
    const parsed = normalizeJsonObject(result.content);
    expect(Schema.Check(IntentCandidateSchema, {
      ...parsed,
      intent: normalizeIntentName(parsed.intent)
    })).toBe(true);
  });

  it("uses the KB and LLM candidate while normalizing an approved intent", async () => {
    const llm = new FakeLlmClient([{
      content: `\`\`\`json\n${JSON.stringify({ ...validCandidate, intent: " schedule_lesson " })}\n\`\`\``
    }]);
    const interpreter = createIntentInterpreter({ kb, llm });

    await expect(interpreter.interpret({
      conversationId: "conversation-1",
      text: "给小王明天下午三点安排一节课"
    })).resolves.toMatchObject({
      intent: "schedule_lesson",
      confidence: 0.9,
      risk_level: "critical"
    });
    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0]?.system).toContain("安全策略");
    expect(llm.requests[0]?.user).toContain("给小王明天下午三点安排一节课");
  });

  it("completes an unambiguous same-day lesson reschedule candidate", async () => {
    const interpreter = createIntentInterpreter({
      kb,
      llm: new FakeLlmClient([JSON.stringify(sameDayLessonRescheduleCandidate)])
    });

    await expect(interpreter.interpret({
      conversationId: "conversation-same-day-reschedule",
      text: "把小王明天的课改到下午四点"
    })).resolves.toMatchObject({
      missing_fields: [],
      needs_clarification: false,
      clarification_question: null,
      next_action: "resolve_target_lesson",
      slots: {
        new_time: {
          date_semantic: { type: "relative_day", offset_days: 1 }
        }
      }
    });
  });

  it.each([
    ["no target date", { target_lesson_selector: { time: {} } }],
    ["target date range", { target_lesson_selector: { time: { date_semantic: { type: "date_range" } } } }],
    ["no new clock", { new_time: {} }],
    ["not rescheduling", { update_operation: "update_lesson_note" }]
  ])("does not complete %s", async (_name, slotsPatch) => {
    const interpreter = createIntentInterpreter({
      kb,
      llm: new FakeLlmClient([JSON.stringify({
        ...sameDayLessonRescheduleCandidate,
        slots: { ...sameDayLessonRescheduleCandidate.slots, ...slotsPatch }
      })])
    });

    await expect(interpreter.interpret({
      conversationId: `conversation-unsafe-${_name}`,
      text: "把小王明天的课改到下午四点"
    })).resolves.toMatchObject({
      needs_clarification: true,
      next_action: "ask_clarification"
    });
  });

  it("repairs an invalid LLM payload once then reports LLM_INVALID_RESPONSE", async () => {
    const llm = new FakeLlmClient(["not-json", "still-not-json"]);
    const interpreter = createIntentInterpreter({ kb, llm });

    await expect(interpreter.interpret({
      conversationId: "conversation-2",
      text: "帮我安排一节课"
    })).rejects.toMatchObject({ code: "LLM_INVALID_RESPONSE", retryable: false });
    expect(llm.requests).toHaveLength(2);
    expect(llm.requests[1]?.system).toContain("修复");
  });

  it("does not attempt a parse repair after an upstream LLM protocol error", async () => {
    let requests = 0;
    const protocolError = new LlmProtocolError(
      "LLM_INVALID_RESPONSE",
      "The language model returned HTTP 400.",
      false
    );
    const interpreter = createIntentInterpreter({
      kb,
      llm: {
        async complete() {
          requests += 1;
          throw protocolError;
        }
      }
    });

    await expect(interpreter.interpret({
      conversationId: "conversation-3",
      text: "帮我安排一节课"
    })).rejects.toBe(protocolError);
    expect(requests).toBe(1);
  });

  it.each([
    "The language model completion was not valid JSON.",
    "The language model response did not contain completion content."
  ])("does not attempt a repair after an LLM invalid-response protocol error: %s", async (message) => {
    let requests = 0;
    const protocolError = new LlmProtocolError("LLM_INVALID_RESPONSE", message, false);
    const interpreter = createIntentInterpreter({
      kb,
      llm: {
        async complete() {
          requests += 1;
          throw protocolError;
        }
      }
    });

    await expect(interpreter.interpret({
      conversationId: "conversation-protocol-error",
      text: "帮我安排一节课"
    })).rejects.toBe(protocolError);
    expect(requests).toBe(1);
  });
});
