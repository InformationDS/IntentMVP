phase: READY_FOR_FIX
owner: fix
branch: codex/rebuild-intent-mvp
previous_owner: test
tested_production_commit: a1109c9
red_regression:
  name: executes after unique lesson resolution despite the stale real-upl clarification
  test_commit: b0df99d
  command: node_modules\\.bin\\vitest.cmd run tests\\api\\execution-adapters.test.ts tests\\real-llm\\eval-gates.test.ts tests\\real-llm\\eval-metrics.test.ts
  current_result: 10 passed, 1 failed
allowed_changes:
  - apps/api/src/executors/registry.ts
  - docs/handoffs/**
blocked_changes:
  - all paths not listed under allowed_changes
  - tests/**
  - playwright.config.ts
  - docs/testing/**
  - docs/intent-kb/**
  - packages/**
  - packages/contracts/**
next_owner: test
