# `update_lesson`：修改课程

## 用户目的

教练想修改一节已经存在的课程。MVP 阶段主要支持单节课程时间改期，后续可扩展到地点、备注、时长、教练等课程实体字段。

不支持：

```text
批量改课
修改训练记录内容
删除课程记录
```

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
把小王今天深蹲改成65kg
小王昨天那节课卧推不是60kg，是65kg
```

训练动作、重量、组数、次数、训练表现等内容属于 `update_training_record`。

## 最小可执行条件

必须满足：

```text
student_name + target_lesson_selector + update_operation
```

时间改期还必须满足：

```text
new_time.date_semantic + new_time.time_semantic
```

同日改期继承规则：若原课程 selector 已表达一个单日日期，而新时间只表达时刻（例如“把小王明天的课改到下午四点”），`new_time.date_semantic` 必须复制原课程的日期语义。此规则只适用于单节 `reschedule_lesson`；原课程日期为范围、原课程日期缺失或新开始时刻缺失时，必须澄清，不能猜测。

目标课程必须能定位到唯一一节课。如果后端查到多节课，必须追问用户选择哪一节。

## 字段结构

```json
{
  "student_name": "string",
  "student_id": "string|null",
  "target_lesson_selector": {
    "time": {},
    "lesson_id": "string|null"
  },
  "update_operation": "reschedule_lesson|update_lesson_duration|update_lesson_location|update_lesson_note|update_lesson_coach",
  "new_time": {},
  "new_location": "string|null",
  "new_note": "string|null",
  "new_coach_name": "string|null"
}
```

`lesson_id`、权威原课程时间、新课程时间和冲突结果都由后端派生。

## 后端处理流程

```text
1. LLM 判断 intent = update_lesson。
2. LLM 抽取 student_name、target_lesson_selector、update_operation 和新值。
3. 后端匹配 student_id。
4. 后端根据 target_lesson_selector 定位原课程。
5. 如果查不到课程，提示未找到。
6. 如果查到多节课程，追问用户选择哪一节。
7. 如果唯一命中课程，后端解析 new_time。
8. 对时间改期，后端沿用原课程时长或使用用户提供的新时长。
9. 检查新时间是否和其他课程冲突，排除当前 lesson_id。
10. 校验通过后执行更新。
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

对象不明确：

```text
你是要修改课程时间，还是修改这节课里的训练记录？
```

## 示例

用户输入：

```text
把小王今天下午3点的课改到明天下午4点
```

LLM 输出：

```json
{
  "intent": "update_lesson",
  "confidence": 0.91,
  "reason": "用户要修改小王一节已安排课程的时间。",
  "slots": {
    "student_name": "小王",
    "student_id": null,
    "target_lesson_selector": {
      "time": {
        "raw_text": "今天下午3点",
        "date_text": "今天",
        "date_range_text": null,
        "time_text": "下午3点",
        "date_semantic": {
          "type": "relative_day",
          "offset_days": 0
        },
        "time_semantic": {
          "period": "afternoon",
          "hour": 3,
          "minute": 0
        }
      },
      "lesson_id": null
    },
    "update_operation": "reschedule_lesson",
    "new_time": {
      "raw_text": "明天下午4点",
      "date_text": "明天",
      "date_range_text": null,
      "time_text": "下午4点",
      "date_semantic": {
        "type": "relative_day",
        "offset_days": 1
      },
      "time_semantic": {
        "period": "afternoon",
        "hour": 4,
        "minute": 0
      },
      "duration_minutes": null
    },
    "new_location": null,
    "new_note": null,
    "new_coach_name": null
  },
  "missing_fields": [],
  "needs_clarification": false,
  "clarification_question": null,
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "resolve_target_lesson",
  "risk_level": "medium"
}
```

用户输入：

```text
把小王明天的课改到下午四点
```

LLM 输出：

```json
{
  "intent": "update_lesson",
  "confidence": 0.91,
  "reason": "用户要将小王明天的一节课改到下午四点。",
  "slots": {
    "student_name": "小王",
    "student_id": null,
    "target_lesson_selector": {
      "time": {
        "raw_text": "明天",
        "date_text": "明天",
        "date_range_text": null,
        "time_text": null,
        "date_semantic": { "type": "relative_day", "offset_days": 1 },
        "time_semantic": null
      },
      "lesson_id": null
    },
    "update_operation": "reschedule_lesson",
    "new_time": {
      "raw_text": "下午四点",
      "date_text": "明天",
      "date_range_text": null,
      "time_text": "下午四点",
      "date_semantic": { "type": "relative_day", "offset_days": 1 },
      "time_semantic": { "period": "afternoon", "hour": 4, "minute": 0 },
      "duration_minutes": null
    },
    "new_location": null,
    "new_note": null,
    "new_coach_name": null
  },
  "missing_fields": [],
  "needs_clarification": false,
  "clarification_question": null,
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "resolve_target_lesson",
  "risk_level": "medium"
}
```

目标课程已唯一定位且校验通过后，后端可进入：

```text
next_action = update_lesson
```

## 后端动作

```text
ask_clarification
resolve_target_lesson
update_lesson
reject
```
