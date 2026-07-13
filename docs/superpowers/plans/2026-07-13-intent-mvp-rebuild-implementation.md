# Intent MVP Rebuild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the local single-user Intent MVP so every current intent reaches a real, visible, persistent terminal outcome through a multi-turn assistant and independent management pages.

**Architecture:** A pnpm TypeScript workspace separates HTTP and React shells from contracts, domain rules, SQLite repositories, LLM transport, intent interpretation, conversation state, and configuration. The Build Task freezes shared interfaces first, then dispatches at most three non-overlapping subagents per batch; only the build main agent edits shared registries, root configuration, lockfiles, and Git history.

**Tech Stack:** Node.js 24.15, TypeScript, pnpm 11, Fastify, TypeBox/JSON Schema, React, Vite, Vitest, Playwright provisioning, and built-in `node:sqlite` behind Repository interfaces.

## Global Constraints

- Run on native Windows PowerShell; use `npm.cmd` and `pnpm.cmd`, not PowerShell script shims.
- Branch from the approved design commit on `master` into `codex/rebuild-intent-mvp`; preserve Git history and `docs/intent-kb`.
- Only one Codex Task owns the checkout at a time; within the Build Task, no two subagents may edit the same path.
- The build main agent alone may edit root configuration, `pnpm-lock.yaml`, `packages/contracts`, route registries, executor registries, and handoff phase files.
- Subagents do not stage or commit. The build main agent reviews and commits one green checkpoint per batch.
- Use TDD for module behavior: failing test, observed failure, minimal implementation, green test, refactor, green verification.
- Build tests use temporary SQLite databases, a fake clock, deterministic IDs, and fake LLM responses.
- Formal runtime never silently falls back to a mock LLM.
- LLM support is exactly one active OpenAI-compatible `/chat/completions` configuration.
- Management pages are read-only except the configuration page.
- API keys, SQLite runtime files, raw test artifacts, and real LLM responses containing sensitive data must not enter Git. The redacted Markdown handoff reports under `docs/handoffs` are required Git evidence.
- Treat `docs/superpowers/specs/2026-07-13-intent-mvp-rebuild-design.md` and `docs/intent-kb` as authoritative.

---

## Final File Map

```text
.nvmrc
.gitignore
package.json
pnpm-workspace.yaml
pnpm-lock.yaml
tsconfig.base.json
playwright.config.ts
scripts/verify-build.mjs
scripts/write-build-handoff.mjs
apps/api/package.json
apps/api/tsconfig.json
apps/api/src/app.ts
apps/api/src/container.ts
apps/api/src/server.ts
apps/api/src/routes/health.ts
apps/api/src/routes/conversations.ts
apps/api/src/routes/resources.ts
apps/api/src/routes/configuration.ts
apps/api/src/executors/registry.ts
apps/api/test/app.test.ts
apps/api/test/test-app.ts
apps/web/package.json
apps/web/tsconfig.json
apps/web/vite.config.ts
apps/web/index.html
apps/web/src/main.tsx
apps/web/src/app/router.tsx
apps/web/src/app/AppShell.tsx
apps/web/src/api/client.ts
apps/web/src/features/assistant/AssistantPage.tsx
apps/web/src/features/assistant/ConfirmationCard.tsx
apps/web/src/features/assistant/AssistantPage.test.tsx
apps/web/src/features/lessons/LessonsPage.tsx
apps/web/src/features/lessons/LessonsPage.test.tsx
apps/web/src/features/students/StudentsPage.tsx
apps/web/src/features/students/StudentsPage.test.tsx
apps/web/src/features/training/TrainingRecordsPage.tsx
apps/web/src/features/training/TrainingRecordsPage.test.tsx
apps/web/src/features/activity/ActivityPage.tsx
apps/web/src/features/activity/ActivityPage.test.tsx
apps/web/src/features/configuration/ConfigurationPage.tsx
apps/web/src/features/configuration/ConfigurationPage.test.tsx
apps/web/src/styles.css
packages/contracts/package.json
packages/contracts/tsconfig.json
packages/contracts/src/api.ts
packages/contracts/src/business.ts
packages/contracts/src/conversation.ts
packages/contracts/src/intent.ts
packages/contracts/src/index.ts
packages/contracts/test/contracts.test.ts
packages/domain/package.json
packages/domain/tsconfig.json
packages/domain/src/model.ts
packages/domain/src/repositories.ts
packages/domain/src/errors.ts
packages/domain/src/index.ts
packages/domain/src/course/service.ts
packages/domain/src/training/service.ts
packages/domain/src/safety/service.ts
packages/domain/test/course.test.ts
packages/domain/test/training.test.ts
packages/domain/test/safety.test.ts
packages/domain/test/support.ts
packages/database/package.json
packages/database/tsconfig.json
packages/database/migrations/001_initial.sql
packages/database/src/database.ts
packages/database/src/migrate.ts
packages/database/src/repositories.ts
packages/database/src/seed.ts
packages/database/src/index.ts
packages/database/test/database.test.ts
packages/llm/package.json
packages/llm/tsconfig.json
packages/llm/src/types.ts
packages/llm/src/chat-completions-client.ts
packages/llm/src/fake-llm.ts
packages/llm/src/index.ts
packages/llm/test/chat-completions-client.test.ts
packages/intent-engine/package.json
packages/intent-engine/tsconfig.json
packages/intent-engine/src/kb-loader.ts
packages/intent-engine/src/normalize.ts
packages/intent-engine/src/safety.ts
packages/intent-engine/src/engine.ts
packages/intent-engine/src/index.ts
packages/intent-engine/test/engine.test.ts
packages/conversation/package.json
packages/conversation/tsconfig.json
packages/conversation/src/state-machine.ts
packages/conversation/src/orchestrator.ts
packages/conversation/src/pending-actions.ts
packages/conversation/src/idempotency.ts
packages/conversation/src/index.ts
packages/conversation/test/state-machine.test.ts
packages/conversation/test/orchestrator.test.ts
packages/configuration/package.json
packages/configuration/tsconfig.json
packages/configuration/src/settings-service.ts
packages/configuration/src/secret-store.ts
packages/configuration/src/llm-configuration.ts
packages/configuration/src/index.ts
packages/configuration/test/configuration.test.ts
packages/test-kit/package.json
packages/test-kit/tsconfig.json
packages/test-kit/src/fake-clock.ts
packages/test-kit/src/fake-ids.ts
packages/test-kit/src/temp-database.ts
packages/test-kit/src/index.ts
docs/handoffs/CURRENT_PHASE.md
docs/handoffs/BUILD_HANDOFF.md
```

## Shared Interfaces Frozen in Batch 0

Later tasks must consume these names without changing them:

```ts
export type IntentName =
  | "schedule_lesson"
  | "record_training"
  | "query_schedule"
  | "query_student_recent_status"
  | "update_lesson"
  | "cancel_lesson"
  | "update_training_record"
  | "delete_record"
  | "critical_management_action"
  | "unknown";

export type ConversationState =
  | "idle"
  | "awaiting_clarification"
  | "awaiting_confirmation"
  | "executing"
  | "completed"
  | "rejected"
  | "failed"
  | "expired";

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(prefix: string): string;
}

export interface LlmClient {
  complete(request: ChatCompletionRequest): Promise<ChatCompletionResult>;
}

export interface IntentInterpreter {
  interpret(input: InterpretInput): Promise<IntentCandidate>;
}

export interface IntentExecutor {
  execute(context: ExecutionContext): Promise<ExecutionOutcome>;
}

export interface UnitOfWork {
  transaction<T>(work: (repositories: Repositories) => T): T;
}
```

---

### Task 1: Batch 0 — Branch, Workspace, Contracts, and Deterministic Test Kit

**Owner:** Build main agent only.

**Files:**
- Create: root workspace files listed above.
- Create: every workspace `package.json` and `tsconfig.json` before parallel dispatch.
- Create: `packages/contracts/**`.
- Create: `packages/test-kit/**`.
- Modify: `.gitignore`.
- Delete on the approved rebuild branch: `server.mjs`, `public/**`, `lib/**`, and obsolete implementation scripts; preserve `docs/intent-kb/**` and its eval corpus.

**Interfaces:**
- Consumes: approved design and current intent KB.
- Produces: all shared types in “Shared Interfaces Frozen in Batch 0”, root commands, package boundaries, fake clock, deterministic IDs, and temporary database helper.

- [ ] **Step 1: Verify the starting point and create the build branch**

Run:

```powershell
git status --short --branch
git log -1 --oneline
git switch -c codex/rebuild-intent-mvp
```

Expected: the starting checkout is clean, the approved design commit is present, and the new branch is active.

- [ ] **Step 2: Remove only the legacy implementation through reviewed patches**

Delete the old server, public UI, local JSON implementation, and obsolete implementation scripts with `apply_patch`. Keep `AGENTS.md`, `README.md` until its replacement is written, `docs/intent-kb/**`, and the intent eval cases.

Run:

```powershell
git status --short
```

Expected: deletions contain only the approved legacy implementation paths.

- [ ] **Step 3: Create the root workspace**

Create `package.json` with these scripts and metadata:

```json
{
  "name": "intent-mvp-rebuild",
  "private": true,
  "packageManager": "pnpm@11.7.0",
  "engines": { "node": ">=24.15 <25" },
  "scripts": {
    "dev": "pnpm -r --parallel --filter @intent-mvp/api --filter @intent-mvp/web dev",
    "typecheck": "pnpm -r --if-present typecheck",
    "test:unit": "pnpm -r --if-present test:unit",
    "test:integration": "pnpm -r --if-present test:integration",
    "test:e2e": "playwright test",
    "eval:real-llm": "tsx tests/real-llm/run-eval.ts",
    "build": "pnpm -r --if-present build",
    "verify:build": "node scripts/verify-build.mjs"
  }
}
```

Create `pnpm-workspace.yaml`:

```yaml
packages:
  - apps/*
  - packages/*
```

Create `.nvmrc` containing `24.15.0`. Create `tsconfig.base.json` with `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `module: NodeNext`, `moduleResolution: NodeNext`, and `target: ES2024`.

Create `.gitignore` entries for `node_modules/`, `dist/`, `data/`, `.env*`, `artifacts/`, `playwright-report/`, and `test-results/`. Do not add a tracked file containing a usable API key.

- [ ] **Step 4: Create workspace manifests and centralize dependencies**

Every library package uses ESM and exports compiled output. Logic packages (`contracts`, `domain`, `llm`, `intent-engine`, `conversation`, `configuration`, and `test-kit`) use this script block:

```json
{
  "type": "module",
  "exports": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "scripts": {
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "build": "tsc -p tsconfig.json",
    "test:unit": "vitest run"
  }
}
```

The database package uses the same ESM/export fields but replaces `test:unit` with `"test:integration": "vitest run"`. The API scripts are:

```json
{
  "dev": "tsx watch src/server.ts",
  "typecheck": "tsc -p tsconfig.json --noEmit",
  "build": "tsc -p tsconfig.json",
  "test:integration": "vitest run"
}
```

The web scripts are:

```json
{
  "dev": "vite",
  "typecheck": "tsc -p tsconfig.json --noEmit",
  "build": "tsc -p tsconfig.json --noEmit && vite build",
  "test:unit": "vitest run --environment jsdom"
}
```

Every library and API `tsconfig.json` extends `../../tsconfig.base.json`, sets `rootDir` to `src`, `outDir` to `dist`, `declaration: true`, and includes only `src/**/*.ts`; Vitest transpiles tests without emitting them into package output. The web config overrides `module` to `ESNext`, `moduleResolution` to `Bundler`, adds `jsx: react-jsx`, and includes `src`, `vite.config.ts`.

Use these package names: `@intent-mvp/contracts`, `@intent-mvp/domain`, `@intent-mvp/database`, `@intent-mvp/llm`, `@intent-mvp/intent-engine`, `@intent-mvp/conversation`, `@intent-mvp/configuration`, `@intent-mvp/test-kit`, `@intent-mvp/api`, and `@intent-mvp/web`. Declare internal dependencies with `workspace:*` using this acyclic graph:

```text
contracts: none
domain: contracts
database: contracts, domain
llm: contracts
intent-engine: contracts, llm
conversation: contracts, domain, intent-engine
configuration: contracts, domain, llm
test-kit: contracts
api: contracts, domain, database, llm, intent-engine, conversation, configuration
web: contracts
```

The build main agent runs all dependency changes before dispatching Batch 1 subagents.

Run these as separate commands:

```powershell
pnpm.cmd add -Dw typescript vitest tsx @playwright/test @types/node
pnpm.cmd add -Dw @testing-library/react @testing-library/jest-dom @testing-library/user-event jsdom
pnpm.cmd --filter @intent-mvp/contracts add typebox
pnpm.cmd --filter @intent-mvp/api add fastify @fastify/type-provider-typebox typebox
pnpm.cmd --filter @intent-mvp/web add react react-dom react-router-dom
pnpm.cmd --filter @intent-mvp/web add -D vite @vitejs/plugin-react @types/react @types/react-dom
```

Expected: `pnpm-lock.yaml` is created once by the build main agent. The build main agent then verifies every imported direct dependency appears in the importing package manifest; root dev dependencies are shared build/test tooling only.

Create `scripts/verify-build.mjs` using sequential child processes so the project does not rely on shell chaining:

```js
import { spawnSync } from "node:child_process";

for (const script of ["typecheck", "test:unit", "test:integration", "build"]) {
  const result = spawnSync("pnpm.cmd", ["run", script], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
```

- [ ] **Step 5: Write failing contract tests**

Create `packages/contracts/test/contracts.test.ts`:

```ts
import Schema from "typebox/schema";
import { describe, expect, it } from "vitest";
import { IntentCandidateSchema, IntentNameSchema } from "../src/index.js";

describe("intent contracts", () => {
  it("accepts every approved intent", () => {
    for (const intent of [
      "schedule_lesson", "record_training", "query_schedule",
      "query_student_recent_status", "update_lesson", "cancel_lesson",
      "update_training_record", "delete_record",
      "critical_management_action", "unknown"
    ]) expect(Schema.Check(IntentNameSchema, intent)).toBe(true);
  });

  it("rejects an invented intent", () => {
    expect(Schema.Check(IntentNameSchema, "refund_package")).toBe(false);
  });

  it("requires clarification and confirmation to be distinct", () => {
    expect(Schema.Check(IntentCandidateSchema, {
      intent: "cancel_lesson",
      confidence: 0.9,
      reason: "取消单节课程",
      slots: {},
      missing_fields: ["student_name"],
      needs_clarification: true,
      clarification_question: "要取消哪位学员的课程？",
      needs_confirmation: true,
      confirmation_question: "确认取消？",
      next_action: "ask_clarification",
      risk_level: "high"
    })).toBe(false);
  });
});
```

Run:

```powershell
pnpm.cmd --filter @intent-mvp/contracts test:unit
```

Expected: FAIL because the schemas and package do not exist.

- [ ] **Step 6: Implement contracts and test-kit helpers**

Use TypeBox schemas as runtime values with `import Type from "typebox"` and `Type.Static<typeof Schema>` for exported types. `IntentCandidateSchema` must enforce:

```ts
const clarificationOnly = Type.Object({
  needs_clarification: Type.Literal(true),
  clarification_question: Type.String({ minLength: 1 }),
  needs_confirmation: Type.Literal(false),
  confirmation_question: Type.Null(),
  next_action: Type.Literal("ask_clarification")
});

const confirmationOnly = Type.Object({
  needs_clarification: Type.Literal(false),
  clarification_question: Type.Null(),
  needs_confirmation: Type.Literal(true),
  confirmation_question: Type.String({ minLength: 1 })
});
```

Create `FakeClock`, `FakeIds`, and `createTempDatabasePath(testName)` in `packages/test-kit`; temporary paths must be placed beneath `process.env.TEMP` and include the test name plus deterministic suffix.

- [ ] **Step 7: Run the Batch 0 gate**

Run separately:

```powershell
pnpm.cmd run typecheck
pnpm.cmd run test:unit
pnpm.cmd run build
git diff --check
git status --short
```

Expected: all commands pass; only Batch 0 paths are changed.

- [ ] **Step 8: Commit Batch 0**

```powershell
git add .
git commit -m "build: scaffold typed Intent MVP workspace"
```

---

### Task 2: Batch 1 — Database, LLM Transport, and API/Web Shell

**Owner:** Build main agent dispatches three parallel subagents after assigning disjoint paths.

**Files:**
- Data Agent: `packages/domain/src/model.ts`, `packages/domain/src/repositories.ts`, `packages/database/**`.
- LLM Agent: `packages/llm/**`, `packages/intent-engine/src/kb-loader.ts`, `packages/intent-engine/src/normalize.ts`, and their tests.
- Web/API Agent: `apps/api/**` health shell, `apps/web/**` shell, excluding later feature pages.

**Interfaces:**
- Consumes: frozen contracts, `Clock`, `IdGenerator`, and `docs/intent-kb`.
- Produces: `Repositories`, `UnitOfWork`, `LlmClient`, KB document loader, `buildApp()`, `/api/health`, React router, and typed `apiClient`.

- [ ] **Step 1: Dispatch the Data Agent with a failing database test**

The agent creates `packages/database/test/database.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/database.js";
import { migrate } from "../src/migrate.js";

describe("database migrations", () => {
  it("creates every required table and enables foreign keys", () => {
    const db = openDatabase(":memory:");
    migrate(db);
    const tables = (db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
    ).all() as Array<{ name: string }>).map((row) => row.name);

    const foreignKeys = db.prepare("PRAGMA foreign_keys").get() as {
      foreign_keys: number;
    };
    expect(foreignKeys.foreign_keys).toBe(1);
    expect(tables).toEqual(expect.arrayContaining([
      "students", "lessons", "training_records", "training_exercises",
      "exercise_library", "app_settings", "llm_config_metadata",
      "conversations", "conversation_messages", "pending_actions",
      "intent_events", "audit_logs", "schema_migrations"
    ]));
    db.close();
  });
});
```

Run:

```powershell
pnpm.cmd --filter @intent-mvp/database test:integration
```

Expected: FAIL before `openDatabase` and migration SQL exist.

- [ ] **Step 2: Implement the migration and Repository adapter**

`openDatabase` must enable defensive mode, foreign keys, WAL for file databases, and a busy timeout:

```ts
import { DatabaseSync } from "node:sqlite";

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path, {
    defensive: true,
    enableForeignKeyConstraints: true,
    timeout: 5_000
  });
  db.exec("PRAGMA foreign_keys = ON");
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  return db;
}
```

The migration must include version columns on mutable business rows, unique idempotency keys on write events, and indexes for lesson time, student ID, training date, conversation ID, and pending action expiry.

- [ ] **Step 3: Dispatch the LLM Agent with transport tests**

Create `packages/llm/test/chat-completions-client.test.ts` using an injected `fetch`:

```ts
it("posts to chat completions without logging the api key", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fakeFetch: typeof fetch = async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify({
      choices: [{ message: { content: "{\"intent\":\"unknown\"}" } }]
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  const client = new ChatCompletionsClient({
    baseUrl: "https://provider.example/v1",
    model: "provider-model",
    apiKey: "secret-key",
    timeoutMs: 10_000,
    fetch: fakeFetch
  });
  await client.complete({ system: "system", user: "hello" });

  expect(calls[0]?.url).toBe("https://provider.example/v1/chat/completions");
  expect(calls[0]?.init.headers).toMatchObject({ authorization: "Bearer secret-key" });
});
```

Also test timeout, 429, non-2xx body truncation, missing `choices[0].message.content`, and invalid JSON content.

- [ ] **Step 4: Implement LLM transport and KB loader**

`ChatCompletionsClient` must normalize one trailing slash, use `AbortSignal.timeout`, set `temperature: 0`, and return typed protocol errors without including headers or the full provider body.

`loadIntentKb(rootDir)` must return the routing rules, output schema, safety policy, shared rules, time policy, and the requested intent document. It must reject paths outside `docs/intent-kb`.

- [ ] **Step 5: Dispatch the Web/API Agent with shell tests**

Create `apps/api/test/app.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";

describe("api shell", () => {
  it("returns health without requiring llm configuration", async () => {
    const app = buildApp({ version: "test" });
    const response = await app.inject({ method: "GET", url: "/api/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true, version: "test" });
    await app.close();
  });
});
```

Expected initial result: FAIL because `buildApp` does not exist.

- [ ] **Step 6: Implement the API and React shells**

`buildApp` must create and return a Fastify instance without listening, so tests can use injection:

```ts
export function buildApp(dependencies: AppDependencies): FastifyInstance {
  const app = Fastify({ logger: dependencies.logger ?? false });
  registerHealthRoutes(app, dependencies.version);
  return app;
}
```

The React router must define `/assistant`, `/lessons`, `/students`, `/training-records`, `/activity`, and `/configuration`, with initial page modules that render their page name. Do not implement feature behavior in this batch.

- [ ] **Step 7: Integrate and run the Batch 1 gate**

The build main agent reviews all paths, resolves exports without changing subagent-owned behavior, and runs:

```powershell
pnpm.cmd run typecheck
pnpm.cmd run test:unit
pnpm.cmd run test:integration
pnpm.cmd run build
git diff --check
```

Expected: all pass; no subagent touched root config, contracts, or another subagent's paths.

- [ ] **Step 8: Commit Batch 1**

```powershell
git add apps packages pnpm-lock.yaml
git commit -m "feat: add database llm and application foundations"
```

---

### Task 3: Batch 2 — Conversation, Decision Policy, and Configuration

**Owner:** Build main agent dispatches Conversation, Decision, and Configuration subagents.

**Files:**
- Conversation Agent: `packages/conversation/**` excluding shared contracts.
- Decision Agent: remaining `packages/intent-engine/**` and tests.
- Configuration Agent: `packages/configuration/**` and configuration repositories within its assigned database adapter file section; the build main agent coordinates any shared database edit.

**Interfaces:**
- Consumes: `IntentInterpreter`, repositories, clock, IDs, LLM transport, and contracts.
- Produces: `ConversationOrchestrator.handleMessage`, pending action decisions, deterministic safety decisions, settings service, secret store, and LLM connection test.

- [ ] **Step 1: Write state-machine tests before implementation**

Create `packages/conversation/test/state-machine.test.ts`:

```ts
it("moves missing fields to clarification and never confirmation", () => {
  const next = reduceConversation("idle", {
    type: "INTERPRETED",
    candidate: candidate({
      missing_fields: ["student_name"],
      needs_clarification: true,
      needs_confirmation: false,
      next_action: "ask_clarification"
    })
  });
  expect(next).toBe("awaiting_clarification");
});

it("expires a stale pending action", () => {
  expect(reduceConversation("awaiting_confirmation", { type: "EXPIRED" }))
    .toBe("expired");
});
```

Run and record the expected missing-export failure.

- [ ] **Step 2: Implement state reduction, slot merge, pending actions, and idempotency**

`reduceConversation` must be a pure exhaustive switch. `mergeSlots` may replace null or absent values but must not silently replace a previously confirmed target ID. Pending action confirmation must compare stored `targetVersion` to the current entity version before calling an executor.

- [ ] **Step 3: Write decision-policy tests**

Create tests asserting:

```ts
expect(decide(candidateFor("delete_record"))).toMatchObject({
  kind: "reject", riskLevel: "critical"
});

expect(decide(candidateFor("cancel_lesson", { targetCount: 1 }))).toMatchObject({
  kind: "confirm", riskLevel: "high"
});

expect(decide(candidateFor("cancel_lesson", { targetCount: 2 }))).toMatchObject({
  kind: "clarify", code: "TARGET_AMBIGUOUS"
});
```

Also test low confidence, negative values, suspicious duration, missing fields, and confirmation/clarification exclusivity.

- [ ] **Step 4: Implement interpreter and deterministic decision policy**

The interpreter uses the KB loader and LLM client, validates with `IntentCandidateSchema`, normalizes only approved enum values, and returns `LLM_INVALID_RESPONSE` after one parse-repair attempt. The safety policy owns final risk and next action; LLM-provided risk is advisory.

- [ ] **Step 5: Write configuration tests**

Create `packages/configuration/test/configuration.test.ts`:

```ts
it("preserves the old key when an update omits apiKey", () => {
  const store = new InMemorySecretStore("old-key");
  const service = createConfigurationService({ secretStore: store });
  service.updateLlm({ baseUrl: "https://new.example/v1", model: "new-model" });
  expect(store.read()).toBe("old-key");
});

it("never returns the api key", () => {
  const store = new InMemorySecretStore("secret-api-key");
  const service = createConfigurationService({ secretStore: store });
  const config = service.getLlm();
  expect(config).toEqual(expect.objectContaining({ configured: true, keyLast4: "-key" }));
  expect(config).not.toHaveProperty("apiKey");
});
```

Also test default duration step/range, atomic secret replacement, explicit key clearing, action-library deactivation, and connection test isolation.

- [ ] **Step 6: Implement settings and secret storage**

Default duration accepts integers from 15 through 240 divisible by 15. `FileSecretStore` writes a temporary sibling file and renames it over `data/secrets/llm.json`. `testConnection()` sends a minimal non-business prompt and returns only `{ ok, latencyMs, model, errorCode }`.

- [ ] **Step 7: Run the Batch 2 gate and commit**

```powershell
pnpm.cmd run typecheck
pnpm.cmd run test:unit
pnpm.cmd run test:integration
pnpm.cmd run build
git diff --check
git add packages
git commit -m "feat: add conversation policy and configuration core"
```

---

### Task 4: Batch 3 — Course, Training, and Safe Terminal Intents

**Owner:** Build main agent dispatches one subagent per domain. Each subagent owns a separate directory under `packages/domain/src` and matching tests.

**Interfaces:**
- Consumes: frozen repositories, unit of work, clock, IDs, execution context, and intent contracts.
- Produces: course, training, and safety service methods plus executor factories consumed by the build main agent's registry.

Before dispatch, the build main agent creates `packages/domain/test/support.ts` with `createDomainHarness(testName)`. It opens and migrates a temporary SQLite database and returns `{ course, training, seedStudent, seedLesson, seedExercise, close }`. Subagents may consume but not modify this shared helper.

- [ ] **Step 1: Course Agent writes behavior tests**

`packages/domain/test/course.test.ts` must include:

```ts
it("rejects overlapping lessons for the single coach", () => {
  const harness = createDomainHarness("course-overlap");
  try {
    harness.seedStudent({ id: "stu_1", name: "小王" });
    harness.seedLesson({
      id: "lesson_existing",
      studentId: "stu_1",
      startAt: "2026-07-14T04:30:00.000Z",
      endAt: "2026-07-14T05:30:00.000Z"
    });
    const result = harness.course.scheduleLesson({
      studentId: "stu_1",
      startAt: "2026-07-14T04:00:00.000Z",
      endAt: "2026-07-14T05:00:00.000Z",
      idempotencyKey: "idem-1"
    });
    expect(result).toEqual(expect.objectContaining({
      ok: false, error: { code: "LESSON_CONFLICT" }
    }));
  } finally {
    harness.close();
  }
});

it("returns the same lesson for a repeated idempotency key", () => {
  const harness = createDomainHarness("course-idempotency");
  try {
    harness.seedStudent({ id: "stu_1", name: "小王" });
    const command = {
      studentId: "stu_1",
      startAt: "2026-07-15T04:00:00.000Z",
      endAt: "2026-07-15T05:00:00.000Z",
      idempotencyKey: "idem-2"
    };
    const first = harness.course.scheduleLesson(command);
    const second = harness.course.scheduleLesson(command);
    expect(second).toEqual(first);
  } finally {
    harness.close();
  }
});
```

Tests must also cover query ranges, historical/next lesson, update conflict, cancel confirmation requirement, stale version, and audit diff.

- [ ] **Step 2: Course Agent implements course services**

Produce these exact methods:

```ts
interface CourseService {
  querySchedule(query: ScheduleQuery): ScheduleQueryResult;
  scheduleLesson(command: ScheduleLessonCommand): CommandResult<Lesson>;
  updateLesson(command: UpdateLessonCommand): CommandResult<Lesson>;
  previewCancelLesson(command: CancelLessonCommand): CommandResult<ActionPreview>;
  cancelLesson(command: ConfirmedCancelLessonCommand): CommandResult<Lesson>;
}
```

Every mutation uses `UnitOfWork.transaction`, checks current version, increments version once, and writes one audit row.

- [ ] **Step 3: Training Agent writes behavior tests**

`packages/domain/test/training.test.ts` must cover:

```ts
it("requires every exercise to match an active library entry", () => {
  const harness = createDomainHarness("training-library");
  try {
    harness.seedStudent({ id: "stu_1", name: "小王" });
    const result = harness.training.recordTraining({
      studentId: "stu_1",
      trainingDate: "2026-07-13",
      exercises: [{ name: "不存在动作", weightKg: 10, sets: 3, reps: 10 }],
      idempotencyKey: "train-1"
    });
    expect(result).toEqual(expect.objectContaining({
      ok: false, error: { code: "EXERCISE_NOT_FOUND" }
    }));
  } finally {
    harness.close();
  }
});
```

Also test aliases, inactive actions, negative values, recent-status aggregation, update preview, mandatory confirmation, stale version, and audit diff.

- [ ] **Step 4: Training Agent implements training services**

Produce:

```ts
interface TrainingService {
  recordTraining(command: RecordTrainingCommand): CommandResult<TrainingRecord>;
  queryStudentRecentStatus(query: StudentRecentStatusQuery): StudentRecentStatus;
  previewUpdateTrainingRecord(command: UpdateTrainingRecordCommand): CommandResult<ActionPreview>;
  updateTrainingRecord(command: ConfirmedTrainingUpdateCommand): CommandResult<TrainingRecord>;
}
```

- [ ] **Step 5: Safety Agent writes and implements terminal-intent tests**

`packages/domain/test/safety.test.ts`:

```ts
for (const intent of ["delete_record", "critical_management_action"] as const) {
  it(`rejects ${intent} without an executor write`, () => {
    const safety = createSafetyService();
    expect(safety.resolve(intent)).toEqual({
      kind: "rejected",
      riskLevel: "critical",
      nextAction: "reject"
    });
  });
}

it("returns unknown without business writes", () => {
  const safety = createSafetyService();
  expect(safety.resolve("unknown")).toMatchObject({ kind: "unsupported" });
});
```

- [ ] **Step 6: Build main agent creates the executor registry**

Only the build main agent edits `apps/api/src/executors/registry.ts`. It must register all ten intents and assert completeness at startup:

```ts
const registered = new Set(registry.keys());
for (const intent of approvedIntentNames) {
  if (!registered.has(intent)) throw new Error(`Missing executor: ${intent}`);
}
```

- [ ] **Step 7: Run the Batch 3 gate and commit**

```powershell
pnpm.cmd run typecheck
pnpm.cmd run test:unit
pnpm.cmd run test:integration
pnpm.cmd run build
git diff --check
git add packages/domain apps/api/src/executors
git commit -m "feat: implement all approved intent domains"
```

---

### Task 5: Batch 4 — Assistant and Independent Management Pages

**Owner:** Build main agent dispatches Assistant, Business Pages, and Administration Pages subagents.

**Files:**
- Assistant Agent: `apps/web/src/features/assistant/**`.
- Business Pages Agent: lessons, students, and training feature directories.
- Administration Pages Agent: activity and configuration feature directories.
- Build main agent: router, shared API client, AppShell navigation, and global styles.

**Interfaces:**
- Consumes: API schemas, resource endpoints, conversation endpoint, pending-action endpoint, and configuration endpoints.
- Produces: all approved pages with explicit loading, empty, error, and success states.

- [ ] **Step 1: Assistant Agent writes UI state tests**

```tsx
it("renders a confirmation preview and posts the decision", async () => {
  const confirmPendingAction = vi.fn().mockResolvedValue({
    outcome: { kind: "completed", resource: { type: "lesson", id: "lesson-1" } }
  });
  const api = {
    loadConversation: vi.fn().mockResolvedValue({
      messages: [],
      pendingAction: {
        id: "action-1",
        title: "取消课程前请确认",
        summary: "小王 · 2026-07-14 19:00"
      }
    }),
    sendMessage: vi.fn(),
    confirmPendingAction
  } satisfies AssistantPageApi;
  const user = userEvent.setup();

  render(<AssistantPage api={api} />);
  expect(await screen.findByText("取消课程前请确认")).toBeInTheDocument();
  expect(screen.getByText("小王 · 2026-07-14 19:00")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "确认取消" }));
  expect(confirmPendingAction).toHaveBeenCalledWith("action-1", true);
});
```

The test imports `render`/`screen`, `userEvent`, and `vi` directly and imports the exported `AssistantPageApi` type from the page. Also test clarification, ambiguous-target choices, rejected outcome, failed outcome, expired action, restored conversation, and deep link after success.

- [ ] **Step 2: Assistant Agent implements the conversation page**

The page must disable duplicate submission while a message is in flight, keep the input after retryable failure, render buttons from structured outcomes rather than message text, and navigate to returned resource links after successful writes.

- [ ] **Step 3: Business Pages Agent writes resource-page tests**

```tsx
it("shows a cancelled lesson from the resource api", async () => {
  const api = {
    listLessons: vi.fn().mockResolvedValue([{
      id: "lesson-1",
      studentName: "小王",
      startAt: "2026-07-14T09:00:00.000Z",
      endAt: "2026-07-14T10:00:00.000Z",
      displayTime: "19:00–20:00",
      status: "cancelled"
    }])
  } satisfies LessonsPageApi;

  render(<LessonsPage api={api} />);
  expect(await screen.findByText("已取消")).toBeInTheDocument();
  expect(screen.getByText("19:00–20:00")).toBeInTheDocument();
});
```

Each resource page exports its minimal API prop interface so tests do not construct a global fake client. Test day/week/list schedule views, schedule filters, student search/detail, recent training, training filters/detail, empty state, API failure, and “在 AI 助手中操作” links.

- [ ] **Step 4: Business Pages Agent implements read-only pages**

No resource page may issue POST, PATCH, PUT, or DELETE. Operation links navigate to `/assistant` with a structured context query containing only resource type and ID.

- [ ] **Step 5: Administration Pages Agent writes activity and configuration tests**

```tsx
it("never renders the full api key", async () => {
  const api = {
    getConfiguration: vi.fn().mockResolvedValue({
      defaultLessonDurationMinutes: 60,
      llm: { configured: true, baseUrl: "https://llm.example/v1", model: "model-a", keyLast4: "1234" },
      exercises: []
    }),
    updateConfiguration: vi.fn(),
    testLlmConnection: vi.fn()
  } satisfies ConfigurationPageApi;

  render(<ConfigurationPage api={api} />);
  expect(await screen.findByText(/1234/)).toBeInTheDocument();
  expect(screen.queryByDisplayValue("secret-api-key-1234")).not.toBeInTheDocument();
});
```

Also test duration validation, adding/editing/deactivating an exercise, preserving a blank key, explicit key clearing, connection test, activity outcome filters, and audit diff expansion.

- [ ] **Step 6: Build main agent integrates navigation and API client**

`apiClient` must parse every response through the matching TypeBox schema and throw a typed `ApiError`. `AppShell` must render exactly the six approved navigation entries.

- [ ] **Step 7: Run the Batch 4 gate and commit**

```powershell
pnpm.cmd run typecheck
pnpm.cmd run test:unit
pnpm.cmd run build
git diff --check
git add apps/web
git commit -m "feat: add assistant and management experience"
```

---

### Task 6: Batch 5 — API Wiring, End-to-End Build Closure, and Local Runbook

**Owner:** Build main agent. Subagents may inspect their modules but must not write concurrently.

**Files:**
- Modify: `apps/api/src/container.ts`, all route files, `apps/api/src/app.ts`, `apps/api/src/server.ts`.
- Modify: `apps/web/src/api/client.ts` only if a frozen contract mismatch is discovered.
- Create/replace: `README.md`.
- Create: `playwright.config.ts` as Test Task provisioning only.

**Interfaces:**
- Consumes: every previous batch output.
- Produces: runnable local application, complete route registration, real SQLite persistence, real LLM configuration path, and documented commands.

- [ ] **Step 1: Write failing API integration tests**

Add tests to `apps/api/test/app.test.ts` for one representative flow per terminal behavior:

```ts
it("persists a scheduled lesson and returns a resource link", async () => {
  const harness = buildTestApp({
    llmResponses: [candidate({
      intent: "schedule_lesson",
      slots: {
        student_name: "小王",
        start_at: "2026-07-14T05:00:00.000Z",
        duration_minutes: 60
      },
      missing_fields: [],
      needs_clarification: false,
      needs_confirmation: false,
      next_action: "execute"
    })]
  });
  try {
    const created = await harness.app.inject({
      method: "POST",
      url: "/api/conversations",
      payload: {}
    });
    const conversationId = (created.json() as { id: string }).id;
    const response = await harness.app.inject({
      method: "POST",
      url: `/api/conversations/${conversationId}/messages`,
      payload: { text: "明天下午三点给小王排课", idempotencyKey: "msg-1" }
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      outcome: { kind: "completed", resource: { type: "lesson" } }
    });

    const lessons = await harness.app.inject({ method: "GET", url: "/api/lessons" });
    expect((lessons.json() as { items: unknown[] }).items).toHaveLength(1);
  } finally {
    await harness.close();
  }
});
```

Create `apps/api/test/test-app.ts` with `buildTestApp({ llmResponses })`. It creates a migrated temporary database, seeds only `stu_1`/`小王`, queues the supplied candidates in `FakeLlmClient`, builds the dependency container, and returns `{ app, dataPath, close }`; `close()` closes Fastify and SQLite. Keep the `candidate()` schema-valid factory in this test helper. Add flows for clarification continuation, cancel confirmation, critical rejection, unknown, configuration read/update, and page resource queries.

- [ ] **Step 2: Implement dependency container and routes**

The dependency order is fixed:

```text
database → repositories/unit of work
configuration → secret store and llm metadata
llm client → intent interpreter
domain services → executor registry
conversation orchestrator → Fastify routes
```

`buildApp` accepts injected dependencies for tests. `server.ts` is the only file that opens the production database path and listens on a port.

- [ ] **Step 3: Add local startup and production build behavior**

`README.md` must use copyable Windows commands:

```powershell
pnpm.cmd install
pnpm.cmd run dev
pnpm.cmd run verify:build
```

Document the default local URLs, first-run migration, configuration page, data path, secrets path, backup procedure, and clean shutdown. Do not include a real API key.

- [ ] **Step 4: Provision but do not execute the independent browser suite**

Create `playwright.config.ts` with Chromium as the only initial project, `tests/e2e` as `testDir`, and a `webServer` command that starts the built app against a temporary test data directory. Build Task verifies configuration parses but does not claim E2E pass.

- [ ] **Step 5: Run the full Build gate**

Run:

```powershell
pnpm.cmd run verify:build
git diff --check
git status --short
```

Expected: typecheck, unit tests, integration tests, and production builds pass. No real LLM or browser acceptance claim is made.

- [ ] **Step 6: Commit Batch 5**

```powershell
git add apps packages README.md package.json pnpm-lock.yaml playwright.config.ts scripts
git commit -m "feat: complete local Intent MVP build"
```

---

### Task 7: Batch 6 — Build Handoff and Ownership Transfer

**Owner:** Build main agent only.

**Files:**
- Create: `scripts/write-build-handoff.mjs`.
- Generate: `docs/handoffs/CURRENT_PHASE.md`.
- Create: `docs/handoffs/BUILD_HANDOFF.md`.
- Modify only if implementation truth differs: README commands and non-contract operational documentation.

**Interfaces:**
- Consumes: completed Build checkpoint and independent testing documents.
- Produces: an auditable `READY_FOR_TEST` handoff tied to a real commit.

- [ ] **Step 1: Capture final Build evidence**

Run separately:

```powershell
pnpm.cmd run verify:build
git status --short --branch
git log -7 --oneline
```

Expected: verification passes and the checkout is clean before handoff documents are added.

- [ ] **Step 2: Write `BUILD_HANDOFF.md`**

Include exact commands and observed results for installation, development startup, migration, typecheck, module tests, integration tests, and production build. Include the intent-to-executor-to-page map, data paths, configuration behavior, known limitations, and a statement that real LLM and browser acceptance remain unexecuted.

- [ ] **Step 3: Generate `CURRENT_PHASE.md` with the real implementation commit**

Create `scripts/write-build-handoff.mjs` so the commit ID is always generated from Git at execution time:

```js
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const buildCommit = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8"
}).trim();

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
```

Run:

```powershell
node scripts/write-build-handoff.mjs
```

Test Task verifies that `expected_build_commit` is the parent implementation checkpoint referenced by the handoff, while its current HEAD is the later documentation handoff commit.

- [ ] **Step 4: Commit the handoff checkpoint**

```powershell
git add docs/handoffs README.md scripts/write-build-handoff.mjs
git commit -m "docs: hand Intent MVP build to independent testing"
git status --short --branch
```

Expected: clean branch and a final Build handoff commit.

## Requirement-to-Task Coverage

| Approved requirement | Owning task |
| --- | --- |
| Clean rebuild branch, workspace, frozen contracts, TDD boundary | Task 1 |
| SQLite persistence, OpenAI-compatible transport, application shells | Task 2 |
| Multi-turn clarification/confirmation, deterministic safety, one configuration set | Task 3 |
| All ten intents reach execute, confirm, reject, or unsupported terminal behavior | Task 4 |
| Six visible destinations: assistant, lessons, students, training, activity, configuration | Task 5 |
| HTTP wiring, local startup, persistence integration, production build | Task 6 |
| Build evidence and transfer to the independent Test Task | Task 7 |

## Plan Self-Review Checklist

Before Build Task starts implementation, its main agent must verify:

- Every design requirement maps to one task above.
- All ten intents appear in the contracts and executor registry.
- Clarification, confirmation, rejection, expiration, stale action, and idempotency each have a named test.
- The Test Task can add independent tests without changing root dependencies.
- No subagent task owns root configuration, contracts, registries, or Git commits.
- Every command uses Windows-compatible executable names.
- No task requests login, remote deployment, multi-provider configuration, resource-page writes, or destructive record deletion.
