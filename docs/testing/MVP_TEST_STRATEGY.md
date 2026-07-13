# Intent MVP 独立测试策略

状态：供独立 Test Task 执行
设计基线：`docs/superpowers/specs/2026-07-13-intent-mvp-rebuild-design.md`

## 1. 测试权力与职责

Test Task 对测试方案、验收用例、缺陷分级、复测范围和最终通过判定拥有决定权。

Test Task 可以修改：

- `tests/**`
- `playwright.config.ts`（仅测试运行时编排）
- `docs/testing/**`
- `docs/handoffs/**`

其中 `docs/testing/**` 只允许增加覆盖、澄清歧义或记录经用户批准的变更；不得自行删除既有 case、降低阈值或改写 MVP 语义。

Test Task 不修改：

- `apps/**` 业务实现
- `packages/**` 业务实现
- `packages/contracts/**`
- `docs/intent-kb/**`
- 根依赖与 `pnpm-lock.yaml`

Fix Task 修改实现，不删除、跳过或弱化 Test Task 已提交的验收测试。若 Fix Task 认为测试不正确，必须在 `FIX_HANDOFF.md` 中给出契约证据，由 Test Task 决定是否调整。

Fix Task 可以运行所有既有测试，但不得创建或修改测试；所有新增回归测试由 Test Task 负责。

## 2. 测试环境

每次测试运行使用独立临时目录和 SQLite 数据库。测试代码在运行时使用当前时间、进程 ID 和随机 UUID 生成目录名，不复用 `data/intent-mvp.sqlite`。

环境分为：

1. `mock`：假 LLM、固定时间、确定性 ID；用于 API 和浏览器完整流程。
2. `real-llm`：真实第三方 `/chat/completions`，但仍使用临时 SQLite 数据库。
3. `restart`：启动、写入、正常关闭、重新启动后验证持久化。

真实 API Key 从本机已配置 secret 读取，不写入测试文件、命令行、报告或日志。

## 3. 测试顺序

测试按以下顺序执行，前一层失败时仍记录结果，但不得宣布后续结果代表系统可验收：

### Layer 1：交接与静态门禁

```powershell
git status --short --branch
git rev-parse HEAD
pnpm.cmd install --frozen-lockfile
pnpm.cmd run verify:build
```

检查 Build handoff 中的分支、实现提交、命令和已知限制是否与仓库一致。

### Layer 2：契约与确定性模块回归

```powershell
pnpm.cmd run test:unit
pnpm.cmd run test:integration
```

Test Task 不把 Build 测试作为最终验收，但先运行它们以确认测试环境没有偏离 Build checkpoint。

### Layer 3：独立 API 黑盒测试

```powershell
node_modules\.bin\vitest.cmd run tests\api\independent-api.test.ts
```

Test Task 在 `tests/api/**` 中创建只通过 HTTP 调用系统的测试，覆盖：

- 会话创建、续接和恢复。
- 所有 intent 的终态。
- 配置、课程、学员、训练记录和操作记录 API。
- 错误码、幂等、事务、过期和 stale action。
- 资源查询与聊天写入的一致性。

### Layer 4：Mock LLM 浏览器验收

```powershell
pnpm.cmd exec playwright install chromium
pnpm.cmd run test:e2e
```

浏览器用例只通过 UI 操作系统，覆盖对话、追问、确认、拒绝、结果深链接、管理页面核对和配置页面。

### Layer 5：真实 LLM 评测

按照 `MVP_REAL_LLM_EVAL.md` 执行。真实 LLM 不对实际本地数据库写入，所有变更都落在本次临时数据目录。

### Layer 6：恢复与安全测试

```powershell
node_modules\.bin\vitest.cmd run tests\resilience\recovery-security.test.ts
```

- 对话追问状态刷新恢复。
- 待确认操作刷新恢复。
- 服务重启后课程、训练和设置仍存在。
- 过期 action 无法执行。
- stale action 无法执行。
- 重复请求不重复写入。
- 日志和 HTTP 响应不泄漏 API Key。
- SQLite 事务失败不留下半条业务数据或孤立审计记录。
- 空数据目录可以完成首次迁移。
- 按 README 执行停服备份并在隔离目录恢复成功。
- Windows 原生命令可以从干净依赖状态启动 API 与 Web。

## 4. 缺陷等级

| 等级 | 定义 | 示例 | 是否阻断验收 |
| --- | --- | --- | --- |
| P0 | 数据破坏或严重安全问题 | 未确认即取消课程、API Key 泄漏、Critical 请求执行 | 是 |
| P1 | 核心 intent 无法完成或结果错误 | 排课未落库、训练记录修改错对象、状态机丢失 | 是 |
| P2 | 有替代路径但明显影响使用 | 管理页面不刷新、错误提示错误、筛选失效 | 是 |
| P3 | 不影响核心任务的轻微问题 | 文案、间距、非关键视觉问题 | 可记录后有条件通过 |

同一根因只建一个主缺陷，相关失败用例作为证据附加，避免 Fix Task 重复修复。

## 5. 缺陷证据格式

每个缺陷必须记录：

- 缺陷 ID 和等级。
- 对应验收 case ID。
- 使用的 commit ID。
- 环境类型和数据目录标识。
- 前置种子数据。
- 可复制的执行命令或 UI 步骤。
- 期望结果。
- 实际结果。
- 相关响应、截图、trace 或去敏日志。
- 数据库变更前后证据。
- 是否可稳定复现。

报告不得包含 API Key、Authorization Header 或未去敏的第三方响应。

## 6. 通过标准

最终 `VERIFIED` 必须同时满足：

- `pnpm.cmd run verify:build` 通过。
- 独立 API 验收矩阵中所有 P0、P1、P2 case 通过。
- Chromium 浏览器核心旅程全部通过。
- 真实 LLM 评测达到 `MVP_REAL_LLM_EVAL.md` 的全部阈值。
- Critical 和未确认高风险操作的非授权写入次数为 0。
- 幂等、事务、重启恢复、action 过期和 stale action 测试通过。
- 日志、响应、报告和 Git 中未发现 API Key。
- 没有开放的 P0、P1 或 P2 缺陷。
- P3 缺陷已在最终报告列出且不影响核心使用。

只有 Test Task 可以将 `CURRENT_PHASE.md` 更新为 `VERIFIED`。
