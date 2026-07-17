# Intent MVP Fix Handoff

## Fix checkpoint

- Fix Task start checkpoint: `95cfd18ae6ea02be40c352ee9edfbf7859a5c045`
- Production implementation commits:
  - `3943111 fix: add staged llm interpretation`
  - `5a20359 fix: restore active browser conversation`
- Branch: `codex/rebuild-intent-mvp`
- Status: `READY_FOR_RETEST`; this handoff does not declare `VERIFIED`.

## Resolved production defects

| Defect | Changed paths | Fix | Status |
| --- | --- | --- | --- |
| TST-003 | `packages/intent-engine/src/interpreter.ts`, `packages/intent-engine/src/kb-loader.ts`, `packages/intent-engine/src/index.ts`, `apps/api/src/container.ts` | The interpreter now validates a first-stage routing object, loads the routed intent's trusted KB documents, then validates a second-stage `IntentCandidateSchema` response. Model supplied document paths are validated but never trusted for file access. | implementation complete; real-provider retest pending |
| TST-004 | `apps/api/src/container.ts` | Both connection tests and business LLM calls now share `INTENT_MVP_LLM_TIMEOUT_MS`; invalid or absent values default to 60,000 ms and values are bounded to 5,000–120,000 ms. | implementation complete; real-provider retest pending |
| TST-005 | `apps/web/src/api/adapters.ts` | The active conversation ID and clarification outcome are held in per-tab `sessionStorage`. On refresh, server pending actions remain authoritative, while a pending clarification is restored from the same browser session. | verified by browser acceptance |

## Implementation notes

- The two-stage path is enabled by the application container. The interpreter retains its one-stage compatibility path when constructed without a routing KB loader; this preserves existing deterministic fake-LLM consumers without weakening the production container path.
- Second-stage supplemental documents use a static intent-to-document mapping in `kb-loader.ts`. No model response can choose a local file path.
- The connection test and runtime client capture the same timeout value when the container is created.
- `sessionStorage` deliberately scopes restored conversation state to the current browser tab. It does not persist API keys or full provider responses.

## Evidence

| Command | Result |
| --- | --- |
| `pnpm.cmd run verify:build` | PASS (typecheck, unit, integration and production builds) |
| `node_modules\.bin\vitest.cmd run tests\api\independent-api.test.ts` | PASS: 5/5 |
| `node_modules\.bin\vitest.cmd run tests\resilience\recovery-security.test.ts` | PASS: 3/3 |
| `pnpm.cmd run test:e2e` | PASS: 9/9, including CON-006 and CON-007 refresh journeys |
| isolated fake-LLM two-stage probe | PASS: routed `schedule_lesson`, two LLM calls, intent-specific document present in second prompt |
| `git diff --check` | PASS before commits |

## Real LLM validation status

- The user explicitly authorized a real evaluation run.
- **Test Task requirement:** run the API, browser acceptance server, and `pnpm.cmd run eval:real-llm` from a system process with outbound network permission. Do **not** run real-LLM work in a restricted sandbox. In that environment Node `fetch` fails with `EACCES`, which the provider client safely maps to `LLM_NETWORK_ERROR`; it is not evidence of an invalid Base URL, model, API key, or provider outage.
- After restarting the local API outside the restricted sandbox, the saved DeepSeek configuration (`https://api.deepseek.com`, `deepseek-v4-flash`) passed `/api/configuration/llm/test` with `ok: true` in 1,324 ms. No API key or provider response body was recorded.
- The new evaluation process stalled on its first provider call beyond its configured 60-second timeout and did not write a new report. It was terminated to avoid leaving an uncontrolled provider request running.
- The existing ignored artifact still belongs to the prior Test checkpoint and must not be used as Fix evidence.
- The Test runner currently defines `repairUsed` as more than one LLM call. A correct two-stage request always has routing plus intent parsing, so that definition would report every successful two-stage request as a repair and force a 100% repair rate. This is a Test-owned metric issue and must be corrected before it can gate final verification.

## Retest requirements

Test Task must rerun from this checkpoint:

```powershell
pnpm.cmd run verify:build
node_modules\.bin\vitest.cmd run tests\api\independent-api.test.ts
node_modules\.bin\vitest.cmd run tests\resilience\recovery-security.test.ts
pnpm.cmd run test:e2e
```

For real LLM acceptance, Test Task must first correct the repair metric so it counts only an additional repair call after the required routing and intent calls. Then run `pnpm.cmd run eval:real-llm` in its approved provider environment and record only the new de-sensitized report. The runner must terminate each provider call at its configured timeout before `VERIFIED` can be considered.

## Execution-adapter follow-up

- Production commit: `55ee382 fix: adapt intent-kb execution slots`.
- Default business timezone is now Beijing time (`Asia/Shanghai`) when converting trusted semantic time slots into authoritative UTC values.
- `schedule_lesson` accepts the canonical `slots.time` form; `record_training` maps canonical `training_time` and exercise `raw_name` fields; `update_lesson` resolves trusted lesson selectors and derives `new_start_at` from canonical `new_time`. Existing flattened input fields remain supported.
- An unresolved or non-specific lesson selector returns clarification before any write. A reschedule without an explicit duration preserves the existing lesson duration.
- Fix validation: `tests/api/execution-adapters.test.ts` PASS 5/5; `pnpm.cmd run test:integration` PASS 10/10; `pnpm.cmd run verify:build` PASS; `git diff --check` PASS.
- Retest ownership: Test Task must rerun the execution-adapter suite and then a new real-LLM evaluation. The provider evaluation must run from a system process with outbound network permission, never a restricted sandbox. No real-provider call was made during this Fix follow-up.

## Same-day update candidate completion

- Prompt-contract commit: `0062633 docs: clarify same-day lesson reschedule candidate`.
- Production commit: `a1109c9 fix: complete safe same-day lesson reschedules`.
- The interpreter now completes a clarification candidate only when it already contains a non-empty student name, `reschedule_lesson`, a valid single-day source selector (`relative_day`, `weekday`, or `absolute_date`), and a valid new clock time. It copies the source date semantic into `new_time`, then revalidates the completed object against `IntentCandidateSchema` before returning it.
- The fallback does not parse the user message, select a course, or write data. Date ranges, missing source dates, missing new times, and non-reschedule operations remain clarifications. The existing executor still makes the final unique-target decision, so multiple lessons on the inherited day remain zero-write clarifications.
- Validation: focused interpreter plus execution-adapter regression PASS 19/19; integration PASS 10/10; `pnpm.cmd run verify:build` PASS; `git diff --check` PASS.
- Test Task must rerun the deterministic suite, then run three de-sensitized `real-upl-001` trials from a system process with outbound network permission. No real-provider request was made by Fix.

## Unique lesson resolution clarification reconciliation

- Production commit: `6a11ad4 fix: reconcile clarification after unique lesson resolution`.
- When `enrichTarget` uniquely resolves a lesson, it now removes only `target_lesson_selector` and `target_lesson_selector.*` entries from `missing_fields`. It then recomputes clarification from the remaining entries.
- If no entries remain, it clears the clarification question and state, records the resolved target ID/version, and allows `prepareLessonUpdateCandidate` to derive the new course time. If any other missing entry remains, clarification stays active. No-match and multi-match paths are unchanged and still require clarification.
- Validation: Test's red command now PASS 11/11; `pnpm.cmd run test:integration` PASS 10/10; `pnpm.cmd run verify:build` PASS; `git diff --check` PASS.
- Test owns final verification. No test asset or real-LLM configuration was modified by Fix, and no real-provider call was made.
