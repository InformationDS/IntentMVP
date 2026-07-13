import Type from "typebox";
import type { IntentCandidate } from "./intent.js";

export const ConversationStateSchema = Type.Union([
  Type.Literal("idle"),
  Type.Literal("awaiting_clarification"),
  Type.Literal("awaiting_confirmation"),
  Type.Literal("executing"),
  Type.Literal("completed"),
  Type.Literal("rejected"),
  Type.Literal("failed"),
  Type.Literal("expired")
]);
export type ConversationState = Type.Static<typeof ConversationStateSchema>;

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(prefix: string): string;
}

export interface ChatCompletionRequest {
  system: string;
  user: string;
}

export interface ChatCompletionResult {
  content: string;
}

export interface LlmClient {
  complete(request: ChatCompletionRequest): Promise<ChatCompletionResult>;
}

export interface IntentInterpreter {
  interpret(input: import("./intent.js").InterpretInput): Promise<IntentCandidate>;
}

export interface ExecutionContext {
  conversationId: string;
  candidate: IntentCandidate;
  idempotencyKey: string;
}

export interface ExecutionOutcome {
  kind: "completed" | "clarification" | "confirmation" | "rejected" | "failed" | "unsupported";
  message: string;
  resource?: { type: "lesson" | "training_record"; id: string };
  error?: { code: string; retryable: boolean };
}

export interface IntentExecutor {
  execute(context: ExecutionContext): Promise<ExecutionOutcome>;
}
