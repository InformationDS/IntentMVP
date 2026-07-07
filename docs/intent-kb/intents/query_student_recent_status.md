# `query_student_recent_status`：查询学员近期状态

## 用户目的

教练查询某个学员的训练状态、训练表现、动作历史、近期趋势或训练记录。

系统固定返回两部分：

- `direct_answer`：针对用户具体问题的回答。
- `recent_training_records`：该学员最近 3 次训练记录。

## 识别边界

应识别为 `query_student_recent_status`：

```text
小王最近怎么样
看一下小王最近状态
小王最近有没有进步
小王上次深蹲多少kg
小王最近三个月深蹲重量变化怎么样
小王最近练腿情况如何
小王最近完成度怎么样
```

不应识别为 `query_student_recent_status`：

```text
小王今天有课吗
小王下次课是什么时候
小王还有几节课
给小王安排明天的课
帮小王制定下次训练
```

## 核心响应结构

业务响应固定返回两部分：

```json
{
  "direct_answer": {},
  "recent_training_records": []
}
```

这不是 intent 解析输出 schema。intent 解析仍使用 `intent-output-schema`。

`direct_answer` 根据用户具体问题变化，由 LLM 基于数据库查询结果生成回答。

`recent_training_records` 固定查询该学员最近 3 次训练记录，不受用户问题的 `focus`、时间范围、动作筛选影响。不足 3 次就返回实际数量，0 次才返回空数组。

## 最小可执行条件

必须满足：

```text
student_name
```

如果用户问具体动作相关问题，还需要：

```text
exercise_raw_name
```

动作名必须经过动作库标准化。

## 字段结构

```json
{
  "student_name": "string",
  "student_id": "string|null",
  "direct_answer_query": {
    "focus": "overall|progress|completion|intensity|body_part|exercise_last_record|exercise_trend|recent_records",
    "time": {},
    "raw_training_topic": "string|null",
    "body_parts": [
      {
        "body_part_id": "chest|back|shoulder|leg|core|biceps|triceps|glutes",
        "name": "胸|背|肩|腿|核心|二头|三头|臀"
      }
    ],
    "exercise_raw_name": "string|null",
    "standard_exercise_id": "string|null",
    "standard_exercise_name": "string|null",
    "exercise_match_status": "matched|ambiguous|unmatched_with_candidates|unmatched|pending",
    "exercise_candidates": []
  },
  "recent_training_records_query": {
    "limit": 3,
    "sort": "training_date_desc",
    "independent_of_direct_answer": true
  }
}
```

## `focus` 用法

`focus` 是 `direct_answer` 的查询路由字段。它不是给用户看的内容，而是 LLM 输出给后端，用来决定 `direct_answer` 这一部分该查什么数据、怎么组织回答。

`recent_training_records` 不看 `focus`，永远固定查最近 3 次训练。

## `focus` 类型

| `focus` | 含义 | 示例 |
| --- | --- | --- |
| `overall` | 综合近期状态 | 小王最近怎么样 |
| `progress` | 进步情况 | 小王最近有没有进步 |
| `completion` | 完成度情况 | 小王最近完成度怎么样 |
| `intensity` | 训练强度情况 | 小王最近强度如何 |
| `body_part` | 某训练部位情况 | 小王最近练腿怎么样 |
| `exercise_last_record` | 某动作上次记录 | 小王上次深蹲多少kg |
| `exercise_trend` | 某动作趋势 | 小王最近三个月深蹲重量变化怎么样 |
| `recent_records` | 只看最近训练记录 | 看一下小王最近训练记录 |

## 默认策略

- 如果用户没说时间范围，`direct_answer` 默认使用近期训练数据。
- 如果用户明确说“最近三个月”，`direct_answer_query.time` 使用该时间范围语义。
- 不管 `direct_answer` 使用什么时间范围，`recent_training_records` 始终固定查最近 3 次训练。

## 训练部位与动作规则

- 训练部位规则见 `../references/body-parts.md`。
- 动作库匹配契约见 `../references/exercise-library-contract.md`。
- 后续查询必须基于标准字段：`body_part_id` 或 `standard_exercise_id`。

## 追问策略

缺学员：

```text
你想查询哪位学员的近期状态？
```

动作相关问题但缺动作名：

```text
你想查询哪个动作的记录？
```

笼统训练部位：

```text
你想看哪个具体训练部位？可选：胸、背、肩、腿、核心、二头、三头、臀。
```

动作名匹配不明确：

```text
“深蹲”可能对应多个标准动作，请选择一个后我再查询。
```

## 输出示例

用户输入：

```text
小王最近三个月深蹲重量变化怎么样
```

输出：

```json
{
  "intent": "query_student_recent_status",
  "confidence": 0.91,
  "reason": "用户查询某学员某动作近期趋势。",
  "slots": {
    "student_name": "小王",
    "student_id": null,
    "direct_answer_query": {
      "focus": "exercise_trend",
      "time": {
        "raw_text": "最近三个月",
        "date_text": null,
        "date_range_text": "最近三个月",
        "date_semantic": {
          "type": "date_range",
          "range_type": "recent"
        }
      },
      "exercise_raw_name": "深蹲",
      "standard_exercise_id": null,
      "standard_exercise_name": null,
      "exercise_match_status": "pending",
      "exercise_candidates": []
    },
    "recent_training_records_query": {
      "limit": 3,
      "sort": "training_date_desc",
      "independent_of_direct_answer": true
    }
  },
  "missing_fields": [],
  "needs_clarification": false,
  "clarification_question": null,
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "query_student_recent_status",
  "risk_level": "low"
}
```

## 后端处理顺序

```text
1. LLM 判断 intent = query_student_recent_status。
2. LLM 生成 direct_answer_query。
3. 后端匹配 student_id。
4. 如果涉及动作，后端匹配 standard_exercise_id。
5. 如果涉及训练部位，后端校验 body_parts 是否在固定 8 部位内。
6. 后端执行 direct_answer_query。
7. 后端独立执行 recent_training_records_query，固定 limit = 3。
8. LLM 基于 direct_answer_query 的数据库结果生成 direct_answer。
9. 后端返回 direct_answer + recent_training_records。
```

## 后端动作

```text
ask_clarification
query_student_recent_status
reject
```
