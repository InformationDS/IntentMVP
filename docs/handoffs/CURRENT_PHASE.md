phase: READY_FOR_TEST
owner: test
branch: codex/rebuild-intent-mvp
expected_build_commit: 0e11fbeb5a18b56e3afee05f677b6b8b4c4b69da
previous_owner: build
allowed_changes:
  - tests/**
  - docs/testing/**
  - docs/handoffs/**
blocked_changes:
  - packages/contracts/**
  - docs/intent-kb/**
next_owner: fix
