# `schedule_lesson`：安排课程

## 用户目的

教练想给某个学员新增一节课程或训练预约。

## 最小可执行条件

必须同时满足：

- `student_name` 明确。
- `lesson_date` 明确到具体日期。
- `start_time` 明确到具体开始时间。

缺少任意一项时，`next_action` 必须是 `ask_clarification`。

## 字段结构

```json
{
  "student_name": "string",
  "student_id": "string|null",

  "date_text": "string|null",
  "start_time_text": "string|null",
  "end_time_text": "string|null",
  "duration_text": "string|null",

  "lesson_date": "YYYY-MM-DD|null",
  "start_time": "HH:mm|null",
  "end_time": "HH:mm|null",

  "start_at": "ISO datetime|null",
  "end_at": "ISO datetime|null",

  "duration_minutes": "number|null",
  "lesson_units": "number|null",

  "lesson_topic": "string|null",
  "location": "string|null",
  "coach_name": "string|null",
  "note": "string|null"
}
```

## 默认值与计算规则

如果用户只说开始时间，没有说结束时间或时长：

```text
end_at = start_at + 60 minutes
duration_minutes = 60
```

如果用户说了结束时间：

```text
duration_minutes = end_at - start_at
```

如果用户说了时长：

```text
end_at = start_at + duration_minutes
```

如果用户同时说了结束时间和时长，但二者冲突：

```text
next_action = ask_clarification
```

课时字段由后端计算，不由 LLM 决定：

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

可执行结构：

```json
{
  "intent": "schedule_lesson",
  "slots": {
    "student_name": "小王",
    "date_text": "今天",
    "start_time_text": "下午3点",
    "end_time_text": null,
    "duration_text": null,
    "lesson_date": "2026-06-26",
    "start_time": "15:00",
    "end_time": "16:00",
    "start_at": "2026-06-26T15:00:00+10:00",
    "end_at": "2026-06-26T16:00:00+10:00",
    "duration_minutes": 60,
    "lesson_units": 1,
    "lesson_topic": null,
    "location": null,
    "coach_name": null,
    "note": null
  },
  "missing_fields": [],
  "needs_clarification": false,
  "next_action": "create_lesson"
}
```

用户输入：

```text
给小王安排今天的课
```

不可执行结构：

```json
{
  "intent": "schedule_lesson",
  "slots": {
    "student_name": "小王",
    "date_text": "今天",
    "start_time_text": null,
    "lesson_date": "2026-06-26",
    "start_time": null
  },
  "missing_fields": ["start_time"],
  "needs_clarification": true,
  "clarification_question": "今天几点给小王安排课程？",
  "next_action": "ask_clarification"
}
```

## 后端动作

```text
ask_clarification
create_lesson
reject
```
