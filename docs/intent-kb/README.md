# Intent KB

本目录是面向本项目 LLM API 的意图识别知识库。它参考 skill pack 的组织方式，但不是可安装的 Codex/WorkBuddy skill。

用途：

- 为后端调用 LLM API 提供 intent 路由规则。
- 为每个 intent 提供字段定义、缺字段追问策略、二次确认策略和后端执行边界。
- 为共享标准库和匹配契约提供统一来源。
- 支持后续按需动态加载，减少 prompt token 和无关规则干扰。

## 目录结构

```text
docs/intent-kb/
├── README.md
├── references/
│   ├── routing-rules.md
│   ├── shared-rules.md
│   ├── output-schema.md
│   ├── safety-policy.md
│   ├── time-policy.md
│   ├── body-parts.md
│   └── exercise-library-contract.md
└── intents/
    ├── schedule_lesson.md
    ├── record_training.md
    ├── query_schedule.md
    ├── query_student_recent_status.md
    ├── update_lesson.md
    ├── cancel_lesson.md
    ├── update_training_record.md
    ├── critical_management_action.md
    └── unknown.md
```

## 动态加载建议

第一阶段：轻量路由。

加载：

- `references/routing-rules.md`
- `references/output-schema.md` 中的 `routing-output-schema`
- 用户输入

目标：

```text
判断 intent + confidence + reason + required_docs。
```

第二阶段：按 intent 加载详情。

根据第一阶段结果，只加载对应 intent 文档和必要 references：

| Intent | 建议加载文档 |
| --- | --- |
| `schedule_lesson` | `shared-rules.md`, `time-policy.md`, `safety-policy.md`, `intents/schedule_lesson.md` |
| `record_training` | `shared-rules.md`, `time-policy.md`, `body-parts.md`, `exercise-library-contract.md`, `intents/record_training.md` |
| `query_schedule` | `shared-rules.md`, `time-policy.md`, `intents/query_schedule.md` |
| `query_student_recent_status` | `shared-rules.md`, `time-policy.md`, `body-parts.md`, `exercise-library-contract.md`, `intents/query_student_recent_status.md` |
| `update_lesson` | `shared-rules.md`, `time-policy.md`, `safety-policy.md`, `intents/update_lesson.md` |
| `cancel_lesson` | `shared-rules.md`, `time-policy.md`, `safety-policy.md`, `intents/cancel_lesson.md` |
| `update_training_record` | `shared-rules.md`, `time-policy.md`, `body-parts.md`, `exercise-library-contract.md`, `safety-policy.md`, `intents/update_training_record.md` |
| `delete_record` | `shared-rules.md`, `safety-policy.md` |
| `critical_management_action` | `shared-rules.md`, `safety-policy.md`, `intents/critical_management_action.md` |
| `unknown` | `shared-rules.md`, `safety-policy.md`, `intents/unknown.md` |

## 当前已定义 Intent

### supported_executable

| Intent | 说明 | 文档 |
| --- | --- | --- |
| `schedule_lesson` | 安排课程 | `intents/schedule_lesson.md` |
| `record_training` | 记录训练 | `intents/record_training.md` |
| `query_schedule` | 查询课程安排 | `intents/query_schedule.md` |
| `query_student_recent_status` | 查询学员近期状态 | `intents/query_student_recent_status.md` |
| `update_lesson` | 修改单节课程 | `intents/update_lesson.md` |

### supported_requires_confirmation

| Intent | 说明 | 文档 |
| --- | --- | --- |
| `cancel_lesson` | 取消单节课程 | `intents/cancel_lesson.md` |
| `update_training_record` | 更新训练记录 | `intents/update_training_record.md` |

### recognized_rejected

| Intent | 说明 | 文档 |
| --- | --- | --- |
| `delete_record` | 删除或清空已有业务记录，当前版本直接拒绝 | `references/safety-policy.md` |
| `critical_management_action` | 高危管理动作，当前版本直接拒绝 | `intents/critical_management_action.md` |

### unknown

| Intent | 说明 | 文档 |
| --- | --- | --- |
| `unknown` | 无法稳定判断、普通未支持或非业务输入 | `intents/unknown.md` |

## 与后续状态机的关系

本知识库只定义：

- intent 如何判断。
- slots 需要哪些字段。
- 缺字段时如何追问。
- 字段齐全但需要防误操作时如何二次确认。
- `next_action` 应该进入哪个后端处理分支。

本知识库不定义多轮状态机节点、不固化状态迁移。后续状态机可以基于每个 intent 的 required fields、`missing_fields`、`clarification_question`、`confirmation_question` 和 `next_action` 接入。
