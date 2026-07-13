import type { ConversationState, IntentCandidate } from "@intent-mvp/contracts";

export type ConversationEvent =
  | { type: "INTERPRETED"; candidate: IntentCandidate }
  | { type: "CONFIRM" }
  | { type: "CANCEL" }
  | { type: "EXECUTION_SUCCEEDED" }
  | { type: "EXECUTION_FAILED" }
  | { type: "REJECT" }
  | { type: "EXPIRED" }
  | { type: "NEW_INTENT" };

export function reduceConversation(state: ConversationState, event: ConversationEvent): ConversationState {
  switch (event.type) {
    case "INTERPRETED":
      if (event.candidate.missing_fields.length > 0 || event.candidate.needs_clarification) {
        return "awaiting_clarification";
      }
      return event.candidate.needs_confirmation ? "awaiting_confirmation" : "executing";
    case "CONFIRM":
      return "executing";
    case "CANCEL":
    case "NEW_INTENT":
      return "idle";
    case "EXECUTION_SUCCEEDED":
      return "completed";
    case "EXECUTION_FAILED":
      return "failed";
    case "REJECT":
      return "rejected";
    case "EXPIRED":
      return "expired";
    default:
      return assertNever(event);
  }
}

export function mergeSlots(
  previous: Record<string, unknown>,
  incoming: Record<string, unknown>
): Record<string, unknown> {
  const merged = { ...previous };
  const preferredIncomingTargetKey = preferredTargetKey(incoming);
  for (const [key, value] of Object.entries(incoming)) {
    if (value === null || value === undefined) continue;
    if (isTargetId(key) && key !== preferredIncomingTargetKey) continue;
    if (isTargetId(key) && hasConfirmedTarget(previous)) continue;
    merged[key] = value;
  }
  return merged;
}

function isTargetId(key: string): boolean {
  return key === "targetId" || key === "target_id";
}

function hasConfirmedValue(value: unknown): boolean {
  return value !== null && value !== undefined && value !== "";
}

function hasConfirmedTarget(slots: Record<string, unknown>): boolean {
  return hasConfirmedValue(slots.targetId) || hasConfirmedValue(slots.target_id);
}

function preferredTargetKey(slots: Record<string, unknown>): "targetId" | "target_id" | undefined {
  if (hasConfirmedValue(slots.targetId)) return "targetId";
  if (hasConfirmedValue(slots.target_id)) return "target_id";
  return undefined;
}

function assertNever(value: never): never {
  throw new Error(`Unknown conversation event: ${JSON.stringify(value)}`);
}
