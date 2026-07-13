# Intent MVP Fix Handoff

## Fix checkpoint

- Fix Task start commit: `cd220e2960cc74a5c4943bd89b2a240b9c9550ee`
- Fix Task implementation end commit: `f00d260ac06057610adc2d8a3058191ceffec215`
- Branch: `codex/rebuild-intent-mvp`
- Status: ready for Test Task retest; this is not a final MVP verification.

## Resolved production defects

| Defect | Acceptance cases | Root cause | Changed files | Fix commit | Status |
| --- | --- | --- | --- | --- | --- |
| TST-001 | CON-002 | The public message route forwarded an unknown explicit conversation ID to an orchestrator that creates absent conversations. | `apps/api/src/app.ts` | `f2bc7f185b98a069bd730b70db441c9c3e89ee63` | fixed |
| TST-002 | SCH-009, CON-010 | Completed requests persisted only a summary event, so a duplicate idempotency key could not replay its result and collided with the unique `intent_events.idempotency_key`. | `packages/conversation/src/orchestrator.ts`, `packages/database/src/repositories.ts` | `f00d260ac06057610adc2d8a3058191ceffec215` | fixed |

## Implementation details

- TST-001 now returns `404` with `TARGET_NOT_FOUND` before an unknown conversation can create a conversation, message, or intent event.
- TST-002 stores the completed candidate, terminal state, and execution outcome in the existing intent event. A same-conversation retry with the same idempotency key returns that result before LLM interpretation or business execution. Legacy events without a replay payload use the existing domain idempotency guard; event insertion is idempotent so that fallback does not expose a SQLite uniqueness error.

## Evidence

### Before changes

Command:

```powershell
node_modules\.bin\vitest.cmd run tests\api\independent-api.test.ts
```

Result: failed 2 of 5 tests. CON-002 returned `200` instead of `404`; SCH-009 / CON-010 returned de-sensitized `ERR_SQLITE_ERROR` on the repeated message.

### After changes

| Command | Result |
| --- | --- |
| `node_modules\.bin\vitest.cmd run tests\api\independent-api.test.ts` | PASS: 5/5 |
| `pnpm.cmd --filter @intent-mvp/conversation test:unit` | PASS: 20/20 |
| `pnpm.cmd --filter @intent-mvp/database test:integration` | PASS: 4/4 |
| `pnpm.cmd run verify:build` | PASS: typecheck, all unit tests, integration tests, and production builds |
| `git diff --check` | PASS |

## Retest requirements

The original Test Task must rerun at least:

```powershell
node_modules\.bin\vitest.cmd run tests\api\independent-api.test.ts
pnpm.cmd run test:e2e
pnpm.cmd run verify:build
```

- Reconfirm CON-002 has no implicit conversation write.
- Reconfirm SCH-009 and CON-010 replay one completed lesson result with exactly one business write and audit entry.
- Continue the Test Task's full P0/P1 API and browser regression process. The real-LLM evaluation remains externally blocked by missing local third-party configuration, as already recorded by Test; it was not changed by Fix.

## Post-handoff runtime correction

- Commit `4b324d530a2db8514fe3b02fc4251c17487503a7` adds the missing development Vite proxy from `/api` to `http://127.0.0.1:3000` and a Web regression test.
- Evidence: the normal local API returned `200 {"ok":true,"version":"dev"}` on port 3000, and the Web entry point on port 5173 returned the configuration JSON through `/api/configuration` rather than the Vite HTML fallback.
- Test Task should keep the phase at `READY_FOR_RETEST` and include the Web proxy regression in its normal browser retest.

## Open items and objections

- No unresolved Fix defects.
- No objection to the Test cases or approved contracts.
- No Test, Playwright, contract, intent-kb, or real-LLM asset was modified by this Fix Task.
