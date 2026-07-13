import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const buildCommit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

mkdirSync("docs/handoffs", { recursive: true });
writeFileSync("docs/handoffs/CURRENT_PHASE.md", `phase: READY_FOR_TEST
owner: test
branch: codex/rebuild-intent-mvp
expected_build_commit: ${buildCommit}
previous_owner: build
allowed_changes:
  - tests/**
  - docs/testing/**
  - docs/handoffs/**
blocked_changes:
  - packages/contracts/**
  - docs/intent-kb/**
next_owner: fix
`, "utf8");
