import { describe, expect, it } from "vitest";
import { FakeLlmClient } from "../src/fake-llm.js";

describe("FakeLlmClient", () => {
  it("returns queued structured responses without a network request", async () => {
    const client = new FakeLlmClient([{ intent: "unknown" }]);

    await expect(client.complete({ system: "system", user: "hello" }))
      .resolves.toEqual({ content: "{\"intent\":\"unknown\"}" });
    expect(client.requests).toEqual([{ system: "system", user: "hello" }]);
  });

  it("rejects when no queued response is available", async () => {
    const client = new FakeLlmClient();

    await expect(client.complete({ system: "system", user: "hello" }))
      .rejects.toThrow("No fake LLM response is queued");
  });
});
