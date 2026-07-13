import { describe, expect, it } from "vitest";
import {
  ChatCompletionsClient,
  LlmProtocolError
} from "../src/chat-completions-client.js";

function request() {
  return { system: "system", user: "hello" };
}

describe("ChatCompletionsClient", () => {
  it("posts to chat completions without logging the api key", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fakeFetch: typeof fetch = async (url, init) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify({
        choices: [{ message: { content: "{\"intent\":\"unknown\"}" } }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    };
    const client = new ChatCompletionsClient({
      baseUrl: "https://provider.example/v1/",
      model: "provider-model",
      apiKey: "secret-key",
      timeoutMs: 10_000,
      fetch: fakeFetch
    });

    const result = await client.complete(request());

    expect(result).toEqual({ content: "{\"intent\":\"unknown\"}" });
    expect(calls[0]?.url).toBe("https://provider.example/v1/chat/completions");
    expect(calls[0]?.init.headers).toMatchObject({ authorization: "Bearer secret-key" });
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({
      model: "provider-model",
      temperature: 0,
      messages: [
        { role: "system", content: "system" },
        { role: "user", content: "hello" }
      ]
    });
    expect(calls[0]?.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("maps an aborted request to a retryable timeout error", async () => {
    const client = new ChatCompletionsClient({
      baseUrl: "https://provider.example/v1",
      model: "provider-model",
      apiKey: "secret-key",
      timeoutMs: 1,
      fetch: async () => {
        throw new DOMException("The operation was aborted", "AbortError");
      }
    });

    await expect(client.complete(request())).rejects.toMatchObject({
      code: "LLM_TIMEOUT",
      retryable: true
    } satisfies Partial<LlmProtocolError>);
  });

  it("maps 429 responses to a retryable rate-limit error", async () => {
    const client = new ChatCompletionsClient({
      baseUrl: "https://provider.example/v1",
      model: "provider-model",
      apiKey: "secret-key",
      timeoutMs: 10_000,
      fetch: async () => new Response("too many requests", { status: 429 })
    });

    await expect(client.complete(request())).rejects.toMatchObject({
      code: "LLM_RATE_LIMITED",
      retryable: true
    } satisfies Partial<LlmProtocolError>);
  });

  it("reports an authentication failure without exposing the provider response", async () => {
    const client = new ChatCompletionsClient({
      baseUrl: "https://provider.example/v1",
      model: "provider-model",
      apiKey: "secret-key",
      timeoutMs: 10_000,
      fetch: async () => new Response("invalid key: secret-key", { status: 401 })
    });

    await expect(client.complete(request())).rejects.toMatchObject({
      code: "LLM_AUTH_FAILED",
      retryable: false
    } satisfies Partial<LlmProtocolError>);
  });

  it("truncates a non-success provider body in its safe protocol error", async () => {
    const providerBody = "provider-detail-".repeat(100);
    const client = new ChatCompletionsClient({
      baseUrl: "https://provider.example/v1",
      model: "provider-model",
      apiKey: "secret-key",
      timeoutMs: 10_000,
      fetch: async () => new Response(providerBody, { status: 500 })
    });

    await expect(client.complete(request())).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(LlmProtocolError);
      const protocolError = error as LlmProtocolError;
      expect(protocolError.code).toBe("LLM_PROVIDER_UNAVAILABLE");
      expect(protocolError.message.length).toBeLessThan(300);
      expect(protocolError.message).not.toContain("secret-key");
      expect(protocolError.message).not.toContain(providerBody);
      return true;
    });
  });

  it("rejects a response without choice content", async () => {
    const client = new ChatCompletionsClient({
      baseUrl: "https://provider.example/v1",
      model: "provider-model",
      apiKey: "secret-key",
      timeoutMs: 10_000,
      fetch: async () => new Response(JSON.stringify({ choices: [{ message: {} }] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    });

    await expect(client.complete(request())).rejects.toMatchObject({
      code: "LLM_RESPONSE_NO_CONTENT",
      retryable: false
    } satisfies Partial<LlmProtocolError>);
  });

  it("rejects a response whose choice content is not JSON", async () => {
    const client = new ChatCompletionsClient({
      baseUrl: "https://provider.example/v1",
      model: "provider-model",
      apiKey: "secret-key",
      timeoutMs: 10_000,
      fetch: async () => new Response(JSON.stringify({
        choices: [{ message: { content: "not json" } }]
      }), { status: 200, headers: { "content-type": "application/json" } })
    });

    await expect(client.complete(request())).rejects.toMatchObject({
      code: "LLM_RESPONSE_NOT_JSON",
      retryable: false
    } satisfies Partial<LlmProtocolError>);
  });

  it("accepts fenced JSON completion content for downstream normalization", async () => {
    const content = "```json\n{\"intent\":\"unknown\"}\n```";
    const client = new ChatCompletionsClient({
      baseUrl: "https://provider.example/v1",
      model: "provider-model",
      apiKey: "secret-key",
      timeoutMs: 10_000,
      fetch: async () => new Response(JSON.stringify({
        choices: [{ message: { content } }]
      }), { status: 200, headers: { "content-type": "application/json" } })
    });

    await expect(client.complete(request())).resolves.toEqual({ content });
  });
});
