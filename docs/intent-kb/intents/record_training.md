# `record_training`：记录训练

## 用户目的

教练记录某个学员某天已经完成的训练内容，包括训练部位、动作明细、强度、完成度、技术提示、问题和总结。

## 识别边界

应识别为 `record_training`：

```text
6.22丽姐第14节课程总结：上肢训练……
小王今天深蹲60kg 5组5次
小李今天练背，坐姿划船30kg 4组12次
记录一下小王今天臀腿训练，完成度90%
```

不应识别为 `record_training`：

```text
小王今天状态一般
小王最近有点累
小王膝盖不舒服
小王下次练腿
明天给小王安排一节上肢课
```

状态、疲劳、伤痛只能作为训练记录中的一部分，不能单独触发训练记录。

## 最小可执行条件

训练记录本身必须满足：

```text
student_name + training_time + training_content
```

`training_content` 至少包含一个：

```text
已确认的 body_parts
summary
intensity
completion_percent
coaching_cues
完整且已标准化的 exercises
```

`training_time` 必须能由后端解析出训练日期。

如果用户输入里出现任何具体动作，则所有动作都必须满足：

```text
raw_name + weight + sets + reps + standard_exercise_id
```

否则不能创建训练记录，必须追问。

## 字段结构

```json
{
  "student_name": "string",
  "student_id": "string|null",
  "training_time": {},
  "lesson_sequence": "number|null",
  "title": "string|null",
  "raw_training_topic": "string|null",
  "body_parts": [
    {
      "body_part_id": "chest|back|shoulder|leg|core|biceps|triceps|glutes",
      "name": "胸|背|肩|腿|核心|二头|三头|臀",
      "source": "user_confirmed|exercise_library"
    }
  ],
  "body_part_match_status": "matched|ambiguous|unmatched|pending",
  "warmup": "string|null",
  "exercises": [
    {
      "raw_text": "string",
      "raw_name": "string",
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
    }
  ],
  "highlights": [],
  "intensity": "string|null",
  "completion_percent": "number|null",
  "coaching_cues": [],
  "problems": [],
  "summary": "string|null",
  "raw_text": "string"
}
```

`student_id`、`standard_exercise_id` 和权威训练日期由后端匹配或派生。

## 训练部位规则

训练部位规则见 `../references/body-parts.md`。

关键约束：

- 标准训练部位只能来自固定 8 个。
- 笼统部位不能由后端正则自动展开。
- 有完整动作明细时，先确认动作标准名称，再根据动作库标准动作绑定的部位派生 `body_parts`。

## 动作明细规则

动作库匹配契约见 `../references/exercise-library-contract.md`。

只要用户输入中出现具体动作，就必须完整处理动作明细。

每个动作最低要求：

```text
raw_name + weight + sets + reps
```

并且后端必须匹配到：

```text
standard_exercise_id
```

如果动作库匹配不明确，必须提取动作库里可能的标准名称，并追问用户选择。

## 追问策略

缺学员：

```text
这是哪位学员的训练记录？
```

缺日期：

```text
这是哪一天的训练记录？
```

只有状态，没有训练内容：

```text
这更像学员状态备注。是否要记录为学员备注，而不是训练记录？
```

笼统训练部位：

```text
这次“上肢训练”具体练了哪些部位？可选：胸、背、肩、二头、三头。
```

动作缺字段：

```text
这几个动作还缺完整明细：坐姿面拉缺重量；哑铃侧平举缺组数和次数。请补充后我再记录。
```

动作库匹配不明确：

```text
“坐姿面拉”可能对应多个标准动作，请选择一个后我再记录。
```

## 示例

用户输入：

```text
小王今天深蹲60kg 5组5次
```

输出：

```json
{
  "intent": "record_training",
  "confidence": 0.93,
  "reason": "用户在记录小王今天完成的训练动作。",
  "slots": {
    "student_name": "小王",
    "student_id": null,
    "training_time": {
      "raw_text": "今天",
      "date_text": "今天",
      "date_range_text": null,
      "time_text": null,
      "date_semantic": {
        "type": "relative_day",
        "offset_days": 0
      }
    },
    "exercises": [
      {
        "raw_text": "深蹲60kg 5组5次",
        "raw_name": "深蹲",
        "standard_exercise_id": null,
        "standard_exercise_name": null,
        "exercise_match_status": "pending",
        "exercise_candidates": [],
        "weight": 60,
        "weight_unit": "kg",
        "sets": 5,
        "reps": 5,
        "reps_text": "5",
        "note": null
      }
    ],
    "raw_text": "小王今天深蹲60kg 5组5次"
  },
  "missing_fields": [],
  "needs_clarification": false,
  "clarification_question": null,
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "resolve_exercise",
  "risk_level": "low"
}
```

动作、学员和训练日期都解析完成后：

```text
next_action = record_training
```

## 后端处理顺序

```text
1. LLM 判断 intent = record_training，并抽取候选槽位。
2. 后端解析训练日期。
3. 后端匹配 student_id。
4. 如果有 exercises，逐个校验 raw_name + weight + sets + reps。
5. 后端用动作库匹配 standard_exercise_id。
6. 如果动作匹配成功，从动作库读取 body_parts。
7. 如果没有动作但有 raw_training_topic，检查是否为标准 8 部位。
8. 如果是笼统部位，追问用户具体部位。
9. 字段完整后创建训练记录。
```

## 后端动作

```text
ask_clarification
resolve_exercise
record_training
reject
```
