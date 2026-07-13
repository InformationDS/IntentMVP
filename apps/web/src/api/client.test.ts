import Type from "typebox";
import { describe, expect, it } from "vitest";
import { createApiClient } from "./client.js";

const GreetingSchema = Type.Object({ greeting: Type.String() });

describe("apiClient", () => {
  it("parses a successful response through the supplied schema", async () => {
    const client = createApiClient({
      baseUrl: "/api",
      fetch: async () => new Response(JSON.stringify({ greeting: "hello" }), {
        headers: { "content-type": "application/json" }
      })
    });

    await expect(client.get("/greeting", GreetingSchema)).resolves.toEqual({ greeting: "hello" });
  });

  it("maps API failures to a user-safe typed error", async () => {
    const client = createApiClient({
      baseUrl: "/api",
      fetch: async () => new Response(JSON.stringify({
        code: "UPSTREAM_FAILURE",
        message: "provider diagnostic that must not be shown",
        retryable: true,
        details: {}
      }), { status: 502, headers: { "content-type": "application/json" } })
    });

    await expect(client.get("/greeting", GreetingSchema)).rejects.toMatchObject({
      code: "UPSTREAM_FAILURE",
      retryable: true,
      userMessage: "暂时无法完成请求，请稍后重试。"
    });
  });

  it("posts JSON and validates the response through the supplied schema", async () => {
    let request: RequestInit | undefined;
    const client = createApiClient({
      baseUrl: "/api",
      fetch: async (_input, init) => {
        request = init;
        return new Response(JSON.stringify({ greeting: "saved" }), { headers: { "content-type": "application/json" } });
      }
    });

    await expect(client.post("/greeting", { name: "小王" }, GreetingSchema)).resolves.toEqual({ greeting: "saved" });
    expect(request).toMatchObject({ method: "POST", body: JSON.stringify({ name: "小王" }) });
  });
});
