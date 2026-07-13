phase: READY_FOR_FIX
owner: fix
branch: codex/rebuild-intent-mvp
previous_owner: test
tested_production_commit: 26a595c97b15dbd0159bb98d4e6b40a4cde85973
test_asset_commit: 13fd0d0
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
