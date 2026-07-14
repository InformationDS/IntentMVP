phase: READY_FOR_RETEST
owner: test
branch: codex/rebuild-intent-mvp
previous_owner: fix
tested_production_commit: 5a20359
test_asset_commit: 13fd0d0
fix_start_commit: 95cfd18ae6ea02be40c352ee9edfbf7859a5c045
fix_end_commit: 5a20359
fix_handoff: docs/handoffs/FIX_HANDOFF.md
real_llm_execution:
  required_environment: system process with outbound network permission
  forbidden_environment: restricted sandbox without provider egress
allowed_changes:
  - packages/intent-engine/src/interpreter.ts
  - packages/intent-engine/src/kb-loader.ts
  - apps/api/src/container.ts
  - apps/web/src/api/adapters.ts
  - docs/handoffs/**
blocked_changes:
  - tests/**
  - playwright.config.ts
  - docs/testing/**
  - packages/contracts/**
  - docs/intent-kb/**
next_owner: test
