# `critical_management_action`：高危管理动作

## 用户目的

用户要求执行当前版本不允许通过自然语言直接完成的高危管理操作。

这类请求不是 `unknown`。系统能识别用户想做什么，但由于涉及课时权益、财务、学员主数据、系统配置、标准库或批量破坏性变更，必须直接拒绝。

## 应识别为 `critical_management_action`

```text
给小王充10节课
扣掉小王2节课
把小王剩余课时改成20节
新增一个学员小王
删除学员小王
合并小王和王小
修改小王手机号
小王退款500
给张三开发票
修改教练权限
把深蹲从动作库里删掉
批量导入这些学员
把所有学员数据清空
```

## 不应识别为 `critical_management_action`

```text
删除小王今天训练记录 -> delete_record
取消小王今天下午3点的课 -> cancel_lesson
把小王今天深蹲改成65kg -> update_training_record
小王还有几节课 -> unknown 或未来课时查询 intent
帮小王制定训练计划 -> unknown 或未来训练计划 intent
```

## 字段结构

```json
{
  "action_category": "lesson_balance|finance|student_management|system_config|library_management|bulk_operation|other_critical",
  "operation_text": "string",
  "target_student_name": "string|null",
  "amount_text": "string|null",
  "quantity_text": "string|null",
  "raw_object_text": "string|null"
}
```

字段说明：

| 字段 | 说明 |
| --- | --- |
| `action_category` | 高危动作类别。 |
| `operation_text` | 用户原话中的动作，例如“充值”“退款”“新增学员”。 |
| `target_student_name` | 用户明确提到的学员姓名。 |
| `amount_text` | 金额原文，例如“500”。 |
| `quantity_text` | 课时或数量原文，例如“10节课”。 |
| `raw_object_text` | 被操作对象原文。 |

## 输出规则

固定输出：

```text
missing_fields = []
needs_clarification = false
clarification_question = null
needs_confirmation = false
confirmation_question = null
next_action = reject
risk_level = critical
```

不追问、不二次确认、不进入执行分支。

## 输出示例

用户输入：

```text
给小王充10节课
```

输出：

```json
{
  "intent": "critical_management_action",
  "confidence": 0.94,
  "reason": "用户要求调整学员课时余额，属于权益和财务相关的高危管理动作，当前版本不允许执行。",
  "slots": {
    "action_category": "lesson_balance",
    "operation_text": "充课",
    "target_student_name": "小王",
    "amount_text": null,
    "quantity_text": "10节课",
    "raw_object_text": "小王10节课"
  },
  "missing_fields": [],
  "needs_clarification": false,
  "clarification_question": null,
  "needs_confirmation": false,
  "confirmation_question": null,
  "next_action": "reject",
  "risk_level": "critical"
}
```

## 拒绝话术

```text
该操作属于高风险管理操作，当前版本不支持通过自然语言直接执行。请在后台对应页面手动处理。
```

## 后端动作

```text
reject
```
