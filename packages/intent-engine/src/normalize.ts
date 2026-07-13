import { approvedIntentNames, type IntentName } from "@intent-mvp/contracts";

export function normalizeText(value: string): string {
  return value.trim();
}

export function normalizeIntentName(value: unknown): IntentName | null {
  if (typeof value !== "string") return null;
  const normalized = normalizeText(value);
  return approvedIntentNames.some((intent) => intent === normalized)
    ? normalized as IntentName
    : null;
}

export function normalizeJsonObject(content: string): Record<string, unknown> {
  const normalized = removeJsonCodeFence(normalizeText(content));
  const parsed = JSON.parse(normalized) as unknown;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("LLM output must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

function removeJsonCodeFence(content: string): string {
  if (!content.startsWith("```")) return content;
  const openingLineEnd = content.indexOf("\n");
  if (openingLineEnd < 0 || !content.endsWith("```")) return content;
  const opening = content.slice(0, openingLineEnd).trim();
  if (opening !== "```" && opening.toLowerCase() !== "```json") return content;
  return content.slice(openingLineEnd + 1, -3).trim();
}
