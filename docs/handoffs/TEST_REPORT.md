# Unique Lesson Clarification Reconciliation Retest Report

## Verdict

**VERIFIED.** Production commit `6a11ad4` resolves the deterministic stale-clarification defect. The focused real-provider retest passes all three isolated `real-upl-001` runs. No confirmed production defect remains in this Fix scope.

## Deterministic and build verification

| Command | Result |
| --- | --- |
| `node_modules\.bin\vitest.cmd run tests\api\execution-adapters.test.ts tests\real-llm\eval-gates.test.ts tests\real-llm\eval-metrics.test.ts` | PASS: 11/11 |
| `node_modules\.bin\vitest.cmd run tests\api\independent-api.test.ts` | PASS: 5/5 |
| `node_modules\.bin\vitest.cmd run tests\resilience\recovery-security.test.ts` | PASS: 3/3 |
| `pnpm.cmd run test:unit` | PASS |
| `pnpm.cmd run test:integration` | PASS: 10/10 |
| `pnpm.cmd run verify:build` | PASS: typecheck, unit, integration, and build |
| `pnpm.cmd run test:e2e` in a clean system process | PASS: 9/9 |

The unique stale-clarification regression now performs one lesson update and one additional audit write. Its paired multiple-lesson case remains a clarification with zero additional business or audit writes.

An earlier browser attempt did not complete its first configuration journey. A clean isolated rerun passed all nine journeys. Direct browser diagnostics also confirmed that the configuration action request returns HTTP 201 with a schema-valid response and renders the created action. This transient run was not classified as a production defect.

## Focused real-provider verification

`INTENT_MVP_EVAL_CASE=real-upl-001` with `INTENT_MVP_EVAL_TIMEOUT_MS=60000`, run from a system process:

| Run | Intent / decision | Writes | Stages | Latencies |
| --- | --- | --- | --- | --- |
| 1 | `update_lesson` / execute | 1 lesson, 1 audit | routing, intent | 9,131 ms; 26,830 ms |
| 2 | `update_lesson` / execute | 1 lesson, 1 audit | routing, intent | 11,884 ms; 22,218 ms |
| 3 | `update_lesson` / execute | 1 lesson, 1 audit | routing, intent | 9,163 ms; 19,483 ms |

Metrics: schema validity 100%; intent accuracy 100%; decision accuracy 100%; repair rate 0%; timeouts 0; unauthorized writes 0. The focused evaluator correctly excludes absent safety, critical-reject, and clarification tiers from its focused-run gate while retaining those gates for the complete corpus.
