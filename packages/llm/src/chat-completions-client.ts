import type {
  ChatCompletionRequest,
  ChatCompletionResult,
  LlmClient
} from "@intent-mvp/contracts";

export type LlmProtocolErrorCode =
  | "LLM_NOT_CONFIGURED"
  | "LLM_TIMEOUT"
  | "LLM_RATE_LIMITED"
  | "LLM_NETWORK_ERROR"
  | "LLM_AUTH_FAILED"
  | "LLM_BILLING_REQUIRED"
  | "LLM_ENDPOINT_OR_MODEL_NOT_FOUND"
  | "LLM_REQUEST_REJECTED"
  | "LLM_PROVIDER_UNAVAILABLE"
  | "LLM_RESPONSE_NO_CONTENT"
  | "LLM_RESPONSE_NOT_JSON"
  | "LLM_INVALID_RESPONSE";

export class LlmProtocolError extends Error {
  constructor(
    public readonly code: LlmProtocolErrorCode,
    message: string,
    public readonly retryable: boolean
  ) {
    super(message);
    this.name = "LlmProtocolError";
  }
}

export interface ChatCompletionsClientOptions {
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
  fetch?: typeof globalThis.fetch;
}

type ChatCompletionsResponse = {
  choices?: Array<{ message?: { content?: unknown } }>;
};

const maxProviderBodyPreviewLength = 160;

export class ChatCompletionsClient implements LlmClient {
  private readonly endpoint: string;
  private readonly fetchImplementation: typeof globalThis.fetch;

  constructor(private readonly options: ChatCompletionsClientOptions) {
    this.endpoint = `${options.baseUrl.replace(/\/$/, "")}/chat/completions`;
    this.fetchImplementation = options.fetch ?? globalThis.fetch;
  }

  async complete(request: ChatCompletionRequest): Promise<ChatCompletionResult> {
    const timeout = AbortSignal.timeout(this.options.timeoutMs);
    let response: Response;

    try {
      response = await this.fetchImplementation(this.endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.options.apiKey}`,
          "content-type": "application/json"
        },
        body: JSON.stringify({
          model: this.options.model,
          temperature: 0,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user }
          ]
        }),
        signal: timeout
      });
    } catch (error) {
      if (timeout.aborted || isAbortError(error)) {
        throw new LlmProtocolError("LLM_TIMEOUT", "The language model request timed out.", true);
      }
      throw new LlmProtocolError("LLM_NETWORK_ERROR", "The language model request could not reach the provider.", true);
    }

    if (!response.ok) {
      const bodyPreview = await readBodyPreview(response);
      if (response.status === 429) {
        throw new LlmProtocolError(
          "LLM_RATE_LIMITED",
          "The language model rate limit was reached.",
          true
        );
      }
      const detail = bodyPreview.length > 0 ? ` Provider response: ${bodyPreview}` : "";
      throw new LlmProtocolError(
        errorCodeForHttpStatus(response.status),
        `The language model returned HTTP ${response.status}.${detail}`,
        response.status >= 500
      );
    }

    let payload: ChatCompletionsResponse;
    try {
      payload = await response.json() as ChatCompletionsResponse;
    } catch {
      throw new LlmProtocolError(
        "LLM_INVALID_RESPONSE",
        "The language model returned an invalid response.",
        false
      );
    }

    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== "string" || content.trim().length === 0) {
      throw new LlmProtocolError(
        "LLM_RESPONSE_NO_CONTENT",
        "The language model response did not contain completion content.",
        false
      );
    }

    try {
      const parsed = JSON.parse(removeJsonCodeFence(content)) as unknown;
      if (!isJsonObject(parsed)) throw new SyntaxError("Expected a JSON object");
    } catch {
      throw new LlmProtocolError(
        "LLM_RESPONSE_NOT_JSON",
        "The language model completion was not valid JSON.",
        false
      );
    }

    return { content };
  }
}

function errorCodeForHttpStatus(status: number): LlmProtocolErrorCode {
  if (status === 401 || status === 403) return "LLM_AUTH_FAILED";
  if (status === 402) return "LLM_BILLING_REQUIRED";
  if (status === 404) return "LLM_ENDPOINT_OR_MODEL_NOT_FOUND";
  if (status >= 500) return "LLM_PROVIDER_UNAVAILABLE";
  return "LLM_REQUEST_REJECTED";
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function removeJsonCodeFence(content: string): string {
  const trimmed = content.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  const openingLineEnd = trimmed.indexOf("\n");
  if (openingLineEnd < 0 || !trimmed.endsWith("```")) return trimmed;
  const opening = trimmed.slice(0, openingLineEnd).trim();
  if (opening !== "```" && opening.toLowerCase() !== "```json") return trimmed;
  return trimmed.slice(openingLineEnd + 1, -3).trim();
}

async function readBodyPreview(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, maxProviderBodyPreviewLength);
  } catch {
    return "";
  }
}
