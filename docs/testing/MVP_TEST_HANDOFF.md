# Intent MVP Test/Fix Task 交接说明

## 0. Real-LLM two-stage measurement and external blockers

- `playwright.config.ts` is a Test Task runtime asset. Fix may run browser tests but must not modify this file or any test asset.
- The real-LLM runner labels each request as `routing`, `intent`, `repair` or `unknown`; only an explicit `repair` prompt contributes to repair rate. Required routing and intent calls never count as a repair.
- `LLM_BILLING_REQUIRED`, provider entitlement errors, unavailable provider egress and equivalent pre-model failures are Test execution blockers, not production defects. Keep Test ownership, preserve thresholds and rerun unchanged after the external prerequisite is restored.

本文件规定三个独立 Codex Task 如何串行接管同一个 `D:\IntentMVP` checkout。实际阶段、分支和 commit 以 `docs/handoffs/CURRENT_PHASE.md` 为准。

## 1. 通用接管检查

每次 Task 接管前必须运行：

```powershell
git status --short --branch
git rev-parse HEAD
git rev-parse HEAD^
git log -3 --oneline
```

然后读取：

```text
AGENTS.md
docs/superpowers/specs/2026-07-13-intent-mvp-rebuild-design.md
docs/superpowers/plans/2026-07-13-intent-mvp-rebuild-implementation.md
docs/testing/MVP_TEST_STRATEGY.md
docs/testing/MVP_ACCEPTANCE_MATRIX.md
docs/testing/MVP_REAL_LLM_EVAL.md
docs/handoffs/CURRENT_PHASE.md
```

分支、HEAD、phase 或工作区清洁度与 handoff 不一致时，停止修改并报告差异。首次 Test Task 接管时，手工核对 `CURRENT_PHASE.md` 的 `expected_build_commit` 必须等于 `git rev-parse HEAD^`；当前 `HEAD` 必须是只包含 handoff 文档的后续提交。

## 2. Test Task 首次接管

允许开始的 phase：`READY_FOR_TEST`。

Test 主 agent 的执行顺序：

1. 验证 Build handoff 和实现 commit。
2. 运行 `pnpm.cmd install --frozen-lockfile`。
3. 运行 `pnpm.cmd run verify:build`。
4. 创建 `tests/api/**` 独立 API 黑盒测试。
5. 创建 `tests/e2e/**` Playwright 浏览器测试，并可修改根 `playwright.config.ts` 作为 Test Task 专用测试运行时资产。
6. 创建 `tests/real-llm/**` 评测运行器与扩展语料。
7. 按测试策略顺序执行。
8. 将所有失败整理到 `docs/handoffs/TEST_REPORT.md`。

Test Task 不直接修复 `apps/**` 或 `packages/**`。

若全部通过，Test Task 写最终报告并将 phase 设置为 `VERIFIED`。若存在 P0、P1 或 P2，提交测试和报告，将 phase 设置为 `READY_FOR_FIX`。

建议测试提交信息：

```powershell
git add tests playwright.config.ts docs/testing docs/handoffs
git commit -m "test: add independent Intent MVP acceptance suite"
```

`docs/testing/**` 可以增加覆盖说明或补充 case，但不得删除既有 case、降低阈值或改变已批准的 MVP 语义；需要改变时先停止并取得用户批准。

## 3. `TEST_REPORT.md` 必须包含

- 测试 commit ID。
- Build handoff commit ID。
- 执行环境和临时数据目录标识。
- 各测试层的命令与实际结果。
- 通过、失败、跳过 case 数。
- 按 P0 至 P3 分组的缺陷。
- 每个缺陷对应的 acceptance case ID。
- 去敏后的复现证据。
- Fix Task 允许修改的实现范围。
- Test Task 明确禁止修改的契约和验收测试。

不能只写“测试失败”或粘贴整段控制台输出。

## 4. Fix Task 接管

允许开始的 phase：`READY_FOR_FIX`。

Fix 主 agent 必须：

1. 验证 Test commit 和报告。
2. 逐个复现报告中的缺陷。
3. 将同一根因的多个 case 合并处理。
4. 只修改有证据支持的实现路径。
5. 保持 `packages/contracts/**` 和 `docs/intent-kb/**` 不变。
6. 可以运行所有既有测试，但不创建或修改 `tests/**`、`playwright.config.ts` 或 `docs/testing/**`；对测试有异议时写入 Fix handoff。
7. 每修复一个根因，运行对应失败用例和相关模块回归。
8. 最后运行 `pnpm.cmd run verify:build`。
9. 写入 `docs/handoffs/FIX_HANDOFF.md`。
10. 将 phase 设置为 `READY_FOR_RETEST`。

建议修复提交按根因拆分，例如：

```powershell
git add apps packages
git commit -m "fix: preserve pending action across refresh"
```

Fix Task 不宣布最终通过。

## 5. `FIX_HANDOFF.md` 必须包含

- Fix Task 起始和结束 commit ID。
- 每个已处理缺陷 ID。
- 根因说明。
- 修改文件。
- 修复后的目标测试命令与结果。
- 相关模块回归结果。
- 未修复问题及原因。
- 对测试正确性的异议和契约证据。
- Test Task 复测时必须重新运行的 case ID。

## 6. Test Task 复测

允许恢复的 phase：`READY_FOR_RETEST`。

原 Test Task 恢复后必须重新读取仓库和 Fix handoff，不能依赖暂停前的文件记忆。

执行顺序：

1. 验证 Fix commit。
2. 运行 Fix handoff 指定的全部失败 case。
3. 运行全部 P0 和 P1 case。
4. 运行完整 API 和浏览器回归。
5. 重新执行真实 LLM 评测；只有纯 UI 且与 LLM 无关的 P3 修复可以在报告中说明后免跑真实评测。
6. 运行 `pnpm.cmd run verify:build`。
7. 写 `docs/handoffs/FINAL_TEST_REPORT.md`。

仍有 P0、P1 或 P2 时，phase 再次回到 `READY_FOR_FIX`。全部通过时更新为 `VERIFIED`。

## 7. 最终报告

最终报告必须列出：

- 验收 commit ID。
- Build、Test 和 Fix checkpoint 链。
- 全部测试命令与汇总。
- 验收矩阵通过情况。
- 真实 LLM 指标及阈值对照。
- 仍开放的 P3。
- 数据与 secret 泄漏检查结果。
- 明确的 `VERIFIED` 或 `FAILED` 结论。

Test 主 agent 是唯一可以写出 `VERIFIED` 结论的角色。
