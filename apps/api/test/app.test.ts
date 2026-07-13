import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";

describe("api shell", () => {
  it("returns health without requiring llm configuration", async () => {
    const app = buildApp({ version: "test" });
    const response = await app.inject({ method: "GET", url: "/api/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true, version: "test" });

    await app.close();
  });
});
