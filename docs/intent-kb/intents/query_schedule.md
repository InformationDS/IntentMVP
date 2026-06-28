# `query_schedule`：查询课程安排

## 用户目的

教练查询课程数量、课程列表、某个学员在某个时间段是否有课，或某个学员的上次课、下次课。

## 识别边界

应识别为 `query_schedule`：

```text
今天有多少节课
今天有哪些课
查一下明天的课程
小王今天有课吗
小王下次课是什么时候
小王上次课是什么时候
这周我还有几节课
明天下午安排了谁
```

不应识别为 `query_schedule`：

```text
给小王安排今天的课
小王今天深蹲60kg 5组5次
取消小王今天下午的课
把小王明天的课改到周五
```

## 最小可执行条件

必须满足至少一个可执行查询范围：

```text
date_range
student_name + date_range
student_name + query_type = next_lesson
student_name + query_type = previous_lesson
```

不可直接执行：

```text
小王有课吗
还有课吗
```

原因是没有明确时间范围，也不是“上次课/下次课”查询，必须追问。

## 字段结构

```json
{
  "student_name": "string|null",
  "student_id": "string|null",

  "date_text": "string|null",
  "date_range_text": "string|null",

  "start_date": "YYYY-MM-DD|null",
  "end_date": "YYYY-MM-DD|null",

  "time_of_day_text": "string|null",
  "start_time": "HH:mm|null",
  "end_time": "HH:mm|null",

  "query_type": "count|list|existence|next_lesson|previous_lesson",
  "status_filter": "scheduled|completed|cancelled|all",

  "coach_name": "string|null"
}
```

## 查询类型

| `query_type` | 含义 | 示例 |
| --- | --- | --- |
| `count` | 查询数量 | 今天有多少节课 |
| `list` | 查询列表 | 今天有哪些课 |
| `existence` | 查询某学员某时间范围是否有课 | 小王今天有课吗 |
| `next_lesson` | 查询某学员下一节课 | 小王下次课是什么时候 |
| `previous_lesson` | 查询某学员上一节课 | 小王上次课是什么时候 |

## 默认策略

- 默认查询当前登录教练。
- 默认查询 `scheduled`，不包含 `cancelled`。
- 时间范围不能随意默认。
- `小王有课吗` 不能默认查未来课程，必须追问时间范围。

## 追问策略

只有学员，没有时间范围：

```text
你想查小王哪一天或哪个时间段的课程？
```

只有“还有课吗”，没有学员和时间：

```text
你想查哪一天的课程，还是某位学员的课程？
```

只有时间，没有学员：

```text
默认查询当前教练在该时间范围内的课程。
```

这类情况不需要追问。

## 后端动作

```text
ask_clarification
query_schedule_count
query_schedule_list
query_student_lesson_existence
query_student_next_lesson
query_student_previous_lesson
reject
```
