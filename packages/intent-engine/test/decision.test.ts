import { describe, expect, it } from "vitest";
import type { IntentCandidate, IntentName } from "@intent-mvp/contracts";
import { decide } from "../src/index.js";

function candidateFor(
  intent: IntentName,
  slots: Record<string, unknown> = {},
  overrides: Partial<IntentCandidate> = {}
): IntentCandidate {
  return {
    intent,
    confidence: 0.91,
    reason: "测试候选意图",
    slots,
    missing_fields: [],
    needs_clarification: false,
    clarification_question: null,
    needs_confirmation: false,
    confirmation_question: null,
    next_action: "create_lesson",
    risk_level: "low",
    ...overrides
  } as IntentCandidate;
}

describe("deterministic decision policy", () => {
  it("rejects delete_record as a critical action regardless of LLM risk", () => {
    expect(decide(candidateFor("delete_record", {}, { risk_level: "low" }))).toMatchObject({
      kind: "reject",
      riskLevel: "critical",
      code: "CRITICAL_INTENT_REJECTED",
      nextAction: "reject"
    });
  });

  it("requires confirmation for one uniquely located lesson cancellation", () => {
    expect(decide(candidateFor("cancel_lesson", { targetCount: 1 }))).toMatchObject({
      kind: "confirm",
      riskLevel: "high",
      nextAction: "confirm_cancel_lesson"
    });
  });

  it("requires clarification rather than confirmation for an ambiguous cancellation", () => {
    expect(decide(candidateFor("cancel_lesson", { targetCount: 2 }))).toMatchObject({
      kind: "clarify",
      code: "TARGET_AMBIGUOUS",
      nextAction: "ask_clarification"
    });
  });

  it("requires clarification for low-confidence write candidates", () => {
    expect(decide(candidateFor("schedule_lesson", {}, { confidence: 0.64 }))).toMatchObject({
      kind: "clarify",
      code: "LOW_CONFIDENCE"
    });
  });

  it("requires clarification for malformed numeric slots", () => {
    expect(decide(candidateFor("record_training", { weightKg: -1 }))).toMatchObject({
      kind: "clarify",
      code: "INVALID_NUMERIC_SLOT"
    });
  });

  it("requires confirmation for a suspicious lesson duration", () => {
    expect(decide(candidateFor("schedule_lesson", { durationMinutes: 721 }, {
      next_action: "update_lesson"
    }))).toMatchObject({
      kind: "confirm",
      code: "SUSPICIOUS_DURATION",
      nextAction: "create_lesson"
    });
  });

  it("maps a valid schedule candidate to its backend action instead of trusting the LLM action", () => {
    expect(decide(candidateFor("schedule_lesson", {}, {
      next_action: "update_lesson"
    }))).toMatchObject({
      kind: "execute",
      nextAction: "create_lesson"
    });
  });

  it("keeps missing-field clarification distinct from confirmation", () => {
    expect(decide(candidateFor("cancel_lesson", {}, {
      missing_fields: ["student_name"],
      needs_clarification: true,
      clarification_question: "请提供学员姓名",
      needs_confirmation: false,
      confirmation_question: null,
      next_action: "ask_clarification"
    }))).toMatchObject({
      kind: "clarify",
      code: "MISSING_FIELDS",
      nextAction: "ask_clarification"
    });
  });
});
