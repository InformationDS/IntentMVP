# `schedule_lesson`：安排课程

## 用户目的

教练想给某个学员新增一节课程或训练预约。

## 最小可执行条件

必须同时满足：

- `student_name` 明确。
- `time.date_semantic` 能表达具体日期。
- `time.time_semantic` 能表达具体开始时间。

缺少任意一项时，`next_action` 必须是 `ask_clarification`。

## 字段结构

```json
{
  "student_name": "string",
  "student_id": "string|null",
  "time": {
    "raw_text": "string|null",
    "date_text": "string|null",
    "date_range_text": "string|null",
    "time_text": "string|null",
    "end_time_text": "string|null",
    "duration_text": "string|null",
    "date_semantic": {},
    "time_semantic": {},
    "end_time_semantic": {},
    "duration_minutes": "number|null"
  },
  "lesson_topic": "string|null",
  "location": "string|null",
  "coach_name": "string|null",
  "note": "string|null"
}
```

`student_id`、权威日期时间、课时数和冲突结果都由后端派生，不由 LLM 输出。

## 后端派生字段

后端基于 `time` 语义 slots 派生：

```text
lesson_date
start_time
end_time
start_at
end_at
duration_minutes
lesson_units
timezone
```

如果用户只说开始时间，没有说结束时间或时长，后端默认课程时长为 60 分钟。

课时字段由后端计算：

```js
lesson_units = Math.max(1, Math.ceil(duration_minutes / 30) * 0.5)
```

## 冲突判断

排课冲突以后端计算后的完整时间点为准：

```text
new.start_at < existing.end_at
AND
new.end_at > existing.start_at
```

## 追问策略

缺学员：

```text
你要给哪位学员安排课程？
```

缺日期：

```text
是安排在哪一天？
```

缺开始时间：

```text
这节课几点开始？
```

只有日期，没有开始时间：

```text
今天几点给小王安排课程？
```

只有开始时间，没有日期：

```text
是安排在哪一天的下午3点？
```

## 示例

用户输入：

```text
给小王安排今天下午3点的课
```

LLM 输出：

```json
{
  "intent": "schedule_lesson",
  "confidence": 0.93,
  "reason": "用户要给小王新增一节课程，并提供了日期和开始时间。",
  "slots": {
    "student_name": "小王",
    "student_id": null,
    "time": {
      "raw_text": "今天下午3点",
      "date_text": "今天",
      "date_range_text": null,
      "time_text": "下午3点",
      "end_time_text": null,
      "duration_text": null,
      "date_semantic": {
        "type": "relative_day",
        "offset_days": 0,
        "weekday": null,
        "week_modifier": null,
        "range_type": null,
        "month": null,
        "day": null
      },
      "time_semantic": {
        "period": "afternoon",
        "hour": 3,
        "minute": 0
      },
      "end_time_semantic": null,
      "duration_minutes": null
    },
    "lesson_topic": null,
    "location": null,
    "coach_name": null,
    "note": null
  },
  "missing_fields": [],
  "needs_clarification": false,
  "clarification_question": null,
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "create_lesson",
  "risk_level": "low"
}
```

用户输入：

```text
给小王安排今天的课
```

LLM 输出：

```json
{
  "intent": "schedule_lesson",
  "confidence": 0.89,
  "reason": "用户要安排课程，但没有提供具体开始时间。",
  "slots": {
    "student_name": "小王",
    "student_id": null,
    "time": {
      "raw_text": "今天",
      "date_text": "今天",
      "date_range_text": null,
      "time_text": null,
      "end_time_text": null,
      "duration_text": null,
      "date_semantic": {
        "type": "relative_day",
        "offset_days": 0,
        "weekday": null,
        "week_modifier": null,
        "range_type": null,
        "month": null,
        "day": null
      },
      "time_semantic": null,
      "end_time_semantic": null,
      "duration_minutes": null
    }
  },
  "missing_fields": ["start_time"],
  "needs_clarification": true,
  "clarification_question": "今天几点给小王安排课程？",
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "ask_clarification",
  "risk_level": "low"
}
```

## 后端动作

```text
ask_clarification
create_lesson
reject
```
