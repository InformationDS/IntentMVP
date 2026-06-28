# 共享业务规则

适用于所有 intent。

## LLM 与后端分工

- LLM 负责判断 intent、抽取用户原话中的槽位、给出缺字段追问。
- 后端负责解析时间、匹配学员、匹配动作库、计算派生字段、校验安全规则、读写数据库。
- LLM 不直接写数据库。
- LLM 不直接决定数据库主键类字段，例如 `student_id`、`standard_exercise_id`。

## 学员匹配

- LLM 只抽取 `student_name`。
- `student_id` 由后端根据数据库学员表匹配。
- 学员匹配不到或多候选时，必须追问用户确认。

## 执行前校验

后端必须校验：

- intent 是否在意图库中。
- slots 是否满足当前 intent 的最小可执行条件。
- `missing_fields` 与 `needs_clarification` 是否一致。
- 危险动作是否需要二次确认。
- 标准库字段是否来自允许集合。

## 追问原则

- 缺最小可执行字段时，`next_action` 必须是 `ask_clarification`。
- 追问应尽量只问缺失字段，不重复询问已明确字段。
- 多个字段缺失时，可以合并追问，但要列清楚缺什么。

## 数据来源原则

后续统计分析只能使用标准化字段：

- 学员使用 `student_id`。
- 动作使用 `standard_exercise_id`。
- 训练部位使用固定 body part id。
- 时间使用后端解析后的标准日期/时间字段。
