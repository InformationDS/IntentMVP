import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import { createConversationOrchestrator } from "@intent-mvp/conversation";
import type { createContainer } from "./container.js";
import { createApplicationExecutorRegistry, prepareApplicationCandidate } from "./executors/registry.js";
import { registerHealthRoutes } from "./routes/health.js";

export interface AppDependencies {
  version: string;
  logger?: FastifyBaseLogger | false;
  container?: ReturnType<typeof createContainer>;
}

export function buildApp(dependencies: AppDependencies): FastifyInstance {
  const app = Fastify({ logger: dependencies.logger ?? false });
  registerHealthRoutes(app, dependencies.version);
  if (dependencies.container) registerApplicationRoutes(app, dependencies.container);
  return app;
}

function registerApplicationRoutes(app: FastifyInstance, container: ReturnType<typeof createContainer>): void {
  const executors = createApplicationExecutorRegistry(container);
  const resolver = { resolve: (intent: import("@intent-mvp/contracts").IntentName) => executors.get(intent) };
  const orchestrator = createConversationOrchestrator({ interpreter: container.interpreter, repositories: container.repositories, clock: container.clock, ids: container.ids, executors: resolver, prepareCandidate: (candidate) => prepareApplicationCandidate(container, candidate) });

  app.post("/api/conversations", async (_request, reply) => {
    const now = container.clock.now().toISOString();
    const conversation = container.repositories.conversations.create({ id: container.ids.next("conversation"), state: "idle", slots: {}, version: 1, createdAt: now, updatedAt: now });
    return reply.code(201).send({ id: conversation.id });
  });
  app.post<{ Params: { id: string }; Body: { text?: string; idempotencyKey?: string } }>("/api/conversations/:id/messages", async (request, reply) => {
    if (!request.body?.text) return reply.code(400).send({ code: "VALIDATION_ERROR", message: "text is required", retryable: false, details: {} });
    if (!container.repositories.conversations.findById(request.params.id)) {
      return reply.code(404).send({ code: "TARGET_NOT_FOUND", message: "未找到会话", retryable: false, details: {} });
    }
    try {
      return reply.send(await orchestrator.handleMessage({
        conversationId: request.params.id, text: request.body.text,
        ...(request.body.idempotencyKey === undefined ? {} : { idempotencyKey: request.body.idempotencyKey })
      }));
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : "INTERNAL_ERROR";
      const retryable = typeof error === "object" && error !== null && "retryable" in error && typeof error.retryable === "boolean" ? error.retryable : false;
      const message = code === "LLM_NOT_CONFIGURED" ? "请先在系统配置页面完成 LLM 配置。" : "无法处理本次请求。";
      return reply.code(code === "LLM_NOT_CONFIGURED" ? 409 : code === "TARGET_NOT_FOUND" ? 404 : 500).send({ code, message: code === "TARGET_NOT_FOUND" ? "未找到会话" : message, retryable, details: {} });
    }
  });
  app.get<{ Params: { id: string } }>("/api/conversations/:id", async (request, reply) => {
    const conversation = container.repositories.conversations.findById(request.params.id);
    if (!conversation) return reply.code(404).send({ code: "TARGET_NOT_FOUND", message: "未找到会话", retryable: false, details: {} });
    const pendingId = conversation.slots.__conversation_pending_action_id;
    const pendingAction = typeof pendingId === "string" ? container.repositories.pendingActions.findById(pendingId) : undefined;
    return { id: conversation.id, state: conversation.state, messages: container.repositories.conversationMessages.listByConversation(conversation.id), pendingAction };
  });
  app.post<{ Params: { id: string }; Body: { idempotencyKey?: string } }>("/api/pending-actions/:id/confirm", async (request, reply) => {
    const result = await orchestrator.confirmPendingAction({ pendingActionId: request.params.id, idempotencyKey: request.body?.idempotencyKey ?? container.ids.next("confirm") });
    return reply.send(result);
  });
  app.post<{ Params: { id: string } }>("/api/pending-actions/:id/cancel", async (request, reply) => {
    const action = container.repositories.pendingActions.findById(request.params.id);
    if (!action) return reply.code(404).send({ code: "TARGET_NOT_FOUND", message: "未找到待确认操作", retryable: false, details: {} });
    if (action.status === "pending") container.repositories.pendingActions.replace({ ...action, status: "cancelled", version: action.version + 1, updatedAt: container.clock.now().toISOString() }, action.version);
    return { code: "CANCELLED" };
  });
  const configurationView = () => ({
    defaultLessonDurationMinutes: container.configuration.getDefaultLessonDuration(),
    llm: container.configuration.getLlm(),
    exercises: container.configuration.getActionLibrary().map((exercise) => ({ id: exercise.id, name: exercise.name, aliases: exercise.aliases, bodyParts: exercise.bodyParts, active: exercise.active, version: exercise.version }))
  });
  app.get("/api/configuration", async () => configurationView());
  app.post<{ Body: { defaultLessonDurationMinutes?: number; llm?: { baseUrl?: string; model?: string; apiKey?: string } } }>("/api/configuration", async (request, reply) => {
    try {
      if (request.body?.defaultLessonDurationMinutes !== undefined) container.configuration.updateDefaultLessonDuration(request.body.defaultLessonDurationMinutes);
      if (request.body?.llm !== undefined) container.configuration.updateLlm(request.body.llm);
      return configurationView();
    } catch (error) { return reply.code(400).send({ code: error instanceof Error ? error.message : "VALIDATION_ERROR", message: "配置无效", retryable: false, details: {} }); }
  });
  app.post<{ Body: { name: string; aliases?: string[]; bodyParts: import("@intent-mvp/domain").BodyPart[] } }>("/api/configuration/exercises", async (request, reply) => {
    try { const exercise = container.configuration.addAction(request.body); return reply.code(201).send({ id: exercise.id, name: exercise.name, aliases: exercise.aliases, bodyParts: exercise.bodyParts, active: exercise.active, version: exercise.version }); }
    catch { return reply.code(400).send({ code: "VALIDATION_ERROR", message: "动作配置无效", retryable: false, details: {} }); }
  });
  app.post<{ Params: { id: string }; Body: { name: string; aliases: string[]; bodyParts: import("@intent-mvp/domain").BodyPart[]; active: boolean; version: number } }>("/api/configuration/exercises/:id", async (request, reply) => {
    try { const exercise = container.configuration.updateAction({ ...request.body, id: request.params.id, createdAt: "", updatedAt: "" }, request.body.version); return { id: exercise.id, name: exercise.name, aliases: exercise.aliases, bodyParts: exercise.bodyParts, active: exercise.active, version: exercise.version }; }
    catch (error) { return reply.code(400).send({ code: error instanceof Error ? error.message : "VALIDATION_ERROR", message: "动作配置无效", retryable: false, details: {} }); }
  });
  app.post<{ Params: { id: string }; Body: { expectedVersion: number } }>("/api/configuration/exercises/:id/deactivate", async (request, reply) => {
    try { container.configuration.deactivateAction(request.params.id, request.body.expectedVersion); return reply.send({}); }
    catch (error) { return reply.code(400).send({ code: error instanceof Error ? error.message : "VALIDATION_ERROR", message: "无法停用动作", retryable: false, details: {} }); }
  });
  app.post("/api/configuration/llm/clear-key", async (_request, reply) => { container.configuration.clearLlmKey(); return reply.send({}); });
  app.post("/api/configuration/llm/test", async () => container.configuration.testConnection());
  const lessonView = (lesson: import("@intent-mvp/domain").Lesson) => ({
    id: lesson.id, studentName: container.repositories.students.findById(lesson.studentId)?.name ?? "未知学员",
    startAt: lesson.startAt, endAt: lesson.endAt, displayTime: `${lesson.startAt.slice(11, 16)}–${lesson.endAt.slice(11, 16)}`,
    status: lesson.status, updatedAt: lesson.updatedAt, ...(lesson.notes ? { notes: lesson.notes } : {})
  });
  app.get<{ Querystring: { student?: string; status?: string } }>("/api/lessons", async (request) => {
    const all = container.repositories.lessons.listByRange("0000-01-01T00:00:00.000Z", "9999-12-31T23:59:59.999Z");
    return all.filter((lesson) => (request.query.status === undefined || request.query.status === "all" || lesson.status === request.query.status)
      && (request.query.student === undefined || request.query.student === "" || container.repositories.students.findById(lesson.studentId)?.name.includes(request.query.student))).map(lessonView);
  });
  app.get<{ Params: { id: string } }>("/api/lessons/:id", async (request, reply) => {
    const lesson = container.repositories.lessons.findById(request.params.id);
    return lesson ? lessonView(lesson) : reply.code(404).send({ code: "TARGET_NOT_FOUND", message: "未找到课程", retryable: false, details: {} });
  });
  app.get<{ Querystring: { q?: string } }>("/api/students", async (request) => container.repositories.students.list()
    .filter((student) => !request.query.q || student.name.includes(request.query.q))
    .map((student) => ({ id: student.id, name: student.name })));
  app.get<{ Params: { id: string } }>("/api/students/:id", async (request, reply) => {
    const student = container.repositories.students.findById(request.params.id);
    if (!student) return reply.code(404).send({ code: "TARGET_NOT_FOUND", message: "未找到学员", retryable: false, details: {} });
    return { id: student.id, name: student.name, recentLessons: container.repositories.lessons.listByStudent(student.id).slice(0, 3).map((lesson) => lesson.startAt), recentTraining: container.repositories.trainingRecords.listByStudent(student.id).slice(0, 3).map((record) => record.trainingDate) };
  });
  app.get<{ Querystring: { student?: string; date?: string; bodyPart?: "all" | "legs" | "upper" | "core" } }>("/api/training-records", async (request) => container.repositories.trainingRecords.list({
    ...(request.query.student ? { studentId: request.query.student } : {}), ...(request.query.date ? { startDate: request.query.date, endDate: request.query.date } : {}), ...(request.query.bodyPart === "core" ? { bodyPart: "core" as const } : {})
  }).filter((record) => request.query.bodyPart !== "legs" || record.bodyParts.includes("leg"))
    .filter((record) => request.query.bodyPart !== "upper" || record.bodyParts.some((part) => ["chest", "back", "shoulder", "biceps", "triceps"].includes(part)))
    .map((record) => ({ id: record.id, studentName: container.repositories.students.findById(record.studentId)?.name ?? "未知学员", trainingDate: record.trainingDate, bodyPart: record.bodyParts.join(","), summary: record.notes ?? "" })));
  app.get<{ Params: { id: string } }>("/api/training-records/:id", async (request, reply) => {
    const record = container.repositories.trainingRecords.findDetailById(request.params.id);
    if (!record) return reply.code(404).send({ code: "TARGET_NOT_FOUND", message: "未找到训练记录", retryable: false, details: {} });
    return { id: record.id, studentName: container.repositories.students.findById(record.studentId)?.name ?? "未知学员", trainingDate: record.trainingDate, bodyPart: record.bodyParts.join(","), summary: record.notes ?? "", exercises: record.exercises.map((exercise) => ({ name: exercise.rawName ?? exercise.rawText, weight: exercise.weight === null ? "" : String(exercise.weight), sets: exercise.sets ?? 0, reps: exercise.reps ?? 0 })) };
  });
  app.get<{ Querystring: { outcome?: "completed" | "awaiting_confirmation" | "rejected" | "failed" } }>("/api/activity", async (request) => {
    const audits = container.repositories.auditLogs.list().map((audit) => ({ id: audit.id, description: audit.action, intent: null, outcome: "completed" as const, createdAt: audit.createdAt }));
    const events = container.repositories.intentEvents.list().map((event) => {
      const raw = event.payload.outcome;
      const outcome = raw === "completed" || raw === "awaiting_confirmation" || raw === "rejected" || raw === "failed" ? raw : "failed";
      return { id: event.id, description: event.eventType, intent: event.intent, outcome, createdAt: event.createdAt };
    });
    return [...audits, ...events]
      .filter((item) => !request.query.outcome || item.outcome === request.query.outcome);
  });
  app.get<{ Params: { id: string } }>("/api/activity/:id", async (request, reply) => {
    const audit = container.repositories.auditLogs.findById(request.params.id);
    return audit ? { id: audit.id, before: audit.before, after: audit.after } : reply.code(404).send({ code: "TARGET_NOT_FOUND", message: "未找到变更详情", retryable: false, details: {} });
  });
}
