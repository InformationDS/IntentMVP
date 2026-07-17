# Execution Adapter Test Extension Report

## Verdict

**READY_FOR_FIX.** The deterministic execution-adapter regression passes against the current Fix working tree. The production change is still uncommitted, so Fix retains ownership until it records its implementation checkpoint. No real LLM, API key, prompt or provider response was read.

## Evidence

`node_modules\\.bin\\vitest.cmd run tests\\api\\execution-adapters.test.ts` against the current Fix working tree: **5 passed**.

| Test | Actual failure | Fix scope |
| --- | --- | --- |
| `schedule_lesson` semantic date/time | PASS: derives Asia/Shanghai authoritative times and writes lesson/audit once | `apps/api/src/executors/registry.ts` |
| `record_training` training_time/raw_name/weight/sets/reps | PASS: writes training record, exercise and audit once | `apps/api/src/executors/registry.ts` |
| unique `update_lesson` selector/new_time | PASS: changes the selected lesson time and writes audit | `apps/api/src/executors/registry.ts` |
| unparseable `new_time` | PASS: does not report a no-change update as completed | `apps/api/src/executors/registry.ts` |
| multiple `update_lesson` targets | PASS: clarification and no business write | regression guard only |

Schedule acceptance requires Asia/Shanghai authoritative derivation: `2026-07-15` 15:00 becomes `2026-07-15T07:00:00.000Z`, with a one-hour end at `2026-07-15T08:00:00.000Z` and one lesson/audit write. The unique update seed is 07:00Z–08:00Z and its 16:00 Shanghai result is 08:00Z–09:00Z. Multi-target coverage seeds two lessons for the same student and Shanghai date without an exact selector time.

## Real-LLM diagnostic (de-sensitized)

The runner records only `missing_fields`, `needs_clarification`, `next_action` before and after API preprocessing, plus `outcome.error.code`; it records no prompt, raw response, Authorization header or API key.

For `real-upl-001`, two of three real-provider runs entered clarification before preprocessing (`new course date`, then `original lesson time` plus `new course date`) and retained the same values after preprocessing. They made no business or audit writes. The third run returned HTTP 500 without an outcome error code. This is model-output variability, not evidence that the execution adapter converts a viable update candidate into clarification; it is not a Fix defect.

`real-can-001` initially used an expired fixed target time (2026-07-15 13:00 Shanghai), which could not match the runtime-relative “tomorrow 15:00” selector. The fixture now derives tomorrow 15:00–16:00 in `Asia/Shanghai` at runtime. Its three-case retest returned `cancel_lesson` → confirmation every time, transitioned `resolve_target_lesson` to `confirm_cancel_lesson`, and made zero business/audit writes. This is a closed Test fixture issue, not a production defect.

The only remaining real-provider signal is `real-upl-001`; its three de-sensitized samples are in `docs/handoffs/LLM_CANDIDATE_HANDOFF.md`. They are incomplete before preprocessing, so no execution-adapter production path is open.

## Fix rules

Fix may run all tests but must not modify `tests/**`, `playwright.config.ts`, `docs/testing/**`, `packages/contracts/**` or `docs/intent-kb/**`.

Mandatory retest:

```powershell
node_modules\.bin\vitest.cmd run tests\api\execution-adapters.test.ts
pnpm.cmd run test:integration
pnpm.cmd run verify:build
```
