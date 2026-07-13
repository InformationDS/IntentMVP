import type { Clock } from "@intent-mvp/contracts";
import type {
  AppSettingsRepository,
  ExerciseLibraryRepository,
  LlmConfigMetadataRepository
} from "@intent-mvp/domain";
import { LlmConfigurationService } from "./llm-configuration.js";
import type { LlmClientFactory } from "./llm-configuration.js";
import type { SecretStore } from "./secret-store.js";
import { SettingsService } from "./settings-service.js";

export interface CreateConfigurationServiceOptions {
  settingsRepository?: AppSettingsRepository;
  llmConfigRepository?: LlmConfigMetadataRepository;
  exerciseLibraryRepository?: ExerciseLibraryRepository;
  secretStore: SecretStore;
  llmClientFactory?: LlmClientFactory;
  clock?: Clock;
}

export function createConfigurationService(options: CreateConfigurationServiceOptions) {
  const clock = options.clock ?? { now: () => new Date() };
  const settings = new SettingsService(options.settingsRepository, options.exerciseLibraryRepository, clock);
  const llm = new LlmConfigurationService(
    options.llmConfigRepository,
    options.secretStore,
    options.llmClientFactory,
    clock
  );
  return {
    getDefaultLessonDuration: () => settings.getDefaultLessonDuration(),
    updateDefaultLessonDuration: (minutes: number) => settings.updateDefaultLessonDuration(minutes),
    getActionLibrary: () => settings.getActionLibrary(),
    addAction: (input: import("./settings-service.js").ActionInput) => settings.addAction(input),
    updateAction: (input: import("@intent-mvp/domain").ExerciseLibraryEntry, expectedVersion: number) => settings.updateAction(input, expectedVersion),
    deactivateAction: (id: string, expectedVersion: number) => settings.deactivateAction(id, expectedVersion),
    getLlm: () => llm.getLlm(),
    updateLlm: (input: import("./llm-configuration.js").UpdateLlmInput) => llm.updateLlm(input),
    clearLlmKey: () => llm.clearLlmKey(),
    testConnection: () => llm.testConnection()
  };
}

export { FileSecretStore, InMemorySecretStore } from "./secret-store.js";
export type { SecretStore } from "./secret-store.js";
export type { ActionInput } from "./settings-service.js";
export type {
  ConnectionTestResult,
  LlmClientFactory,
  LlmConfiguration,
  UpdateLlmInput
} from "./llm-configuration.js";
