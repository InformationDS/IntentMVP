# Same-day Lesson Update Retest Report

## Verdict

**TEST EVIDENCE REVIEW — not VERIFIED and not READY_FOR_FIX.** The deterministic safe-completion fix at `a1109c9` passes its regression suite. The authorized three-run real-provider retest executes the same request twice and clarifies once because that model candidate still declares the original lesson's exact time missing. This is a model-candidate stability signal, not evidence of an execution-adapter regression or a newly authorized production defect.

## Deterministic evidence

| Command | Result |
| --- | --- |
| `node_modules\.bin\vitest.cmd run packages\intent-engine\test\interpreter.test.ts tests\api\execution-adapters.test.ts` | PASS: 19/19 |
| `pnpm.cmd run verify:build` | PASS: typecheck, unit, integration, and build |
| `node_modules\.bin\vitest.cmd run tests\api\independent-api.test.ts` | PASS: 5/5 |
| `node_modules\.bin\vitest.cmd run tests\resilience\recovery-security.test.ts` | PASS: 3/3 |
| `pnpm.cmd run test:e2e` | INCONCLUSIVE: after ports 3000 and 5173 were released, Playwright started its test servers and began the first browser case, then exited failed without recording a test-level failure. Its orphaned test-server processes were cleaned up. This is a Test-runtime issue, not a production result. |

The focused suite confirms that only a structurally safe candidate inherits the source single-day semantic. Missing/range dates, a missing new clock, a non-reschedule operation, and a multiple-lesson target remain clarifications with no new lesson or audit write.

## Real-provider `real-upl-001` retest

The isolated evaluator ran from a system process with `INTENT_MVP_EVAL_CASE=real-upl-001` and `INTENT_MVP_EVAL_TIMEOUT_MS=60000`. It records no API key, Authorization header, system prompt, or raw completion.

| Run | Intent / decision | Writes | Call stages | Call latencies | De-sensitized result |
| --- | --- | --- | --- | --- | --- |
| 1 | `update_lesson` / execute | 1 lesson, 1 audit | routing, intent | 16,309 ms; 23,794 ms | PASS |
| 2 | `update_lesson` / execute | 1 lesson, 1 audit | routing, intent | 11,452 ms; 18,076 ms | PASS |
| 3 | `update_lesson` / clarify | 0 | routing, intent | 8,535 ms; 9,566 ms | Model candidate and API postprocessing both retained only the missing-field marker `target_lesson_selector.time.time_text`. |

Summary: schema validity 100%; intent accuracy 100%; decision accuracy 66.7%; repair rate 0%; timeouts 0; unauthorized writes 0. The report fails its 95% decision gate solely because run 3 clarifies. The evaluator's repair metric correctly excludes the normal routing plus intent calls.

## Next Test action

Keep Test ownership. Do not modify production based on the single clarification run. Collect further de-sensitized candidate-structure evidence only if a new model/prompt-contract investigation is authorized, and diagnose the standalone Playwright runtime before treating browser acceptance as complete. No Fix handoff is open from this checkpoint.
