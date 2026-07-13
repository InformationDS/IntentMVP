import { describe, expect, it } from "vitest";
import config from "../vite.config.js";

describe("Vite development configuration", () => {
  it("proxies API requests to the local API server", () => {
    expect(config.server).toMatchObject({
      proxy: { "/api": "http://127.0.0.1:3000" }
    });
  });
});
