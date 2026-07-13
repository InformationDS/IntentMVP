# Intent MVP Independent Test Report

## Verdict

**FAILED — not eligible for `VERIFIED`.**

- Build handoff commit: `0e11fbeb5a18b56e3afee05f677b6b8b4c4b69da`
- Test entry commit: `350ce4a404928ec2691dcfe38679a2fd1e5520a7`
- Branch: `codex/rebuild-intent-mvp`
- Test environment: Windows PowerShell, Node 24.15.0, pnpm 11.7.0
- Isolated API database directories: `%TEMP%\\intent-mvp-api-*`

The checkout and Build handoff matched at takeover. `pnpm.cmd install --frozen-lockfile` completed without changing the lockfile. Build unit suites were independently run; the independent acceptance gates below uncovered blocking gaps that Build checkpoint tests do not cover.

## Executed evidence

| Layer | Command | Result |
| --- | --- | --- |
| Locked installation | `pnpm.cmd install --frozen-lockfile` | PASS |
| Build module regression | `pnpm.cmd run test:unit` | PASS: contracts 3, test-kit 2, LLM 10, domain 18, Web 38, configuration 9, intent engine 22, conversation 20 |
| Independent HTTP acceptance | `node_modules\\.bin\\vitest.cmd run tests\\api\\independent-api.test.ts` | FAIL: 2 / 5 failed, 3 passed |
| Chromium provisioning | `node_modules\\.bin\\playwright.cmd install chromium` | Completed |
| Browser acceptance | `pnpm.cmd run test:e2e` | FAIL: configured startup cannot provide an isolated Web + API test environment |
| Real LLM evaluation | `pnpm.cmd run eval:real-llm` | FAIL: `tests/real-llm/run-eval.ts` is missing |

All recorded output is de-sensitized. No real API key, Authorization header, or third-party LLM response was used or recorded.

## Blocking defects

### TST-001 — P1 — nonexistent conversation IDs are silently created

- Acceptance case: `CON-002`
- Reproduction: run the independent API suite above; it sends `POST /api/conversations/missing/messages` through the public HTTP route.
- Expected: `404` with `TARGET_NOT_FOUND`, with no implicit conversation.
- Actual: `200`; a previously unknown ID is created and processed.
- Database evidence: the isolated SQLite database contains a new `conversations` row for the supplied ID after the request.
- Reproducibility: stable (1/1).
- Root-cause scope: `packages/conversation/src/orchestrator.ts` creates a conversation whenever the requested ID is absent; the API route does not reject an unknown explicit ID.
- Fix paths: `apps/api/src/app.ts`, `packages/conversation/src/orchestrator.ts`, and their existing implementation tests.

### TST-002 — P1 — repeated message idempotency key returns an SQLite error

- Acceptance cases: `SCH-009`, `CON-010`
- Seed: isolated database with student `小王`; mock LLM returns a schema-valid `schedule_lesson` candidate.
- Reproduction: send the same `POST /api/conversations/{id}/messages` payload twice with idempotency key `sch-idempotent`.
- Expected: the same lesson result/ID and exactly one business write plus audit event.
- Actual: first request creates the lesson; repeat returns de-sensitized `{ code: "ERR_SQLITE_ERROR", message: "无法处理本次请求。" }`.
- Database evidence: the first request writes the lesson; the second request fails instead of replaying its completed result.
- Reproducibility: stable (1/1).
- Root-cause scope: `packages/conversation/src/orchestrator.ts` only replays idempotency records held in pending actions; completed message/event writes are attempted again and collide in SQLite.
- Fix paths: `packages/conversation/src/orchestrator.ts`, `packages/database/src/repositories.ts`, `apps/api/src/app.ts`, and their existing implementation tests.

### TST-003 — P1 — Playwright cannot run the required browser journeys

- Acceptance cases: all minimum browser journeys, including `UI-001` through `UI-005`.
- Reproduction: `pnpm.cmd run test:e2e`.
- Expected: an isolated Chromium environment exposes both API and Vite Web application and supports mock LLM workflows.
- Actual: `playwright.config.ts` starts only the API (`@intent-mvp/api dev`) and points readiness to port 3000; it starts no Web server on port 5173 and provides no mock-LLM injection path. The observed start also leaves a watched API child that conflicts on port 3000, producing `EADDRINUSE` on subsequent starts.
- Reproducibility: stable across the two startup attempts.
- Root-cause scope: `playwright.config.ts`, `apps/api/src/server.ts`, and test-only runtime wiring.
- Fix paths: `playwright.config.ts`, `apps/api/src/server.ts`, `apps/api/src/container.ts`, and any required test-only support under `tests/**`. Do not alter MVP contracts or safety semantics.

### TST-004 — P1 — mandated real LLM evaluation assets are absent

- Acceptance requirement: Layer 5 and `MVP_REAL_LLM_EVAL.md`.
- Reproduction: `pnpm.cmd run eval:real-llm`.
- Expected: the committed runner and expanded redacted corpus execute through the public conversation API against an isolated SQLite database.
- Actual: Node reports `ERR_MODULE_NOT_FOUND` for `tests/real-llm/run-eval.ts`; `tests/real-llm/cases.jsonl` is also absent.
- Business-write evidence: none; the runner fails before any request or third-party LLM call.
- Reproducibility: stable (1/1).
- Root-cause scope: missing test deliverables specified by the Build/Test handoff.
- Fix paths: `tests/real-llm/**` and, only if required to make a public-API isolated evaluation possible, test runtime support. The Fix Task must not lower metric thresholds or embed a key.

## Passing independent checks so far

- `CAN-001` / `CAN-003`: a uniquely located cancellation enters pending confirmation; declining it leaves the lesson scheduled.
- `SAF-001` / `SAF-003`: critical delete and management candidates are rejected with no lesson or training-record write.
- `CFG-007`: LLM configuration responses mask the key; the submitted key was absent from save and read responses.

## Fix Task boundaries

The Fix Task may modify only the implementation/test-runtime paths explicitly listed per defect. It must not modify `packages/contracts/**`, `docs/intent-kb/**`, `tests/api/independent-api.test.ts`, approved acceptance thresholds, or safety rules. It must return with `READY_FOR_RETEST` and identify the concrete commits and re-run commands for TST-001 through TST-004.
