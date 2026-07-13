import type {
  ChatCompletionRequest,
  ChatCompletionResult,
  LlmClient
} from "@intent-mvp/contracts";

type FakeResponse = ChatCompletionResult | string | Record<string, unknown>;

export class FakeLlmClient implements LlmClient {
  readonly requests: ChatCompletionRequest[] = [];
  private readonly responses: FakeResponse[];

  constructor(responses: FakeResponse[] = []) {
    this.responses = [...responses];
  }

  enqueue(response: FakeResponse): void {
    this.responses.push(response);
  }

  async complete(request: ChatCompletionRequest): Promise<ChatCompletionResult> {
    this.requests.push(request);
    const response = this.responses.shift();
    if (response === undefined) {
      throw new Error("No fake LLM response is queued");
    }
    if (typeof response === "string") return { content: response };
    if (isChatCompletionResult(response)) return response;
    return { content: JSON.stringify(response) };
  }
}

function isChatCompletionResult(value: Record<string, unknown> | ChatCompletionResult): value is ChatCompletionResult {
  return "content" in value && typeof value.content === "string";
}
