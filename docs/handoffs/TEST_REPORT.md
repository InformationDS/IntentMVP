# Intent MVP Independent Test Report

## Verdict

**FAILED — Fix Task action required.** Test assets are now committed separately from production defects; no test-runtime or missing-asset item is assigned to Fix.

- Build checkpoint: `0e11fbeb5a18b56e3afee05f677b6b8b4c4b69da`
- Previous Test checkpoint: `4f7db1264af04b2ba2c0279253f78d713bece3b6`
- Environment: Windows PowerShell, Node 24.15.0, pnpm 11.7.0
- Isolated API databases: `%TEMP%\\intent-mvp-api-*`; Playwright: `%TEMP%\\intent-mvp-playwright-*`

## Test assets completed by Test Task

- `tests/api/independent-api.test.ts` remains the regression evidence for TST-001 and TST-002.
- `playwright.config.ts`, `tests/e2e/test-api-server.ts`, `tests/e2e/vite.config.ts`, and `tests/e2e/mvp-journeys.spec.ts` form the mock-LLM, temporary-SQLite, API+Vite browser runtime. No production server or `tsx watch` is used.
- `tests/real-llm/cases.jsonl` and `tests/real-llm/run-eval.ts` are present. The actual run is **BLOCKED** because local third-party configuration is absent; it made no provider request and recorded no key. This is an external test blocker, not a Fix defect.

## Production defects for Fix Task

### TST-001 — P1 — unknown conversation ID is implicitly created

- Acceptance: `CON-002`; stable reproduction with `node_modules\\.bin\\vitest.cmd run tests\\api\\independent-api.test.ts`.
- Expected: `POST /api/conversations/missing/messages` returns `404 TARGET_NOT_FOUND` and creates no conversation.
- Actual: `200` and a conversation row is created.
- Root-cause scope: explicit IDs fall through to conversation creation.
- **Allowed implementation paths:** `apps/api/src/app.ts`, `packages/conversation/src/orchestrator.ts`.

### TST-002 — P1 — repeated completed message idempotency key returns SQLite error

- Acceptance: `SCH-009`, `CON-010`; stable reproduction with the same independent API suite.
- Expected: repeated request replays the existing lesson result; exactly one business write/audit change.
- Actual: initial creation succeeds; retry returns de-sensitized `ERR_SQLITE_ERROR`.
- Root-cause scope: only pending actions are replayed; completed message processing collides on repeat persistence.
- **Allowed implementation paths:** `packages/conversation/src/orchestrator.ts`, `packages/database/src/repositories.ts`, `apps/api/src/app.ts`.

## Fix boundaries

Fix may run all tests but **must not create or modify** `tests/**`, `playwright.config.ts`, or `docs/testing/**`. It must not alter `packages/contracts/**` or `docs/intent-kb/**`. After fixing TST-001/TST-002, write `FIX_HANDOFF.md`, set `READY_FOR_RETEST`, and identify exact commits and commands for Test Task retest.
