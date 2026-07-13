import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadIntentKb } from "../src/kb-loader.js";

const kbRoot = resolve(process.cwd(), "../../docs/intent-kb");

describe("loadIntentKb", () => {
  it("loads required shared references and the requested intent document", () => {
    const kb = loadIntentKb(kbRoot, "schedule_lesson");

    expect(kb.routingRules).toContain("意图路由规则");
    expect(kb.outputSchema).toContain("intent-output-schema");
    expect(kb.safetyPolicy).toContain("安全");
    expect(kb.sharedRules.length).toBeGreaterThan(0);
    expect(kb.timePolicy.length).toBeGreaterThan(0);
    expect(kb.intentDocument).toContain("schedule_lesson");
  });

  it("rejects an intent document path that would leave the knowledge-base root", () => {
    expect(() => loadIntentKb(kbRoot, "../README.md" as never)).toThrow(
      "Invalid intent knowledge-base document"
    );
  });
});
