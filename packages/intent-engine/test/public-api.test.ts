import { describe, expect, it } from "vitest";
import {
  loadIntentKb,
  normalizeIntentName,
  normalizeJsonObject,
  normalizeText
} from "../src/index.js";

describe("intent-engine public API", () => {
  it("exports KB loading and normalization helpers", () => {
    expect(loadIntentKb).toBeTypeOf("function");
    expect(normalizeIntentName).toBeTypeOf("function");
    expect(normalizeJsonObject).toBeTypeOf("function");
    expect(normalizeText).toBeTypeOf("function");
  });
});
