import Schema from "typebox/schema";
import {
  IntentCandidateSchema,
  type IntentCandidate,
  type IntentInterpreter,
  type InterpretInput,
  type LlmClient
} from "@intent-mvp/contracts";
import { LlmProtocolError } from "@intent-mvp/llm";
import type { IntentKnowledgeBase, RoutingKnowledgeBase } from "./kb-loader.js";
import { completeSameDayLessonReschedule, normalizeIntentName, normalizeJsonObject } from "./normalize.js";

export interface CreateIntentInterpreterOptions {
  kb: IntentKnowledgeBase;
  llm: LlmClient;
  routingKb?: RoutingKnowledgeBase;
  loadIntentKb?: (intent: string) => IntentKnowledgeBase;
}

interface RoutingCandidate {
  intent: IntentCandidate["intent"];
  confidence: number;
  reason: string;
  requiredDocs: string[];
}

export function createIntentInterpreter(options: CreateIntentInterpreterOptions): IntentInterpreter {
  return {
    async interpret(input: InterpretInput): Promise<IntentCandidate> {
      const { routingKb, loadIntentKb } = options;
      if (routingKb && loadIntentKb) {
        return interpretInTwoStages({ llm: options.llm, routingKb, loadIntentKb }, input);
      }
      return interpretInSingleStage(options, input);
    }
  };
}

async function interpretInSingleStage(
  options: CreateIntentInterpreterOptions,
  input: InterpretInput
): Promise<IntentCandidate> {
      const first = await completeOrInvalid(options.llm, {
        system: buildSystemPrompt(options.kb),
        user: buildUserPrompt(input)
      });
      const candidate = parseCandidate(first);
      if (candidate !== null) return candidate;

      const repaired = await completeOrInvalid(options.llm, {
        system: "修复：仅输出符合既定 JSON 契约的 JSON 对象，不要 Markdown、解释或新增字段。",
        user: first
      });
      const repairedCandidate = parseCandidate(repaired);
      if (repairedCandidate !== null) return repairedCandidate;

      throw new LlmProtocolError(
        "LLM_INVALID_RESPONSE",
        "The language model completion did not match the intent candidate contract.",
        false
      );
}

async function interpretInTwoStages(
  options: Required<Pick<CreateIntentInterpreterOptions, "llm" | "routingKb" | "loadIntentKb">>,
  input: InterpretInput
): Promise<IntentCandidate> {
  const routingContent = await completeOrInvalid(options.llm, {
    system: buildRoutingSystemPrompt(options.routingKb),
    user: buildUserPrompt(input)
  });
  const directCandidate = parseCandidate(routingContent);
  if (directCandidate !== null) return directCandidate;
  const routing = tryParseRoutingCandidate(routingContent);
  if (routing === null) {
    throw new LlmProtocolError(
      "LLM_INVALID_RESPONSE",
      "The language model routing response did not match the routing contract.",
      false
    );
  }

  const kb = options.loadIntentKb(routing.intent);
  const candidateContent = await completeOrInvalid(options.llm, {
    system: buildIntentSystemPrompt(kb, routing.intent),
    user: buildIntentUserPrompt(input, routing)
  });
  const candidate = parseCandidate(candidateContent, routing.intent);
  if (candidate !== null) return candidate;

  const repaired = await completeOrInvalid(options.llm, {
    system: buildRepairSystemPrompt(kb, routing.intent),
    user: candidateContent
  });
  const repairedCandidate = parseCandidate(repaired, routing.intent);
  if (repairedCandidate !== null) return repairedCandidate;

  throw new LlmProtocolError(
    "LLM_INVALID_RESPONSE",
    "The language model completion did not match the intent candidate contract.",
    false
  );
}

async function completeOrInvalid(llm: LlmClient, request: { system: string; user: string }): Promise<string> {
  return (await llm.complete(request)).content;
}

function tryParseCandidate(content: string, expectedIntent?: IntentCandidate["intent"]): IntentCandidate | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = normalizeJsonObject(content);
  } catch {
    return null;
  }
  const intent = normalizeIntentName(parsed.intent);
  if (intent === null) return null;
  if (expectedIntent !== undefined && intent !== expectedIntent) return null;
  const candidate = { ...parsed, intent };
  return Schema.Check(IntentCandidateSchema, candidate)
    ? candidate as IntentCandidate
    : null;
}

function parseCandidate(content: string, expectedIntent?: IntentCandidate["intent"]): IntentCandidate | null {
  const candidate = tryParseCandidate(content, expectedIntent);
  if (candidate === null) return null;
  const completed = completeSameDayLessonReschedule(candidate);
  return Schema.Check(IntentCandidateSchema, completed) ? completed : candidate;
}

function tryParseRoutingCandidate(content: string): RoutingCandidate | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = normalizeJsonObject(content);
  } catch {
    return null;
  }
  const intent = normalizeIntentName(parsed.intent);
  const confidence = parsed.confidence;
  const reason = parsed.reason;
  const requiredDocs = parsed.required_docs;
  if (
    intent === null ||
    typeof confidence !== "number" || !Number.isFinite(confidence) || confidence < 0 || confidence > 1 ||
    typeof reason !== "string" || reason.trim().length === 0 ||
    !Array.isArray(requiredDocs) || !requiredDocs.every((document) => typeof document === "string")
  ) return null;
  return { intent, confidence, reason, requiredDocs };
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

function buildRoutingSystemPrompt(kb: RoutingKnowledgeBase): string {
  return [
    "你执行第一阶段轻量意图路由。只输出 routing-output-schema JSON 对象，不要抽取完整 slots，不要 Markdown 或解释。",
    kb.routingRules,
    kb.outputSchema
  ].join("\n\n");
}

function buildIntentSystemPrompt(kb: IntentKnowledgeBase, intent: IntentCandidate["intent"]): string {
  return [
    `你执行第二阶段完整 intent 解析。第一阶段已确定 intent 为 ${intent}；必须保持该 intent，并仅输出 intent-output-schema JSON 对象，不要 Markdown 或解释。`,
    kb.outputSchema,
    kb.safetyPolicy,
    kb.sharedRules,
    kb.timePolicy,
    ...(kb.additionalDocuments ?? []),
    kb.intentDocument
  ].filter((document): document is string => document !== null).join("\n\n");
}

function buildRepairSystemPrompt(kb: IntentKnowledgeBase, intent: IntentCandidate["intent"]): string {
  return `${buildIntentSystemPrompt(kb, intent)}\n\n修复：仅输出符合既定 JSON 契约的 JSON 对象，不要 Markdown、解释或新增字段。`;
}

function buildUserPrompt(input: InterpretInput): string {
  const previousSlots = input.previousSlots === undefined
    ? "{}"
    : JSON.stringify(input.previousSlots);
  return `conversation_id: ${input.conversationId}\nprevious_slots: ${previousSlots}\nuser_message: ${input.text}`;
}

function buildIntentUserPrompt(input: InterpretInput, routing: RoutingCandidate): string {
  return `${buildUserPrompt(input)}\nfirst_stage_routing: ${JSON.stringify({ intent: routing.intent, confidence: routing.confidence, reason: routing.reason, required_docs: routing.requiredDocs })}`;
}
