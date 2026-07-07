# 时间解析规则

时间词只作为槽位，不决定 intent。

## 分工边界

LLM 不直接输出权威日期时间。LLM 负责抽取原始时间文本，并归一为标准化时间语义 slots；后端负责基于当前日期、业务时区和 intent 语境生成权威时间字段。

```text
LLM 输出 raw text + normalized semantic slots。
后端生成 lesson_date / training_date / start_at / end_at / start_date / end_date / timezone。
```

## LLM 时间结构

通用 `time` 结构：

```json
{
  "raw_text": "string|null",
  "date_text": "string|null",
  "date_range_text": "string|null",
  "time_text": "string|null",
  "end_time_text": "string|null",
  "duration_text": "string|null",
  "date_semantic": {
    "type": "relative_day|weekday|absolute_date|date_range|unknown|null",
    "offset_days": "number|null",
    "weekday": "1|2|3|4|5|6|7|null",
    "week_modifier": "this|next|last|null",
    "range_type": "today|tomorrow|this_week|next_week|recent|custom|null",
    "month": "number|null",
    "day": "number|null"
  },
  "time_semantic": {
    "period": "morning|afternoon|evening|noon|night|unknown|null",
    "hour": "number|null",
    "minute": "number|null"
  },
  "end_time_semantic": {
    "period": "morning|afternoon|evening|noon|night|unknown|null",
    "hour": "number|null",
    "minute": "number|null"
  },
  "duration_minutes": "number|null"
}
```

LLM 可以归一语义：

```text
今天 / 今日 -> date_semantic.type = relative_day, offset_days = 0
明天 / 明儿 -> date_semantic.type = relative_day, offset_days = 1
下周三 -> date_semantic.type = weekday, week_modifier = next, weekday = 3
本周 -> date_semantic.type = date_range, range_type = this_week
下午三点 -> time_semantic.period = afternoon, hour = 3, minute = 0
一小时 -> duration_minutes = 60
```

LLM 不输出：

```text
lesson_date
training_date
start_date
end_date
start_time
end_time
start_at
end_at
timezone
```

这些字段只能由后端派生。

## 后端职责

后端负责：

- 根据业务时区和当前日期解释相对日期。
- 根据 intent 语境解释没有明确本周/下周的星期几。
- 计算课程开始、结束、时长和课时。
- 展开查询时间范围。
- 检测时间冲突和异常值。

后端派生字段包括：

```text
lesson_date
training_date
start_date
end_date
start_time
end_time
start_at
end_at
duration_minutes
timezone
```

## 默认原则

- 排课时不能只有日期，必须有具体开始时间。
- 排课时不能只有开始时间，必须有具体日期。
- 查询课程时不能随意默认时间范围。
- 训练记录必须有可解析的训练日期语义。
- “周三”这类未说明本周/下周的表达，排课等未来动作默认解释为最近一个未来周三；历史查询按 intent 语境解释，必要时追问。

## 例外

`schedule_lesson` 中，如果用户未提供结束时间或时长，后端默认课程时长为 60 分钟。
