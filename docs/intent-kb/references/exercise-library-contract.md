# 动作库匹配契约

动作库用于把用户自然语言动作名标准化，支持后续统计分析。

## 分工

LLM 只抽取：

- `raw_text`
- `raw_name`
- `weight`
- `weight_unit`
- `sets`
- `reps`
- `reps_text`
- `note`

后端负责：

```text
raw_name -> standard_exercise_id
```

## 动作匹配状态

| 状态 | 含义 |
| --- | --- |
| `matched` | 明确匹配到标准动作。 |
| `ambiguous` | 多个候选动作，需要用户选择。 |
| `unmatched_with_candidates` | 没有明确命中，但有相似候选，需要用户确认。 |
| `unmatched` | 动作库没有明显候选，需要用户手动选择或创建别名。 |
| `pending` | 尚未执行动作库匹配。 |

## 候选动作

匹配不明确时，后端应返回候选：

```json
{
  "exercise_candidates": [
    {
      "exercise_id": "ex_001",
      "name": "坐姿绳索面拉",
      "match_score": 0.86
    }
  ]
}
```

## 统计规则

后续统计分析只使用 `standard_exercise_id`，不直接按 `raw_name` 统计。
