import type {
  Clock, ExecutionOutcome, IdGenerator, IntentCandidate, IntentExecutor, IntentInterpreter
} from "@intent-mvp/contracts";
import type { Conversation, PendingAction, Repositories } from "@intent-mvp/domain";
import { decide, type Decision } from "@intent-mvp/intent-engine";
import { createPendingAction, currentTargetVersion, isExpired, readPendingCandidate } from "./pending-actions.js";
import { mergeSlots, reduceConversation } from "./state-machine.js";

const INTERNAL_INTENT = "__conversation_intent";
const INTERNAL_PENDING_ACTION_ID = "__conversation_pending_action_id";

export interface ExecutorResolver {
  resolve(intent: IntentCandidate["intent"]): IntentExecutor | undefined;
}

export interface ConversationOrchestratorDependencies {
  interpreter: IntentInterpreter;
  repositories: Repositories;
  clock: Clock;
  ids: IdGenerator;
  executors: ExecutorResolver;
  prepareCandidate?: (candidate: IntentCandidate) => Promise<IntentCandidate> | IntentCandidate;
}

export interface HandleMessageInput {
  conversationId?: string;
  text: string;
  idempotencyKey?: string;
}

export interface HandleMessageResult {
  conversationId: string;
  state: Conversation["state"];
  candidate: IntentCandidate;
  pendingAction?: PendingAction;
  outcome?: ExecutionOutcome;
}

export interface ConfirmPendingActionInput {
  pendingActionId: string;
  idempotencyKey: string;
}

export interface ConfirmPendingActionResult {
  code: "COMPLETED" | "STALE_ACTION" | "ACTION_EXPIRED" | "ACTION_ALREADY_CONFIRMED" | "ACTION_NOT_FOUND" | "ACTION_CONFLICT" | "INVALID_PENDING_ACTION" | "EXECUTOR_NOT_FOUND";
  outcome?: ExecutionOutcome;
}

export interface ConversationOrchestrator {
  handleMessage(input: HandleMessageInput): Promise<HandleMessageResult>;
  confirmPendingAction(input: ConfirmPendingActionInput): Promise<ConfirmPendingActionResult>;
}

export function createConversationOrchestrator(
  deps: ConversationOrchestratorDependencies
): ConversationOrchestrator {
  return {
    async handleMessage(input) {
      const existingAction = input.idempotencyKey
        ? deps.repositories.pendingActions.findByIdempotencyKey(input.idempotencyKey)
        : undefined;
      if (existingAction) {
        const conversation = deps.repositories.conversations.findById(existingAction.conversationId);
        const restoredCandidate = readPendingCandidate(existingAction);
        if (conversation && restoredCandidate) {
          return { conversationId: conversation.id, state: conversation.state, candidate: restoredCandidate, pendingAction: existingAction };
        }
      }

      const replayed = findCompletedReplay(deps, input);
      if (replayed) return replayed;

      const conversation = findOrCreateConversation(deps, input.conversationId);
      deps.repositories.conversationMessages.create({
        id: deps.ids.next("message"),
        conversationId: conversation.id,
        role: "user",
        content: input.text,
        createdAt: deps.clock.now().toISOString()
      });
      const interpreted = await interpretWithSafeContinuation(deps, conversation, input.text);
      const prepared = await deps.prepareCandidate?.(interpreted) ?? interpreted;
      const decision = decide(prepared);
      const candidate = applyDecision(prepared, decision);
      const isNewIntent = activeIntent(conversation) !== undefined && activeIntent(conversation) !== candidate.intent;
      if (isNewIntent) cancelStoredPendingAction(deps, conversation);
      const slots = mergeSlots(isNewIntent ? {} : publicSlots(conversation.slots), candidate.slots);
      const startingState = isNewIntent
        ? reduceConversation(conversation.state, { type: "NEW_INTENT" })
        : conversation.state;
      const state = reduceConversation(startingState, { type: "INTERPRETED", candidate });

      if (state === "awaiting_confirmation") {
        const action = createPendingAction({
          id: deps.ids.next("pending"),
          conversationId: conversation.id,
          candidate,
          slots,
          idempotencyKey: input.idempotencyKey,
          clock: deps.clock
        });
        deps.repositories.pendingActions.create(action);
        const updated = replaceConversation(deps, conversation, state, slotsWithMetadata(slots, candidate.intent, action.id));
        recordIntentEvent(deps, updated.id, candidate.intent, "awaiting_confirmation", input.idempotencyKey);
        return { conversationId: updated.id, state, candidate, pendingAction: action };
      }
      const updated = replaceConversation(deps, conversation, state, slotsWithMetadata(slots, candidate.intent));
      if (state === "awaiting_clarification") {
        recordIntentEvent(deps, updated.id, candidate.intent, "awaiting_clarification", input.idempotencyKey);
        return { conversationId: updated.id, state, candidate };
      }
      if (decision.kind === "reject") {
        const outcome: ExecutionOutcome = {
          kind: "rejected",
          message: "该操作已被安全策略拒绝。",
          error: { code: decision.code, retryable: false }
        };
        const terminal = replaceConversation(deps, updated, reduceConversation(state, { type: "REJECT" }), slots);
        recordIntentEvent(deps, terminal.id, candidate.intent, "rejected", input.idempotencyKey);
        return { conversationId: terminal.id, state: terminal.state, candidate, outcome };
      }

      const executor = deps.executors.resolve(candidate.intent);
      if (!executor) {
        const failed = replaceConversation(deps, updated, reduceConversation(state, { type: "EXECUTION_FAILED" }), slots);
        recordIntentEvent(deps, failed.id, candidate.intent, "failed", input.idempotencyKey);
        return { conversationId: failed.id, state: failed.state, candidate, outcome: unsupportedOutcome(candidate) };
      }
      const outcome = await executor.execute({
        conversationId: updated.id,
        candidate,
        idempotencyKey: input.idempotencyKey ?? deps.ids.next("execution")
      });
      const terminal = replaceConversation(deps, updated, outcomeState(state, outcome), slots);
      recordIntentEvent(deps, terminal.id, candidate.intent, outcome.kind, input.idempotencyKey, {
        conversationId: terminal.id,
        state: terminal.state,
        candidate,
        outcome
      });
      return { conversationId: terminal.id, state: terminal.state, candidate, outcome };
    },

    async confirmPendingAction(input) {
      const action = deps.repositories.pendingActions.findById(input.pendingActionId);
      if (!action) return { code: "ACTION_NOT_FOUND" };
      if (action.status === "confirmed") return { code: "ACTION_ALREADY_CONFIRMED" };
      if (isExpired(action, deps.clock)) {
        expireAction(deps, action);
        return { code: "ACTION_EXPIRED" };
      }
      if (action.targetId && action.targetVersion !== null) {
        if (currentTargetVersion(action, deps.repositories) !== action.targetVersion) {
          return { code: "STALE_ACTION" };
        }
      }
      const candidate = readPendingCandidate(action);
      if (!candidate) return { code: "INVALID_PENDING_ACTION" };
      const executor = deps.executors.resolve(action.intent);
      if (!executor) return { code: "EXECUTOR_NOT_FOUND" };

      const claimed = deps.repositories.pendingActions.replace({
        ...action,
        status: "confirmed",
        version: action.version + 1,
        updatedAt: deps.clock.now().toISOString()
      }, action.version);
      if (!claimed) return { code: "ACTION_CONFLICT" };

      const outcome = await executor.execute({
        conversationId: action.conversationId,
        candidate,
        idempotencyKey: action.idempotencyKey ?? input.idempotencyKey
      });
      const conversation = deps.repositories.conversations.findById(action.conversationId);
      if (conversation) {
        const terminal = replaceConversation(deps, conversation, outcomeState(conversation.state, outcome), conversation.slots);
        recordIntentEvent(deps, terminal.id, action.intent, outcome.kind, input.idempotencyKey);
      }
      return { code: "COMPLETED", outcome };
    }
  };
}

function applyDecision(candidate: IntentCandidate, decision: Decision): IntentCandidate {
  if (decision.kind === "clarify") {
    return { ...candidate, needs_clarification: true, clarification_question: candidate.clarification_question ?? "请补充必要信息。", needs_confirmation: false, confirmation_question: null, next_action: "ask_clarification" } as IntentCandidate;
  }
  if (decision.kind === "confirm") {
    return { ...candidate, needs_clarification: false, clarification_question: null, needs_confirmation: true, confirmation_question: candidate.confirmation_question ?? "请确认该操作。", next_action: decision.nextAction } as IntentCandidate;
  }
  return { ...candidate, needs_clarification: false, clarification_question: null, needs_confirmation: false, confirmation_question: null, next_action: decision.nextAction } as IntentCandidate;
}

function findOrCreateConversation(deps: ConversationOrchestratorDependencies, requestedId: string | undefined): Conversation {
  const id = requestedId ?? deps.ids.next("conversation");
  const existing = deps.repositories.conversations.findById(id);
  if (existing) return existing;
  const now = deps.clock.now().toISOString();
  return deps.repositories.conversations.create({
    id,
    state: "idle",
    slots: {},
    version: 1,
    createdAt: now,
    updatedAt: now
  });
}

function replaceConversation(
  deps: ConversationOrchestratorDependencies,
  conversation: Conversation,
  state: Conversation["state"],
  slots: Record<string, unknown>
): Conversation {
  const updated = {
    ...conversation,
    state,
    slots,
    version: conversation.version + 1,
    updatedAt: deps.clock.now().toISOString()
  };
  return deps.repositories.conversations.replace(updated, conversation.version) ?? updated;
}

function expireAction(deps: ConversationOrchestratorDependencies, action: PendingAction): void {
  deps.repositories.pendingActions.replace({
    ...action,
    status: "expired",
    version: action.version + 1,
    updatedAt: deps.clock.now().toISOString()
  }, action.version);
  const conversation = deps.repositories.conversations.findById(action.conversationId);
  if (conversation) replaceConversation(deps, conversation, reduceConversation(conversation.state, { type: "EXPIRED" }), conversation.slots);
}

function activeIntent(conversation: Conversation): string | undefined {
  const intent = conversation.slots[INTERNAL_INTENT];
  return typeof intent === "string" ? intent : undefined;
}

function publicSlots(slots: Record<string, unknown>): Record<string, unknown> {
  const { [INTERNAL_INTENT]: _intent, [INTERNAL_PENDING_ACTION_ID]: _pendingAction, ...publicValues } = slots;
  return publicValues;
}

function slotsWithMetadata(
  slots: Record<string, unknown>,
  intent: string,
  pendingActionId?: string
): Record<string, unknown> {
  return {
    ...slots,
    [INTERNAL_INTENT]: intent,
    ...(pendingActionId ? { [INTERNAL_PENDING_ACTION_ID]: pendingActionId } : {})
  };
}

function cancelStoredPendingAction(deps: ConversationOrchestratorDependencies, conversation: Conversation): void {
  const actionId = conversation.slots[INTERNAL_PENDING_ACTION_ID];
  if (typeof actionId !== "string") return;
  const action = deps.repositories.pendingActions.findById(actionId);
  if (!action || action.status !== "pending") return;
  const status = isExpired(action, deps.clock) ? "expired" : "cancelled";
  deps.repositories.pendingActions.replace({
    ...action,
    status,
    version: action.version + 1,
    updatedAt: deps.clock.now().toISOString()
  }, action.version);
}

async function interpretWithSafeContinuation(
  deps: ConversationOrchestratorDependencies,
  conversation: Conversation,
  text: string
): Promise<IntentCandidate> {
  const interpret = (previousSlots: Record<string, unknown>) => deps.interpreter.interpret({
    conversationId: conversation.id,
    text,
    previousSlots
  });
  if (conversation.state === "awaiting_confirmation") return interpret({});
  if (conversation.state !== "awaiting_clarification") return interpret(publicSlots(conversation.slots));

  const probe = await interpret({});
  if (activeIntent(conversation) !== probe.intent) return probe;
  return interpret(publicSlots(conversation.slots));
}

function outcomeState(current: Conversation["state"], outcome: ExecutionOutcome): Conversation["state"] {
  switch (outcome.kind) {
    case "completed":
      return reduceConversation(current, { type: "EXECUTION_SUCCEEDED" });
    case "clarification":
      return "awaiting_clarification";
    case "confirmation":
      return "awaiting_confirmation";
    case "rejected":
      return reduceConversation(current, { type: "REJECT" });
    case "failed":
    case "unsupported":
      return reduceConversation(current, { type: "EXECUTION_FAILED" });
  }
}

function unsupportedOutcome(candidate: IntentCandidate): ExecutionOutcome {
  return {
    kind: "unsupported",
    message: `No executor is registered for ${candidate.intent}`,
    error: { code: "EXECUTOR_NOT_FOUND", retryable: false }
  };
}

function findCompletedReplay(
  deps: ConversationOrchestratorDependencies,
  input: HandleMessageInput
): HandleMessageResult | undefined {
  if (!input.conversationId || !input.idempotencyKey || !deps.repositories.intentEvents) return undefined;
  const event = deps.repositories.intentEvents.list({ conversationId: input.conversationId })
    .find((entry) => entry.idempotencyKey === input.idempotencyKey);
  const replay = event?.payload.replay;
  if (!replay || typeof replay !== "object" || Array.isArray(replay)) return undefined;
  const value = replay as Record<string, unknown>;
  if (typeof value.state !== "string" || !value.candidate || typeof value.candidate !== "object" || !value.outcome || typeof value.outcome !== "object") return undefined;
  return {
    conversationId: input.conversationId,
    state: value.state as Conversation["state"],
    candidate: value.candidate as IntentCandidate,
    outcome: value.outcome as ExecutionOutcome
  };
}

function recordIntentEvent(
  deps: ConversationOrchestratorDependencies,
  conversationId: string,
  intent: IntentCandidate["intent"],
  outcome: string,
  idempotencyKey: string | undefined,
  replay?: HandleMessageResult
): void {
  const intentEvents = deps.repositories.intentEvents;
  if (!intentEvents) return;
  const now = deps.clock.now().toISOString();
  intentEvents.create({
    id: deps.ids.next("intent_event"), conversationId, eventType: "conversation_outcome", intent,
    payload: { outcome, ...(replay ? { replay: { state: replay.state, candidate: replay.candidate, outcome: replay.outcome } } : {}) }, idempotencyKey: idempotencyKey ?? null, createdAt: now
  });
}
