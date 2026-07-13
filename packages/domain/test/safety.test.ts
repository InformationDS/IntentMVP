import { describe, expect, it } from "vitest";
import { createSafetyService } from "../src/safety/index.js";

describe("safety terminal intents", () => {
  for (const intent of ["delete_record", "critical_management_action"] as const) {
    it(`rejects ${intent} without an executor write`, () => {
      const safety = createSafetyService();

      expect(safety.resolve(intent)).toEqual({
        kind: "rejected",
        riskLevel: "critical",
        nextAction: "reject"
      });
    });
  }

  it("returns unknown without business writes", () => {
    const safety = createSafetyService();

    expect(safety.resolve("unknown")).toMatchObject({ kind: "unsupported" });
  });
});
