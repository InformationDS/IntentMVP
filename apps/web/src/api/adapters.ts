import Type from "typebox";
import type { ActivityPageApi } from "../features/activity/ActivityPage.js";
import type { AssistantConversation, AssistantConversationResult, AssistantOutcome, AssistantPageApi } from "../features/assistant/AssistantPage.js";
import type { ConfigurationPageApi, ConfigurationUpdate, ConfiguredExercise } from "../features/configuration/ConfigurationPage.js";
import { apiClient } from "./client.js";

const MessageSchema = Type.Object({ id: Type.String(), role: Type.Union([Type.Literal("user"), Type.Literal("assistant"), Type.Literal("system")]), content: Type.String() });
const PendingSchema = Type.Optional(Type.Object({ id: Type.String(), intent: Type.String(), preview: Type.Record(Type.String(), Type.Unknown()), status: Type.String() }));
const ConversationSchema = Type.Object({ id: Type.String(), state: Type.String(), messages: Type.Array(MessageSchema), pendingAction: PendingSchema });
const HandleMessageSchema = Type.Object({ conversationId: Type.String(), state: Type.String(), candidate: Type.Object({ intent: Type.String(), reason: Type.String(), confirmation_question: Type.Union([Type.String(), Type.Null()]), clarification_question: Type.Union([Type.String(), Type.Null()]) }), pendingAction: PendingSchema, outcome: Type.Optional(Type.Object({ kind: Type.String(), message: Type.String(), resource: Type.Optional(Type.Object({ type: Type.String(), id: Type.String() })) })) });
const ConfirmSchema = Type.Object({ code: Type.String(), outcome: Type.Optional(Type.Object({ kind: Type.String(), message: Type.String(), resource: Type.Optional(Type.Object({ type: Type.String(), id: Type.String() })) })) });
const ExerciseSchema = Type.Object({ id: Type.String(), name: Type.String(), aliases: Type.Array(Type.String()), bodyParts: Type.Array(Type.String()), active: Type.Boolean(), version: Type.Number() });
const ConfigurationSchema = Type.Object({ defaultLessonDurationMinutes: Type.Number(), llm: Type.Object({ configured: Type.Boolean(), baseUrl: Type.Union([Type.String(), Type.Null()]), model: Type.Union([Type.String(), Type.Null()]), keyLast4: Type.Union([Type.String(), Type.Null()]) }), exercises: Type.Array(ExerciseSchema) });
const ConnectionSchema = Type.Object({ ok: Type.Boolean(), latencyMs: Type.Number(), errorCode: Type.Optional(Type.String()) });
const ActivitySchema = Type.Array(Type.Object({ id: Type.String(), description: Type.String(), intent: Type.Union([Type.String(), Type.Null()]), outcome: Type.Union([Type.Literal("completed"), Type.Literal("awaiting_confirmation"), Type.Literal("rejected"), Type.Literal("failed")]), createdAt: Type.String() }));
const AuditSchema = Type.Object({ id: Type.String(), before: Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()]), after: Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()]) });
const CancelSchema = Type.Object({ code: Type.Literal("CANCELLED") });
const assistantConversationStorageKey = "intent-mvp.assistant.conversation";

interface StoredAssistantConversation {
  conversationId: string;
  clarification?: AssistantOutcome;
}

function readStoredConversation(): StoredAssistantConversation | undefined {
  try {
    const raw = window.sessionStorage.getItem(assistantConversationStorageKey);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { conversationId?: unknown; clarification?: unknown };
    if (typeof parsed.conversationId !== "string") return undefined;
    const clarification = parsed.clarification;
    if (
      typeof clarification === "object" && clarification !== null &&
      "kind" in clarification && clarification.kind === "clarification" &&
      "message" in clarification && typeof clarification.message === "string"
    ) return { conversationId: parsed.conversationId, clarification: clarification as AssistantOutcome };
    return { conversationId: parsed.conversationId };
  } catch {
    return undefined;
  }
}

function storeConversation(conversationId: string, outcome?: AssistantOutcome): void {
  try {
    const clarification = outcome?.kind === "clarification" ? outcome : undefined;
    window.sessionStorage.setItem(assistantConversationStorageKey, JSON.stringify({ conversationId, ...(clarification ? { clarification } : {}) }));
  } catch {
    // Browser storage can be disabled; the current page still keeps the in-memory ID.
  }
}

function resourceLink(resource: { type: string; id: string } | undefined) {
  if (!resource) return undefined;
  return { href: resource.type === "lesson" ? `/lessons?selected=${encodeURIComponent(resource.id)}` : `/training-records?selected=${encodeURIComponent(resource.id)}`, label: "查看已更新资源" };
}

function pendingAction(action: { id: string; intent: string; preview: Record<string, unknown>; status: string } | undefined) {
  if (!action || action.status !== "pending") return undefined;
  const candidate = action.preview.candidate as { confirmation_question?: unknown } | undefined;
  return { id: action.id, kind: "confirmation" as const, title: "请确认操作", summary: typeof candidate?.confirmation_question === "string" ? candidate.confirmation_question : "该操作将修改业务数据。", confirmLabel: "确认", cancelLabel: "取消" };
}

function toAssistant(result: { candidate?: { clarification_question: string | null; confirmation_question: string | null }; pendingAction?: { id: string; intent: string; preview: Record<string, unknown>; status: string }; outcome?: { kind: string; message: string; resource?: { type: string; id: string } }, messages?: Array<{ id: string; role: string; content: string }> }): AssistantConversationResult {
  const generated = result.candidate?.clarification_question ?? result.candidate?.confirmation_question;
  const output: AssistantConversationResult = {};
  if (result.messages) output.messages = result.messages.filter((message) => message.role !== "system").map((message) => ({ id: message.id, role: message.role === "assistant" ? "assistant" as const : "user" as const, content: message.content }));
  const action = pendingAction(result.pendingAction);
  if (action) output.pendingAction = action;
  if (result.outcome) {
    const link = resourceLink(result.outcome.resource);
    output.outcome = { kind: result.outcome.kind as AssistantOutcome["kind"], message: result.outcome.message, ...(link ? { resource: link } : {}) };
  }
  else if (generated) output.outcome = { kind: result.candidate?.clarification_question ? "clarification" : "confirmation", message: generated };
  return output;
}

export class BrowserAssistantApi implements AssistantPageApi {
  private conversationId: string | undefined;
  async loadConversation(): Promise<AssistantConversation> {
    const stored = readStoredConversation();
    this.conversationId ??= stored?.conversationId;
    if (!this.conversationId) {
      const created = await apiClient.post("/conversations", {}, Type.Object({ id: Type.String() })); this.conversationId = created.id; storeConversation(created.id);
    }
    const conversation = await apiClient.get(`/conversations/${encodeURIComponent(this.conversationId)}`, ConversationSchema);
    const result = toAssistant(conversation);
    const clarification = conversation.state === "awaiting_clarification" ? stored?.clarification : undefined;
    const outcome = result.outcome ?? clarification;
    return { messages: result.messages ?? [], ...(result.pendingAction ? { pendingAction: result.pendingAction } : {}), ...(outcome ? { outcome } : {}) };
  }
  async sendMessage(text: string) {
    if (!this.conversationId) await this.loadConversation();
    const result = await apiClient.post(`/conversations/${encodeURIComponent(this.conversationId!)}/messages`, { text }, HandleMessageSchema);
    this.conversationId = result.conversationId;
    const restored = await apiClient.get(`/conversations/${encodeURIComponent(this.conversationId)}`, ConversationSchema);
    const output = toAssistant({ ...result, messages: restored.messages });
    storeConversation(result.conversationId, output.outcome);
    return output;
  }
  async confirmPendingAction(actionId: string, confirmed: boolean) {
    if (!confirmed) { await apiClient.post(`/pending-actions/${encodeURIComponent(actionId)}/cancel`, {}, CancelSchema); return this.loadConversation(); }
    const result = await apiClient.post(`/pending-actions/${encodeURIComponent(actionId)}/confirm`, {}, ConfirmSchema);
    const restored = this.conversationId ? await apiClient.get(`/conversations/${encodeURIComponent(this.conversationId)}`, ConversationSchema) : undefined;
    const output = toAssistant({ ...result, ...(restored ? { messages: restored.messages } : {}) });
    if (this.conversationId) storeConversation(this.conversationId, output.outcome);
    return output;
  }
}

export const activityApi: ActivityPageApi = {
  listActivity: (filter) => apiClient.get(`/activity${filter?.outcome ? `?outcome=${encodeURIComponent(filter.outcome)}` : ""}`, ActivitySchema),
  getAuditDetail: (id) => apiClient.get(`/activity/${encodeURIComponent(id)}`, AuditSchema)
};

export const configurationApi: ConfigurationPageApi = {
  getConfiguration: () => apiClient.get("/configuration", ConfigurationSchema),
  updateConfiguration: (input: ConfigurationUpdate) => apiClient.post("/configuration", input, ConfigurationSchema),
  addExercise: (input) => apiClient.post("/configuration/exercises", input, ExerciseSchema),
  updateExercise: (input: ConfiguredExercise) => apiClient.post(`/configuration/exercises/${encodeURIComponent(input.id)}`, input, ExerciseSchema),
  deactivateExercise: async (id, expectedVersion) => { await apiClient.post(`/configuration/exercises/${encodeURIComponent(id)}/deactivate`, { expectedVersion }, Type.Object({})); },
  clearLlmKey: async () => { await apiClient.post("/configuration/llm/clear-key", {}, Type.Object({})); },
  testLlmConnection: () => apiClient.post("/configuration/llm/test", {}, ConnectionSchema)
};
