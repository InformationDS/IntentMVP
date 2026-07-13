phase: READY_FOR_FIX
owner: fix
branch: codex/rebuild-intent-mvp
expected_build_commit: 0e11fbeb5a18b56e3afee05f677b6b8b4c4b69da
previous_owner: test
allowed_changes:
  - apps/api/src/app.ts
  - packages/conversation/src/orchestrator.ts
  - packages/database/src/repositories.ts
  - docs/handoffs/**
blocked_changes:
  - tests/**
  - playwright.config.ts
  - docs/testing/**
  - packages/contracts/**
  - docs/intent-kb/**
next_owner: test
