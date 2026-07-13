# Intent MVP Build Handoff

## Build checkpoint

- Branch: `codex/rebuild-intent-mvp`
- Implementation checkpoint: `0e11fbeb5a18b56e3afee05f677b6b8b4c4b69da`
- Handoff phase: `READY_FOR_TEST`

## Build evidence

The following commands were run on Windows PowerShell using the local workspace dependency store:

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd run typecheck
pnpm.cmd run test:unit
pnpm.cmd run test:integration
pnpm.cmd run build
git diff --check
```

Results:

- Installation restored 175 lockfile-resolved packages without changing the lockfile.
- Type checks passed for all ten buildable workspace packages.
- Unit tests passed: contracts 3, domain 18, LLM 10, test-kit 2, configuration 9, intent engine 22, conversation 20, Web 38.
- Integration tests passed: SQLite/database 4 and API 6.
- Production builds passed for every package, Fastify API, and Vite Web app.
- `git diff --check` passed before the implementation checkpoint.

`pnpm.cmd run verify:build` is the normal Build/Test command. In this non-interactive Codex shell, pnpm 11 attempted to recreate `node_modules` before dispatching the script. Its four equivalent gates were run successfully with `CI=true`; `scripts/verify-build.mjs` itself also launches its child gates with `CI=true`. Test Task should run the documented command in its own shell and record the observed result.

## Runtime and data

- Start locally: `pnpm.cmd run dev`.
- Web: `http://127.0.0.1:5173`; API health: `http://127.0.0.1:3000/api/health`.
- SQLite: `data/intent-mvp.sqlite`; local secret: `data/secrets/llm.json`.
- First API startup migrates SQLite. Back up only after shutdown by copying the ignored `data` directory to a secure local location.
- There is one active OpenAI-compatible `/chat/completions` configuration. No LLM configuration produces `LLM_NOT_CONFIGURED` and links the assistant user to the configuration page; production never silently uses the fake LLM.

## Intent, executor, and UI map

| Intent | Terminal path | Visible destination |
| --- | --- | --- |
| `schedule_lesson` | Course scheduling executor | AI assistant → lesson resource / Lessons |
| `record_training` | Training recording executor | AI assistant → training resource / Training |
| `query_schedule` | Course query executor | AI assistant |
| `query_student_recent_status` | Training status query executor | AI assistant |
| `update_lesson` | Target-resolved course update executor | AI assistant → Lessons |
| `cancel_lesson` | Target version + confirmation + course cancellation executor | AI assistant → Lessons |
| `update_training_record` | Target version + confirmation + training update executor | AI assistant → Training |
| `delete_record` | Deterministic safety rejection | AI assistant / Activity |
| `critical_management_action` | Deterministic safety rejection | AI assistant / Activity |
| `unknown` | Deterministic unsupported/rejection terminal path | AI assistant / Activity |

All ten are asserted in the executor registry at application startup. The six Web entries are Assistant, Lessons, Students, Training Records, Activity, and Configuration. Lessons, students, and training resource pages are read-only; all business writes go through the assistant. Configuration can update default lesson duration, exercise library, and the one active LLM configuration.

## Test Task starting conditions

1. Confirm `CURRENT_PHASE.md` has `READY_FOR_TEST` and that `expected_build_commit` equals `git rev-parse HEAD^` after the handoff commit.
2. Confirm the checkout is clean, then install with `pnpm.cmd install --frozen-lockfile`.
3. Run `pnpm.cmd run verify:build` and record the actual environment result.
4. Add independent API black-box tests under `tests/api/**`, browser tests under `tests/e2e/**`, and the real-LLM evaluation assets under `tests/real-llm/**` as prescribed by the approved test documents.

## Known limits intentionally left for independent Test Task

- Independent API black-box acceptance is not yet executed.
- Playwright configuration is provisioned but no complete browser journey is claimed.
- No real third-party LLM evaluation has run and no API key is included in this repository.
- Windows restart/recovery acceptance is not claimed.
- This is a Build handoff only, not an MVP `VERIFIED` result.
