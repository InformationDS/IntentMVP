import { describe, expect, it, vi } from "vitest";
import type {
  Clock, ExecutionOutcome, IdGenerator, IntentCandidate, IntentExecutor
} from "@intent-mvp/contracts";
import type { Conversation, PendingAction, Repositories } from "@intent-mvp/domain";
import {
  createConversationOrchestrator,
  mergeSlots,
  reduceConversation,
  type ConversationEvent
} from "../src/index.js";

function candidate(overrides: Partial<IntentCandidate> = {}): IntentCandidate {
  return {
    intent: "cancel_lesson",
    confidence: 0.95,
    reason: "requested cancellation",
    slots: { targetType: "lesson", targetId: "lesson-1", targetVersion: 2 },
    missing_fields: [],
    risk_level: "high",
    needs_clarification: false,
    clarification_question: null,
    needs_confirmation: true,
    confirmation_question: "Confirm cancellation?",
    next_action: "confirm_cancel_lesson",
    ...overrides
  } as IntentCandidate;
}

describe("conversation state reduction", () => {
  it("moves missing fields to clarification and never confirmation", () => {
    const next = reduceConversation("idle", {
      type: "INTERPRETED",
      candidate: candidate({
        missing_fields: ["student_name"],
        needs_clarification: true,
        clarification_question: "Which student?",
        needs_confirmation: false,
        confirmation_question: null,
        next_action: "ask_clarification"
      })
    });

    expect(next).toBe("awaiting_clarification");
  });

  it("expires a stale pending action", () => {
    expect(reduceConversation("awaiting_confirmation", { type: "EXPIRED" })).toBe("expired");
  });

  it.each<[ConversationEvent, string]>([
    [{ type: "CONFIRM" }, "executing"],
    [{ type: "CANCEL" }, "idle"],
    [{ type: "EXECUTION_SUCCEEDED" }, "completed"],
    [{ type: "EXECUTION_FAILED" }, "failed"],
    [{ type: "REJECT" }, "rejected"],
    [{ type: "NEW_INTENT" }, "idle"]
  ])("handles %s", (event, expected) => {
    expect(reduceConversation("awaiting_confirmation", event)).toBe(expected);
  });
});

describe("slot merge", () => {
  it("does not replace an already confirmed target ID", () => {
    expect(mergeSlots({ targetId: "lesson-1", notes: null }, {
      targetId: "lesson-2",
      notes: "evening"
    })).toEqual({ targetId: "lesson-1", notes: "evening" });
  });

  it("does not add target_id when targetId is already confirmed", () => {
    expect(mergeSlots({ targetId: "lesson-1" }, { target_id: "lesson-2" }))
      .toEqual({ targetId: "lesson-1" });
  });

  it("does not add targetId when target_id is already confirmed", () => {
    expect(mergeSlots({ target_id: "lesson-1" }, { targetId: "lesson-2" }))
      .toEqual({ target_id: "lesson-1" });
  });

  it("normalizes conflicting target ID spellings from one incoming candidate", () => {
    expect(mergeSlots({}, { targetId: "lesson-1", target_id: "lesson-2" }))
      .toEqual({ targetId: "lesson-1" });
  });
});

function createHarness(options: {
  now?: string;
  targetVersion?: number;
  candidates?: IntentCandidate[];
  executionOutcome?: ExecutionOutcome;
} = {}) {
  const conversations = new Map<string, Conversation>();
  const actions = new Map<string, PendingAction>();
  const lesson = { id: "lesson-1", version: options.targetVersion ?? 2 };
  const clock: Clock = { now: () => new Date(options.now ?? "2026-07-13T10:00:00.000Z") };
  let sequence = 0;
  const ids: IdGenerator = { next: (prefix) => `${prefix}-${++sequence}` };
  const repositories = {
    conversations: {
      findById: (id: string) => conversations.get(id),
      create: (value: Conversation) => (conversations.set(value.id, value), value),
      replace: (value: Conversation, expectedVersion: number) => {
        const previous = conversations.get(value.id);
        if (!previous || previous.version !== expectedVersion) return undefined;
        conversations.set(value.id, value);
        return value;
      }
    },
    conversationMessages: { listByConversation: () => [], create: <T>(value: T) => value },
    pendingActions: {
      findById: (id: string) => actions.get(id),
      findByIdempotencyKey: (idempotencyKey: string) => [...actions.values()].find((action) => action.idempotencyKey === idempotencyKey),
      listExpired: () => [],
      create: (value: PendingAction) => (actions.set(value.id, value), value),
      replace: (value: PendingAction, expectedVersion: number) => {
        const previous = actions.get(value.id);
        if (!previous || previous.version !== expectedVersion) return undefined;
        actions.set(value.id, value);
        return value;
      }
    },
    lessons: { findById: (id: string) => id === lesson.id ? lesson : undefined },
    trainingRecords: { findById: () => undefined }
  } as unknown as Repositories;
  const execute = vi.fn<(context: Parameters<IntentExecutor["execute"]>[0]) => Promise<ExecutionOutcome>>()
    .mockResolvedValue({ kind: "completed", message: "Lesson cancelled", resource: { type: "lesson", id: "lesson-1" } });
  const candidates = [...(options.candidates ?? [candidate()])];
  const interpreter = { interpret: vi.fn(async () => candidates.shift() ?? candidate()) };
  if (options.executionOutcome) execute.mockResolvedValue(options.executionOutcome);
  const orchestrator = createConversationOrchestrator({
    interpreter,
    repositories,
    clock,
    ids,
    executors: { resolve: () => ({ execute }) }
  });
  return { actions, conversations, execute, interpreter, orchestrator };
}

describe("pending action confirmation", () => {
  it("uses the deterministic policy to reject a critical candidate before resolving an executor", async () => {
    const harness = createHarness({ candidates: [candidate({
      intent: "delete_record",
      risk_level: "low",
      needs_confirmation: false,
      confirmation_question: null,
      next_action: "reject"
    })] });

    const result = await harness.orchestrator.handleMessage({ text: "delete it" });

    expect(result.state).toBe("rejected");
    expect(result.outcome).toMatchObject({ kind: "rejected" });
    expect(harness.execute).not.toHaveBeenCalled();
  });

  it("does not execute a stale target", async () => {
    const harness = createHarness({ targetVersion: 3 });
    const created = await harness.orchestrator.handleMessage({
      conversationId: "conv-1", text: "cancel it", idempotencyKey: "message-1"
    });

    const result = await harness.orchestrator.confirmPendingAction({
      pendingActionId: created.pendingAction!.id, idempotencyKey: "confirm-1"
    });

    expect(result.code).toBe("STALE_ACTION");
    expect(harness.execute).not.toHaveBeenCalled();
  });

  it("does not execute an expired target", async () => {
    const harness = createHarness({ now: "2026-07-13T10:10:00.000Z" });
    const created = await harness.orchestrator.handleMessage({
      conversationId: "conv-1", text: "cancel it", idempotencyKey: "message-1"
    });
    const action = harness.actions.get(created.pendingAction!.id)!;
    harness.actions.set(action.id, { ...action, expiresAt: "2026-07-13T10:00:00.000Z" });

    const result = await harness.orchestrator.confirmPendingAction({
      pendingActionId: action.id, idempotencyKey: "confirm-1"
    });

    expect(result.code).toBe("ACTION_EXPIRED");
    expect(harness.execute).not.toHaveBeenCalled();
  });

  it("executes a confirmed action only once", async () => {
    const harness = createHarness();
    const created = await harness.orchestrator.handleMessage({
      conversationId: "conv-1", text: "cancel it", idempotencyKey: "message-1"
    });
    const input = { pendingActionId: created.pendingAction!.id, idempotencyKey: "confirm-1" };

    await harness.orchestrator.confirmPendingAction(input);
    const repeated = await harness.orchestrator.confirmPendingAction(input);

    expect(repeated.code).toBe("ACTION_ALREADY_CONFIRMED");
    expect(harness.execute).toHaveBeenCalledTimes(1);
  });

  it("continues clarification with the same intent's accumulated slots", async () => {
    const clarification = candidate({
      intent: "schedule_lesson",
      slots: { studentName: "小王", startAt: null },
      missing_fields: ["startAt"],
      needs_clarification: true,
      clarification_question: "When?",
      needs_confirmation: false,
      confirmation_question: null,
      next_action: "ask_clarification"
    });
    const completed = candidate({
      intent: "schedule_lesson",
      slots: { startAt: "2026-07-14T09:00:00.000Z" },
      missing_fields: [],
      needs_clarification: false,
      clarification_question: null,
      needs_confirmation: false,
      confirmation_question: null,
      next_action: "create_lesson"
    });
    const harness = createHarness({ candidates: [clarification, completed, completed] });

    await harness.orchestrator.handleMessage({ conversationId: "conv-1", text: "给小王排课" });
    await harness.orchestrator.handleMessage({ conversationId: "conv-1", text: "明天九点" });

    expect(harness.interpreter.interpret.mock.calls[1]?.[0].previousSlots).toEqual({});
    expect(harness.interpreter.interpret.mock.calls[2]?.[0].previousSlots).toEqual({ studentName: "小王" });
  });

  it("does not expose clarification slots before detecting an explicit new intent", async () => {
    const clarification = candidate({
      intent: "schedule_lesson",
      slots: { studentName: "小王" },
      missing_fields: ["startAt"],
      needs_clarification: true,
      clarification_question: "When?",
      needs_confirmation: false,
      confirmation_question: null,
      next_action: "ask_clarification"
    });
    const newIntent = candidate({
      intent: "record_training",
      slots: { studentId: "student-2" },
      missing_fields: [],
      needs_clarification: false,
      clarification_question: null,
      needs_confirmation: false,
      confirmation_question: null,
      next_action: "record_training"
    });
    const harness = createHarness({ candidates: [clarification, newIntent] });

    await harness.orchestrator.handleMessage({ conversationId: "conv-1", text: "给小王排课" });
    await harness.orchestrator.handleMessage({ conversationId: "conv-1", text: "记录训练" });

    expect(harness.interpreter.interpret.mock.calls[1]?.[0].previousSlots).toEqual({});
    expect(harness.conversations.get("conv-1")?.slots).not.toHaveProperty("studentName");
  });

  it("cancels an old pending action and clears slots for an explicit new intent", async () => {
    const cancellation = candidate();
    const newIntent = candidate({
      intent: "record_training",
      slots: { studentId: "student-2", trainingDate: "2026-07-13" },
      missing_fields: [],
      needs_clarification: false,
      clarification_question: null,
      needs_confirmation: false,
      confirmation_question: null,
      next_action: "record_training"
    });
    const harness = createHarness({ candidates: [cancellation, newIntent] });
    const first = await harness.orchestrator.handleMessage({ conversationId: "conv-1", text: "取消课程" });

    await harness.orchestrator.handleMessage({ conversationId: "conv-1", text: "记录今天训练" });

    expect(harness.actions.get(first.pendingAction!.id)?.status).toBe("cancelled");
    expect(harness.interpreter.interpret.mock.calls[1]?.[0].previousSlots).toEqual({});
    expect(harness.conversations.get("conv-1")?.slots).toMatchObject({ studentId: "student-2" });
    expect(harness.conversations.get("conv-1")?.slots).not.toHaveProperty("targetId");
  });

  it("moves a rejected executor outcome into the rejected terminal state", async () => {
    const direct = candidate({
      intent: "unknown",
      slots: {},
      missing_fields: [],
      needs_clarification: false,
      clarification_question: null,
      needs_confirmation: false,
      confirmation_question: null,
      next_action: "resolve_exercise"
    });
    const harness = createHarness({
      candidates: [direct],
      executionOutcome: { kind: "rejected", message: "Not permitted" }
    });

    const result = await harness.orchestrator.handleMessage({ conversationId: "conv-1", text: "do this" });

    expect(result.state).toBe("rejected");
  });
});
