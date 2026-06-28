# 时间解析规则

时间词只作为槽位，不决定 intent。

## LLM 职责

LLM 抽取用户原始表达：

- `date_text`
- `date_range_text`
- `start_time_text`
- `end_time_text`
- `duration_text`
- `time_of_day_text`

## 后端职责

后端负责解析权威标准时间：

- `lesson_date`
- `training_date`
- `start_date`
- `end_date`
- `start_time`
- `end_time`
- `start_at`
- `end_at`
- `duration_minutes`

## 默认原则

- 排课时不能只有日期，必须有具体开始时间。
- 排课时不能只有开始时间，必须有具体日期。
- 查询课程时不能随意默认时间范围。
- 训练记录必须有 `training_date`。

## 例外

`schedule_lesson` 中，如果用户未提供结束时间或时长，后端默认课程时长为 60 分钟。
