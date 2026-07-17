phase: TEST_EXTENSION_FOR_LLM_CANDIDATE_EVIDENCE
owner: test
branch: codex/rebuild-intent-mvp
previous_owner: fix
tested_production_commit: 55ee382
test_asset_commit: 2ae1f70
fix_start_commit: 95cfd18ae6ea02be40c352ee9edfbf7859a5c045
fix_end_commit: 55ee382
fix_handoff: docs/handoffs/FIX_HANDOFF.md
real_llm_execution:
  required_environment: system process with outbound network permission
  current_status: deterministic execution-adapter fixes complete; billed real-provider retest pending
  retest_command: INTENT_MVP_EVAL_TIMEOUT_MS=60000 pnpm.cmd run eval:real-llm
  forbidden_environment: restricted sandbox without provider egress
allowed_changes:
  - tests/**
  - docs/handoffs/**
blocked_changes:
  - apps/api/src/executors/registry.ts
  - tests/**
  - playwright.config.ts
  - docs/testing/**
  - apps/**
  - packages/**
  - packages/contracts/**
  - docs/intent-kb/**
next_owner: test
