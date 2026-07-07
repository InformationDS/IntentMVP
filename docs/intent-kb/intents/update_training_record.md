# `update_training_record`：更新训练记录

## 用户目的

教练修正或补充一条已经存在的训练记录。

支持：

```text
修改已有动作明细
新增动作明细
修改训练记录级字段
追加总结/技术提示/问题
```

不支持：

```text
删除训练记录
删除动作明细
整段覆盖总结
整段覆盖训练记录
```

删除类需求应识别为 `delete_record`，并按安全策略直接拒绝。

## 识别边界

应识别为 `update_training_record`：

```text
把小王今天深蹲改成65kg
小王今天卧推不是40kg，是45kg
丽姐6.22那次坐姿面拉重量改成30kg
小王今天训练完成度改成95%
小王今天训练记录补一个动作：腿举100kg 4组12次
丽姐6.22那次训练再加一个哑铃侧平举2kg 3组20次
小王今天总结补一句：膝盖状态不错
```

不应识别为 `update_training_record`：

```text
小王今天深蹲60kg 5组5次
删除小王今天训练记录
把小王今天的课改到明天
```

这些分别属于新增训练记录、删除记录、修改课程。

## 最小可执行条件

必须满足：

```text
student_name + target_training_record_selector + update_operation
```

`update_operation` 分为四类：

```text
update_existing_exercise
add_exercise
update_record_metric
append_record_text
```

## 字段结构

```json
{
  "student_name": "string",
  "student_id": "string|null",
  "target_training_record_selector": {
    "time": {},
    "lesson_sequence": "number|null",
    "record_id": "string|null"
  },
  "update_operation": "update_existing_exercise|add_exercise|update_record_metric|append_record_text",
  "target_exercise_selector": {
    "exercise_raw_name": "string|null",
    "standard_exercise_id": "string|null",
    "standard_exercise_name": "string|null",
    "exercise_match_status": "matched|ambiguous|unmatched_with_candidates|unmatched|pending",
    "exercise_candidates": []
  },
  "new_exercise": {
    "raw_text": "string|null",
    "raw_name": "string|null",
    "standard_exercise_id": "string|null",
    "standard_exercise_name": "string|null",
    "exercise_match_status": "matched|ambiguous|unmatched_with_candidates|unmatched|pending",
    "exercise_candidates": [],
    "weight": "number|null",
    "weight_unit": "kg|lb|null",
    "sets": "number|null",
    "reps": "number|null",
    "reps_text": "string|null",
    "note": "string|null"
  },
  "update_fields": {
    "weight": "number|null",
    "weight_unit": "kg|lb|null",
    "sets": "number|null",
    "reps": "number|null",
    "reps_text": "string|null",
    "completion_percent": "number|null",
    "intensity": "string|null",
    "summary_append": "string|null",
    "coaching_cues_append": [],
    "problems_append": []
  },
  "update_reason": "string|null"
}
```

`record_id`、`student_id`、`standard_exercise_id` 和权威训练日期由后端匹配或派生。

## 核心规则

### 所有更新必须二次确认

无论是改重量、加动作、改完成度，还是追加总结，都必须先展示变更内容。

修改已有动作：

```text
确认将小王今天训练记录中的“深蹲”重量从 60kg 改为 65kg 吗？
```

新增动作：

```text
确认给小王今天训练记录新增动作“腿举 100kg 4组12次”吗？
```

追加总结：

```text
确认给小王今天训练总结追加：“膝盖状态不错”吗？
```

### 不支持整段覆盖

如果用户说：

```text
把小王今天总结改成……
```

应拒绝或引导改为追加：

```text
当前不支持整段覆盖训练总结。你可以追加一条补充总结。
```

### 新增动作必须完整

`add_exercise` 的 `new_exercise` 必须满足：

```text
raw_name + weight + sets + reps + standard_exercise_id
```

缺任意字段，必须追问。

### 修改已有动作必须定位唯一动作

一个训练记录里可能有多个动作，也可能同一动作出现多次。

`target_exercise_selector` 必须定位到唯一动作明细。

如果有多个候选：

```text
小王今天训练记录里有多条深蹲，请选择要修改哪一条：
1. 深蹲 60kg 5组5次
2. 箱式深蹲 40kg 4组8次
```

## 追问策略

缺学员：

```text
你要更新哪位学员的训练记录？
```

缺训练记录日期或定位信息：

```text
你要更新哪一天的训练记录？
```

涉及动作但缺动作名：

```text
你要更新哪个动作？
```

新增动作缺字段：

```text
这个新增动作还缺完整明细：动作名称、重量、组数、每组次数。请补充后我再记录。
```

动作库匹配不明确：

```text
“深蹲”可能对应多个标准动作，请选择一个后我再更新。
```

整段覆盖总结：

```text
当前不支持整段覆盖训练总结。你可以追加一条补充总结。
```

## 后端处理流程

```text
1. LLM 判断 intent = update_training_record。
2. LLM 抽取 student_name、target_training_record_selector、update_operation。
3. 后端匹配 student_id。
4. 后端定位目标训练记录。
5. 如果定位不到，提示未找到。
6. 如果定位多条，追问选择。
7. 根据 update_operation 分流：
   - update_existing_exercise：匹配并定位目标动作明细。
   - add_exercise：校验新动作字段并匹配动作库。
   - update_record_metric：校验字段范围。
   - append_record_text：校验只允许追加，不允许覆盖。
8. 生成 before/after 或 append 预览。
9. 进入二次确认。
10. 用户确认后执行更新。
```

## 风险级别

```text
risk_level = high
```

原因：该 intent 修改历史训练记录。虽然不是删除，但所有操作都必须二次确认。

## 示例

用户输入：

```text
小王今天训练记录补一个动作：腿举100kg 4组12次
```

LLM 输出：

```json
{
  "intent": "update_training_record",
  "confidence": 0.9,
  "reason": "用户要给已有训练记录补充一个动作。",
  "slots": {
    "student_name": "小王",
    "student_id": null,
    "target_training_record_selector": {
      "time": {
        "raw_text": "今天",
        "date_text": "今天",
        "date_range_text": null,
        "time_text": null,
        "date_semantic": {
          "type": "relative_day",
          "offset_days": 0
        }
      },
      "lesson_sequence": null,
      "record_id": null
    },
    "update_operation": "add_exercise",
    "target_exercise_selector": {
      "exercise_raw_name": null,
      "standard_exercise_id": null,
      "standard_exercise_name": null,
      "exercise_match_status": "pending",
      "exercise_candidates": []
    },
    "new_exercise": {
      "raw_text": "腿举100kg 4组12次",
      "raw_name": "腿举",
      "standard_exercise_id": null,
      "standard_exercise_name": null,
      "exercise_match_status": "pending",
      "exercise_candidates": [],
      "weight": 100,
      "weight_unit": "kg",
      "sets": 4,
      "reps": 12,
      "reps_text": "12",
      "note": null
    },
    "update_fields": {},
    "update_reason": null
  },
  "missing_fields": [],
  "needs_clarification": false,
  "clarification_question": null,
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "resolve_target_training_record",
  "risk_level": "high"
}
```

目标训练记录和动作标准化都完成后：

```text
next_action = confirm_update_training_record
```

用户确认后：

```text
next_action = update_training_record
```

## 后端动作

```text
ask_clarification
resolve_target_training_record
resolve_exercise
confirm_update_training_record
update_training_record
reject
```
