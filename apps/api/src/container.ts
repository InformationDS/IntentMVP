import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { ChatCompletionsClient, LlmProtocolError } from "@intent-mvp/llm";
import { createConfigurationService, FileSecretStore } from "@intent-mvp/configuration";
import { createRepositories, createUnitOfWork } from "@intent-mvp/database";
import { createCourseService, createTrainingService } from "@intent-mvp/domain";
import { loadIntentKb, loadRoutingKb, createIntentInterpreter } from "@intent-mvp/intent-engine";
import type { LlmClient } from "@intent-mvp/contracts";

export interface ContainerOptions {
  db: DatabaseSync;
  knowledgeBaseRoot: string;
  secretsPath: string;
  llm?: LlmClient;
}

const defaultLlmTimeoutMs = 60_000;
const minLlmTimeoutMs = 5_000;
const maxLlmTimeoutMs = 120_000;

function configuredLlmTimeoutMs(): number {
  const value = Number(process.env.INTENT_MVP_LLM_TIMEOUT_MS);
  if (!Number.isFinite(value)) return defaultLlmTimeoutMs;
  return Math.min(maxLlmTimeoutMs, Math.max(minLlmTimeoutMs, Math.trunc(value)));
}

export function createContainer(options: ContainerOptions) {
  const repositories = createRepositories(options.db);
  const unitOfWork = createUnitOfWork(options.db);
  const clock = { now: () => new Date() };
  const ids = { next: (prefix: string) => `${prefix}_${randomUUID()}` };
  const secretStore = new FileSecretStore(options.secretsPath);
  const llmTimeoutMs = configuredLlmTimeoutMs();
  const configuration = createConfigurationService({
    settingsRepository: repositories.appSettings,
    llmConfigRepository: repositories.llmConfigMetadata,
    exerciseLibraryRepository: repositories.exerciseLibrary,
    secretStore,
    clock,
    llmClientFactory: (active) => new ChatCompletionsClient({
      baseUrl: active.baseUrl!, model: active.model!, apiKey: active.apiKey!, timeoutMs: llmTimeoutMs
    })
  });
  const configuredLlm: LlmClient = {
    complete: async (request: import("@intent-mvp/contracts").ChatCompletionRequest) => {
      const metadata = configuration.getLlm();
      const apiKey = secretStore.read();
      if (!metadata.configured || !metadata.baseUrl || !metadata.model || !apiKey) {
        throw new LlmProtocolError("LLM_NOT_CONFIGURED", "请先在系统配置页面完成 LLM 配置。", false);
      }
      return new ChatCompletionsClient({ baseUrl: metadata.baseUrl, model: metadata.model, apiKey, timeoutMs: llmTimeoutMs }).complete(request);
    }
  };
  const interpreter = createIntentInterpreter({
    kb: loadIntentKb(options.knowledgeBaseRoot, "unknown"),
    routingKb: loadRoutingKb(options.knowledgeBaseRoot),
    loadIntentKb: (intent) => loadIntentKb(options.knowledgeBaseRoot, intent),
    llm: options.llm ?? configuredLlm
  });
  const dependencies = { repositories, unitOfWork, clock, ids };
  return { repositories, unitOfWork, clock, ids, configuration, interpreter, course: createCourseService(dependencies), training: createTrainingService(dependencies) };
}
