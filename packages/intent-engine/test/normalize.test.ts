import { describe, expect, it } from "vitest";
import {
  normalizeIntentName,
  normalizeJsonObject,
  normalizeText
} from "../src/normalize.js";

describe("LLM output normalization", () => {
  it("extracts a JSON object from an optional Markdown code fence", () => {
    expect(normalizeJsonObject("```json\n{\"intent\": \"unknown\"}\n```"))
      .toEqual({ intent: "unknown" });
  });

  it("accepts only approved, trimmed intent names", () => {
    expect(normalizeIntentName(" schedule_lesson ")).toBe("schedule_lesson");
    expect(normalizeIntentName("refund_package")).toBeNull();
  });

  it("trims text without changing interior text", () => {
    expect(normalizeText("  小王  下午三点  ")).toBe("小王  下午三点");
  });
});
