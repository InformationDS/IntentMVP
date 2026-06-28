# 意图路由规则

本文件用于第一阶段轻量路由：从用户自然语言判断最可能的 intent。路由由 LLM 完成，正则不负责常规意图识别。

## 路由原则

- 时间词只作为槽位，不单独决定意图。
- 动作动词、业务对象、句式共同决定 intent。
- 危险动作也要识别真实业务 intent，但执行前由 safety 层拦截。
- 当用户处于后续多轮补字段阶段时，未来状态机可优先续接 pending intent；当前文档不定义状态机。

## 路由判优表

| 优先级 | 条件 | 路由到 |
| --- | --- | --- |
| 1 | 用户明确要取消课程 | `cancel_lesson` |
| 2 | 用户明确要删除/清空/移除记录或数据 | `delete_record` |
| 3 | 用户明确要修改、改期、推迟、提前、换课 | `update_lesson` |
| 4 | 用户要新增/安排/预约/加一节课程 | `schedule_lesson` |
| 5 | 用户记录已完成训练内容、动作、强度、完成度、课程总结 | `record_training` |
| 6 | 用户查询课程安排、课程数量、某学员某时间是否有课、上次/下次课 | `query_schedule` |
| 7 | 用户查询学员近期训练状态、动作历史、动作趋势、最近训练记录 | `query_student_recent_status` |
| 8 | 以上都不明确 | `unknown` |

## 易混边界

| 用户输入 | 正确 intent | 说明 |
| --- | --- | --- |
| 给小王安排今天的课 | `schedule_lesson` | “今天”是时间槽位，不是查询信号。 |
| 今天安排了哪些课 | `query_schedule` | 查询课程列表。 |
| 小王今天有课吗 | `query_schedule` | 查询学员某天是否有课。 |
| 小王最近训练怎么样 | `query_student_recent_status` | 查询训练状态，不是查课。 |
| 小王今天深蹲60kg 5组5次 | `record_training` | 记录已完成训练动作。 |
| 小王今天状态一般 | `unknown` 或未来 `record_student_note` | 只有状态，没有训练内容，不能识别为 `record_training`。 |
| 把小王今天下午3点的课改到明天下午4点 | `update_lesson` | 修改单节课程时间。 |
| 把明天所有课都改到晚上 | `update_lesson` 但应追问/拒绝 | MVP 只支持单节课程时间修改，不支持批量改课。 |

## 第一阶段建议输出

```json
{
  "intent": "record_training",
  "confidence": 0.93,
  "reason": "用户在记录已完成训练动作，包含动作名称、重量、组数和次数。",
  "required_docs": [
    "references/shared-rules.md",
    "references/body-parts.md",
    "references/exercise-library-contract.md",
    "intents/record_training.md"
  ]
}
```
