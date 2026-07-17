export type LlmCallStage = "routing" | "intent" | "repair" | "unknown";

export function classifyLlmCallStage(systemPrompt: string): LlmCallStage {
  if (systemPrompt.includes("修复：")) return "repair";
  if (systemPrompt.includes("第一阶段轻量意图路由")) return "routing";
  if (systemPrompt.includes("第二阶段完整 intent 解析")) return "intent";
  return "unknown";
}

export function usedRepair(stages: readonly LlmCallStage[]): boolean {
  return stages.includes("repair");
}
