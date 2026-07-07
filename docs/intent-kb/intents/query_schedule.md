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
time_range
student_name + time_range
student_name + query_type = next_lesson
student_name + query_type = previous_lesson
student_name + query_type = recent_lesson
```

不可直接执行：

```text
小王有课吗
还有课吗
```

原因是没有明确时间范围，也不是“上次课/下次课/最近一次课”查询，必须追问。

## 字段结构

```json
{
  "student_name": "string|null",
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
  "query_type": "today_schedule|tomorrow_schedule|this_week_schedule|future_schedule|previous_lesson|recent_lesson|next_lesson|schedule_by_range|schedule_by_student|cancelled_schedule|all_lessons",
  "status_filter": "scheduled|historical|completed|cancelled|all|null",
  "coach_name": "string|null"
}
```

`status_filter` 是业务语义，不要求等同于数据库单一状态。后端可以把 `historical` 展开为已完成、已记录、已过时间但未显式完成的课程集合。

## 查询类型与状态推导

| `query_type` | 含义 | 默认 `status_filter` |
| --- | --- | --- |
| `today_schedule` | 今天课程安排 | `scheduled` |
| `tomorrow_schedule` | 明天课程安排 | `scheduled` |
| `this_week_schedule` | 本周课程安排 | `scheduled` |
| `future_schedule` | 未来待上课程 | `scheduled` |
| `previous_lesson` | 某学员上一节课 | `historical` |
| `recent_lesson` | 某学员最近一次上过的课 | `historical` |
| `next_lesson` | 某学员下一节课 | `scheduled` |
| `schedule_by_range` | 指定时间范围课程 | `scheduled`，除非用户明确说历史或全部 |
| `schedule_by_student` | 某学员指定范围课程 | `scheduled`，除非用户明确说历史或全部 |
| `cancelled_schedule` | 取消的课程 | `cancelled` |
| `all_lessons` | 所有课程 | `all` |

## 默认策略

- 默认查询当前登录教练。
- 不设置全局默认 `scheduled`；必须由 `query_type` 推导 `status_filter`。
- 时间范围不能随意默认。
- `小王有课吗` 不能默认查未来课程，必须追问时间范围。

## 追问策略

只有学员，没有时间范围：

```text
你想查小王哪一天或哪个时间范围的课程？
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

## 输出示例

用户输入：

```text
小王上次课是什么时候
```

输出：

```json
{
  "intent": "query_schedule",
  "confidence": 0.9,
  "reason": "用户查询某学员最近一次历史课程。",
  "slots": {
    "student_name": "小王",
    "student_id": null,
    "time": null,
    "query_type": "previous_lesson",
    "status_filter": "historical",
    "coach_name": null
  },
  "missing_fields": [],
  "needs_clarification": false,
  "clarification_question": null,
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "query_schedule",
  "risk_level": "low"
}
```

用户输入：

```text
小王有课吗
```

输出：

```json
{
  "intent": "query_schedule",
  "confidence": 0.81,
  "reason": "用户查询某学员课程，但没有说明时间范围。",
  "slots": {
    "student_name": "小王",
    "student_id": null,
    "time": null,
    "query_type": "schedule_by_student",
    "status_filter": null,
    "coach_name": null
  },
  "missing_fields": ["time_range"],
  "needs_clarification": true,
  "clarification_question": "你想查小王哪一天或哪个时间范围的课程？",
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "ask_clarification",
  "risk_level": "low"
}
```

## 后端动作

```text
ask_clarification
query_schedule
reject
```
