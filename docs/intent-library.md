# 意图库设计

本文档记录 LLM 需要套用的固定业务意图、字段结构、追问策略和后端计算边界。

核心分工：

- LLM 负责判断用户自然语言属于哪个 intent，并抽取用户原话中的槽位。
- 后端负责解析时间、补默认值、计算派生字段、判断排课冲突、写入数据库。
- 正则/规则只负责危险动作、异常值和执行前保护，不负责常规意图识别。

## `schedule_lesson`：安排课程

### 用户目的

教练想给某个学员新增一节课程或训练预约。

### 最小可执行条件

必须同时满足：

- `student_name` 明确。
- `lesson_date` 明确到具体日期。
- `start_time` 明确到具体开始时间。

如果缺少任意一项，`next_action` 必须是 `ask_clarification`，不能直接创建课程。

### 字段结构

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

### 字段说明

| 字段 | 来源 | 说明 |
| --- | --- | --- |
| `student_name` | LLM 抽取 | 学员自然语言姓名，必须有。 |
| `student_id` | 后端匹配 | 不由 LLM 决定，由数据库学员表匹配。 |
| `date_text` | LLM 抽取 | 用户原始日期表达，例如“今天”“明天”“周五”。 |
| `start_time_text` | LLM 抽取 | 用户原始开始时间表达，例如“下午3点”。 |
| `end_time_text` | LLM 抽取 | 用户原始结束时间表达，例如“到4点半”。 |
| `duration_text` | LLM 抽取 | 用户原始时长表达，例如“90分钟”“一个半小时”。 |
| `lesson_date` | 后端权威解析 | 标准日期，格式 `YYYY-MM-DD`。LLM 可以给候选值，但以后端解析为准。 |
| `start_time` | 后端权威解析 | 标准开始时间，格式 `HH:mm`。 |
| `end_time` | 后端计算/解析 | 标准结束时间，格式 `HH:mm`。 |
| `start_at` | 后端计算 | 完整开始时间点，用于排课冲突判断。 |
| `end_at` | 后端计算 | 完整结束时间点，用于排课冲突判断。 |
| `duration_minutes` | 后端计算 | 根据 `start_at` 和 `end_at` 计算；若未提供结束时间或时长，默认 60 分钟。 |
| `lesson_units` | 后端计算 | 课时数，按业务规则从 `duration_minutes` 计算。 |
| `lesson_topic` | LLM 抽取 | 训练主题，例如“臀腿”“胸背”“拉伸”。 |
| `location` | LLM 抽取 | 上课地点。 |
| `coach_name` | 默认/后端 | 默认当前登录教练，用户明确指定时可抽取。 |
| `note` | LLM 抽取 | 备注，例如伤病、注意事项、临时要求。 |

### 默认值与计算规则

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

规则含义：

- 最低 1 课时。
- 每 30 分钟计 0.5 课时。
- 不满 30 分钟也按 0.5 课时向上取整。

示例：

| 时长 | 课时 |
| --- | --- |
| 30 分钟 | 1 |
| 45 分钟 | 1 |
| 60 分钟 | 1 |
| 61 分钟 | 1.5 |
| 75 分钟 | 1.5 |
| 90 分钟 | 1.5 |
| 91 分钟 | 2 |

### 冲突判断

排课冲突以后端计算后的完整时间点为准：

```text
new.start_at < existing.end_at
AND
new.end_at > existing.start_at
```

`lesson_date` 和 `start_time` 可以用于查询优化和 UI 展示，但冲突判断以 `start_at` / `end_at` 为准。

### 追问策略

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

### 示例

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

## `record_training`：记录训练

### 用户目的

教练记录某个学员某天已经完成的训练内容，包括训练部位、动作明细、强度、完成度、技术提示、问题和总结。

### 识别边界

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

### 最小可执行条件

训练记录本身必须满足：

```text
student_name + training_date + training_content
```

其中 `training_content` 至少包含一个：

```text
已确认的 body_parts
summary
intensity
completion_percent
coaching_cues
完整且已标准化的 exercises
```

`training_date` 必须明确。没有日期时，`next_action` 必须是 `ask_clarification`。

如果用户输入里出现任何具体动作，则所有动作都必须满足：

```text
raw_name + weight + sets + reps + standard_exercise_id
```

否则不能创建训练记录，必须追问。

### 标准训练部位库

标准训练部位固定为 8 个：

```json
[
  { "body_part_id": "chest", "name": "胸" },
  { "body_part_id": "back", "name": "背" },
  { "body_part_id": "shoulder", "name": "肩" },
  { "body_part_id": "leg", "name": "腿" },
  { "body_part_id": "core", "name": "核心" },
  { "body_part_id": "biceps", "name": "二头" },
  { "body_part_id": "triceps", "name": "三头" },
  { "body_part_id": "glutes", "name": "臀" }
]
```

允许一次训练包含多个部位。

### 字段结构

```json
{
  "student_name": "string",
  "student_id": "string|null",

  "date_text": "string|null",
  "training_date": "YYYY-MM-DD|null",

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

      "exercise_candidates": [
        {
          "exercise_id": "string",
          "name": "string",
          "match_score": "number"
        }
      ],

      "weight": "number|null",
      "weight_unit": "kg|lb|null",
      "sets": "number|null",
      "reps": "number|null",
      "reps_text": "string|null",

      "note": "string|null"
    }
  ],

  "highlights": ["string"],
  "intensity": "string|null",
  "completion_percent": "number|null",

  "coaching_cues": ["string"],
  "problems": ["string"],
  "summary": "string|null",

  "raw_text": "string"
}
```

### 字段说明

| 字段 | 来源 | 说明 |
| --- | --- | --- |
| `student_name` | LLM 抽取 | 学员自然语言姓名，必须有。 |
| `student_id` | 后端匹配 | 不由 LLM 决定，由数据库学员表匹配。 |
| `date_text` | LLM 抽取 | 用户原始日期表达，例如“6.22”“今天”。 |
| `training_date` | 后端权威解析 | 标准日期，格式 `YYYY-MM-DD`，必须有。 |
| `lesson_sequence` | LLM 抽取 | 课程序号，例如“第14节”。 |
| `title` | LLM 抽取 | 原始标题，例如“第14节课程总结”。 |
| `raw_training_topic` | LLM 抽取 | 用户原始训练主题，例如“上肢训练”“臀腿训练”。 |
| `body_parts` | LLM 抽取/后端派生 | 标准训练部位，只能来自固定 8 个部位。 |
| `body_part_match_status` | 后端校验 | 训练部位匹配状态。 |
| `warmup` | LLM 抽取 | 热身内容。 |
| `exercises` | LLM 抽取/后端匹配 | 动作明细。 |
| `highlights` | LLM 抽取 | 训练亮点。 |
| `intensity` | LLM 抽取 | 本节课强度，例如“中强度”。 |
| `completion_percent` | LLM 抽取 | 完成度数字，例如 `90`。 |
| `coaching_cues` | LLM 抽取 | 技术提示、动作注意事项。 |
| `problems` | LLM 抽取 | 真实问题、风险点或待改善事项。 |
| `summary` | LLM 抽取 | 今日总结。 |
| `raw_text` | 原始输入 | 用户原始完整输入。 |

### 训练部位规则

用户明确说出标准部位：

```text
胸、背、肩、腿、核心、二头、三头、臀
```

可以写入 `body_parts`，来源为 `user_confirmed`。

用户使用笼统部位表达：

```text
上肢训练
下肢训练
全身训练
塑形训练
功能训练
综合训练
```

如果没有完整动作明细，必须追问具体部位，不能由后端正则自动展开。

追问示例：

```text
这次“上肢训练”具体练了哪些部位？可选：胸、背、肩、二头、三头。
```

如果用户使用笼统部位，但同时提供完整动作明细：

```text
先确认每个动作的 standard_exercise_id。
再根据动作库中标准动作绑定的部位，派生 body_parts，来源为 exercise_library。
```

训练部位只能来自：

- 用户明确确认的标准 8 部位。
- 动作库中标准动作绑定的部位。

不得通过正则或后端硬编码把“上肢”“下肢”“全身”等笼统词自动转换为标准部位。

### 动作明细规则

只要用户输入中出现具体动作，就必须完整处理动作明细。

每个动作最低要求：

```text
raw_name + weight + sets + reps
```

并且后端必须匹配到：

```text
standard_exercise_id
```

否则不能创建训练记录。

LLM 只负责抽取：

```text
raw_text
raw_name
weight
weight_unit
sets
reps
reps_text
note
```

后端负责：

```text
raw_name -> 动作库标准动作匹配 -> standard_exercise_id
```

动作匹配状态：

| 状态 | 含义 |
| --- | --- |
| `matched` | 明确匹配到标准动作。 |
| `ambiguous` | 多个候选动作，需要用户选择。 |
| `unmatched_with_candidates` | 没有明确命中，但有相似候选，需要用户确认。 |
| `unmatched` | 动作库没有明显候选，需要用户手动选择或创建别名。 |
| `pending` | 尚未执行动作库匹配。 |

如果动作库匹配不明确，必须提取动作库里可能的标准名称，并追问用户选择。

追问示例：

```text
“坐姿面拉”可能对应多个标准动作，请选择一个后我再记录：
1. 坐姿绳索面拉
2. 站姿绳索面拉
3. 弹力带面拉
```

如果完全没有候选：

```text
动作库里没有找到“坐姿面拉”的对应动作。需要选择已有标准动作，还是把它作为新动作别名加入动作库？
```

后续统计分析只使用 `standard_exercise_id`，不直接按 `raw_name` 统计。

### 追问策略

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

动作缺重量：

```text
坐姿面拉使用多少重量？
```

动作缺组数：

```text
坐姿面拉做了几组？
```

动作缺次数：

```text
坐姿面拉每组做了多少次？
```

多个动作缺字段：

```text
这几个动作还缺完整明细：坐姿面拉缺重量；哑铃侧平举缺组数和次数。请补充后我再记录。
```

动作库匹配不明确：

```text
“坐姿面拉”可能对应多个标准动作，请选择一个后我再记录。
```

### 后端处理顺序

```text
1. LLM 判断 intent = record_training，并抽取候选槽位。
2. 后端解析 training_date。
3. 后端匹配 student_id。
4. 如果有 exercises，逐个校验 raw_name + weight + sets + reps。
5. 后端用动作库匹配 standard_exercise_id。
6. 如果动作匹配成功，从动作库读取 body_parts。
7. 如果没有动作，但有 raw_training_topic，检查是否为标准 8 部位。
8. 如果是笼统部位，追问用户具体部位。
9. 字段完整后 create_training_record。
```

### 示例

用户输入：

```text
6.22丽姐第14节课程总结:
上肢训练
哑铃俯身飞鸟2kg4组×15次
坐姿面拉25kg4组×15次
本节课力量强度：中强度
本节课完成度:90%
今日总结: 本次训练专门针对上肢短板设计。
```

LLM 输出候选：

```json
{
  "intent": "record_training",
  "slots": {
    "student_name": "丽姐",
    "date_text": "6.22",
    "training_date": null,
    "lesson_sequence": 14,
    "title": "第14节课程总结",
    "raw_training_topic": "上肢训练",
    "body_parts": [],
    "body_part_match_status": "pending",
    "warmup": null,
    "exercises": [
      {
        "raw_text": "哑铃俯身飞鸟2kg4组×15次",
        "raw_name": "哑铃俯身飞鸟",
        "standard_exercise_id": null,
        "standard_exercise_name": null,
        "exercise_match_status": "pending",
        "exercise_candidates": [],
        "weight": 2,
        "weight_unit": "kg",
        "sets": 4,
        "reps": 15,
        "reps_text": "15",
        "note": null
      }
    ],
    "highlights": [],
    "intensity": "中强度",
    "completion_percent": 90,
    "coaching_cues": [],
    "problems": [],
    "summary": "本次训练专门针对上肢短板设计。",
    "raw_text": "..."
  },
  "missing_fields": [],
  "needs_clarification": false,
  "next_action": "match_exercises"
}
```

后端完成动作库匹配后：

```text
1. 根据 date_text 解析 training_date。
2. 根据 student_name 匹配 student_id。
3. 根据 raw_name 匹配 standard_exercise_id。
4. 根据标准动作读取 body_parts。
5. 如果所有动作字段完整且动作库匹配明确，则 create_training_record。
6. 如果任一动作缺字段或动作库匹配不明确，则 ask_clarification。
```

### 后端动作

可能的 `next_action`：

```text
ask_clarification
match_exercises
create_training_record
reject
```

## `query_schedule`：查询课程安排

### 用户目的

教练查询课程数量、课程列表、某个学员在某个时间段是否有课，或某个学员的上次课、下次课。

### 识别边界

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

这些分别属于安排课程、记录训练、取消课程、修改课程。

### 最小可执行条件

必须满足至少一个可执行查询范围：

```text
date_range
student_name + date_range
student_name + query_type = next_lesson
student_name + query_type = previous_lesson
```

可直接执行：

```text
今天有多少节课
小王今天有课吗
小王这周有课吗
小王下次课是什么时候
小王上次课是什么时候
```

不可直接执行：

```text
小王有课吗
还有课吗
```

原因是没有明确时间范围，也不是“上次课/下次课”查询，必须追问。

### 字段结构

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

### 字段说明

| 字段 | 来源 | 说明 |
| --- | --- | --- |
| `student_name` | LLM 抽取 | 学员自然语言姓名。 |
| `student_id` | 后端匹配 | 不由 LLM 决定，由数据库学员表匹配。 |
| `date_text` | LLM 抽取 | 用户原始日期表达，例如“今天”“明天”。 |
| `date_range_text` | LLM 抽取 | 用户原始时间范围表达，例如“这周”“下周”“6月”。 |
| `start_date` | 后端权威解析 | 查询开始日期，格式 `YYYY-MM-DD`。 |
| `end_date` | 后端权威解析 | 查询结束日期，格式 `YYYY-MM-DD`。 |
| `time_of_day_text` | LLM 抽取 | 用户原始日内时间表达，例如“下午”“晚上”。 |
| `start_time` | 后端权威解析 | 日内开始时间，格式 `HH:mm`。 |
| `end_time` | 后端权威解析 | 日内结束时间，格式 `HH:mm`。 |
| `query_type` | LLM 判断 | 查询类型。 |
| `status_filter` | 默认/LLM 抽取 | 默认 `scheduled`，用户明确查询历史/取消课时可变化。 |
| `coach_name` | 默认/LLM 抽取 | 默认当前登录教练，用户明确指定时可抽取。 |

### 查询类型

| `query_type` | 含义 | 示例 |
| --- | --- | --- |
| `count` | 查询数量 | 今天有多少节课 |
| `list` | 查询列表 | 今天有哪些课 |
| `existence` | 查询某学员某时间范围是否有课 | 小王今天有课吗 |
| `next_lesson` | 查询某学员下一节课 | 小王下次课是什么时候 |
| `previous_lesson` | 查询某学员上一节课 | 小王上次课是什么时候 |

### 默认策略

当前登录教练：

```text
默认查询当前登录教练。
```

课程状态：

```text
默认查询 scheduled，不包含 cancelled。
```

时间范围：

```text
不能随意默认。
```

例如：

```text
小王有课吗
```

不能默认查未来课程，必须追问时间范围。

### 追问策略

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

### 示例

用户输入：

```text
今天有多少节课
```

可执行结构：

```json
{
  "intent": "query_schedule",
  "slots": {
    "student_name": null,
    "date_text": "今天",
    "date_range_text": "今天",
    "start_date": "2026-06-27",
    "end_date": "2026-06-27",
    "time_of_day_text": null,
    "start_time": null,
    "end_time": null,
    "query_type": "count",
    "status_filter": "scheduled",
    "coach_name": null
  },
  "missing_fields": [],
  "needs_clarification": false,
  "next_action": "query_schedule_count"
}
```

用户输入：

```text
小王有课吗
```

不可执行结构：

```json
{
  "intent": "query_schedule",
  "slots": {
    "student_name": "小王",
    "date_text": null,
    "date_range_text": null,
    "query_type": "existence",
    "status_filter": "scheduled"
  },
  "missing_fields": ["date_range"],
  "needs_clarification": true,
  "clarification_question": "你想查小王哪一天或哪个时间段的课程？",
  "next_action": "ask_clarification"
}
```

### 后端动作

可能的 `next_action`：

```text
ask_clarification
query_schedule_count
query_schedule_list
query_student_lesson_existence
query_student_next_lesson
query_student_previous_lesson
reject
```

## `query_student_recent_status`：查询学员近期状态

### 用户目的

教练查询某个学员的训练状态、训练表现、动作历史、近期趋势或训练记录。系统固定返回两部分：

- `direct_answer`：针对用户具体问题的回答。
- `recent_training_records`：该学员最近 3 次训练记录。

### 识别边界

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

这些分别属于课程查询、课程余额、安排课程或训练计划生成。

### 核心输出结构

返回结构固定包含：

```json
{
  "direct_answer": {},
  "recent_training_records": []
}
```

`direct_answer`：

```text
根据用户具体问题变化，由 LLM 基于数据库查询结果生成回答。
```

`recent_training_records`：

```text
固定查询该学员最近 3 次训练记录。
不受用户问题的 focus、时间范围、动作筛选影响。
不足 3 次就返回实际数量。
0 次才返回空数组。
```

### 最小可执行条件

必须满足：

```text
student_name
```

如果用户问具体动作相关问题，还需要：

```text
exercise_raw_name
```

动作名必须经过动作库标准化：

```text
LLM 抽取 exercise_raw_name。
后端匹配 standard_exercise_id。
匹配不明确时，必须向用户展示候选动作并追问。
```

### 字段结构

```json
{
  "student_name": "string",
  "student_id": "string|null",

  "direct_answer_query": {
    "focus": "overall|progress|completion|intensity|body_part|exercise_last_record|exercise_trend|recent_records",
    "date_range_text": "string|null",
    "start_date": "YYYY-MM-DD|null",
    "end_date": "YYYY-MM-DD|null",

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
    "exercise_candidates": [
      {
        "exercise_id": "string",
        "name": "string",
        "match_score": "number"
      }
    ]
  },

  "recent_training_records_query": {
    "limit": 3,
    "sort": "training_date_desc",
    "independent_of_direct_answer": true
  }
}
```

### `focus` 用法

`focus` 是 `direct_answer` 的查询路由字段。

它不是给用户看的内容，而是 LLM 输出给后端，用来决定：

```text
direct_answer 这一部分该查什么数据、怎么组织回答。
```

处理流程：

```text
用户自然语言
-> LLM 判断 focus
-> 后端根据 focus 选择查询模板
-> LLM 根据查询结果生成 direct_answer
```

`recent_training_records` 不看 `focus`，永远固定查最近 3 次训练。

### `focus` 类型

| `focus` | 含义 | 示例 | 后端查询方向 |
| --- | --- | --- | --- |
| `overall` | 综合近期状态 | 小王最近怎么样 | 最近训练记录、完成度、强度、问题、总结 |
| `progress` | 进步情况 | 小王最近有没有进步 | 近期训练指标、动作表现、完成度变化 |
| `completion` | 完成度情况 | 小王最近完成度怎么样 | 训练记录中的完成度字段 |
| `intensity` | 训练强度情况 | 小王最近强度如何 | 训练记录中的强度字段 |
| `body_part` | 某训练部位情况 | 小王最近练腿怎么样 | 指定标准训练部位相关训练记录 |
| `exercise_last_record` | 某动作上次记录 | 小王上次深蹲多少kg | 该标准动作最近一次记录 |
| `exercise_trend` | 某动作趋势 | 小王最近三个月深蹲重量变化怎么样 | 指定时间范围内该动作历史记录 |
| `recent_records` | 只看最近训练记录 | 看一下小王最近训练记录 | 最近训练记录列表 |

### 默认策略

如果用户没说时间范围：

```text
direct_answer 默认使用近期训练数据。
```

如果用户明确说“最近三个月”：

```text
direct_answer 使用该时间范围。
```

不管 `direct_answer` 使用什么时间范围：

```text
recent_training_records 始终固定查最近 3 次训练。
```

### 训练部位与动作规则

涉及训练部位时：

```text
body_parts 只能使用固定 8 个标准部位：
胸、背、肩、腿、核心、二头、三头、臀。
```

笼统部位必须追问：

```text
你想看哪个具体训练部位？可选：胸、背、肩、腿、核心、二头、三头、臀。
```

涉及动作时：

```text
LLM 只抽取 exercise_raw_name。
后端使用动作库匹配 standard_exercise_id。
后续查询必须基于 standard_exercise_id。
```

如果动作名匹配不明确：

```text
“深蹲”可能对应多个标准动作，请选择一个后我再查询：
1. 高杠深蹲
2. 低杠深蹲
3. 箱式深蹲
```

### 追问策略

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

### 查询计划示例

用户输入：

```text
小王上次深蹲多少kg
```

查询计划：

```json
{
  "intent": "query_student_recent_status",
  "slots": {
    "student_name": "小王",
    "direct_answer_query": {
      "focus": "exercise_last_record",
      "date_range_text": null,
      "start_date": null,
      "end_date": null,
      "raw_training_topic": null,
      "body_parts": [],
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
  "next_action": "query_student_recent_status"
}
```

用户输入：

```text
小王最近三个月深蹲重量变化怎么样
```

查询计划：

```json
{
  "intent": "query_student_recent_status",
  "slots": {
    "student_name": "小王",
    "direct_answer_query": {
      "focus": "exercise_trend",
      "date_range_text": "最近三个月",
      "start_date": null,
      "end_date": null,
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
  "next_action": "query_student_recent_status"
}
```

### 返回结果示例

```json
{
  "direct_answer": {
    "answer": "小王上次深蹲是 60kg，做了 5 组，每组 5 次。",
    "source_records": ["record_001"]
  },
  "recent_training_records": [
    {
      "record_id": "record_001",
      "training_date": "2026-06-20",
      "body_parts": ["腿", "臀"],
      "summary": "臀腿训练，完成度90%",
      "exercises": ["深蹲 60kg 5组5次"]
    }
  ]
}
```

如果没有任何近期训练记录：

```json
{
  "direct_answer": {
    "answer": "没有找到小王的近期训练记录，因此无法判断最近训练状态。",
    "source_records": []
  },
  "recent_training_records": []
}
```

### 后端处理顺序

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

### 后端动作

可能的 `next_action`：

```text
ask_clarification
query_student_recent_status
reject
```
