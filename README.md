# Intent MVP

这个 MVP 用来测试：

- LLM 是否能把教练自然语言套进固定意图库。
- 正则/规则是否能识别危险动作和异常值。
- 后端是否能把结果转成稳定的结构化 JSON。

## 运行

```powershell
node server.mjs
```

打开：

```text
http://localhost:5178
```

如需测试真实 LLM，可以直接设置环境变量。OpenAI Responses API 示例：

```powershell
$env:LLM_API_TYPE="responses"
$env:LLM_BASE_URL="https://api.openai.com/v1"
$env:LLM_API_KEY="sk-your-key"
$env:LLM_MODEL="gpt-4.1-mini"
node server.mjs
```

第三方 OpenAI-compatible Chat Completions API 示例：

```powershell
$env:LLM_API_TYPE="chat_completions"
$env:LLM_BASE_URL="https://api.deepseek.com/v1"
$env:LLM_API_KEY="your-third-party-key"
$env:LLM_MODEL="deepseek-chat"
node server.mjs
```

也可以复制 `.env.example` 为 `.env`，然后在 `.env` 里填写这些字段，再启动：

```powershell
node server.mjs
```

未设置 `LLM_API_KEY` 时，系统会使用本地 mock，只用于验证界面和正则校验链路。

## 意图库

详细设计见 [docs/intent-kb/README.md](docs/intent-kb/README.md)。

- `schedule_lesson`：安排课程
- `record_training`：记录训练
- `query_schedule`：查询课程
- `query_student_recent_status`：查询学员近况
- `update_lesson`：修改课程
- `cancel_lesson`：取消课程
- `delete_record`：删除记录
- `unknown`：无法判断

## 安全策略

LLM 只生成候选结构化动作，不直接写数据库。后端会阻断或要求确认：

- 取消课程
- 删除记录
- 批量修改/批量取消
- 覆盖、重置、清空
- 异常数值，例如负重量、异常课程时长

每次识别结果会追加写入：

```text
data/intent-events.jsonl
```
