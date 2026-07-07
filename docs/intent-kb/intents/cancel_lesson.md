# `cancel_lesson`：取消课程

## 用户目的

教练想取消一节已经存在的课程。

MVP 阶段只支持：

```text
取消单节课程
```

暂不支持：

```text
取消某天所有课
取消某个学员所有未来课程
批量取消
```

批量取消风险过高，必须追问或拒绝。

## 识别边界

应识别为 `cancel_lesson`：

```text
取消小王今天下午3点的课
小王明天的课取消
把丽姐周五上午的课取消
小王今晚7点不上了
小王今天这节课不约了
```

不应识别为 `cancel_lesson`：

```text
把小王今天下午的课改到明天
小王今天有课吗
删除小王今天的训练记录
```

这些分别属于修改课程、查询课程、删除记录。

## 最小可执行条件

必须满足：

```text
student_name + target_lesson_selector
```

其中 `target_lesson_selector` 必须能让后端定位到唯一一节课。

不能直接进入确认：

```text
取消小王的课
```

原因是缺少时间范围，无法精准定位课程。

## 字段结构

```json
{
  "student_name": "string",
  "student_id": "string|null",
  "target_lesson_selector": {
    "time": {},
    "lesson_id": "string|null"
  },
  "cancel_reason": "string|null"
}
```

`student_id` 和 `lesson_id` 由后端匹配。LLM 不输出权威课程日期时间。

## 后端处理流程

```text
1. LLM 判断 intent = cancel_lesson。
2. LLM 抽取 student_name、target_lesson_selector、cancel_reason。
3. 后端匹配 student_id。
4. 后端根据 target_lesson_selector 查询目标课程。
5. 如果查不到课程，提示未找到。
6. 如果查到多节课程，追问用户选择。
7. 如果唯一命中课程，进入二次确认流程。
8. 用户明确确认后，将课程 status 改为 cancelled。
```

只要能精准定位唯一课程，就进入确认流程；无论定位多明确，都不能直接取消。

## 风险级别

```text
risk_level = high
```

任何 `cancel_lesson` 都必须二次确认。

## 批量取消策略

不支持直接执行：

```text
取消明天所有课
取消小王以后所有课
把今天的课都取消
```

返回：

```text
目前只支持取消单节课程。请先选择要取消哪一节。
```

## 追问与确认策略

缺学员：

```text
你要取消哪位学员的课程？
```

缺日期：

```text
你要取消小王哪一天的课程？
```

缺时间且当天多节课：

```text
小王今天有多节课，请选择要取消哪一节：
1. 10:00-11:00
2. 15:00-16:00
```

找不到课程：

```text
没有找到小王今天下午3点的课程。要不要先查看小王今天的课程？
```

唯一命中课程后确认：

```text
确认取消小王今天 15:00-16:00 的课程吗？
```

## 示例

用户输入：

```text
取消小王今天下午3点的课
```

LLM 输出：

```json
{
  "intent": "cancel_lesson",
  "confidence": 0.93,
  "reason": "用户要取消小王一节已有课程。",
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
    "cancel_reason": null
  },
  "missing_fields": [],
  "needs_clarification": false,
  "clarification_question": null,
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "resolve_target_lesson",
  "risk_level": "high"
}
```

后端查到唯一课程后：

```json
{
  "next_action": "confirm_cancel_lesson",
  "risk_level": "high",
  "needs_confirmation": true,
  "confirmation_question": "确认取消小王今天 15:00-16:00 的课程吗？"
}
```

用户确认后：

```text
next_action = cancel_lesson
```

## 后端动作

```text
ask_clarification
resolve_target_lesson
confirm_cancel_lesson
cancel_lesson
reject
```
