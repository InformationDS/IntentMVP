# 输出结构

LLM 对后端输出必须是 JSON，不输出 Markdown。

本知识库区分两类输出：

- `routing-output-schema`：第一阶段轻量路由输出。
- `intent-output-schema`：第二阶段完整 intent 解析输出。

## routing-output-schema

第一阶段只判断 intent 和需要加载的文档，不抽取完整 slots。

```json
{
  "intent": "string",
  "confidence": 0.0,
  "reason": "string",
  "required_docs": []
}
```

字段约束：

| 字段 | 约束 |
| --- | --- |
| `intent` | 必须来自固定意图库，包括可执行、需确认、拒绝类和 `unknown`。 |
| `confidence` | 0 到 1 的数字。 |
| `reason` | 简短中文说明，解释为什么选择该 intent。 |
| `required_docs` | 第一阶段专用字段，只用于动态加载，不进入第二阶段业务输出。 |

## intent-output-schema

第二阶段输出当前 intent 的完整解析结果。

```json
{
  "intent": "string",
  "confidence": 0.0,
  "reason": "string",
  "slots": {},
  "missing_fields": [],
  "needs_clarification": false,
  "clarification_question": null,
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "string",
  "risk_level": "low|medium|high|critical"
}
```

字段约束：

| 字段 | 约束 |
| --- | --- |
| `intent` | 必须来自固定意图库。 |
| `confidence` | 0 到 1 的数字。 |
| `reason` | 简短中文说明，解释为什么选择该 intent。 |
| `slots` | 当前 intent 的字段结构。 |
| `missing_fields` | 缺少的最小可执行业务缺口，不必暴露内部字段路径。 |
| `needs_clarification` | 缺字段、对象不唯一或语义不清时为 `true`。 |
| `clarification_question` | 需要追问补信息时必须给出。 |
| `needs_confirmation` | 字段齐全但执行前必须二次确认时为 `true`。 |
| `confirmation_question` | 需要二次确认时必须给出。 |
| `next_action` | 必须来自 MVP `next_action` 集合。 |
| `risk_level` | 表示执行风险，不代表 intent 置信度。 |

## clarification 与 confirmation

`clarification` 和 `confirmation` 是不同概念：

```text
clarification = 缺信息，无法继续。
confirmation = 信息足够，但执行前要用户确认。
```

优先级：

```text
1. 如果缺字段或对象不唯一：
   needs_clarification = true
   needs_confirmation = false
   next_action = ask_clarification

2. 如果字段齐全且需要确认：
   needs_clarification = false
   needs_confirmation = true
   next_action = confirm_xxx

3. 如果 critical reject：
   needs_clarification = false
   needs_confirmation = false
   next_action = reject
```

## MVP next_action 集合

`next_action` 表示后端接下来进入的处理分支，不是 UI 文案，也不是数据库操作细节。

```text
ask_clarification
reject
query_schedule
query_student_recent_status
create_lesson
record_training
resolve_target_lesson
resolve_target_training_record
resolve_exercise
confirm_cancel_lesson
confirm_update_training_record
update_lesson
cancel_lesson
update_training_record
```

## 低置信度策略

当 `confidence < 0.65`：

```text
后端应倾向追问或人工确认，不直接执行写入类动作。
```
