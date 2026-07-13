import Type from "typebox";

export const approvedIntentNames = [
  "schedule_lesson",
  "record_training",
  "query_schedule",
  "query_student_recent_status",
  "update_lesson",
  "cancel_lesson",
  "update_training_record",
  "delete_record",
  "critical_management_action",
  "unknown"
] as const;

export const IntentNameSchema = Type.Union(
  approvedIntentNames.map((intent) => Type.Literal(intent))
);
export type IntentName = Type.Static<typeof IntentNameSchema>;

export const RiskLevelSchema = Type.Union([
  Type.Literal("low"),
  Type.Literal("medium"),
  Type.Literal("high"),
  Type.Literal("critical")
]);
export type RiskLevel = Type.Static<typeof RiskLevelSchema>;

const allNextActions = [
  "ask_clarification",
  "reject",
  "query_schedule",
  "query_student_recent_status",
  "create_lesson",
  "record_training",
  "resolve_target_lesson",
  "resolve_target_training_record",
  "resolve_exercise",
  "confirm_cancel_lesson",
  "confirm_update_training_record",
  "update_lesson",
  "cancel_lesson",
  "update_training_record"
] as const;

export const NextActionSchema = Type.Union(
  allNextActions.map((action) => Type.Literal(action))
);
export type NextAction = Type.Static<typeof NextActionSchema>;

const candidateBase = {
  intent: IntentNameSchema,
  confidence: Type.Number({ minimum: 0, maximum: 1 }),
  reason: Type.String({ minLength: 1 }),
  slots: Type.Record(Type.String(), Type.Unknown()),
  missing_fields: Type.Array(Type.String()) ,
  risk_level: RiskLevelSchema
};

const clarificationOnly = Type.Object({
  needs_clarification: Type.Literal(true),
  clarification_question: Type.String({ minLength: 1 }),
  needs_confirmation: Type.Literal(false),
  confirmation_question: Type.Null(),
  next_action: Type.Literal("ask_clarification")
});

const confirmationOnly = Type.Object({
  needs_clarification: Type.Literal(false),
  clarification_question: Type.Null(),
  needs_confirmation: Type.Literal(true),
  confirmation_question: Type.String({ minLength: 1 }),
  next_action: Type.Union([
    Type.Literal("confirm_cancel_lesson"),
    Type.Literal("confirm_update_training_record")
  ])
});

const directAction = Type.Object({
  needs_clarification: Type.Literal(false),
  clarification_question: Type.Null(),
  needs_confirmation: Type.Literal(false),
  confirmation_question: Type.Null(),
  next_action: Type.Union(allNextActions
    .filter((action) => action !== "ask_clarification" && !action.startsWith("confirm_"))
    .map((action) => Type.Literal(action)))
});

export const IntentCandidateSchema = Type.Union([
  Type.Object({ ...candidateBase, ...clarificationOnly.properties }),
  Type.Object({ ...candidateBase, ...confirmationOnly.properties }),
  Type.Object({ ...candidateBase, ...directAction.properties })
]);
export type IntentCandidate = Type.Static<typeof IntentCandidateSchema>;

export const InterpretInputSchema = Type.Object({
  conversationId: Type.String({ minLength: 1 }),
  text: Type.String({ minLength: 1 }),
  previousSlots: Type.Optional(Type.Record(Type.String(), Type.Unknown()))
});
export type InterpretInput = Type.Static<typeof InterpretInputSchema>;
