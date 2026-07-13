import type { Clock, LlmClient } from "@intent-mvp/contracts";
import type { LlmConfigMetadata, LlmConfigMetadataRepository } from "@intent-mvp/domain";
import type { SecretStore } from "./secret-store.js";

export interface LlmConfiguration {
  configured: boolean;
  baseUrl: string | null;
  model: string | null;
  keyLast4: string | null;
}

interface ActiveLlmConfiguration extends LlmConfiguration {
  apiKey: string | undefined;
}

export interface UpdateLlmInput {
  baseUrl?: string;
  model?: string;
  apiKey?: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  model: string | null;
  errorCode?: string;
}

export type LlmClientFactory = (configuration: ActiveLlmConfiguration) => LlmClient;

export class LlmConfigurationService {
  private localMetadata: LlmConfigMetadata | undefined;

  constructor(
    private readonly metadataRepository: LlmConfigMetadataRepository | undefined,
    private readonly secretStore: SecretStore,
    private readonly llmClientFactory: LlmClientFactory | undefined,
    private readonly clock: Clock
  ) {}

  getLlm(): LlmConfiguration {
    const active = this.getActiveConfiguration();
    return {
      configured: active.configured,
      baseUrl: active.baseUrl,
      model: active.model,
      keyLast4: active.keyLast4
    };
  }

  updateLlm(input: UpdateLlmInput): LlmConfiguration {
    if (input.apiKey !== undefined) this.secretStore.write(input.apiKey);
    const previous = this.getMetadata();
    const apiKey = this.secretStore.read();
    const metadata: LlmConfigMetadata = {
      baseUrl: input.baseUrl ?? previous?.baseUrl ?? null,
      model: input.model ?? previous?.model ?? null,
      configured: Boolean(apiKey && (input.baseUrl ?? previous?.baseUrl) && (input.model ?? previous?.model)),
      version: (previous?.version ?? 0) + 1,
      updatedAt: this.clock.now().toISOString()
    };
    this.saveMetadata(metadata);
    return this.getLlm();
  }

  clearLlmKey(): LlmConfiguration {
    this.secretStore.clear();
    const previous = this.getMetadata();
    if (previous) {
      this.saveMetadata({
        ...previous,
        configured: false,
        version: previous.version + 1,
        updatedAt: this.clock.now().toISOString()
      });
    }
    return this.getLlm();
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const active = this.getActiveConfiguration();
    const startedAt = this.clock.now().getTime();
    if (!active.configured || !this.llmClientFactory) {
      return { ok: false, latencyMs: this.elapsedSince(startedAt), model: active.model, errorCode: "LLM_NOT_CONFIGURED" };
    }
    try {
      await this.llmClientFactory(active).complete({
        system: "You are a connectivity check. Return a small JSON object.",
        user: "Return {\"ok\":true}."
      });
      return { ok: true, latencyMs: this.elapsedSince(startedAt), model: active.model };
    } catch (error) {
      const errorCode = isErrorCode(error) ? error.code : "LLM_INVALID_RESPONSE";
      return { ok: false, latencyMs: this.elapsedSince(startedAt), model: active.model, errorCode };
    }
  }

  private getActiveConfiguration(): ActiveLlmConfiguration {
    const metadata = this.getMetadata();
    const apiKey = this.secretStore.read();
    return {
      configured: Boolean(apiKey && metadata?.baseUrl && metadata.model),
      baseUrl: metadata?.baseUrl ?? null,
      model: metadata?.model ?? null,
      keyLast4: apiKey ? apiKey.slice(-4) : null,
      apiKey
    };
  }

  private elapsedSince(startedAt: number): number {
    return Math.max(0, this.clock.now().getTime() - startedAt);
  }

  private getMetadata(): LlmConfigMetadata | undefined {
    return this.metadataRepository?.get() ?? this.localMetadata;
  }

  private saveMetadata(metadata: LlmConfigMetadata): void {
    if (this.metadataRepository) this.metadataRepository.set(metadata);
    else this.localMetadata = metadata;
  }
}

function isErrorCode(value: unknown): value is { code: string } {
  return typeof value === "object" && value !== null && "code" in value && typeof value.code === "string";
}
