# 意图路由规则

本文件用于第一阶段轻量路由：从用户自然语言判断最可能的 intent。路由由 LLM 完成，正则不负责常规意图识别。

第一阶段输出必须符合 `routing-output-schema`，只包含 `intent`、`confidence`、`reason` 和 `required_docs`。

## 路由原则

- 时间词只作为槽位，不单独决定意图。
- 先判断业务对象，再判断动作动词。
- 危险动作也要识别真实业务 intent；`critical` 风险由安全策略直接拒绝。
- `unknown` 只表示无法稳定判断、普通未支持或非业务输入，不承载高危拒绝类请求。
- 当用户处于后续多轮补字段阶段时，未来状态机可优先续接 pending intent；当前文档不定义状态机。

## 路由判优表

| 优先级 | 条件 | 路由到 |
| --- | --- | --- |
| 1 | 用户明确要删除、清空、移除已有课程/训练/业务记录 | `delete_record`，按 safety policy 直接拒绝 |
| 2 | 用户要求课时权益、财务、学员主数据、系统配置、标准库或批量破坏性管理动作 | `critical_management_action`，直接拒绝 |
| 3 | 用户明确要取消单节课程 | `cancel_lesson` |
| 4 | 用户要修改已有训练记录中的动作、重量、组数、次数、完成度、总结或训练备注 | `update_training_record` |
| 5 | 用户要修改课程实体本身，如日期、时间、时长、地点、备注、教练或排课信息 | `update_lesson` |
| 6 | 用户要新增、安排、预约一节课程 | `schedule_lesson` |
| 7 | 用户记录已完成训练内容、动作、强度、完成度、课程总结 | `record_training` |
| 8 | 用户查询课程安排、课程数量、某学员某时间是否有课、上次/下次课 | `query_schedule` |
| 9 | 用户查询学员近期训练状态、动作历史、动作趋势、最近训练记录 | `query_student_recent_status` |
| 10 | 以上都不明确 | `unknown` |

## update_lesson 与 update_training_record 边界

两者都可能包含“改、调整、更新”等动词，必须按业务对象判断。

`update_lesson` 修改课程实体本身：

```text
上课日期
上课时间
课程时长
课程地点
课程备注
课程教练
已安排课程的排课信息
```

`update_training_record` 修改训练完成记录：

```text
动作
重量
组数
次数
RPE
时长
距离
训练部位
训练表现
训练总结或备注
```

优先级规则：

```text
1. 出现训练动作、重量、组数、次数、RPE、训练表现等内容，优先 update_training_record。
2. 出现课程时间、日期、改期、提前、推迟、几点、课程时长等排课信息，优先 update_lesson。
3. 既包含课程定位，又包含训练内容修改时，优先 update_training_record；课程只是用于定位记录。
4. 只说“把小王那节课改一下”且对象不明确时，追问澄清。
5. 说“那节课记录错了”但没说怎么改时，路由到 update_training_record 并追问。
```

## 易混边界

| 用户输入 | 正确 intent | 说明 |
| --- | --- | --- |
| 给小王安排今天的课 | `schedule_lesson` | “今天”是时间槽位，不是查询信号。 |
| 今天安排了哪些课 | `query_schedule` | 查询课程列表。 |
| 小王今天有课吗 | `query_schedule` | 查询学员某天是否有课。 |
| 小王上次课是什么时候 | `query_schedule` | 查询历史课程，`status_filter` 应为 `historical`。 |
| 小王最近训练怎么样 | `query_student_recent_status` | 查询训练状态，不是查课。 |
| 小王今天深蹲60kg 5组5次 | `record_training` | 记录已完成训练动作。 |
| 小王今天状态一般 | `unknown` 或未来 `record_student_note` | 只有状态，没有训练内容，不能识别为 `record_training`。 |
| 帮我看看小王怎么样 | `unknown` 或未来更明确的学员概览 intent | 表达偏模糊，未明确是课程、训练记录还是近期状态查询。 |
| 把小王今天下午3点的课改到明天下午4点 | `update_lesson` | 修改单节课程时间。 |
| 把小王明天10点的课改到下午2点 | `update_lesson` | 修改单节课程时间，后端根据原日期解析“下午2点”。 |
| 把小王今天深蹲改成65kg | `update_training_record` | 修改已有训练记录里的动作明细。 |
| 小王昨天那节课卧推不是60kg，是65kg | `update_training_record` | “课”只是定位训练记录。 |
| 把小王今天那节课改一下 | `unknown` 或原 pending intent 追问 | 对象不明确，不能只凭“改”猜。 |
| 取消小王今天下午3点的课 | `cancel_lesson` | 取消单节课程，必须二次确认。 |
| 取消明天所有课 | `cancel_lesson` 但应追问/拒绝 | MVP 只支持取消单节课程，不支持批量取消。 |
| 删除小王今天的训练记录 | `delete_record` | critical 高危意图，当前版本直接拒绝执行。 |
| 删除小王今天训练记录 | `delete_record` | critical 高危意图，当前版本直接拒绝执行。 |
| 给小王充10节课 | `critical_management_action` | 课时权益变更，当前版本直接拒绝。 |
| 扣掉小王2节课 | `critical_management_action` | 课时权益变更，当前版本直接拒绝。 |
| 新增一个学员小王 | `critical_management_action` | 学员主体管理，当前版本直接拒绝。 |
| 删除学员小王 | `critical_management_action` | 学员主体删除，当前版本直接拒绝。 |
| 小王退款500 | `critical_management_action` | 财务退款操作，当前版本直接拒绝。 |

## 第一阶段建议输出

```json
{
  "intent": "record_training",
  "confidence": 0.93,
  "reason": "用户在记录已完成训练动作，包含动作名称、重量、组数和次数。",
  "required_docs": [
    "references/shared-rules.md",
    "references/time-policy.md",
    "references/body-parts.md",
    "references/exercise-library-contract.md",
    "intents/record_training.md"
  ]
}
```
