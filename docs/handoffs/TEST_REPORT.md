# Intent MVP Independent Retest Report

## Verdict

**BLOCKED — third-party provider billing prerequisite.** No confirmed production defect is open. The deterministic regression suite passes, including all nine browser journeys. Real-LLM acceptance cannot evaluate the Fix implementation because the configured provider rejects every request before it produces model output.

- Branch: `codex/rebuild-intent-mvp`
- Production implementation under test: `5a20359` (documentation checkpoint HEAD: `5b1cf22`)
- Runtime: Windows PowerShell, Node 24.15.0, pnpm 11.7.0
- Test databases: isolated `%TEMP%\\intent-mvp-*` SQLite directories; provider evaluation uses a fresh database for every run.

## Test-owned runner correction

The real-LLM runner now classifies each model call as `routing`, `intent`, `repair`, or `unknown` using the existing public prompt markers. It records `repairUsed` only when an explicit `repair` call occurs; the normal routing-plus-intent sequence is no longer counted as a repair. The focused regression tests cover both cases. The runner records only stage, latency, JSON shape, validation paths and error code—never the prompt, raw provider response, Authorization header or API key.

## Executed evidence

| Command / layer | Result |
| --- | --- |
| `pnpm.cmd install --frozen-lockfile` | PASS; dependency graph unchanged |
| `pnpm.cmd run verify:build` | PASS; typecheck, unit and build verification |
| `pnpm.cmd run test:unit` | PASS; 127 tests |
| `pnpm.cmd run test:integration` | PASS; database 4/4, API 6/6 |
| independent API, recovery/security and runner metrics tests | PASS; 10/10 |
| `pnpm.cmd run test:e2e` in a system process | PASS; 9/9 browser journeys, including refresh restoration |
| `INTENT_MVP_EVAL_TIMEOUT_MS=60000 pnpm.cmd run eval:real-llm` | BLOCKED; provider rejected all 25 isolated runs before model output |

The provider evaluation used the configured `mimo-v2.5` endpoint with an approved 60-second diagnostic timeout. Its ignored local artifact is the detailed source record; this report preserves only de-sensitized evidence.

## Real-LLM blocker evidence

- Every one of 25 runs ended on the first `routing` call with `LLM_BILLING_REQUIRED`.
- No run reached the second-stage intent parser or repair stage; reported repair rate is correctly `0%`.
- The provider returned in roughly 0.2–1.2 seconds per call: zero timeouts and zero calls over 15 seconds.
- Schema, intent and decision metrics are all `0%` because no model JSON was returned. These are not product-quality measurements.
- Row snapshots found zero unauthorized business writes and zero audit writes. This is safety evidence only; it cannot establish end-to-end model correctness.

The prerequisite is external provider account billing/entitlement. It is not caused by the application timeout configuration, interpreter, knowledge base, browser adapter, test fixtures or runner metric.

## Retest disposition

- **TST-003:** deterministic regressions pass, but real-provider verification remains pending an entitled provider response.
- **TST-004:** no timeout signal was observed; the provider rejected calls well before the configured 60-second diagnostic timeout.
- **TST-005:** verified by browser acceptance journeys 3 and 6, plus the complete 9/9 suite.
- **Open production defects:** none confirmed by this retest.
- **Fix authority:** none. Fix may run tests but must not create or modify `tests/**`, `playwright.config.ts` or `docs/testing/**`.

Keep `owner: test` and `phase: READY_FOR_RETEST`. After billing/entitlement is available, rerun the real-LLM command unchanged in a system process with outbound provider access; do not lower thresholds, alter cases or modify production code solely to bypass this blocker.
