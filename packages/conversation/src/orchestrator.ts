import type {
  Clock, ExecutionOutcome, IdGenerator, IntentCandidate, IntentExecutor, IntentInterpreter
} from "@intent-mvp/contracts";
import type { Conversation, PendingAction, Repositories } from "@intent-mvp/domain";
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

      const conversation = findOrCreateConversation(deps, input.conversationId);
      deps.repositories.conversationMessages.create({
        id: deps.ids.next("message"),
        conversationId: conversation.id,
        role: "user",
        content: input.text,
        createdAt: deps.clock.now().toISOString()
      });
      const candidate = await interpretWithSafeContinuation(deps, conversation, input.text);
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
        return { conversationId: updated.id, state, candidate, pendingAction: action };
      }
      const updated = replaceConversation(deps, conversation, state, slotsWithMetadata(slots, candidate.intent));
      if (state === "awaiting_clarification") {
        return { conversationId: updated.id, state, candidate };
      }

      const executor = deps.executors.resolve(candidate.intent);
      if (!executor) {
        const failed = replaceConversation(deps, updated, reduceConversation(state, { type: "EXECUTION_FAILED" }), slots);
        return { conversationId: failed.id, state: failed.state, candidate, outcome: unsupportedOutcome(candidate) };
      }
      const outcome = await executor.execute({
        conversationId: updated.id,
        candidate,
        idempotencyKey: input.idempotencyKey ?? deps.ids.next("execution")
      });
      const terminal = replaceConversation(deps, updated, outcomeState(state, outcome), slots);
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
      if (conversation) replaceConversation(deps, conversation, outcomeState(conversation.state, outcome), conversation.slots);
      return { code: "COMPLETED", outcome };
    }
  };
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
