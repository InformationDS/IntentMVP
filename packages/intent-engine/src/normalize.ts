import { approvedIntentNames, type IntentCandidate, type IntentName } from "@intent-mvp/contracts";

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

export function completeSameDayLessonReschedule(candidate: IntentCandidate): IntentCandidate {
  if (candidate.intent !== "update_lesson") return candidate;
  const slots = asRecord(candidate.slots);
  const targetTime = asRecord(asRecord(slots.target_lesson_selector).time);
  const targetDate = asRecord(targetTime.date_semantic);
  const newTime = asRecord(slots.new_time);
  if (
    text(slots.update_operation) !== "reschedule_lesson" ||
    text(slots.student_name) === undefined ||
    !isSingleDayDate(targetDate) ||
    !isClockTime(asRecord(newTime.time_semantic)) ||
    newTime.date_semantic !== undefined
  ) return candidate;

  return {
    ...candidate,
    slots: {
      ...slots,
      new_time: {
        ...newTime,
        date_text: text(targetTime.date_text) ?? null,
        date_semantic: targetDate
      }
    },
    missing_fields: [],
    needs_clarification: false,
    clarification_question: null,
    needs_confirmation: false,
    confirmation_question: null,
    next_action: "resolve_target_lesson"
  } as unknown as IntentCandidate;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function isSingleDayDate(value: Record<string, unknown>): boolean {
  switch (text(value.type)) {
    case "relative_day":
      return finiteNumber(value.offset_days);
    case "weekday": {
      const weekday = text(value.weekday);
      return weekday !== undefined && /^[1-7]$/.test(weekday);
    }
    case "absolute_date":
      return integerInRange(value.month, 1, 12) && integerInRange(value.day, 1, 31);
    default:
      return false;
  }
}

function isClockTime(value: Record<string, unknown>): boolean {
  return integerInRange(value.hour, 0, 23) && integerInRange(value.minute, 0, 59);
}

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function integerInRange(value: unknown, minimum: number, maximum: number): boolean {
  return finiteNumber(value) && Number.isInteger(value) && value >= minimum && value <= maximum;
}

function removeJsonCodeFence(content: string): string {
  if (!content.startsWith("```")) return content;
  const openingLineEnd = content.indexOf("\n");
  if (openingLineEnd < 0 || !content.endsWith("```")) return content;
  const opening = content.slice(0, openingLineEnd).trim();
  if (opening !== "```" && opening.toLowerCase() !== "```json") return content;
  return content.slice(openingLineEnd + 1, -3).trim();
}
