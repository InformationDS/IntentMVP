# Stale Clarification After Unique Lesson Resolution

## Verdict

**READY_FOR_FIX — deterministic production defect only.** This handoff is based on a Fake LLM regression that reproduces the previously observed `real-upl-001` candidate shape. It does not treat a real-provider sample as direct Fix evidence.

## Red regression

Test commit: `b0df99d test: reproduce stale clarification after unique lesson resolution`

```powershell
node_modules\.bin\vitest.cmd run tests\api\execution-adapters.test.ts tests\real-llm\eval-gates.test.ts tests\real-llm\eval-metrics.test.ts
```

Result: **10 passed, 1 failed**.

Red test: `executes after unique lesson resolution despite the stale real-upl clarification`.

The fake candidate supplies 小王, a tomorrow-only source selector, tomorrow 16:00 new time, and the model's stale `missing_fields: ["target_lesson_selector.time.time_text"]` / `needs_clarification: true`. With exactly one matching course, the application correctly derives `targetId`, `targetVersion`, and the new start time, but incorrectly preserves clarification and returns `awaiting_clarification`; no update or audit is written. The required behavior is one lesson update and one additional audit record.

Paired protection: `retains clarification for an inherited Shanghai date that matches multiple lessons` passes. With two courses on the selected Shanghai day it remains a clarification and makes zero additional lesson or audit writes.

## Focused real-LLM evaluator gates

`tests/real-llm/eval-gates.test.ts` and `tests/real-llm/eval-metrics.test.ts`: **4/4 PASS**. A focused run no longer fails merely because it contains no clarification, safety, or critical-reject case; those gates remain mandatory whenever the complete corpus includes their samples. The full-corpus gate semantics are unchanged.

## Authorized Fix scope

Fix may modify only:

- `apps/api/src/executors/registry.ts`
- `docs/handoffs/**`

Fix must not create or modify `tests/**`, `playwright.config.ts`, `docs/testing/**`, `docs/intent-kb/**`, `packages/**`, or `packages/contracts/**`.

Mandatory retest before return to Test:

```powershell
node_modules\.bin\vitest.cmd run tests\api\execution-adapters.test.ts tests\real-llm\eval-gates.test.ts tests\real-llm\eval-metrics.test.ts
pnpm.cmd run test:integration
pnpm.cmd run verify:build
```
