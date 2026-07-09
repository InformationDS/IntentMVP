# AGENTS.md

## Windows / PowerShell 使用限制

本项目默认运行在 Windows 原生环境，而不是 WSL。执行命令和修改文件时，应优先选择 Windows 原生命令和项目内已有工具，避免复杂 shell 技巧。

### 命令使用原则

- 优先使用简单、直接、可复制的命令。
- 常见开发任务应直接调用工具本身，例如：
  - `npm test`
  - `npm run build`
  - `pnpm install`
  - `python -m pytest`
  - `git status`
  - `git diff`
- 不要假设 Bash、`sed`、`awk`、`grep`、`make`、`rm`、`cp`、`mv` 等 Unix 工具可用，除非项目文档明确说明。
- 不要使用依赖 WSL 路径的命令，例如 `/home/...`、`~/...`、`/mnt/c/...`，除非用户明确要求。

### PowerShell 限制

尽量避免复杂 PowerShell 语法，包括但不限于：

- 长管道；
- `Where-Object` / `ForEach-Object`；
- 嵌套引号；
- 多行 PowerShell 脚本；
- PowerShell 特有 alias；
- 复杂对象管道处理。

当 PowerShell 命令失败时，不要反复尝试相同写法；应改用更简单的命令、`cmd /c`，或建议用户手动执行。

### 文件系统操作

如果只是执行简单文件系统操作，优先使用更保守的命令形式，例如：

- `cmd /c dir`
- `cmd /c type file.txt`
- `cmd /c copy`
- `cmd /c move`
- `cmd /c del`

路径必须加引号，尤其是包含空格、中文、括号或特殊字符的路径。

### 修改与高风险操作

- 修改文件时，优先使用项目内已有工具、脚本或语言运行时。
- 避免用复杂 PowerShell one-liner 批量改文件。
- 执行命令前，优先说明将要运行的命令。
- 如果命令涉及删除、覆盖、批量移动、重置 git 状态或安装全局依赖，必须先征求确认。

总体原则：Windows 原生命令优先，避免复杂 shell 技巧。
