# `update_lesson`：修改课程时间

## 用户目的

教练想把一节已经存在的课程改到新的日期或时间。

MVP 阶段只支持：

```text
单节课程时间改期
```

不支持：

```text
修改地点
修改备注
修改训练主题
批量改课
```

这些后续可扩展为其它更新类型。

## 识别边界

应识别为 `update_lesson`：

```text
把小王今天下午3点的课改到明天下午4点
小王明天的课改到晚上7点
把丽姐周五的课提前到上午10点
小王今天下午的课推迟到晚上8点
把小王6月30日15点的课改到7月1日16点
```

不应识别为 `update_lesson`：

```text
给小王安排明天的课
取消小王今天下午的课
小王今天的课几点
把小王今天训练记录改一下
```

这些分别属于安排课程、取消课程、查询课程或未来训练记录修改。

## 最小可执行条件

必须满足：

```text
student_name + target_lesson_selector + new_lesson_time
```

其中：

```text
target_lesson_selector
用于定位原课程。

new_lesson_time
用于确定新课程时间。
```

### target_lesson_selector 要求

目标课程必须能定位到唯一一节课。

可以通过：

```text
student_name + original_date + original_start_time
```

也可以先通过：

```text
student_name + original_date
```

如果后端查到当天只有一节课，可以自动定位；如果查到多节课，必须追问用户选择哪一节。

### new_lesson_time 要求

必须明确新日期和新开始时间：

```text
new_lesson_date + new_start_time
```

如果只说“改到明天”，缺新开始时间，必须追问。

如果只说“改到晚上7点”，缺新日期，必须追问。

## 字段结构

```json
{
  "student_name": "string",
  "student_id": "string|null",

  "target_lesson_selector": {
    "original_date_text": "string|null",
    "original_time_text": "string|null",

    "original_lesson_date": "YYYY-MM-DD|null",
    "original_start_time": "HH:mm|null",

    "lesson_id": "string|null"
  },

  "new_time": {
    "new_date_text": "string|null",
    "new_start_time_text": "string|null",
    "new_end_time_text": "string|null",
    "new_duration_text": "string|null",

    "new_lesson_date": "YYYY-MM-DD|null",
    "new_start_time": "HH:mm|null",
    "new_end_time": "HH:mm|null",

    "new_start_at": "ISO datetime|null",
    "new_end_at": "ISO datetime|null",
    "new_duration_minutes": "number|null"
  }
}
```

## 字段说明

| 字段 | 来源 | 说明 |
| --- | --- | --- |
| `student_name` | LLM 抽取 | 学员自然语言姓名。 |
| `student_id` | 后端匹配 | 不由 LLM 决定，由数据库学员表匹配。 |
| `target_lesson_selector` | LLM 抽取/后端补齐 | 用于定位原课程。 |
| `lesson_id` | 后端查询 | 后端查到唯一课程后填入。 |
| `new_time` | LLM 抽取/后端解析 | 新课程时间。 |
| `new_end_time` | LLM 抽取/后端计算 | 用户明确提供时使用；否则沿用原课程时长。 |
| `new_duration_minutes` | 后端计算 | 用户未提供新时长时，沿用原课程时长；原课程无时长时 fallback 到 60 分钟。 |

## 后端处理流程

```text
1. LLM 判断 intent = update_lesson。
2. LLM 抽取 student_name、target_lesson_selector、new_time。
3. 后端匹配 student_id。
4. 后端根据 target_lesson_selector 查询原课程。
5. 如果查不到课程，提示未找到。
6. 如果查到多节课程，追问用户选择哪一节。
7. 如果唯一命中课程，解析 new_lesson_date + new_start_time。
8. 如果用户没说新结束时间或新时长，沿用原课程时长。
9. 计算 new_start_at / new_end_at。
10. 检查新时间是否和其他课程冲突，排除当前 lesson_id。
11. 无冲突后，原地更新该课程时间字段。
```

冲突判断：

```text
new.start_at < existing.end_at
AND
new.end_at > existing.start_at
AND
existing.lesson_id != current_lesson_id
```

## 风险级别

```text
risk_level = medium
```

原因：该 intent 会修改已有课程，但不是删除。

批量改课不在 MVP 支持范围内。如果用户表达批量修改：

```text
把明天所有课都改到晚上
```

应追问或拒绝：

```text
目前只支持修改单节课程，请先选择要修改哪一节。
```

## 追问策略

缺学员：

```text
你要修改哪位学员的课程？
```

缺原课程日期：

```text
你要修改小王哪一天的课程？
```

缺原课程时间且当天多节课：

```text
小王今天有多节课，请选择要修改哪一节：
1. 10:00-11:00
2. 15:00-16:00
```

缺新日期：

```text
要改到哪一天？
```

缺新开始时间：

```text
要改到几点开始？
```

只说新日期：

```text
明天几点开始？
```

只说新开始时间：

```text
是改到哪一天的晚上7点？
```

新时间与其他课程冲突：

```text
这个时间和已有课程冲突：李雷 19:00-20:00。请换一个时间。
```

找不到原课程：

```text
没有找到小王今天下午3点的课程。要不要先查看小王今天的课程？
```

## 示例

用户输入：

```text
把小王今天下午3点的课改到明天下午4点
```

LLM 输出候选：

```json
{
  "intent": "update_lesson",
  "slots": {
    "student_name": "小王",
    "target_lesson_selector": {
      "original_date_text": "今天",
      "original_time_text": "下午3点",
      "original_lesson_date": null,
      "original_start_time": null,
      "lesson_id": null
    },
    "new_time": {
      "new_date_text": "明天",
      "new_start_time_text": "下午4点",
      "new_end_time_text": null,
      "new_duration_text": null,
      "new_lesson_date": null,
      "new_start_time": null,
      "new_end_time": null,
      "new_start_at": null,
      "new_end_at": null,
      "new_duration_minutes": null
    }
  },
  "missing_fields": [],
  "needs_clarification": false,
  "next_action": "update_lesson_time",
  "risk_level": "medium"
}
```

后端补齐：

```text
student_id
lesson_id
original_lesson_date
original_start_time
new_lesson_date
new_start_time
new_end_time
new_start_at
new_end_at
new_duration_minutes
```

## 后端动作

```text
ask_clarification
find_target_lesson
update_lesson_time
reject
```
