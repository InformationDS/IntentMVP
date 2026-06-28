# 标准训练部位库

标准训练部位固定为 8 个。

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

## 规则

- 一次训练可以包含多个训练部位。
- 标准训练部位只能来自固定 8 个。
- “上肢”“下肢”“全身”“塑形”“功能训练”等笼统表达不能直接写入标准部位。
- 笼统表达必须追问用户具体部位，除非已经有完整且标准化的动作明细。
- 如果动作已匹配到标准动作，可以根据动作库中标准动作绑定的部位派生 `body_parts`。

## 来源

`body_parts.source` 可以是：

- `user_confirmed`：用户明确表达或确认。
- `exercise_library`：根据标准动作库派生。
