import type { Clock, IntentCandidate } from "@intent-mvp/contracts";
import type { PendingAction, Repositories } from "@intent-mvp/domain";

const PENDING_ACTION_TTL_MS = 5 * 60 * 1000;

export function createPendingAction(input: {
  id: string;
  conversationId: string;
  candidate: IntentCandidate;
  slots: Record<string, unknown>;
  idempotencyKey: string | undefined;
  clock: Clock;
}): PendingAction {
  const now = input.clock.now();
  return {
    id: input.id,
    conversationId: input.conversationId,
    intent: input.candidate.intent,
    targetType: stringSlot(input.slots, "targetType", "target_type"),
    targetId: stringSlot(input.slots, "targetId", "target_id"),
    targetVersion: numberSlot(input.slots, "targetVersion", "target_version"),
    preview: { ...input.slots, candidate: input.candidate },
    expiresAt: new Date(now.getTime() + PENDING_ACTION_TTL_MS).toISOString(),
    status: "pending",
    idempotencyKey: input.idempotencyKey ?? null,
    version: 1,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString()
  };
}

export function isExpired(action: PendingAction, clock: Clock): boolean {
  return new Date(action.expiresAt).getTime() <= clock.now().getTime();
}

export function readPendingCandidate(action: PendingAction): IntentCandidate | undefined {
  const value = action.preview.candidate;
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as Partial<IntentCandidate>;
  return typeof candidate.intent === "string" && typeof candidate.reason === "string"
    && typeof candidate.confidence === "number" && Array.isArray(candidate.missing_fields)
    && candidate.slots !== undefined ? candidate as IntentCandidate : undefined;
}

export function currentTargetVersion(action: PendingAction, repositories: Repositories): number | undefined {
  if (!action.targetId || action.targetVersion === null) return undefined;
  switch (action.targetType) {
    case "lesson":
      return repositories.lessons.findById(action.targetId)?.version;
    case "training_record":
    case "training-record":
      return repositories.trainingRecords.findById(action.targetId)?.version;
    default:
      return undefined;
  }
}

function stringSlot(slots: Record<string, unknown>, camelCase: string, snakeCase: string): string | null {
  const value = slots[camelCase] ?? slots[snakeCase];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function numberSlot(slots: Record<string, unknown>, camelCase: string, snakeCase: string): number | null {
  const value = slots[camelCase] ?? slots[snakeCase];
  return typeof value === "number" ? value : null;
}
