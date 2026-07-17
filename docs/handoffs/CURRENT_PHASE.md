phase: READY_FOR_TEST
owner: test
branch: codex/rebuild-intent-mvp
previous_owner: fix
tested_production_commit: 6a11ad4
red_regression:
  name: executes after unique lesson resolution despite the stale real-upl clarification
  test_commit: b0df99d
  command: node_modules\\.bin\\vitest.cmd run tests\\api\\execution-adapters.test.ts tests\\real-llm\\eval-gates.test.ts tests\\real-llm\\eval-metrics.test.ts
  current_result: 11 passed, 0 failed
fix_commit: 6a11ad4
fix_handoff: docs/handoffs/FIX_HANDOFF.md
validation:
  focused: 11 passed, 0 failed
  integration: 10 passed, 0 failed
  build: passed
allowed_changes:
  - docs/handoffs/**
blocked_changes:
  - all paths not listed under allowed_changes
  - apps/api/src/executors/registry.ts
  - tests/**
  - playwright.config.ts
  - docs/testing/**
  - docs/intent-kb/**
  - packages/**
  - packages/contracts/**
next_owner: test
