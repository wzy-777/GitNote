# 隐私与数据说明

> 适用版本：v0.0.5 及以后。本文描述的是**实际实现的行为**，与代码一一对应；如发现不一致，请通过 [GitHub Issue](https://github.com/wzy-777/GitNote/issues) 反馈。
>
> 一句话总结：**你的笔记只存在你的设备和你的 Git 仓库里；应用不记录本地使用计数、不写本地日志文件、不生成或导出诊断包，也没有任何远程上报。**

## 1. 笔记与同步

- **笔记只存在你的设备与你的 Git 仓库里。** 笔记是仓库中的普通文件（Markdown `.md` 或富文本 `.gitnote`），GitNote 不运营笔记同步服务器。
- **同步只走 Git。** Push / Pull 直接与你在 GitHub / Gitee（或自建 Git 远端）配置的仓库通信，不经过 GitNote 的中转服务。
- **AI 由你显式触发。** 使用在线 AI Provider 时，当前笔记上下文只会发送给你自己选择的 Provider；不配置 AI 时应用完整可用，AI 输出在确认前不会写入笔记。
- **渲染有安全边界。** Markdown 渲染经过 sanitize，默认不解析原始 HTML。

## 2. 本机记录与诊断

**应用不记录本地使用计数。** 当前版本不统计启动、创建笔记、同步成功 / 失败等事件，不生成 `metrics.json`，也不提供计数开关、清空或导出；原有本机计数相关设置已移除。

**应用不写本地日志文件。** 当前版本不安装日志插件、不创建日志目录或滚动日志文件，也不提供日志开关、清理或导出。

**应用不生成或导出诊断包。** 没有诊断包导出入口，也没有相关的设置分区；遇到问题时请通过 GitHub Issue 描述现象、复现步骤与系统信息。

**没有任何远程上报。** 应用不会把笔记、日志、计数或诊断信息发送到任何服务器，设置页也不存在远程上报开关。

仍保留的错误处理与平台能力：

- **错误文本脱敏**：展示给用户或经 IPC 返回的错误文本会统一脱敏，隐藏 Token、API Key、Authorization、URL 凭据与用户目录等敏感片段。脱敏只作用于内存中的错误文本，不落盘、不发送。
- **Android 崩溃可观测性**：Android 平台上 Rust panic hook 会把 panic 文案写入系统 logcat（tag `gitnote::panic`）与 tombstone 的 Abort message，便于借助操作系统崩溃报告定位问题。该输出只含崩溃堆栈与错误文案，不含笔记正文、Token、凭证或绝对路径；它属于操作系统日志通道，不是应用自行维护的日志文件。

## 3. 凭证存储

- 各托管平台 Token 在桌面端以 AES-256-GCM 加密文件保存在应用配置目录（密钥与密文同目录，0600 权限），移动端进入系统钥匙串（iOS Keychain / Android Keystore）。
- AI API Key 按 Provider 经 `SecureStore` 写入平台安全存储。
- Rust 层按需读取，前端永远拿不到明文；`gitnote.json` 只记录非敏感状态（如开关、端口、平台账号名）。

## 4. MCP 集成（外部 AI Agent，默认关闭）

MCP 服务仅桌面端可用，默认关闭；启用后只监听 `127.0.0.1`，不会把笔记或服务暴露到局域网 / 公网。

- **Token**：32 字节随机数，存平台安全存储（桌面为 AES-256-GCM 文件，0600）；`gitnote.json` 只记录开关与端口。Token 只在首次生成 / 轮换时一次性展示给设置页，之后的 `mcp_status` 不返回明文。
- **访问控制**：所有请求必须携带 Bearer Token；校验 `Origin` / `Host` 为回环地址；body 上限 2 MB；错误来源分别返回 401 / 403 / 413。
- **数据范围**：外部 Agent 只能操作当前活动仓库的 Markdown 笔记；`.gitnote` 富文本只读。
- **客户端配置**：一键写入会把当前 Token 以明文写入对应 MCP 客户端的本机配置文件（Claude Code / Codex / Cursor / VS Code / Windsurf / Cline）。这些文件由各客户端管理，请确保仅本人可读；轮换 Token 或改端口后 GitNote 会自动更新已写入的条目，移除条目不会删除客户端其他配置。
- **不记录敏感信息**：运行时不记录 Token、笔记正文或绝对路径，也不写本地日志。
- **不自动提交**：MCP 写入只落盘，不创建 Git 提交；版本化仍由用户手动提交或同步前兜底。
- **关闭方式**：设置 → MCP 集成 → 关闭开关；停用后端口不再监听，Token 保留以便下次启用。轮换 Token 可立即让旧客户端失效。

## 5. 相关文档

- 安装与故障排查：`docs/TROUBLESHOOTING.md`
- MCP 集成设计：`docs/MCP_INTEGRATION_PLAN.md`
- 安全问题：请优先通过 GitHub [私下安全报告](https://github.com/wzy-777/GitNote/security/advisories/new) 提交
