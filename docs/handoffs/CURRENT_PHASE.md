phase: READY_FOR_FIX
owner: fix
branch: codex/rebuild-intent-mvp
previous_owner: fix
tested_production_commit: 5a20359
test_asset_commit: 13fd0d0
fix_start_commit: 95cfd18ae6ea02be40c352ee9edfbf7859a5c045
fix_end_commit: 5a20359
fix_handoff: docs/handoffs/FIX_HANDOFF.md
real_llm_execution:
  required_environment: system process with outbound network permission
  provider_blocker: LLM_BILLING_REQUIRED on all 25 runs at routing stage
  retest_command: INTENT_MVP_EVAL_TIMEOUT_MS=60000 pnpm.cmd run eval:real-llm
  forbidden_environment: restricted sandbox without provider egress
allowed_changes:
  - apps/api/src/executors/registry.ts
  - docs/handoffs/**
blocked_changes:
  - tests/**
  - playwright.config.ts
  - docs/testing/**
  - apps/**
  - packages/**
  - packages/contracts/**
  - docs/intent-kb/**
next_owner: test
