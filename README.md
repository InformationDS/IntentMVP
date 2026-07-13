# Intent MVP

本项目是本地单用户教练助手 MVP。LLM 仅通过 OpenAI-compatible `/chat/completions` 产生候选 intent 和 slots；风险、追问、确认、拒绝与业务写入由后端确定性规则控制。

## Windows 本地运行

```powershell
pnpm.cmd install
pnpm.cmd run dev
```

打开 Web：`http://127.0.0.1:5173`；API health：`http://127.0.0.1:3000/api/health`。

首次启动会自动迁移 SQLite。进入“系统配置”页面填写一套 Base URL、模型和 API Key；Key 只写入本地 secret 文件，留空保存会保留旧 Key，清除使用独立操作。未配置 LLM 时应用不会静默使用 mock。

## 验证与构建

```powershell
pnpm.cmd run verify:build
```

该命令运行类型检查、单元测试、集成测试和生产构建。它不代表真实第三方 LLM、完整 Playwright 旅程或最终 MVP 验收已经通过。

## 本地数据与备份

- SQLite：`data/intent-mvp.sqlite`
- API Key：`data/secrets/llm.json`

两个路径均已 Git 忽略。停止应用后，将整个 `data` 文件夹复制到安全的本地备份位置即可恢复数据；不要将 `llm.json` 提交、发送或写入日志。使用 `Ctrl+C` 停止开发服务，API 会关闭 Fastify 和 SQLite。

## 支持范围

只支持单用户、本地 SQLite 和单套活动 LLM 配置。管理页的课程、学员和训练记录为只读，业务变更统一经 AI 助手完成。取消课程和修改训练记录需要确认；critical intent 会被拒绝且不得写入业务数据。
