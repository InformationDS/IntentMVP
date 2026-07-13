import type { IntentCandidate, RiskLevel } from "@intent-mvp/contracts";

export type DecisionKind = "execute" | "clarify" | "confirm" | "reject";

export type DecisionNextAction =
  | "ask_clarification"
  | "reject"
  | "query_schedule"
  | "query_student_recent_status"
  | "create_lesson"
  | "record_training"
  | "resolve_target_lesson"
  | "resolve_target_training_record"
  | "resolve_exercise"
  | "confirm_cancel_lesson"
  | "confirm_update_training_record"
  | "update_lesson"
  | "cancel_lesson"
  | "update_training_record";

export interface Decision {
  kind: DecisionKind;
  riskLevel: RiskLevel;
  code: string;
  nextAction: DecisionNextAction;
}

export interface DecisionContext {
  targetCount?: number;
}

const criticalIntents = new Set(["delete_record", "critical_management_action"]);
const confirmationIntents = new Set(["cancel_lesson", "update_training_record"]);
const lowConfidenceThreshold = 0.65;
const maximumLessonDurationMinutes = 480;

export function decide(candidate: IntentCandidate, context: DecisionContext = {}): Decision {
  if (criticalIntents.has(candidate.intent)) {
    return rejected("CRITICAL_INTENT_REJECTED", "critical");
  }

  if (candidate.missing_fields.length > 0 || candidate.needs_clarification) {
    return clarify("MISSING_FIELDS", riskFor(candidate));
  }

  if (candidate.confidence < lowConfidenceThreshold) {
    return clarify("LOW_CONFIDENCE", riskFor(candidate));
  }

  if (hasNegativeNumber(candidate.slots)) {
    return clarify("INVALID_NUMERIC_SLOT", riskFor(candidate));
  }

  if (hasSuspiciousLessonDuration(candidate.slots)) {
    return confirm("SUSPICIOUS_DURATION", riskFor(candidate), backendNextAction(candidate.intent));
  }

  const targetCount = context.targetCount ?? readTargetCount(candidate.slots);
  if (targetCount !== undefined && targetCount !== 1 && confirmationIntents.has(candidate.intent)) {
    return clarify("TARGET_AMBIGUOUS", "high");
  }

  if (confirmationIntents.has(candidate.intent)) {
    return {
      kind: "confirm",
      riskLevel: "high",
      code: "CONFIRMATION_REQUIRED",
      nextAction: candidate.intent === "cancel_lesson"
        ? "confirm_cancel_lesson"
        : "confirm_update_training_record"
    };
  }

  if (candidate.intent === "unknown") {
    return rejected("UNSUPPORTED_INTENT", "medium");
  }

  return {
    kind: "execute",
    riskLevel: riskFor(candidate),
    code: "READY_TO_EXECUTE",
    nextAction: backendNextAction(candidate.intent)
  };
}

function rejected(code: string, riskLevel: RiskLevel): Decision {
  return { kind: "reject", riskLevel, code, nextAction: "reject" };
}

function clarify(code: string, riskLevel: RiskLevel): Decision {
  return { kind: "clarify", riskLevel, code, nextAction: "ask_clarification" };
}

function confirm(code: string, riskLevel: RiskLevel, nextAction: DecisionNextAction): Decision {
  return { kind: "confirm", riskLevel, code, nextAction };
}

function backendNextAction(intent: IntentCandidate["intent"]): DecisionNextAction {
  switch (intent) {
    case "schedule_lesson": return "create_lesson";
    case "record_training": return "record_training";
    case "query_schedule": return "query_schedule";
    case "query_student_recent_status": return "query_student_recent_status";
    case "update_lesson": return "update_lesson";
    case "cancel_lesson": return "cancel_lesson";
    case "update_training_record": return "update_training_record";
    case "delete_record":
    case "critical_management_action":
    case "unknown": return "reject";
    default: return "reject";
  }
}

function riskFor(candidate: IntentCandidate): RiskLevel {
  if (candidate.intent === "update_lesson") return "medium";
  if (candidate.intent === "cancel_lesson" || candidate.intent === "update_training_record") return "high";
  return "low";
}

function readTargetCount(slots: Record<string, unknown>): number | undefined {
  const count = slots.targetCount;
  return typeof count === "number" ? count : undefined;
}

function hasNegativeNumber(value: unknown): boolean {
  if (typeof value === "number") return !Number.isFinite(value) || value < 0;
  if (Array.isArray(value)) return value.some(hasNegativeNumber);
  if (isRecord(value)) return Object.values(value).some(hasNegativeNumber);
  return false;
}

function hasSuspiciousLessonDuration(value: Record<string, unknown>): boolean {
  return visitSlots(value, (key, item) => isDurationKey(key)
    && typeof item === "number"
    && item > maximumLessonDurationMinutes);
}

function visitSlots(value: unknown, visitor: (key: string, item: unknown) => boolean): boolean {
  if (Array.isArray(value)) return value.some((item) => visitSlots(item, visitor));
  if (!isRecord(value)) return false;
  return Object.entries(value).some(([key, item]) => visitor(key, item) || visitSlots(item, visitor));
}

function isDurationKey(key: string): boolean {
  return key === "durationMinutes" || key === "duration_minutes";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
