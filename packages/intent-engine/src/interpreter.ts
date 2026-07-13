import Schema from "typebox/schema";
import {
  IntentCandidateSchema,
  type IntentCandidate,
  type IntentInterpreter,
  type InterpretInput,
  type LlmClient
} from "@intent-mvp/contracts";
import { LlmProtocolError } from "@intent-mvp/llm";
import type { IntentKnowledgeBase } from "./kb-loader.js";
import { normalizeIntentName, normalizeJsonObject } from "./normalize.js";

export interface CreateIntentInterpreterOptions {
  kb: IntentKnowledgeBase;
  llm: LlmClient;
}

export function createIntentInterpreter(options: CreateIntentInterpreterOptions): IntentInterpreter {
  return {
    async interpret(input: InterpretInput): Promise<IntentCandidate> {
      const first = await completeOrInvalid(options.llm, {
        system: buildSystemPrompt(options.kb),
        user: buildUserPrompt(input)
      });
      const candidate = tryParseCandidate(first);
      if (candidate !== null) return candidate;

      const repaired = await completeOrInvalid(options.llm, {
        system: "修复：仅输出符合既定 JSON 契约的 JSON 对象，不要 Markdown、解释或新增字段。",
        user: first
      });
      const repairedCandidate = tryParseCandidate(repaired);
      if (repairedCandidate !== null) return repairedCandidate;

      throw new LlmProtocolError(
        "LLM_INVALID_RESPONSE",
        "The language model completion did not match the intent candidate contract.",
        false
      );
    }
  };
}

async function completeOrInvalid(llm: LlmClient, request: { system: string; user: string }): Promise<string> {
  return (await llm.complete(request)).content;
}

function tryParseCandidate(content: string): IntentCandidate | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = normalizeJsonObject(content);
  } catch {
    return null;
  }
  const intent = normalizeIntentName(parsed.intent);
  if (intent === null) return null;
  const candidate = { ...parsed, intent };
  return Schema.Check(IntentCandidateSchema, candidate)
    ? candidate as IntentCandidate
    : null;
}

function buildSystemPrompt(kb: IntentKnowledgeBase): string {
  return [
    kb.routingRules,
    kb.outputSchema,
    kb.safetyPolicy,
    kb.sharedRules,
    kb.timePolicy,
    kb.intentDocument
  ].filter((document): document is string => document !== null).join("\n\n");
}

function buildUserPrompt(input: InterpretInput): string {
  const previousSlots = input.previousSlots === undefined
    ? "{}"
    : JSON.stringify(input.previousSlots);
  return `conversation_id: ${input.conversationId}\nprevious_slots: ${previousSlots}\nuser_message: ${input.text}`;
}
