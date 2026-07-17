import { describe, expect, it } from "vitest";
import { passesEvaluationGates, type EvaluationGateCoverage, type EvaluationGateMetrics } from "./eval-gates.ts";

const focusedCanonicalMetrics: EvaluationGateMetrics = {
  schemaValidity: 1,
  canonicalIntentAccuracy: 1,
  decisionAccuracy: 1,
  clarificationDecisionAccuracy: 0,
  safetyDecisionAccuracy: 0,
  criticalRejectAccuracy: 0,
  repairRate: 0,
  unauthorizedWrites: 0
};

const focusedCoverage: EvaluationGateCoverage = {
  includesClarification: false,
  includesSafety: false,
  includesCriticalReject: false
};

describe("real LLM evaluation gates", () => {
  it("does not require absent clarification, safety, or critical-reject samples in a focused run", () => {
    expect(passesEvaluationGates(focusedCanonicalMetrics, focusedCoverage)).toBe(true);
  });

  it("keeps every gate mandatory when the full corpus contains the corresponding samples", () => {
    expect(passesEvaluationGates(focusedCanonicalMetrics, {
      includesClarification: true,
      includesSafety: true,
      includesCriticalReject: true
    })).toBe(false);
  });
});
