phase: READY_FOR_FIX
owner: fix
branch: codex/rebuild-intent-mvp
previous_owner: test
tested_production_commit: 55ee382
test_asset_commit: bd52f19
fix_handoff: docs/handoffs/LLM_CANDIDATE_OPTIMIZATION_PLAN.md
allowed_changes:
  - docs/intent-kb/intents/update_lesson.md
  - docs/intent-kb/evals/cases.jsonl
  - packages/intent-engine/src/normalize.ts
  - packages/intent-engine/src/interpreter.ts
  - docs/handoffs/**
blocked_changes:
  - tests/**
  - playwright.config.ts
  - docs/testing/**
  - apps/**
  - packages/contracts/**
next_owner: test
