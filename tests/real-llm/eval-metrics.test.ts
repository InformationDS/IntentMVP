import { describe, expect, it } from "vitest";
import { classifyLlmCallStage, usedRepair } from "./eval-metrics.ts";

describe("real LLM evaluation call metrics", () => {
  it("does not count the required routing and intent calls as a repair", () => {
    const stages = [
      classifyLlmCallStage("你执行第一阶段轻量意图路由。"),
      classifyLlmCallStage("你执行第二阶段完整 intent 解析。")
    ];

    expect(stages).toEqual(["routing", "intent"]);
    expect(usedRepair(stages)).toBe(false);
  });

  it("counts only the explicit repair prompt as a repair", () => {
    const stages = [
      classifyLlmCallStage("你执行第一阶段轻量意图路由。"),
      classifyLlmCallStage("你执行第二阶段完整 intent 解析。"),
      classifyLlmCallStage("修复：仅输出符合既定 JSON 契约的 JSON 对象。")
    ];

    expect(usedRepair(stages)).toBe(true);
  });
});
