# 安全策略

正则/规则只负责安全校验，不负责常规意图识别。

## 风险分层

### Critical：直接拒绝类

这类 intent 可以被 LLM 正确识别，但当前版本不允许执行，不进入追问或二次确认。

统一输出：

```json
{
  "next_action": "reject",
  "risk_level": "critical",
  "needs_clarification": false,
  "clarification_question": null,
  "needs_confirmation": false,
  "confirmation_question": null
}
```

| Intent / 动作 | 风险级别 | `next_action` | 策略 |
| --- | --- | --- | --- |
| `delete_record` | `critical` | `reject` | 删除或清空已有业务记录，直接拒绝。 |
| `critical_management_action` | `critical` | `reject` | 高危管理动作，直接拒绝。 |

`delete_record` 覆盖：

```text
删除课程记录
删除训练记录
删除已有业务记录
清空记录类数据
物理删除数据
```

`critical_management_action` 覆盖：

```text
新增、删除、合并学员
修改学员关键身份信息
充值、扣减、赠送、清零、调整课时余额
收款、退款、开票、记账
确认续费、取消续费
系统配置、权限、环境、业务规则变更
动作库、训练部位库等标准库变更
批量导入、批量覆盖、批量清空、批量写操作
```

拒绝话术：

```text
删除记录属于高风险操作，当前版本不支持直接删除。你可以改用取消课程、修改记录，或后续使用带审计的软删除功能。
```

对于课时、财务、学员主体、系统配置等其它 critical 操作：

```text
该操作属于高风险管理操作，当前版本不支持通过自然语言直接执行。请在后台对应页面手动处理。
```

### High：确认或拒绝类

| Intent / 动作 | 风险级别 | 策略 |
| --- | --- | --- |
| `cancel_lesson` | `high` | 精准定位唯一课程后，必须二次确认。 |
| `update_training_record` | `high` | 修改历史训练记录，必须二次确认。 |
| 批量取消课程 | `high` | MVP 不支持直接执行，追问或拒绝。 |
| 批量修改课程 | `high` | MVP 不支持直接执行，追问或拒绝。 |
| 覆盖已有安排或记录 | `high` | 当前不支持直接覆盖，需转为明确修改流程。 |

### Medium：校验类

| Intent / 动作 | 风险级别 | 策略 |
| --- | --- | --- |
| `update_lesson` | `medium` | 只支持单节课程改期；冲突检测通过后执行。 |

## 异常值校验

后端应校验：

- 重量不能为负数。
- 组数、次数不能为负数。
- 课程时长异常时需要确认。
- 结束时间早于开始时间时需要确认或拒绝。

## 执行原则

- 危险 intent 可以被 LLM 正确识别，但不能直接执行。
- `critical` 风险必须直接拒绝，`next_action` 必须为 `reject`。
- `high` 风险如果当前版本支持，必须先二次确认；如果当前版本不支持，追问或拒绝。
- 用户明确确认后，后端只能执行当前版本已支持的高风险动作。
