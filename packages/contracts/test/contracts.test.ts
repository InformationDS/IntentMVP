import Schema from "typebox/schema";
import { describe, expect, it } from "vitest";
import { IntentCandidateSchema, IntentNameSchema } from "../src/index.js";

describe("intent contracts", () => {
  it("accepts every approved intent", () => {
    for (const intent of [
      "schedule_lesson", "record_training", "query_schedule",
      "query_student_recent_status", "update_lesson", "cancel_lesson",
      "update_training_record", "delete_record",
      "critical_management_action", "unknown"
    ]) expect(Schema.Check(IntentNameSchema, intent)).toBe(true);
  });

  it("rejects an invented intent", () => {
    expect(Schema.Check(IntentNameSchema, "refund_package")).toBe(false);
  });

  it("requires clarification and confirmation to be distinct", () => {
    expect(Schema.Check(IntentCandidateSchema, {
      intent: "cancel_lesson",
      confidence: 0.9,
      reason: "取消单节课程",
      slots: {},
      missing_fields: ["student_name"],
      needs_clarification: true,
      clarification_question: "要取消哪位学员的课程？",
      needs_confirmation: true,
      confirmation_question: "确认取消？",
      next_action: "ask_clarification",
      risk_level: "high"
    })).toBe(false);
  });
});
