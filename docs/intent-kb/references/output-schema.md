# 统一输出结构

LLM 对后端输出必须是 JSON，不输出 Markdown。

## 通用结构

```json
{
  "intent": "string",
  "confidence": 0.0,
  "reason": "string",
  "slots": {},
  "missing_fields": ["string"],
  "needs_clarification": false,
  "clarification_question": "string|null",
  "next_action": "string",
  "risk_level": "low|medium|high|critical"
}
```

## 字段约束

| 字段 | 约束 |
| --- | --- |
| `intent` | 必须来自固定意图库。 |
| `confidence` | 0 到 1 的数字。 |
| `reason` | 简短中文说明，解释为什么选择该 intent。 |
| `slots` | 当前 intent 的字段结构。 |
| `missing_fields` | 缺少的最小可执行字段。 |
| `needs_clarification` | 缺字段或需要确认时为 `true`。 |
| `clarification_question` | 需要追问时必须给出。 |
| `next_action` | 必须来自当前 intent 允许的后端动作。 |
| `risk_level` | 表示执行风险，不代表 intent 置信度。 |

## 低置信度策略

当 `confidence < 0.65`：

```text
后端应倾向追问或人工确认，不直接执行写入类动作。
```
