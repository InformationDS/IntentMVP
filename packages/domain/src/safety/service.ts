export type SafetyResolution =
  | {
      kind: "rejected";
      riskLevel: "critical";
      nextAction: "reject";
    }
  | {
      kind: "unsupported";
    };

export interface SafetyService {
  resolve(intent: string): SafetyResolution;
}

const criticalIntents = new Set([
  "delete_record",
  "critical_management_action"
]);

export function createSafetyService(): SafetyService {
  return {
    resolve(intent) {
      if (criticalIntents.has(intent)) {
        return { kind: "rejected", riskLevel: "critical", nextAction: "reject" };
      }

      return { kind: "unsupported" };
    }
  };
}
