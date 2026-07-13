import { describe, expect, it } from "vitest";
import { ChatCompletionsClient, FakeLlmClient, LlmProtocolError } from "../src/index.js";

describe("LLM public API", () => {
  it("exports the transport, fake client, and protocol error", () => {
    expect(ChatCompletionsClient).toBeTypeOf("function");
    expect(FakeLlmClient).toBeTypeOf("function");
    expect(LlmProtocolError).toBeTypeOf("function");
  });
});
