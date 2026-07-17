# real-upl-001 candidate evidence

## Evaluation baseline

- Business timezone: `Asia/Shanghai`.
- The API container resolves relative dates from its runtime clock; the observed run date was 2026-07-17, so “tomorrow” refers to 2026-07-18 in Shanghai.
- Expected executable candidate: `update_lesson` with `student_name`, an unambiguous `target_lesson_selector`, `update_operation: reschedule_lesson`, and `new_time.date_semantic` plus `new_time.time_semantic`.

## De-sensitized samples

| Run | Intent | missing_fields | needs_clarification | next_action |
| --- | --- | --- | --- | --- |
| 1 | `update_lesson` | `原课程具体时间`, `新课程日期` | true | `ask_clarification` |
| 2 | `update_lesson` | `新时间的日期` | true | `ask_clarification` |
| 3 | `update_lesson` | `新日期` | true | `ask_clarification` |

API preprocessing preserved these fields unchanged and made no write. This evidence contains no prompt, raw provider response, Authorization header or API key.

## Disposition

This is a model candidate completeness/prompt-contract question, not an execution-adapter defect. Decide separately whether to improve the prompt/candidate contract or introduce an explicitly approved, safety-reviewed date inheritance rule; no production path is authorized by this handoff.
