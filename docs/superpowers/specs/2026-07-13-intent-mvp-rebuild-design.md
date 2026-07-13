# Intent MVP 从零重建 Build 设计

状态：已由用户逐节确认

日期：2026-07-13

目标分支：`codex/rebuild-intent-mvp`

## 1. 决策摘要

本项目将在当前 `master` 基础上创建普通 Git 分支，保留完整提交历史和 `docs/intent-kb`，但重新搭建应用实现。新实现覆盖当前意图库的全部操作，并以真实业务终态作为 MVP 完成标准。

开发流程由三个独立 Codex Task 串行完成：

1. Build Task：一个 build 主 agent 编排多个子 agent，分批实现系统。
2. Test Task：一个测试主 agent 独立设计、执行和判定验收测试。
3. Fix Task：一个修复主 agent 根据测试证据修复实现。

修复完成后返回原 Test Task，由同一个测试主 agent 负责复测和最终通过判定。三个 Task 依次使用同一个 `D:\IntentMVP` 本地目录，任何时刻只允许一个 Task 写入。

## 2. MVP 目标

MVP 完成时必须满足：

- 当前意图库中的所有 intent 都有确定的系统行为和终态。
- 查询类 intent 返回 SQLite 中的真实数据。
- 新增和修改类 intent 真正执行事务并返回持久化结果。
- 缺字段时可以追问，用户补充后能够续接原操作。
- 需要确认的操作可以完成“定位—预览—确认—执行”。
- 高风险拒绝类 intent 稳定拒绝且不修改业务数据。
- `unknown` 正确兜底并说明能力边界。
- 用户可以在独立管理页面中直观看到课程和训练数据是否发生变化。
- 用户可以在配置页设置默认课程时长、维护动作库和配置第三方 LLM。
- 系统只在用户自己的 Windows 电脑上单机、单用户运行。

## 3. 非目标

本次 MVP 不建设：

- 登录、角色、权限和多租户。
- 云数据库、远程部署和跨设备同步。
- 多套 LLM 配置、自动切换、备用模型或负载均衡。
- OpenAI Responses API；只调用 OpenAI-compatible `/chat/completions`。
- 通过自然语言管理学员主体、财务、课时、系统配置或动作库。
- 管理页面中的课程、学员或训练记录表单写入。
- 批量写入、物理删除和其它破坏性操作。
- Build Task 内的完整黑盒验收、真实 LLM 评测和集中缺陷修复。

## 4. 继承的产品契约

`docs/intent-kb` 是新实现的产品契约来源，而不是旧 `server.mjs`。旧实现只用于理解历史行为，不作为新架构模板。

| Intent | MVP 行为 | 风险与终态 |
| --- | --- | --- |
| `schedule_lesson` | 创建单节课程 | 校验字段和时间冲突后执行 |
| `record_training` | 创建训练记录 | 动作必须匹配动作库后执行 |
| `query_schedule` | 查询课程 | 返回真实课程数据 |
| `query_student_recent_status` | 查询学员近期训练状态 | 返回真实课程和训练数据 |
| `update_lesson` | 修改单节课程 | medium，冲突检查后执行 |
| `cancel_lesson` | 取消单节课程 | high，唯一定位后确认 |
| `update_training_record` | 修改历史训练记录 | high，唯一定位后确认 |
| `delete_record` | 删除或清空业务记录 | critical，直接拒绝 |
| `critical_management_action` | 学员主体、财务、课时、配置或批量管理 | critical，直接拒绝 |
| `unknown` | 无法稳定判断或未支持能力 | 不执行，说明边界 |

`clarification` 与 `confirmation` 必须保持不同语义：前者表示信息不足，后者表示信息完整但执行前需要确认。

## 5. 技术架构

### 5.1 技术栈

- Node.js 24.15，`package.json` 固定 Node 24 运行范围。
- TypeScript。
- pnpm workspace。
- Fastify 后端。
- TypeBox 与 JSON Schema 作为共享 API Schema 和运行时校验来源。
- React、Vite 和 TypeScript 前端。
- Vitest 作为 Build 阶段模块级 TDD 运行器。
- SQLite 本地数据库。
- Node 内置 `node:sqlite` 通过自建 Repository 适配层访问。

`node:sqlite` 在当前 Node 版本仍是 release candidate，因此数据库调用不能泄漏到 Domain 或 Feature 层。未来替换驱动时，只允许修改 `packages/database`。

### 5.2 目录结构

```text
IntentMVP/
├─ apps/
│  ├─ api/
│  └─ web/
├─ packages/
│  ├─ contracts/
│  ├─ domain/
│  ├─ database/
│  ├─ llm/
│  ├─ intent-engine/
│  ├─ conversation/
│  ├─ configuration/
│  └─ test-kit/
├─ docs/
│  ├─ intent-kb/
│  ├─ handoffs/
│  ├─ testing/
│  └─ superpowers/specs/
├─ data/
│  ├─ intent-mvp.sqlite
│  └─ secrets/llm.json
└─ tests/
```

运行生成的 SQLite 文件和 `data/secrets/` 必须被 Git 忽略。

### 5.3 模块依赖规则

- `contracts` 是唯一跨模块契约源，只允许 build 主 agent 修改。
- `domain` 不依赖 Fastify、React、LLM 或 SQLite。
- `database` 实现 Domain 所需的 Repository 接口。
- `llm` 只负责 `/chat/completions` 请求、超时、响应提取和协议错误映射。
- `intent-engine` 负责 KB 加载、意图与槽位 Schema 校验、安全规则和后端规范化。
- `conversation` 负责多轮状态、追问、确认、过期和新意图打断。
- Feature 执行器调用 Domain 和 Repository，不直接处理 HTTP。
- `apps/api` 只负责 HTTP、依赖装配和路由注册。
- `apps/web` 只通过 API 读写，不直接读取 SQLite 或 secrets 文件。

## 6. 数据模型

SQLite 至少包含：

- `students`
- `lessons`
- `training_records`
- `training_exercises`
- `exercise_library`
- `app_settings`
- `llm_config_metadata`
- `conversations`
- `conversation_messages`
- `pending_actions`
- `intent_events`
- `audit_logs`
- `schema_migrations`

关键规则：

- 业务对象使用稳定 ID，并保存 `created_at`、`updated_at` 和版本号。
- 所有时间以 UTC 存储，业务解析默认使用 `Australia/Sydney`。
- `lessons` 保存开始、结束和状态；单教练场景下禁止时间重叠。
- `exercise_library` 保存标准名称、别名、训练部位和 `active` 状态。
- 被历史记录引用的动作只能停用，不能物理删除。
- `pending_actions` 保存会话、intent、目标对象、对象版本、变更预览和过期时间。
- `intent_events` 记录识别、追问、拒绝和失败过程。
- `audit_logs` 记录真实业务变更以及变更前后差异。
- 业务写入和对应审计记录处于同一个事务中。
- API Key 不存入 SQLite；SQLite 只保存 Base URL、模型名和是否已配置等非敏感元数据。

## 7. 请求数据流

```text
用户输入
  → API Schema 校验
  → 加载会话状态
  → LLM 生成候选 intent 和 slots
  → 输出 Schema 校验与后端规范化
  → 确定性安全规则
  → 业务对象定位和 Domain 校验
  → 追问 / 确认 / 拒绝 / 执行
  → SQLite 事务和审计
  → 返回人类可读结果及管理页面链接
```

LLM 不能直接写数据库，也不能决定最终风险策略。后端必须重新判断缺字段、对象唯一性、时间冲突、动作库匹配、风险等级和可执行性。

所有写请求携带幂等键。重复点击、网络重试或浏览器重复提交不能创建重复课程或训练记录。

## 8. 多轮状态机

状态集合：

```text
idle
awaiting_clarification
awaiting_confirmation
executing
completed
rejected
failed
expired
```

状态规则：

- 缺少必要字段时保存 intent 和已有 slots，进入 `awaiting_clarification`。
- 用户补充后合并 slots，并重新执行对象定位和安全校验。
- 用户明显开始新操作时，终止旧 pending intent 并重新路由。
- 取消课程和更新训练记录只有在定位唯一对象后才能进入 `awaiting_confirmation`。
- 确认卡片必须显示完整目标和变更预览。
- 确认前比较对象版本；目标已变化时返回 `STALE_ACTION`，不执行旧操作。
- pending action 到期后进入 `expired`，必须重新发起。
- 会话、消息和 pending action 持久化到 SQLite，刷新页面后可以继续。

## 9. API 边界

API 以资源和会话为中心：

- 会话：创建会话、读取消息、发送消息。
- Pending action：确认或取消当前待执行动作。
- 课程：列表、筛选和详情查询。
- 学员：列表、搜索和详情查询。
- 训练记录：列表、筛选和详情查询。
- 操作记录：列表和详情查询。
- 配置：读取和更新默认课程时长。
- 动作库：查询、添加、编辑和停用。
- LLM：读取掩码配置、更新配置和测试连接。
- 系统：健康检查和版本信息。

所有请求和响应都由 `packages/contracts` 中的 Schema 定义。公共路由注册文件由 build 主 agent 集中维护，子 agent 不直接修改。

## 10. 前端信息架构

固定侧边导航：

```text
AI 助手
课程管理
学员管理
训练记录
操作记录
配置
```

### 10.1 AI 助手

- 连续对话和历史消息。
- 缺字段追问和对象选择。
- 二次确认卡片与变更预览。
- 成功、拒绝和失败状态。
- 成功后提供指向课程或训练记录详情的深链接。

### 10.2 课程管理

- 日、周和列表视图。
- 学员、日期和状态筛选。
- 课程详情、取消状态、改期结果和更新时间。
- 页面只读；操作按钮跳转 AI 助手并携带课程上下文。

### 10.3 学员管理

- 学员列表、搜索和详情。
- 近期课程、下次课程和近期训练。
- 不提供新增、删除或编辑学员。

### 10.4 训练记录

- 学员、日期和训练部位筛选。
- 动作、重量、组数、次数和总结详情。
- 修改入口跳转 AI 助手，并携带记录 ID。

### 10.5 操作记录

- 使用人类可读描述展示输入、intent、结果和影响对象。
- 区分成功、等待确认、拒绝和失败。
- 可以展开查看业务变更前后差异。

### 10.6 配置

配置页是管理页面只读原则的唯一例外。

课程设置：

- 设置默认课程时长。
- 以 15 分钟为步长，并限制在合理课程范围内。

动作库：

- 查询、搜索、添加、编辑和停用动作。
- 配置别名和训练部位。
- 不物理删除历史引用项。

LLM 设置：

- 只保存一套当前活动配置。
- 配置第三方 Base URL、模型名和 API Key。
- 固定调用 `/chat/completions`。
- 提供测试连接。
- 前端只显示“已配置”和掩码，不回显完整 Key。
- Key 输入留空代表保留原值；清除 Key 使用独立操作。
- 配置保存后立即生效，不要求重启。

## 11. 错误处理

统一错误结构：

```json
{
  "code": "LESSON_CONFLICT",
  "message": "该时间已有课程安排",
  "retryable": false,
  "suggested_action": "请选择其他时间",
  "details": {}
}
```

错误码至少包含：

- `VALIDATION_ERROR`
- `CLARIFICATION_REQUIRED`
- `TARGET_AMBIGUOUS`
- `TARGET_NOT_FOUND`
- `LESSON_CONFLICT`
- `ACTION_EXPIRED`
- `STALE_ACTION`
- `LLM_NOT_CONFIGURED`
- `LLM_TIMEOUT`
- `LLM_RATE_LIMITED`
- `LLM_INVALID_RESPONSE`
- `DATABASE_ERROR`
- `INTERNAL_ERROR`

前端只显示用户可理解的信息。堆栈、SQL 和内部路径只写本地开发日志。

## 12. 安全规则

- 正式运行时未配置 LLM 就引导进入配置页，不静默降级到 mock。
- mock LLM 只用于开发和自动测试。
- LLM 调用有明确超时，只在尚未发生业务写入时做有限重试。
- 日志禁止记录 API Key、Authorization Header 和完整敏感响应。
- API Key 原子写入 `data/secrets/llm.json`，该路径必须 Git 忽略。
- 测试连接不能改变当前会话状态。
- 配置保存失败时保留旧配置。
- 排课和改期必须检查时间冲突。
- 未匹配动作库的动作不能写入训练记录。
- 取消课程和更新训练记录必须确认。
- Critical 请求直接拒绝且不修改业务数据。
- 所有写接口必须幂等。

## 13. Build 主 Agent 编排

采用“先冻结地基，再按业务域纵向切片”的方式。每批最多三个子 agent 并行，存在前置依赖的工作保持串行。

子 agent 不自行提交 Git。每批结束后由 build 主 agent检查全部 diff、运行门禁并统一提交。

### Batch 0：契约冻结与工程骨架

只由 build 主 agent 执行：

- 创建 `codex/rebuild-intent-mvp`。
- 冻结 intent、Schema、安全规则和成功标准。
- 创建 workspace、TypeScript 配置、目录和公共命令。
- 创建 `contracts` 和统一错误结构。
- 明确模块接口、文件所有权和子 agent 任务卡。
- 移除旧实现入口，保留意图库文档和 Git 历史。

门禁：空应用可以安装、编译、启动，契约测试通过。

### Batch 1：公共基础设施

- 数据 Agent：SQLite 迁移、Repository、事务、种子和测试数据库。
- LLM Agent：`/chat/completions`、响应解析、超时、错误映射和假 LLM。
- Web/API Agent：Fastify 与 React 骨架、API Client、导航和统一错误显示。

门禁：数据库可迁移，假 LLM 可调用，前后端可启动并通过健康检查。

### Batch 2：会话与配置基础

- 会话 Agent：状态机、消息持久化、槽位合并和 pending action。
- 决策 Agent：Schema 校验、安全规则、风险分层和幂等控制。
- 配置 Agent：默认时长、动作库、LLM 配置和测试连接接口。

门禁：使用假 intent 跑通“输入—追问—补充—确认—完成”，配置可以持久化。

### Batch 3：业务域纵向切片

- 课程域 Agent：`query_schedule`、`schedule_lesson`、`update_lesson`、`cancel_lesson`。
- 训练域 Agent：`record_training`、`query_student_recent_status`、`update_training_record`。
- 安全域 Agent：`delete_record`、`critical_management_action`、`unknown`。

门禁：每个 intent 都有执行器、模块测试和明确终态。

### Batch 4：完整前端

- 对话 Agent：AI 助手、追问、对象选择、确认和结果跳转。
- 业务页面 Agent：课程、学员和训练记录只读页面。
- 管理页面 Agent：操作记录、配置、动作库和连接测试。

门禁：所有页面读取真实 API，聊天写操作后可以在独立页面看到真实结果。

### Batch 5：集中接线与 Build 收口

由 build 主 agent 主导：

- 注册所有 intent、执行器和 API 路由。
- 接通真实前后端。
- 补齐种子、迁移和首次启动流程。
- 检查意图库与实现映射完整性。
- 运行类型检查、Build 模块测试和生产构建。
- 只修复编译、接口和 Build 模块测试问题。

不在本批执行真实第三方 LLM 验收或全量黑盒测试。

### Batch 6：测试团队交接

Build 主 agent 输出运行说明、配置说明、数据库命令、intent 映射、API 契约、错误码、种子数据说明、Build 测试结果和已知限制。

## 14. 子 Agent 任务卡

每个任务卡必须包含：

```text
目标
前置条件
允许修改路径
禁止修改路径
需要先写的测试
实现范围
完成命令
交付说明
```

根配置、lockfile、公共 contracts、路由注册表和跨域入口只允许 build 主 agent 修改。

## 15. Build TDD 规则

每个 Build 子 agent 遵循：

```text
读取任务契约
→ 先写行为测试
→ 运行并证明因功能缺失而失败
→ 写最小实现
→ 测试通过
→ 重构
→ 再次运行测试和类型检查
```

Build 子 agent 可以编写和修复：

- Domain 纯业务规则测试。
- API Schema 契约测试。
- Repository 和事务测试。
- 状态机转换测试。
- LLM 响应解析测试。
- React 组件关键状态测试。
- 配置读写测试。

每个子 agent 的交付说明必须记录首次失败命令、失败原因、通过命令、新增测试、覆盖行为和未覆盖外部场景。

禁止通过降低断言、跳过测试或过度 mock 真实业务逻辑使测试变绿。时间、UUID、LLM 和数据库路径通过依赖注入实现确定性。

Build 阶段不负责全 intent 黑盒验收、浏览器完整旅程、真实第三方 LLM 效果、提示词对抗、Windows 重启恢复和全量回归。

## 16. 三个独立 Codex Task 的交接

三个 Task 串行使用同一目录和同一分支：

```text
Build Task
  → Test Task
  → Fix Task
  → 返回原 Test Task 复测
```

仓库内交接文件：

```text
docs/handoffs/CURRENT_PHASE.md
docs/handoffs/BUILD_HANDOFF.md
docs/handoffs/TEST_REPORT.md
docs/handoffs/FIX_HANDOFF.md
docs/handoffs/FINAL_TEST_REPORT.md
```

### 16.1 Build Task 交接

- 提交全部实现。
- 写入 `BUILD_HANDOFF.md`。
- 将阶段设置为 `READY_FOR_TEST`。
- 使用 `git rev-parse HEAD` 的真实结果记录交接提交。
- 停止修改仓库。

### 16.2 Test Task

- 重新读取 `AGENTS.md`、本设计和 testing 文档。
- 检查分支、交接提交和工作区清洁度。
- 独立添加和执行验收测试。
- 不修改业务实现。
- 失败时提交测试与报告，将阶段设置为 `READY_FOR_FIX`。

### 16.3 Fix Task

- 验证 Test Task 的交接提交。
- 只修复证据充分的问题。
- 不修改 intent 契约，不删除、跳过或弱化验收测试。
- 写入 `FIX_HANDOFF.md`，将阶段设置为 `READY_FOR_RETEST`。
- 提交并停止修改。

### 16.4 Test Task 复测

- 恢复后重新读取仓库和 Fix handoff。
- 验证修复提交。
- 先运行失败用例，再运行完整回归、真实 LLM 评测和浏览器验收。
- 通过后写入 `FINAL_TEST_REPORT.md`，将阶段设置为 `VERIFIED`。
- 只有 Test 主 agent 可以宣布 MVP 验收通过。

每个 Task 开始时都必须运行 Git 状态与 HEAD 检查。分支、提交或工作区状态与 handoff 不一致时停止执行。

## 17. 独立测试方案边界

详细测试方案不属于本 build 设计正文，将单独形成：

```text
docs/testing/MVP_TEST_STRATEGY.md
docs/testing/MVP_ACCEPTANCE_MATRIX.md
docs/testing/MVP_REAL_LLM_EVAL.md
docs/testing/MVP_TEST_HANDOFF.md
```

这些文档由后续测试方案阶段定义，覆盖 intent 矩阵、多轮状态、业务冲突、页面验证、配置安全、mock E2E、真实 LLM、安全对抗、迁移备份、重启恢复和 Windows 本地运行。

## 18. Build 完成标准

Build Task 只有在以下条件全部满足后才能交接：

- 所有当前 intent 已映射到执行器和终态。
- 多轮追问与确认状态机已实现。
- SQLite 迁移、事务、种子与测试数据库可用。
- 对话工作台和所有独立管理页面可构建。
- 配置页支持默认课程时长、动作库和单套第三方 LLM 配置。
- 所有 Build 模块测试通过。
- TypeScript 类型检查通过。
- 前后端生产构建通过。
- 工作区变更与 Build 范围一致。
- `BUILD_HANDOFF.md` 和 `CURRENT_PHASE.md` 已填写真实提交信息。

满足这些条件表示“Build 已完成并可交给独立测试”，不表示“MVP 已最终验收通过”。最终通过权属于 Test Task。
