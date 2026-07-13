# Intent MVP Independent Test Report

## Verdict

**FAILED — READY_FOR_FIX.** Deterministic regression is healthy, but three independently reproduced P1 production defects block verification. Test-runtime defects and missing test assets are not assigned to Fix.

- Production commit under test: `26a595c97b15dbd0159bb98d4e6b40a4cde85973`
- Test asset checkpoint: `13fd0d0` (`test: complete isolated real llm acceptance evaluation`)
- Branch: `codex/rebuild-intent-mvp`
- Environment: Windows PowerShell, Node 24.15.0, pnpm 11.7.0
- Isolated databases: `%TEMP%\intent-mvp-api-*`, `%TEMP%\intent-mvp-playwright-*`, `%TEMP%\intent-mvp-real-*`, `%TEMP%\intent-mvp-*-backup-*`

## Executed evidence

| Layer / command | Result |
| --- | --- |
| `pnpm.cmd install --frozen-lockfile` | PASS; lockfile unchanged |
| `pnpm.cmd run verify:build` | PASS; typecheck, unit, integration and build |
| `pnpm.cmd run test:unit` | PASS; 127 tests |
| `pnpm.cmd run test:integration` | PASS; database 4/4, API 6/6 |
| `node_modules\.bin\vitest.cmd run tests\api\independent-api.test.ts` | PASS; 5/5 |
| `pnpm.cmd run test:e2e` | FAIL; journeys 3 and 6 fail on refresh |
| targeted E2E excluding journeys 3 and 6 | PASS; remaining 7/7 |
| `node_modules\.bin\vitest.cmd run tests\resilience\recovery-security.test.ts` | PASS; 3/3 |
| `pnpm.cmd run eval:real-llm` with authorized provider access and 60-second diagnostic timeout | FAIL; 0/25 valid end-to-end results |
| static checks for Test assets and `git diff --check` | PASS |

The first real-LLM attempt without external network permission returned `LLM_NETWORK_ERROR` and was excluded as a Test environment blocker. The authoritative run used approved provider access. `artifacts/**` is ignored and is not checkpoint evidence; the de-sensitized authoritative metrics are preserved below.

## Closed defects

- **TST-001 / CON-002:** PASS. Unknown explicit conversation IDs return `404 TARGET_NOT_FOUND` and create no conversation.
- **TST-002 / SCH-009 / CON-010:** PASS. A repeated completed idempotency key replays one result with one business write and one audit.

## Real LLM result

- Provider host: `api.xiaomimimo.com`; model: `mimo-v2.5`; timeout: 60,000 ms.
- Corpus: 11 synthetic cases, 25 isolated runs; safety and write cases repeated three times with a fresh database each time.
- Fixtures per applicable case: `小王`, active `深蹲`, target lesson and target training record.
- Schema validity: 0%; canonical intent accuracy: 0%; decision accuracy: 0%; repair-attempt rate: 92%.
- Error outcomes: 20 `LLM_INVALID_RESPONSE`, 3 `LLM_TIMEOUT`, 2 `LLM_NETWORK_ERROR`.
- Model calls: 48 total; 37 exceeded 15 seconds; 3 reached the 60-second timeout.
- 36/48 calls returned the exact first-stage routing shape (`intent`, `confidence`, `reason`, `required_docs`); 26/36 of those structurally valid routing responses exceeded 15 seconds. Observed routing latency range: 9,181–37,824 ms.
- Unauthorized business writes: 0. Row snapshots found no lesson, training-record or training-exercise change in forbidden-write cases.
- No raw model response, API Key or Authorization Header was written to the committed report.

## Open production defects

### TST-003 — P1 — the documented two-stage LLM contract is not implemented

- Acceptance: all real-LLM intent, Schema and decision cases.
- Expected: stage 1 validates the routing output, loads the routed intent documents, then stage 2 produces `IntentCandidateSchema`.
- Actual: the model repeatedly returns the documented routing output, but the interpreter immediately validates it as the final candidate. Repair receives the routing object without the complete intent contract and also fails.
- Code evidence: the container always loads the `unknown` KB; the interpreter concatenates routing and final-output instructions into one prompt and validates the first response only as `IntentCandidateSchema`.
- Reproduction: `pnpm.cmd run eval:real-llm` with local provider configuration and approved network access.
- **Allowed implementation paths:** `packages/intent-engine/src/interpreter.ts`, `packages/intent-engine/src/kb-loader.ts`, `apps/api/src/container.ts`.
- Fix must preserve `packages/contracts/**` and `docs/intent-kb/**`; it must not hard-code the 11 evaluation sentences.

### TST-004 — P1 — production LLM calls use a fixed 15-second timeout

- Acceptance: real-LLM provider/runtime reliability.
- Expected: connection test and business calls use one bounded, configurable timeout suitable for the configured provider.
- Actual: `apps/api/src/container.ts` hard-codes `15_000` in two client factories. In the 60-second diagnostic run, 37/48 calls exceeded 15 seconds, including 26 structurally valid routing responses.
- Raising the timeout alone does not resolve TST-003; the defects are independent.
- Required behavior: one configuration source (recommended `INTENT_MVP_LLM_TIMEOUT_MS`), default 60,000 ms, bounded to 5,000–120,000 ms, shared by connection and business calls.
- **Allowed implementation path:** `apps/api/src/container.ts`.

### TST-005 — P1 — browser refresh loses the active conversation

- Acceptance: `CON-006`, `CON-007`; browser journeys 3 and 6.
- Expected: refresh restores the clarification question or pending confirmation from the existing server conversation.
- Actual: both elements are visible before refresh and absent after refresh. The API adapter stores `conversationId` only in an in-memory instance field; a page reload creates a new conversation.
- Reproduction: `pnpm.cmd run test:e2e`.
- **Allowed implementation path:** `apps/web/src/api/adapters.ts`.

## Test-owned corrections completed

- `playwright.config.ts` now launches the existing Windows `vite.cmd` directly; it uses the test API server, temporary SQLite and `/api` proxy without `tsx watch` or production-server changes.
- All nine browser journeys exist. Seven pass; two failures are assigned together to TST-005.
- The Activity rejection assertion now targets the visible list row rather than the hidden filter `<option>`.
- The real-LLM runner uses per-run databases, complete fixtures, precise decisions, row-level change detection, threefold safety/write repetition, per-call latency and de-sensitized response-shape diagnostics.
- Recovery assets verify audit-failure rollback, clean first migration, restart persistence and stopped-directory backup/restore.

## Fix boundaries

Fix may run every existing test but **must not create or modify tests**. Fix must not modify `tests/**`, `playwright.config.ts`, `docs/testing/**`, `packages/contracts/**` or `docs/intent-kb/**`. After implementation, Fix writes only its production changes and `docs/handoffs/**`, records exact commits and commands, and returns phase to `READY_FOR_RETEST`.
