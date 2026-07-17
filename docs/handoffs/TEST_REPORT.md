# Same-day Lesson Update Candidate Regression Report

## Verdict

**READY_FOR_FIX — scoped candidate-completeness work only.** The production interpreter does not complete a structurally unambiguous same-day `update_lesson` reschedule candidate. This is not an execution-adapter or real-provider availability defect.

## Red regression evidence

Command run against production commit `55ee382`:

```powershell
node_modules\.bin\vitest.cmd run packages\intent-engine\test\interpreter.test.ts tests\api\execution-adapters.test.ts
```

Result: **18 passed, 1 failed**.

| Coverage | Result | Evidence |
| --- | --- | --- |
| Unambiguous `把小王明天的课改到下午四点` candidate | FAIL (expected red) | The interpreter preserves `missing_fields: ["新日期"]`, `needs_clarification: true`, `next_action: "ask_clarification"`, and does not copy the target's `relative_day +1` into `new_time`. |
| Missing target date | PASS | Retains clarification and `ask_clarification`. |
| Target date range | PASS | Retains clarification and `ask_clarification`. |
| Missing new clock time | PASS | Retains clarification and `ask_clarification`. |
| Non-reschedule update | PASS | Retains clarification and `ask_clarification`. |
| Multiple lessons on inherited Shanghai date | PASS | Returns clarification; no lesson changes and no additional audit entry. |

The multi-target case uses two scheduled lessons on the dynamically calculated next `Asia/Shanghai` date. It does not rely on a fixed date or on a broad, student-only lookup.

## Confirmed production change scope

Fix may modify only:

- `docs/intent-kb/intents/update_lesson.md`
- `docs/intent-kb/evals/cases.jsonl`
- `packages/intent-engine/src/normalize.ts`
- `packages/intent-engine/src/interpreter.ts`
- `docs/handoffs/**`

Implement Tasks 2–3 in [LLM_CANDIDATE_OPTIMIZATION_PLAN.md](LLM_CANDIDATE_OPTIMIZATION_PLAN.md): make same-day inheritance explicit in the KB and add only the structurally guarded interpreter completion. It must retain clarification for a missing/range target date, missing clock, non-`reschedule_lesson` operation, or multiple matching lessons.

## Fix rules and mandatory retest

Fix may run all tests but must not create or modify `tests/**`, `playwright.config.ts`, `docs/testing/**`, `apps/**`, or `packages/contracts/**`.

Before handing back to Test, run:

```powershell
node_modules\.bin\vitest.cmd run packages\intent-engine\test\interpreter.test.ts tests\api\execution-adapters.test.ts
pnpm.cmd run test:integration
pnpm.cmd run verify:build
```

After those deterministic gates pass, Test will run Task 4's real-provider evaluation separately. No prompt, raw completion, API key, or Authorization header is recorded by this regression suite.
